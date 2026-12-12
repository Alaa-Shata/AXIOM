"""Pushes platform events to browsers. Services publish from any thread."""

import asyncio

from .security.rbac import Principal

# Topics not listed are visible to every logged-in user.
NEEDS = {"serial": "admin"}
QUEUE = 200


class Hub:
    def __init__(self) -> None:
        self._loop: asyncio.AbstractEventLoop | None = None
        self._clients: dict[asyncio.Queue, Principal] = {}

    def start(self) -> None:
        self._loop = asyncio.get_running_loop()

    def publish(self, topic: str, payload: dict) -> None:
        if self._loop and not self._loop.is_closed():
            self._loop.call_soon_threadsafe(self._deliver, topic, payload)

    def _deliver(self, topic: str, payload: dict) -> None:
        for queue, who in self._clients.items():
            if topic in NEEDS and not who.can(NEEDS[topic]):
                continue
            if queue.full():
                queue.get_nowait()  # a slow browser loses the oldest message, not the newest
            queue.put_nowait({"topic": topic, "data": for_role(payload, who) if topic == "event" else payload})

    def join(self, who: Principal) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(QUEUE)
        self._clients[queue] = who
        return queue

    def leave(self, queue: asyncio.Queue) -> None:
        self._clients.pop(queue, None)


def for_role(event: dict, who: Principal) -> dict:
    """Read-only guests see what happened, not who did it."""
    return event if who.can("audit") else event | {"actor": "", "command": "", "detail": {}}
