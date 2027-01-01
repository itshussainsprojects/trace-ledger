"""One model decision per Temporal activity. Tool functions are read-only."""
import asyncio
import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi import HTTPException

RULES = os.environ.get("TRACE_RULES") == "1"
MODEL = os.environ.get("MODEL_URL", "http://127.0.0.1:19301")
ROOT = Path(__file__).resolve().parents[1]
ROWS = {
    r["id"]: r for r in json.loads((ROOT / "frontend/src/payouts.json").read_text())
}
DOCUMENTS = {
    d["transfer"]: d for d in json.loads((ROOT / "demo/remittances.json").read_text())
}


def cpu_sample():
    ticks = [
        int(x) for x in Path("/proc/stat").read_text().splitlines()[0].split()[1:9]
    ]
    return sum(ticks), ticks[3]


async def check_capacity():
    # PSI includes waits caused by our own CPU quota. Check host headroom instead.
    if not Path("/proc/stat").exists():
        return
    total, idle = cpu_sample()
    await asyncio.sleep(0.5)
    end, available = cpu_sample()
    free = int(Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0])
    if free < 850000 or (available - idle) * 4 < end - total:
        raise HTTPException(
            503, "Analysis paused to protect server capacity. Retry shortly."
        )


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
    if RULES:
        return "A", 0, "Local rules"
    grammar = "root ::= " + " | ".join(json.dumps(k) for k in options)
    key, tokens, model = await infer(prompt, grammar, 2)
    if key not in options:
        raise HTTPException(503, "Invalid agent decision. Retry.")
    return key, tokens, model


def menu(name, row, inputs):
    amount = row["amount"]
    ref = row["ref"]
    if name == "Ledger":
        return (
            "Bank",
            "Choose wallet evidence.",
            {
                "A": (
                    "Read wallet debit",
                    f"Wallet debit EUR {amount/100:.2f} · {ref}",
                ),
                "B": ("Trace reference", f"Wallet reference {ref} · {row['id']}"),
            },
        )
    if name == "Documents":
        doc = DOCUMENTS[row["id"]]
        return (
            "Bank",
            "Select remittance evidence.",
            {
                "A": (
                    "Read remittance amount",
                    f"Advice {doc['number']} · EUR {doc['cents']/100:.2f}",
                ),
                "B": (
                    "Read remittance reference",
                    f"Advice {doc['number']} · {doc['reference']}",
                ),
            },
        )
    bank = inputs["statement"]
    delta = bank["paid"] - amount
    if name == "Bank":
        return (
            "Risk",
            "Choose bank check.",
            {
                "A": ("Compare amounts", f"Bank variance EUR {delta/100:+.2f}"),
                "B": ("Trace reference", f"Wallet {ref} / bank {bank['receipt']}"),
                "C": ("Check settlement", f"Bank status {bank['status']}"),
            },
        )
    if name == "Risk":
        doc = DOCUMENTS[row["id"]]
        return (
            "Case lead",
            "Choose risk check.",
            {
                "A": (
                    "Duplicate payout risk",
                    "Already settled · do not resend"
                    if bank["status"] == "SETTLED"
                    else "No settled credit · verify return before any reissue",
                ),
                "B": (
                    "Document mismatch",
                    "Advice matches statement"
                    if (doc["reference"], doc["cents"])
                    == (bank["receipt"], bank["paid"])
                    else "Remittance and statement differ",
                ),
            },
        )
    if name != "Case lead":
        raise ValueError("Unknown investigator")
    choices = (
        ["Verify the wallet callback.", "Review settlement timestamps."]
        if bank["recommendation"] == "RECONCILE"
        else [
            "Request the bank receipt.",
            "Review beneficiary details.",
            "Request a ledger audit.",
        ]
    )
    return (
        "Operator",
        "Choose one permitted follow-up.",
        {k: (v, v) for k, v in zip("ABC", choices)},
    )


async def review_step(name, row, inputs):
    await check_capacity()
    recipient, task, tools = menu(name, row, inputs)
    options = " ".join(f"{key}: {tool[0]}." for key, tool in tools.items())
    evidence = " ".join(str(v) for k, v in inputs.items() if k != "statement")
    if "statement" in inputs:
        b = inputs["statement"]
        evidence += f" {b['status']} {b['recommendation']} {b['facts']}"
    prompt = f"{name}: {task} {evidence or row['ref']+' EUR '+str(row['amount']/100)} {options}"
    start = time.monotonic()
    key, count, model = await decide(prompt, tools)
    tool, finding = tools[key]
    step = dict(
        sender=name,
        recipient=recipient,
        tool="Suggested action" if name == "Case lead" else tool,
        finding=finding,
        time=datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
        kind="agent",
        seconds=round(time.monotonic() - start, 1),
    )
    return dict(step=step, tokens=count, model=model)
