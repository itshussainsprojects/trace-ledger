"""Only deterministic orchestration belongs here. All I/O runs in activities."""
import asyncio
from datetime import timedelta

from temporalio import workflow
from temporalio.common import RetryPolicy
from temporalio.exceptions import ActivityError, ApplicationError

QUEUE = "trace-payout-v1"
ROLES = ("Ledger", "Documents", "Bank", "Risk", "Case lead")


@workflow.defn
class Investigation:
    @workflow.init
    def __init__(self, seed: dict):
        self.state = dict(
            **seed,
            run=workflow.info().run_id,
            workflow=workflow.info().workflow_id,
            running=False,
            paused=False,
            pending=[],
            attempts={},
            retries=0,
            error="",
            outage=False,
            interrupted="",
            restarting="",
            restarted=False,
            drill=False,
            steps=[self.step("Intake", "Ledger", "Wallet debit", seed["case"])],
            log=[],
        )
        self.log("Ledger debit found · Temporal workflow started")
        self.outputs = {}
        self.started = False
        self.round = 0
        self.active = {}

    def log(self, label):
        self.state["log"].append({"time": workflow.now().isoformat(), "label": label})

    @workflow.query
    def snapshot(self) -> dict:
        return self.state

    @workflow.signal
    def attempt(self, event: dict):
        name = event["name"]
        if event["round"] != self.round or name not in self.state["pending"]:
            return
        attempt = event["attempt"]
        if attempt <= self.state["attempts"].get(name, 0):
            return
        self.state["attempts"][name] = attempt
        if attempt > 1:
            self.state["retries"] += 1
        self.log(f"{name} · attempt {attempt}")
        if event.get("outage"):
            self.state["outage"] = True
            self.log("Simulated bank outage · Temporal retry in 8s")
        elif name == "Statement":
            self.state["outage"] = False

    @workflow.update
    def command(self, cmd: dict) -> dict:
        s = self.state
        target = cmd["stage"]
        if cmd["version"] != s["version"] or not self.allowed(target):
            raise ApplicationError("Stale or invalid case action", non_retryable=True)
        if target == 6:
            name = cmd["interrupt"]
            if name not in ROLES or name not in self.active:
                raise ApplicationError("Activity already finished", non_retryable=True)
            s["interrupted"] = name
            self.active[name].cancel()
            self.log(name + " · operator interrupted activity")
        elif target == 2:
            s["paused"] = True
            s["stage"] = 2
            self.log("Operator requested pause at activity boundary")
        elif target == 3:
            if not self.started:
                s["drill"] = cmd.get("drill", False)
            self.started = True
            s.update(stage=1, paused=False, running=True, error="")
            self.log(
                "Investigation resumed" if self.round else "Statement check requested"
            )
        else:
            s["stage"] = target
            self.log(
                "Operator approved reconciliation"
                if target == 4
                else "Operator escalated case"
            )
        s["version"] += 1
        return s

    def allowed(self, target):
        s = self.state
        if target == 6:
            return s["running"] and not s["paused"] and not s["interrupted"]
        if target == 2:
            return s["stage"] == 1 and not s["error"]
        if target == 3:
            return s["stage"] in (1, 2) and (not s["running"] or s["paused"])
        return s["stage"] == 3 and (
            target == 5 or (target == 4 and s.get("recommendation") == "RECONCILE")
        )

    async def perform(self, name, inputs):
        if name in self.outputs:
            return
        s = self.state
        s["pending"].append(name)
        s["attempts"][name] = 0
        try:
            self.active[name] = workflow.start_activity(
                "trace." + name.replace(" ", ""),
                {
                    "case": s["case"],
                    "round": self.round,
                    "inputs": inputs,
                    "drill": s["drill"] and self.round == 1 and name == "Statement",
                },
                start_to_close_timeout=timedelta(
                    seconds=30 if name == "Statement" else 85
                ),
                heartbeat_timeout=timedelta(seconds=10)
                if name != "Statement"
                else None,
                schedule_to_close_timeout=timedelta(minutes=6),
                retry_policy=RetryPolicy(
                    initial_interval=timedelta(seconds=8),
                    backoff_coefficient=2,
                    maximum_attempts=3,
                ),
            )
            result = await self.active[name]
            self.outputs[name] = result
            if name == "Statement":
                s["outage"] = False
                s["steps"].append(
                    self.step(
                        "Java rules", "Risk", result["recommendation"], result["facts"]
                    )
                )
                self.log("Statement received · Java " + result["recommendation"])
            else:
                s["steps"].append(result["step"])
                self.log(
                    name
                    + " → "
                    + result["step"]["recipient"]
                    + " · "
                    + result["step"]["tool"]
                )
        except (ActivityError, asyncio.CancelledError):
            if s.get("interrupted") == name and not s.get("restarted"):
                s["restarting"] = name
                self.log(name + " · recovery scheduled in 6s")
            else:
                s["error"] = name + " could not finish. Retry from the last checkpoint."
                s["outage"] = False
                self.log(name + " · automatic retries exhausted")
        finally:
            self.active.pop(name, None)
            s["pending"].remove(name)
        if s.get("restarting") == name:
            await workflow.sleep(6)
            await workflow.wait_condition(lambda: not s["paused"])
            s.update(restarting="", restarted=True, retries=s["retries"] + 1)
            self.log(name + " · restarting interrupted activity")
            await self.perform(name, inputs)

    def step(self, sender, recipient, tool, finding):
        return dict(
            sender=sender,
            recipient=recipient,
            tool=tool,
            finding=finding,
            kind="rule",
            time=workflow.now().isoformat(),
        )

    async def gate(self):
        await workflow.wait_condition(lambda: not self.state["paused"])
        return not self.state["error"]

    async def review(self):
        # Independent evidence. A failed branch must not erase the other result.
        await asyncio.gather(self.perform("Ledger", {}), self.perform("Documents", {}))
        for name, dependencies in [
            ("Statement", ()),
            ("Bank", ("Ledger", "Documents")),
            ("Risk", ("Ledger", "Documents", "Bank")),
            ("Case lead", ("Ledger", "Documents", "Bank", "Risk")),
        ]:
            if not await self.gate():
                return
            inputs = {k: self.outputs[k]["step"]["finding"] for k in dependencies}
            if name != "Statement":
                inputs["statement"] = self.outputs["Statement"]
            await self.perform(name, inputs)
        if not await self.gate():
            return
        s = self.state
        statement = self.outputs["Statement"]
        s.update(statement)
        s["agent"] = dict(
            steps=s.pop("steps"),
            model=self.outputs["Case lead"]["model"],
            tokens=sum(self.outputs[k]["tokens"] for k in ROLES),
            seconds=round(sum(self.outputs[k]["step"]["seconds"] for k in ROLES), 1),
            finding=statement["facts"],
            advice=self.outputs["Case lead"]["step"]["finding"],
        )
        s["stage"] = 3
        self.log("Awaiting operator review")

    @workflow.run
    async def run(self, seed: dict) -> dict:
        s = self.state
        while s["stage"] < 3:
            await workflow.wait_condition(lambda: s["running"] and not s["paused"])
            self.round += 1
            await self.review()
            s["running"] = False
            s["version"] += 1
        await workflow.wait_condition(lambda: s["stage"] in (4, 5))
        return s
