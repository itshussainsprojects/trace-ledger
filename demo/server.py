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
from demo.agents import Agent, Team, stream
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


async def decide(prompt, options):
    grammar = "root ::= " + " | ".join(json.dumps(k) for k in options)
    key, tokens, model = await infer(prompt, grammar, 2)
    if key not in options:
        raise HTTPException(503, "Invalid agent decision. Retry.")
    return key, tokens, model


ledger_agent = Agent("Ledger", "Choose the wallet evidence to send to Bank.")
bank_agent = Agent("Bank", "Cross-check the ledger with a different statement field.")
review_agent = Agent("Case lead", "Choose the operator's next action.")


async def investigate(row, recommendation, emit=lambda event: None):
    started = time.monotonic()
    team = Team(decide, emit)
    debit = row["amount"]
    ref = row["ref"]
    team.send(
        "Intake", "Ledger", "Wallet debit", f"{row['id']} · EUR {debit / 100:.2f}"
    )

    def evidence(text):
        return text, text

    first, wallet = await ledger_agent.run(
        team,
        "Bank",
        f"Missing EUR {debit / 100:.2f}. Wallet {ref}.",
        {
            "A": (
                "Compare amounts",
                lambda: evidence(
                    f"Bank variance EUR {(row['paid'] - debit) / 100:+.2f}"
                ),
            ),
            "B": (
                "Trace reference",
                lambda: evidence(f"Wallet {ref} / bank {row['receipt']}"),
            ),
        },
    )
    checks = {
        "A": ("Check settlement", lambda: evidence(f"Bank status {row['status']}")),
        "B": (
            "Trace reference",
            lambda: evidence(f"Wallet {ref} / bank {row['receipt']}"),
        )
        if first == "A"
        else (
            "Compare amounts",
            lambda: evidence(f"Bank variance EUR {(row['paid'] - debit) / 100:+.2f}"),
        ),
    }
    _, statement = await bank_agent.run(
        team,
        "Case lead",
        f"Ledger reports {wallet}. Bank status {row['status']}.",
        checks,
    )
    issues = []
    if row["status"] == "RETURNED":
        issues.append("Bank returned the transfer")
    if row["ref"] != row["receipt"]:
        issues.append("Payment references differ")
    if row["amount"] != row["paid"]:
        issues.append(f"Bank variance EUR {(row['paid'] - row['amount']) / 100:+.2f}")
    facts = ". ".join(issues) or "Settled with matching debit and reference"
    actions = (
        {"A": "Verify the wallet callback.", "B": "Review settlement timestamps."}
        if recommendation == "RECONCILE"
        else {
            "A": "Request the bank receipt.",
            "B": "Review beneficiary details.",
            "C": "Request a ledger audit.",
        }
    )
    team.send("Java rules", "Case lead", recommendation.title(), facts)
    _, advice = await review_agent.run(
        team,
        "Operator",
        f"Ledger: {wallet}. Bank: {statement}. Rule: {recommendation}. {facts}.",
        {k: (value, lambda v=value: evidence(v)) for k, value in actions.items()},
        label="Suggested action",
    )
    return {
        "tool": "Payout review",
        "finding": facts + ".",
        "steps": team.steps,
        "advice": advice,
        "tokens": team.tokens,
        "model": team.model,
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
    if action.stage == 3 and "text/event-stream" in request.headers.get("accept", ""):
        return stream(lambda emit: process_case(request, action, emit))
    return await process_case(request, action, lambda event: None)


async def process_case(request, action, emit):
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
            result["agent"] = await investigate(row, checked["recommendation"], emit)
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
        result["log"][-1]["time"] = result["agent"]["steps"][0]["time"]
        result["log"].extend(
            {
                "time": step["time"],
                "label": step["sender"]
                + " → "
                + step["recipient"]
                + " · "
                + step["tool"],
            }
            for step in result["agent"]["steps"]
            if step["kind"] == "agent"
        )
    if not target:
        result = {"stage": 0, "version": result["version"], "log": []}
    state[action.case] = result
    return save(key, state)
