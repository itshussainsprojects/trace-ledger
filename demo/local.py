"""Loopback-only desk with an embedded Temporal dev server and worker."""
import asyncio
import os
import shutil
import subprocess
from pathlib import Path

import uvicorn
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from temporalio.testing import WorkflowEnvironment


def check_java():
    try:
        version = subprocess.check_output(["javac", "-version"], text=True)
        if int(version.split()[1].split(".")[0]) < 17:
            raise ValueError()
    except (OSError, ValueError, IndexError, subprocess.CalledProcessError):
        raise SystemExit("Install JDK 17+ and put java and javac on PATH.") from None


async def main():
    check_java()
    root = Path(__file__).resolve().parents[1]
    state = root / ".trace-local"
    state.mkdir(mode=0o700, exist_ok=True)
    os.environ["STATE_DIRECTORY"] = str(state)
    os.environ["TRACE_LOCAL"] = "1"
    os.environ["TRACE_RULES"] = "0" if os.environ.get("MODEL_URL") else "1"

    from demo import agents, server, worker

    app = server.app
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    mode = "rules" if agents.RULES else "model"
    page = (
        (root / "docs/index.html")
        .read_text()
        .replace("<html ", f'<html data-trace-local="{mode}" ', 1)
    )

    @app.get("/", response_class=HTMLResponse)
    @app.get("/index.html", response_class=HTMLResponse)
    async def index():
        return page

    app.mount("/", StaticFiles(directory=root / "docs"))
    print(f"Starting local Temporal and the desk in {mode} mode…", flush=True)
    async with await WorkflowEnvironment.start_local(
        dev_server_existing_path=shutil.which("temporal"),
        dev_server_extra_args=["--db-filename", str(state / "temporal.sqlite3")],
        download_dest_dir=str(state),
    ) as env:
        server.client = env.client
        async with worker.make_worker(env.client):
            config = uvicorn.Config(app, host="127.0.0.1", port=19302)
            await uvicorn.Server(config).serve()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("Local desk stopped.")
