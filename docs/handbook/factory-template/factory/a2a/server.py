# /// script
# requires-python = ">=3.10"
# dependencies = ["a2a-sdk[http-server]==1.4.1", "uvicorn"]
# ///
"""A checker that other agents can ask over A2A: "does this commit pass the tests?"

Start it in the repository:   CHECKER_TOKEN=... uv run factory/a2a/server.py
It listens on this computer only. It answers one question, and it never changes your files.
There is no AI in it. The caller can't tell, and that is the point of A2A.
"""
import hmac
import os
import re
import subprocess
import tempfile

import uvicorn
from a2a.server.agent_execution import AgentExecutor
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import (AgentCapabilities, AgentCard, AgentInterface, AgentSkill, HTTPAuthSecurityScheme, Part,
                       SecurityRequirement, SecurityScheme, StringList, Task, TaskState, TaskStatus)
from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

PORT = int(os.environ.get("CHECKER_PORT", "41241"))
URL = f"http://127.0.0.1:{PORT}"
TOKEN = os.environ.get("CHECKER_TOKEN", "")
if len(TOKEN) < 16:
    raise SystemExit("Set CHECKER_TOKEN to a long random value first: export CHECKER_TOKEN=$(openssl rand -hex 32)")


def check(commit: str) -> tuple[bool, str]:
    """Run the tests on that commit, in a folder of its own."""
    found = subprocess.run(["git", "rev-parse", "--verify", "--quiet", f"{commit}^{{commit}}"], capture_output=True, text=True)
    if found.returncode:
        return False, f"{commit} is not a commit here."
    with tempfile.TemporaryDirectory() as folder:
        subprocess.run(["git", "worktree", "add", "-q", "--detach", folder, found.stdout.strip()], check=True)
        try:
            # The tests run code from the commit, so they don't get the token.
            env = {k: v for k, v in os.environ.items() if k != "CHECKER_TOKEN"}
            r = subprocess.run(["npm", "test"], cwd=folder, capture_output=True, text=True, timeout=300, env=env)
        except subprocess.TimeoutExpired:
            return False, f"FAIL {commit}: the tests took longer than 5 minutes"
        finally:
            subprocess.run(["git", "worktree", "remove", "--force", folder], check=True)
    counts = re.findall(r"^\W*(pass|fail) (\d+)$", r.stdout, re.M)
    return r.returncode == 0, f"{'FAIL' if r.returncode else 'PASS'} {commit}: " + ", ".join(f"{n} {k}" for k, n in counts)


class Checker(AgentExecutor):
    async def execute(self, context, event_queue):
        await event_queue.enqueue_event(Task(id=context.task_id, context_id=context.context_id,
                                             status=TaskStatus(state=TaskState.TASK_STATE_SUBMITTED), history=[context.message]))
        task = TaskUpdater(event_queue, context.task_id, context.context_id)
        words = re.findall(r"\b[0-9a-f]{7,40}\b", context.get_user_input())
        if len(words) != 1:
            await task.reject(task.new_agent_message([Part(text="Send me one commit id, for example: check 1a2b3c4")]))
            return
        await task.start_work()
        ok, text = await run_in_threadpool(check, words[0])
        await task.add_artifact([Part(text=text)], name="result")
        await (task.complete() if ok else task.failed())

    async def cancel(self, context, event_queue):
        await TaskUpdater(event_queue, context.task_id, context.context_id).cancel()


card = AgentCard(
    name="Checker",
    description="Runs this project's tests on one commit and says whether they pass.",
    version="1.0.0",
    capabilities=AgentCapabilities(streaming=True),
    default_input_modes=["text/plain"],
    default_output_modes=["text/plain"],
    skills=[AgentSkill(id="check-commit", name="Check a commit", description="Send a commit id. You get PASS or FAIL with the counts.",
                       tags=["tests"], examples=["check 1a2b3c4"])],
    supported_interfaces=[AgentInterface(protocol_binding="JSONRPC", protocol_version="1.0", url=f"{URL}/a2a")],
    security_schemes={"token": SecurityScheme(http_auth_security_scheme=HTTPAuthSecurityScheme(scheme="bearer"))},
    security_requirements=[SecurityRequirement(schemes={"token": StringList()})],
)


class Door:
    """Anyone may read the card. Everything else needs the token."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"] != "/.well-known/agent-card.json":
            given = dict(scope["headers"]).get(b"authorization", b"")
            if not hmac.compare_digest(given, f"Bearer {TOKEN}".encode()):
                await JSONResponse({"error": "token missing or wrong"}, 401, {"WWW-Authenticate": "Bearer"})(scope, receive, send)
                return
        await self.app(scope, receive, send)


handler = DefaultRequestHandler(agent_executor=Checker(), task_store=InMemoryTaskStore(), agent_card=card)
app = Door(Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, "/a2a")))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
