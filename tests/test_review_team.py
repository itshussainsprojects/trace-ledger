import asyncio
import uuid
from unittest.mock import patch

import pytest
from temporalio.client import WorkflowUpdateFailedError
from temporalio.worker import Worker

from demo import agents, worker
from demo.investigation import Investigation


async def test_agent_handoffs():
    row = agents.ROWS["TR-8039"]
    inputs = {}
    with patch.object(agents, "check_capacity"), patch.object(
        agents, "infer", side_effect=[("A", 1, "test")] * 4 + [("C", 1, "test")]
    ) as infer:
        for name in ("Ledger", "Documents", "Bank", "Risk", "Case lead"):
            if name == "Bank":
                inputs["statement"] = worker.statement(row["id"])
            result = await agents.review_step(name, row, inputs)
            inputs[name] = result["step"]["finding"]
    assert inputs["Ledger"] in infer.call_args_list[2].args[0]
    assert inputs["Documents"] in infer.call_args_list[2].args[0]
    assert "-9.00" in infer.call_args_list[3].args[0]
    assert inputs["Risk"] in infer.call_args_list[4].args[0]
    assert inputs["Case lead"] == "Request a ledger audit."


async def test_shed_load_before_model_call():
    with (
        patch.object(agents.Path, "exists", return_value=True),
        patch.object(agents, "cpu_sample", side_effect=[(0, 0), (100, 12)]),
        patch.object(agents.Path, "read_text", return_value="MemAvailable: 2500000 kB"),
        patch.object(agents, "infer") as model,
    ):
        with pytest.raises(agents.HTTPException) as error:
            await agents.review_step("Ledger", agents.ROWS["TR-8039"], {})
        assert error.value.status_code == 503
        model.assert_not_called()


async def test_recover_after_worker_exit(env):
    queue = "test-" + uuid.uuid4().hex

    def new_worker():
        return Worker(
            env.client,
            task_queue=queue,
            workflows=[Investigation],
            activities=worker.activities(env.client),
        )

    with patch.object(
        agents, "infer", return_value=("A", 1, "test")
    ) as model, patch.object(agents, "check_capacity"), patch.object(
        worker, "check_capacity"
    ):
        async with new_worker():
            handle = await env.client.start_workflow(
                Investigation.run,
                dict(case="TR-8039", version=1, stage=1),
                id=queue,
                task_queue=queue,
            )
            await handle.execute_update(Investigation.command, dict(version=1, stage=2))
            await handle.execute_update(
                Investigation.command, dict(version=2, stage=3, drill=True)
            )
            for _ in range(100):
                snap = await handle.query(Investigation.snapshot)
                if snap["outage"]:
                    break
                await asyncio.sleep(0.1)
            assert snap["outage"] and model.call_count == 2
        async with new_worker():
            for _ in range(160):
                snap = await handle.query(Investigation.snapshot)
                if snap["stage"] == 3:
                    break
                await asyncio.sleep(0.25)
            assert snap["stage"] == 3 and snap["retries"] == 1
            assert snap["attempts"]["Statement"] == 2
            assert snap["attempts"]["Ledger"] == 1
            assert model.call_count == 5
            for version, stage in [(4, 4), (3, 5)]:
                with pytest.raises(WorkflowUpdateFailedError):
                    await handle.execute_update(
                        Investigation.command, dict(version=version, stage=stage)
                    )
            await handle.execute_update(Investigation.command, dict(version=4, stage=5))
            result = await handle.result()
            assert result["stage"] == 5 and result["recommendation"] == "ESCALATE"


async def test_rules_mode_never_calls_model(monkeypatch):
    monkeypatch.setattr(agents, "RULES", True)
    with patch.object(agents, "infer") as model:
        assert await agents.decide("choose", {"A": "test", "B": "test"}) == (
            "A",
            0,
            "Local rules",
        )
        model.assert_not_called()


async def test_model_output_outside_menu_is_rejected(monkeypatch):
    monkeypatch.setattr(agents, "RULES", False)
    with patch.object(agents, "infer", return_value=("C", 1, "test")):
        with pytest.raises(agents.HTTPException) as error:
            await agents.decide("choose", {"A": "test", "B": "test"})
        assert error.value.status_code == 503
