import os
import tempfile
from unittest.mock import patch

import pytest

with (
    tempfile.TemporaryDirectory() as state,
    patch.dict(os.environ, STATE_DIRECTORY=state),
):
    from demo import agents, server


async def test_agent_handoffs():
    events = []
    with patch.object(agents, "check_capacity"), patch.object(
        server,
        "infer",
        side_effect=[("A", 1, "test"), ("A", 1, "test"), ("C", 1, "test")],
    ) as infer:
        report = await server.investigate(
            server.rows["TR-8039"], "ESCALATE", events.append
        )
    assert [e["active"] for e in events if "active" in e] == [
        "Ledger",
        "Bank",
        "Case lead",
    ]
    assert report["steps"] == [e["step"] for e in events if "step" in e]
    assert "-9.00" in infer.call_args_list[1].args[0]
    assert "SETTLED" in infer.call_args_list[2].args[0]
    assert report["advice"] == "Request a ledger audit."


async def test_shed_load_before_model_call():
    with (
        patch.object(agents.Path, "exists", return_value=True),
        patch.object(agents, "cpu_sample", side_effect=[(0, 0), (100, 12)]),
        patch.object(agents.Path, "read_text", return_value="MemAvailable: 2500000 kB"),
        patch.object(server, "infer") as model,
    ):
        with pytest.raises(server.HTTPException) as error:
            await server.investigate(server.rows["TR-8039"], "ESCALATE")
        assert error.value.status_code == 503
        model.assert_not_called()
