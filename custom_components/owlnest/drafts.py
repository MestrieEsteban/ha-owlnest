"""The home an assistant proposes, held until someone answers on a card.

Nothing an assistant sends touches a saved scene. A card turns the proposal
into walls, says what it understood, and shows it; the person keeps it or not.
"""
from __future__ import annotations

import asyncio
from collections.abc import Callable
import logging
from typing import Any
from uuid import uuid4

_LOGGER = logging.getLogger(__name__)

Send = Callable[[dict[str, Any]], None]


class OwlnestDrafts:
    """One proposal at a time: a new one takes the place of the last."""

    def __init__(self) -> None:
        self.current: dict[str, Any] | None = None
        # What became of the last answered proposal, for the assistant that asks.
        self.last_kept: bool | None = None
        self._cards: list[Send] = []
        self._answer: asyncio.Future[dict[str, Any]] | None = None

    @property
    def watched(self) -> bool:
        """Is a card open somewhere, on an administrator's screen?"""
        return bool(self._cards)

    def connect(self, send: Send) -> Callable[[], None]:
        """A card listens; it is told at once about a proposal already waiting."""
        self._cards.append(send)
        if self.current is not None:
            self._send(send, {"draft": self.current})

        def leave() -> None:
            if send in self._cards:
                self._cards.remove(send)

        return leave

    async def propose(self, draft: dict[str, Any], wait: float = 15.0) -> dict[str, Any] | None:
        """Offer a proposal; returns what the first card made of it, or None if no card answered."""
        if self._answer is not None and not self._answer.done():
            self._answer.cancel()
        self.current = {**draft, "id": uuid4().hex[:10]}
        self.last_kept = None
        if not self._cards:
            return None
        answer = self._answer = asyncio.get_running_loop().create_future()
        self._tell({"draft": self.current})
        done, _pending = await asyncio.wait({answer}, timeout=wait)
        return answer.result() if done and not answer.cancelled() else None

    def report(self, draft_id: str, report: dict[str, Any]) -> None:
        """A card says what it made of the proposal. The first one to speak is heard."""
        if self.current is None or self.current["id"] != draft_id:
            return
        if self._answer is not None and not self._answer.done():
            self._answer.set_result(report)
        # Nothing could be drawn from it: there is nothing to show.
        if report.get("error"):
            self.current = None

    def finish(self, draft_id: str, kept: bool) -> None:
        """The person kept the proposal, or not: every other card forgets it."""
        if self.current is None or self.current["id"] != draft_id:
            return
        self.current = None
        self.last_kept = kept
        self._tell({"draft": None})

    def _tell(self, message: dict[str, Any]) -> None:
        for send in list(self._cards):
            self._send(send, message)

    @staticmethod
    def _send(send: Send, message: dict[str, Any]) -> None:
        try:
            send(message)
        except Exception:  # a closing connection must not silence the others
            _LOGGER.debug("A card could not be told about a proposal", exc_info=True)
