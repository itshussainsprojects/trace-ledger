import hashlib
import sqlite3
from collections import deque
from contextlib import closing
from unittest.mock import AsyncMock

import httpx
import pytest
from temporalio.api.enums.v1 import EventType
from temporalio.api.history.v1 import HistoryEvent


@pytest.fixture
def desk(monkeypatch, tmp_path):
    monkeypatch.setenv("STATE_DIRECTORY", str(tmp_path))
    from demo import server

    monkeypatch.setattr(server, "DB", str(tmp_path / "history.sqlite3"))
    monkeypatch.setattr(server, "traffic", deque(maxlen=600))
    with closing(sqlite3.connect(server.DB)) as db:
        db.execute(
            "CREATE TABLE sessions (key TEXT PRIMARY KEY, updated INTEGER, body TEXT)"
        )
    token = "Bearer " + "a" * 64
    server.save(
        hashlib.sha256(token.encode()).hexdigest(),
        {"TR-8039": {"workflow": "synthetic-workflow", "run": "synthetic-run"}},
    )
    return server, token


def event(number, kind):
    entry = HistoryEvent(event_id=number, event_type=kind)
    entry.event_time.FromJsonString("2026-12-01T00:00:00Z")
    return entry


@pytest.mark.parametrize("visible", [299, 300, 301, 302])
async def test_history_visible_limit(desk, monkeypatch, visible):
    server, token = desk
    fetched = []

    class FakeClient:
        def get_workflow_handle(self, workflow, *, run_id):
            assert (workflow, run_id) == ("synthetic-workflow", "synthetic-run")
            return self

        async def fetch_history_events(self, *, rpc_timeout):
            assert rpc_timeout == server.rpc_limit
            for number in range(visible):
                hidden = 2 * number + 1
                fetched.append(hidden)
                yield event(hidden, EventType.EVENT_TYPE_WORKFLOW_TASK_STARTED)
                fetched.append(hidden + 1)
                yield event(hidden + 1, EventType.EVENT_TYPE_WORKFLOW_EXECUTION_STARTED)
            fetched.append(2 * visible + 1)
            yield event(2 * visible + 1, EventType.EVENT_TYPE_WORKFLOW_TASK_COMPLETED)

    monkeypatch.setattr(server, "temporal", AsyncMock(return_value=FakeClient()))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=server.app), base_url="http://test"
    ) as client:
        response = await client.get(
            "/history/TR-8039", headers={"Authorization": token}
        )
    assert response.status_code == 200
    data = response.json()
    assert data["workflow"] == "synthetic-workflow"
    assert data["run"] == "synthetic-run"
    assert [entry["id"] for entry in data["events"]] == list(
        range(2, min(visible, 300) * 2 + 1, 2)
    )
    assert {entry["type"] for entry in data["events"]} == {"WORKFLOW_EXECUTION_STARTED"}
    assert data["truncated"] is (visible > 300)
    assert fetched[-1] == (602 if visible > 300 else 2 * visible + 1)


async def test_history_session_isolation(desk, monkeypatch):
    server, token = desk
    temporal = AsyncMock(side_effect=AssertionError("unexpected history lookup"))
    monkeypatch.setattr(server, "temporal", temporal)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=server.app), base_url="http://test"
    ) as client:
        assert (await client.get("/history/TR-8039")).status_code == 401
        assert (
            await client.get(
                "/history/TR-8039", headers={"Authorization": "Bearer " + "b" * 64}
            )
        ).status_code == 404
        assert (
            await client.get("/history/missing", headers={"Authorization": token})
        ).status_code == 404
    temporal.assert_not_called()
