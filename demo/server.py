"""Only the reverse proxy is public. One API process owns the session index."""
import asyncio
import hashlib
import json
import os
import re
import sqlite3
import time
from collections import deque
from contextlib import closing
from datetime import timedelta
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from temporalio.api.enums.v1 import EventType
from temporalio.client import Client, WorkflowUpdateFailedError
from temporalio.common import WorkflowIDReusePolicy
from temporalio.exceptions import WorkflowAlreadyStartedError
from temporalio.service import RPCError

from demo.agents import MODEL, ROOT, ROWS, RULES
from demo.investigation import QUEUE, Investigation

DB = os.environ.get("STATE_DIRECTORY", str(ROOT / "demo")) + "/trace.sqlite3"

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[]
    if os.getenv("TRACE_LOCAL") == "1"
    else [
        "https://vladislav77777.github.io",
        "http://localhost:5173",
        "http://localhost:3000",
    ],
    allow_methods=["POST", "GET"],
    allow_headers=["Authorization", "Content-Type"],
)
traffic = deque(maxlen=600)

locks = [asyncio.Lock() for _ in range(64)]
rpc_limit = timedelta(seconds=8)
client = None
connect_lock = asyncio.Lock()


async def temporal():
    global client
    async with connect_lock:
        if client is None:
            client = await asyncio.wait_for(
                Client.connect(
                    os.getenv("TEMPORAL_ADDRESS", "127.0.0.1:7233"),
                    namespace=os.getenv("TRACE_NAMESPACE", "trace"),
                ),
                8,
            )
    return client


with closing(sqlite3.connect(DB)) as db:
    db.execute(
        "CREATE TABLE IF NOT EXISTS sessions (key TEXT PRIMARY KEY, updated INTEGER, body TEXT)"
    )


def session(request: Request, expensive=False):
    bearer = request.headers.get("authorization", "")
    if not re.fullmatch(r"Bearer [0-9a-f]{64}", bearer):
        raise HTTPException(401, "Session required")
    now = time.monotonic()
    ip = request.client.host
    if sum(t > now - 60 and addr == ip for t, addr, _ in traffic) >= 60:
        raise HTTPException(429, "Wait a minute and try again.")
    if expensive:
        if (
            sum(t > now - 60 and heavy for t, _, heavy in traffic) >= 16
            or sum(t > now - 60 and heavy and addr == ip for t, addr, heavy in traffic)
            >= 8
        ):
            raise HTTPException(429, "The agent is busy. Retry shortly.")
        if (
            Path("/proc/meminfo").exists()
            and int(
                Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0]
            )
            < 1100000
        ):
            raise HTTPException(503, "Analysis paused while server resources are low.")
    traffic.append((now, ip, expensive))
    key = hashlib.sha256(bearer.encode()).hexdigest()
    return key


def load(key):
    with closing(sqlite3.connect(DB)) as db:
        row = db.execute(
            "SELECT body FROM sessions WHERE key=? AND updated>?",
            (key, time.time() - 86400),
        ).fetchone()
    return json.loads(row[0]) if row else {}


def save(key, state):
    with closing(sqlite3.connect(DB)) as db, db:
        db.execute("DELETE FROM sessions WHERE updated<?", (time.time() - 86400,))
        db.execute(
            "INSERT OR REPLACE INTO sessions VALUES (?,?,?)",
            (key, int(time.time()), json.dumps(state)),
        )
        db.execute(
            "DELETE FROM sessions WHERE key IN (SELECT key FROM sessions ORDER BY updated DESC LIMIT -1 OFFSET 2000)"
        )
    return state


@app.get("/health")
async def health():
    if not RULES:
        async with httpx.AsyncClient(timeout=4) as client:
            response = await client.get(MODEL + "/health")
            response.raise_for_status()
    c = await temporal()
    if not await c.service_client.check_health(timeout=timedelta(seconds=4)):
        raise HTTPException(503, "Temporal unavailable")
    return {"service": "trace", "ready": True, "engine": "Temporal"}


