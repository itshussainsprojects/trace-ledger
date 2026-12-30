"""Single-process sandbox API. Only the reverse proxy is public."""

import asyncio
import hashlib
import json
import os
import re
import sqlite3
import time
from collections import deque
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field
from tools.fin.trace_payout import trace_payout

ROOT = Path(__file__).resolve().parents[1]
DB = os.environ.get("STATE_DIRECTORY", str(ROOT / "demo")) + "/trace.sqlite3"
MODEL = os.environ.get("MODEL_URL", "http://127.0.0.1:19301")
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://vladislav77777.github.io",
        "http://localhost:5173",
        "http://localhost:3000",
    ],
    allow_methods=["POST", "GET"],
    allow_headers=["Authorization", "Content-Type"],
)
traffic = deque(maxlen=600)
lock = asyncio.Lock()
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
            lock.locked()
            or sum(t > now - 60 and heavy and addr == ip for t, addr, heavy in traffic)
            >= 6
        ):
            raise HTTPException(429, "The agent is busy. Retry shortly.")
        free = int(
            Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0]
        )
        if free < 850000:
            raise HTTPException(503, "Analysis paused while server resources are low.")
    traffic.append((now, ip, expensive))
    key = hashlib.sha256(bearer.encode()).hexdigest()
    with closing(sqlite3.connect(DB)) as db:
        row = db.execute(
            "SELECT body FROM sessions WHERE key=? AND updated>?",
            (key, time.time() - 86400),
        ).fetchone()
    return key, json.loads(row[0]) if row else {}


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
    async with httpx.AsyncClient(timeout=4) as client:
        response = await client.get(MODEL + "/health")
        response.raise_for_status()
    return {"service": "trace", "ready": True}


async def infer(prompt, grammar, limit):
    body = {
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0,
        "max_tokens": limit,
        "grammar": grammar,
    }
    try:
        async with httpx.AsyncClient(timeout=65) as client:
            response = await client.post(MODEL + "/v1/chat/completions", json=body)
            response.raise_for_status()
            raw = response.json()
            answer = raw["choices"][0]["message"]["content"].strip()
            if (
                not answer
                or raw["choices"][0]["finish_reason"] == "length"
                and limit > 2
            ):
                raise ValueError()
            return answer, raw["usage"]["completion_tokens"], raw["model"]
    except (httpx.HTTPError, ValueError, KeyError, IndexError) as exc:
        raise HTTPException(
            503, "Analysis unavailable. Your previous step is safe. Retry shortly."
        ) from exc


async def investigate(question, tools):
    # The model can only select a read-only tool. No file names or user text enter the prompt.
    started = time.monotonic()
    menu = " ".join(f"{letter}: {entry[0]}" for letter, entry in tools.items())
    choice, count, model = await infer(
        f"{question} Pick one check. {menu}", 'root ::= "A" | "B"', 2
    )
    if choice not in tools:
        raise HTTPException(503, "No valid tool selected.")
    name, run = tools[choice]
    evidence = run()
    advice, tokens, _ = await infer(
        f"{question} {evidence} Give the operator one concrete next check in ten words. No numbers.",
        r'root ::= [A-Z] [a-zA-Z ,\-]{2,94} "."',
        40,
    )
    return {
        "tool": name,
        "finding": evidence,
        "advice": advice,
        "model": model,
        "tokens": count + tokens,
        "seconds": round(time.monotonic() - started, 1),
    }


rows = {
    r["id"]: r for r in json.loads((ROOT / "frontend/src/payouts.json").read_text())
}


class Action(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    case: str = Field(max_length=16)
    stage: int = Field(ge=0, le=5)
    version: int = Field(ge=0)


@app.get("/cases")
async def cases(request: Request):
    return session(request)[1]


@app.post("/cases")
async def change(request: Request, action: Action):
    target = action.stage
    key, state = session(request, target == 3)
    current = state.get(action.case, {})
    before = current.get("stage", 0)
    allowed = {0: [1], 1: [2, 3], 2: [3], 3: [4, 5], 4: [0], 5: [0]}
    if (
        action.case not in rows
        or target not in allowed[before]
        or action.version != current.get("version", 0)
    ):
        raise HTTPException(409, "Refresh to load the latest case.")
    if target == 4 and current.get("recommendation") != "RECONCILE":
        raise HTTPException(409, "Reconciliation is blocked.")
    result = {**current, "stage": target, "version": action.version + 1}
    row = rows[action.case]
    if target == 1:
        result.update(ref=row["ref"], amount=row["amount"])
    if target == 3:
        async with lock:
            try:
                checked = await asyncio.to_thread(
                    trace_payout, {"transfer_id": action.case}
                )
            except Exception as exc:
                raise HTTPException(
                    503, "Statement check failed. Retry shortly."
                ) from exc
            result.update(checked)
            mismatch = row["paid"] != row["amount"]
            returned = row["status"] == "RETURNED"
            facts = (
                "Bank returned the payment."
                if returned
                else "Statement amount differs."
                if mismatch
                else "Bank settled the payment. Wallet callback missing."
            )
            result["agent"] = await investigate(
                facts,
                {
                    "A": (
                        "Check settlement status",
                        lambda: (
                            "Bank returned the transfer. Verify beneficiary details."
                            if returned
                            else "Bank marked payment settled. Do not resend."
                        ),
                    ),
                    "B": (
                        "Compare ledger amounts",
                        lambda: (
                            f"Debit and bank amount differ by EUR {abs(row['paid'] - row['amount']) / 100:.2f}."
                            if mismatch
                            else "Debit and statement amounts match. Check bank status before closing."
                        ),
                    ),
                },
            )
        key, state = session(request)
        if state.get(action.case, {}) != current:
            raise HTTPException(409, "Case changed. Refresh and retry.")
    labels = [
        "",
        "Ledger debit found · checkpoint saved",
        "Investigation paused",
        "Bank statement compared",
        "Operator approved reconciliation",
        "Operator escalated case",
    ]

    def event(label):
        return {
            "time": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "label": label,
        }

    result["log"] = [*current.get("log", []), event(labels[target])]
    if target == 3:
        result["log"].append(event("Agent · " + result["agent"]["tool"]))
    if not target:
        result = {"stage": 0, "version": result["version"], "log": []}
    state[action.case] = result
    return save(key, state)
