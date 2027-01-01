"""Exercise the local desk against a running rules-mode API."""
import secrets
import time

import httpx


def review(client, case, expected, drill=False):
    def command(stage, version, status=200):
        response = client.post(
            "/cases",
            json=dict(case=case, stage=stage, version=version, drill=drill),
        )
        assert response.status_code == status, response.text
        if status == 200:
            return response.json()[case]

    first = command(1, 0)
    command(3, first["version"])
    deadline = time.monotonic() + 70
    while time.monotonic() < deadline:
        record = client.get("/cases").raise_for_status().json()[case]
        assert record["run"] == first["run"]
        assert not record["error"], record["error"]
        if record["stage"] == 3:
            break
        time.sleep(2)
    else:
        raise TimeoutError(f"{case} never reached review")

    assert record["recommendation"] == expected
    assert record["agent"]["model"] == "Local rules"
    assert record["attempts"]["Statement"] == (2 if drill else 1)
    history = client.get(f"/history/{case}").raise_for_status().json()
    assert history["run"] == first["run"] and history["events"]
    version = record["version"]
    command(5, version - 1, 409)
    if expected == "ESCALATE":
        command(4, version, 409)
        assert command(5, version)["stage"] == 5
    else:
        assert command(4, version)["stage"] == 4
    print(case, expected, "OK")


def main():
    with httpx.Client(base_url="http://127.0.0.1:19302", timeout=15) as client:
        assert client.get("/health").raise_for_status().json()["ready"]
        for path in ("/", "/index.html"):
            assert (
                'data-trace-local="rules"' in client.get(path).raise_for_status().text
            )
        assert "traceLocal" in client.get("/app.js").raise_for_status().text
        assert client.get("/cases").status_code == 401
        client.headers["Authorization"] = "Bearer " + secrets.token_hex(32)
        review(client, "TR-8039", "ESCALATE", drill=True)
        review(client, "TR-8042", "RECONCILE")
        client.headers["Authorization"] = "Bearer " + secrets.token_hex(32)
        assert client.get("/cases").raise_for_status().json() == {}


if __name__ == "__main__":
    main()
