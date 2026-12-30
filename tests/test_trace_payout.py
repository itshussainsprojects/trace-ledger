import pytest

from tools.fin.trace_payout import trace_payout


@pytest.mark.parametrize(
    "key,expected",
    [
        ("TR-8042", "RECONCILE"),
        ("TR-8039", "ESCALATE"),
        ("TR-8011", "ESCALATE"),
        ("TR-7999", "ESCALATE"),
    ],
)
def test_trace(key, expected):
    assert trace_payout({"transfer_id": key})["recommendation"] == expected


def test_unknown():
    assert "error" in trace_payout({"transfer_id": "missing"})
