import json
import subprocess
from pathlib import Path


def trace_payout(args: dict) -> dict:
    base = Path(__file__).parent
    rows = json.loads((base.parents[1] / "frontend/src/payouts.json").read_text())
    for row in rows:
        if row["id"] == args.get("transfer_id"):
            result = subprocess.run(
                [
                    "java",
                    *(
                        ["-cp", ".", "Reconcile"]
                        if (base / "Reconcile.class").exists()
                        else ["Reconcile.java"]
                    ),
                    str(row["amount"]),
                    str(row["paid"]),
                    row["ref"],
                    row["receipt"],
                    row["status"],
                ],
                cwd=base,
                check=True,
                capture_output=True,
                text=True,
                timeout=15,
            )
            return {**row, "recommendation": result.stdout.strip()}
    return {"error": "Unknown transfer ID"}