class Action(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    case: str = Field(max_length=16)
    stage: int = Field(ge=0, le=6)
    version: int = Field(ge=0)
    drill: bool = False
    interrupt: str = Field(default="", max_length=16)


def guard(key):
    return locks[int(key[:2], 16) % len(locks)]


def handle(c, r):
    return c.get_workflow_handle(r["workflow"], run_id=r.get("run"))


async def refresh(key, state):
    # Stable snapshots are cached. Temporal is authoritative during work or
    # after a lost update response. Never hold a SQLite transaction over RPC.
    changed = False
    for case, r in list(state.items()):
        if not r.get("workflow") or (
            not (r.get("running") or r.get("sync"))
            and r.get("expires", 0) >= time.time()
        ):
            continue
        if r.get("expires", 0) < time.time():
            state[case] = {"stage": 0, "version": r["version"] + 1}
        else:
            c = await temporal()
            snap = await handle(c, r).query(
                Investigation.snapshot, rpc_timeout=rpc_limit
            )
            if not snap:
                raise HTTPException(503, "Worker starting. Reload shortly.")
            state[case] = snap
        changed |= state[case] != r
    if changed:
        save(key, state)
    return state


async def read_cases(key):
    async with guard(key):
        return await refresh(key, load(key))


@app.get("/cases")
async def cases(request: Request):
    return await read_cases(session(request))


@app.get("/events")
async def events(request: Request):
    key = session(request)

    async def watch():
        # Disconnecting only closes this subscription, never the Workflow.
        for _ in range(30):
            await asyncio.sleep(2)
            try:
                state = await read_cases(key)
            except Exception:
                yield 'data: {"error":"Worker reconnecting. Reload shortly."}\n\n'
                return
            done = not any(
                r.get("running") and not r.get("paused") for r in state.values()
            )
            yield "data: " + json.dumps(
                {"result" if done else "snapshot": state}
            ) + "\n\n"
            if done:
                return
        yield "data: " + json.dumps({"result": state}) + "\n\n"

    return StreamingResponse(
        watch(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@app.get("/history/{case}")
async def history(request: Request, case: str):
    r = load(session(request)).get(case, {})
    if not r.get("workflow"):
        raise HTTPException(404, "No run in this session.")
    h = handle(await temporal(), r)
    entries = []
    truncated = False
    async for event in h.fetch_history_events(rpc_timeout=rpc_limit):
        kind = EventType.Name(event.event_type).removeprefix("EVENT_TYPE_")
        if kind.startswith("WORKFLOW_TASK_"):
            continue
        if len(entries) >= 300:
            truncated = True
            break
        field = event.WhichOneof("attributes")
        attrs = getattr(event, field, None) if field else None
        name = getattr(getattr(attrs, "activity_type", None), "name", "")
        entries.append(
            dict(
                id=event.event_id,
                time=event.event_time.ToJsonString(),
                type=kind,
                activity=name,
                attempt=getattr(attrs, "attempt", 0),
                scheduled=getattr(attrs, "scheduled_event_id", 0),
            )
        )
    return dict(
        run=r["run"], workflow=r["workflow"], events=entries, truncated=truncated
    )


@app.post("/cases")
async def change(request: Request, action: Action):
    key = session(request, action.stage in (1, 3))
    async with guard(key):
        state = await refresh(key, load(key))
        case = action.case
        target = action.stage
        r = state.get(case, {})
        before = r.get("stage", 0)
        if case not in ROWS or action.version != r.get("version", 0):
            raise HTTPException(409, "Refresh to load the latest case.")
        if target == 0 and before in (4, 5):
            state[case] = dict(stage=0, version=action.version + 1)
            return save(key, state)
        if target == 4 and r.get("recommendation") != "RECONCILE":
            raise HTTPException(409, "Reconciliation is blocked.")
        if (
            target == 3
            and not r.get("running")
            and sum(bool(v.get("running")) for v in state.values()) >= 3
        ):
            raise HTTPException(
                429, "Three reviews already running. Wait for one to finish."
            )
        c = await temporal()
        if not r.get("workflow"):
            # Import an existing desk checkpoint without re-running a completed review.
            if before == 3 and target in (4, 5):
                r.update(stage=target, version=action.version + 1)
                r.setdefault("log", []).append(
                    dict(
                        time=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                        label="Legacy case · "
                        + ("reconciled" if target == 4 else "escalated"),
                    )
                )
                return save(key, state)
            if not (
                (not before and target == 1) or (before in (1, 2) and target in (2, 3))
            ):
                raise HTTPException(409, "Invalid transition.")
            row = ROWS[case]
            version = action.version + int(target == 1)
            wid = (
                "payout-"
                + case
                + "-"
                + hashlib.sha256(f"{key}:{case}:{version}".encode()).hexdigest()[:32]
            )
            seed = dict(
                case=case,
                amount=row["amount"],
                ref=row["ref"],
                version=version,
                stage=1,
                expires=int(time.time()) + 86400,
            )
            try:
                h = await c.start_workflow(
                    Investigation.run,
                    seed,
                    id=wid,
                    task_queue=QUEUE,
                    execution_timeout=timedelta(hours=25),
                    id_reuse_policy=WorkflowIDReusePolicy.REJECT_DUPLICATE,
                    rpc_timeout=rpc_limit,
                )
            except WorkflowAlreadyStartedError:
                h = c.get_workflow_handle(wid)
            state[case] = dict(**seed, workflow=wid, sync=True)
            save(key, state)
            state = await refresh(key, state)
            if target == 1:
                return state
            r = state[case]
        if before >= 4 or target not in (2, 3, 4, 5, 6):
            raise HTTPException(409, "Invalid transition.")
        # Rehydrate an idle workflow after a worker restart before deciding.
        if target in (4, 5):
            current = await handle(c, r).query(
                Investigation.snapshot, rpc_timeout=rpc_limit
            )
            if current.get("version") != action.version or current.get("stage") != 3:
                state[case] = current
                save(key, state)
                raise HTTPException(409, "Refresh to load the latest case.")
        r["sync"] = True
        save(key, state)
        try:
            state[case] = await handle(c, r).execute_update(
                Investigation.command, action.model_dump(), rpc_timeout=rpc_limit
            )
        except WorkflowUpdateFailedError as exc:
            # One bounded retry only for a still-pending, version-matched approval.
            fresh = await refresh(key, state)
            now = fresh[case]
            if (
                target not in (4, 5)
                or now.get("stage") != 3
                or now.get("version") != action.version
            ):
                raise HTTPException(
                    409, "Action blocked. Reload the latest case."
                ) from exc
            now["sync"] = True
            save(key, state)
            try:
                state[case] = await handle(c, now).execute_update(
                    Investigation.command, action.model_dump(), rpc_timeout=rpc_limit
                )
            except WorkflowUpdateFailedError as retry:
                raise HTTPException(
                    409, "Action blocked. Reload the latest case."
                ) from retry
        return save(key, state)


@app.exception_handler(RPCError)
@app.exception_handler(asyncio.TimeoutError)
async def unavailable(request, exc):
    from fastapi.responses import JSONResponse

    return JSONResponse(
        {"detail": "Temporal reconnecting. Reload to check the last saved step."},
        status_code=503,
    )
