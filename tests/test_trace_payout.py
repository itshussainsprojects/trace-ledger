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


def test_fixture_coverage():
    from demo.agents import DOCUMENTS, ROWS

    assert len(ROWS) == 60
    assert ROWS.keys() == DOCUMENTS.keys()
    for key, row in ROWS.items():
        assert type(row["amount"]) is int and row["amount"] > 0
        assert type(row["paid"]) is int
        assert DOCUMENTS[key]["transfer"] == row["id"]
