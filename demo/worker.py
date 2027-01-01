"""One worker for the public desk. No public admin operations."""
import asyncio
import os

from temporalio import activity
from temporalio.client import Client
from temporalio.exceptions import ApplicationError
from temporalio.worker import Worker

from demo.agents import ROWS, check_capacity, review_step
from demo.investigation import QUEUE, ROLES, Investigation
from tools.fin.trace_payout import trace_payout


def statement(case):
    row = trace_payout({"transfer_id": case})
    issues = []
    if row["status"] == "RETURNED":
        issues.append("Bank returned the transfer")
    if row["ref"] != row["receipt"]:
        issues.append("Payment references differ")
    if row["amount"] != row["paid"]:
        issues.append(f"Bank variance EUR {(row['paid']-row['amount'])/100:+.2f}")
    row["facts"] = (
        ". ".join(issues) or "Settled with matching debit and reference"
    ) + "."
    return row


def activities(client):
    inference = asyncio.Lock()

    def make(name):
        @activity.defn(name="trace." + name.replace(" ", ""))
        async def execute(args: dict) -> dict:
            info = activity.info()
            outage = name == "Statement" and args["drill"] and info.attempt == 1
            handle = client.get_workflow_handle(
                info.workflow_id, run_id=info.workflow_run_id
            )
            await handle.signal(
                Investigation.attempt,
                dict(
                    name=name, attempt=info.attempt, round=args["round"], outage=outage
                ),
            )
            if outage:
                raise ApplicationError("Simulated bank outage", type="BankUnavailable")
            if name == "Statement":
                await check_capacity()
                return await asyncio.to_thread(statement, args["case"])

            # Concurrent workflows, one generation at a time on this host.
            async def heartbeat():
                while True:
                    activity.heartbeat()
                    await asyncio.sleep(2)

            pulse = asyncio.create_task(heartbeat())
            try:
                async with inference:
                    return await review_step(name, ROWS[args["case"]], args["inputs"])
            finally:
                pulse.cancel()
                await asyncio.gather(pulse, return_exceptions=True)

        return execute

    return [make(name) for name in (*ROLES, "Statement")]


async def main():
    client = await Client.connect(
        os.getenv("TEMPORAL_ADDRESS", "127.0.0.1:7233"),
        namespace=os.getenv("TRACE_NAMESPACE", "trace"),
    )
    await make_worker(client).run()


def make_worker(client):
    return Worker(
        client,
        task_queue=QUEUE,
        workflows=[Investigation],
        activities=activities(client),
        max_cached_workflows=12,
        max_concurrent_activities=2,
        max_concurrent_workflow_tasks=3,
        max_concurrent_activity_task_polls=1,
        max_concurrent_workflow_task_polls=2,
    )


if __name__ == "__main__":
    asyncio.run(main())
