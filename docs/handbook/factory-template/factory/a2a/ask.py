# /// script
# requires-python = ">=3.10"
# dependencies = ["a2a-sdk[http-server]==1.4.1"]
# ///
"""Ask an agent something over A2A:   uv run factory/a2a/ask.py http://127.0.0.1:41241 "check 1a2b3c4" """
import asyncio
import os
import sys
import uuid

import httpx
from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.client.errors import A2AClientError
from a2a.helpers import get_artifact_text, get_message_text
from a2a.types import Message, Part, Role, SendMessageRequest, TaskState


async def main(url: str, text: str) -> int:
    headers = {"Authorization": f"Bearer {os.environ['CHECKER_TOKEN']}"} if os.environ.get("CHECKER_TOKEN") else {}
    async with httpx.AsyncClient(timeout=320) as plain, httpx.AsyncClient(timeout=320, headers=headers) as signed:
        card = await A2ACardResolver(plain, url).get_agent_card()  # the card is public, so it is read without the token
        print(f"Found: {card.name}. {card.description}")
        for skill in card.skills:
            print(f"  can: {skill.name}. {skill.description}")
        # The card says where to send the work. Don't let it send your token to another host.
        if any(httpx.URL(i.url).host != httpx.URL(url).host for i in card.supported_interfaces):
            print("The card points at another host. Stopped.")
            return 1
        client = await create_client(card, client_config=ClientConfig(httpx_client=signed))
        message = Message(role=Role.ROLE_USER, message_id=str(uuid.uuid4()), parts=[Part(text=text)])
        state = None
        async for event in client.send_message(SendMessageRequest(message=message)):
            if event.HasField("artifact_update"):
                print("Answer:", get_artifact_text(event.artifact_update.artifact))
            elif event.HasField("status_update"):
                state = event.status_update.status.state
                print("State:", TaskState.Name(state))
                if event.status_update.status.HasField("message"):
                    print("Says:", get_message_text(event.status_update.status.message))
        return 0 if state == TaskState.TASK_STATE_COMPLETED else 1


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit('Use: ask.py <address> "<question>"')
    try:
        raise SystemExit(asyncio.run(main(*sys.argv[1:])))
    except A2AClientError as e:
        raise SystemExit("Refused: the token is missing or wrong." if "401" in str(e) else f"No answer: {e}")
