"""Shutters that never say where they are.

Many motors only listen (Somfy RTS, most radio remotes): Home Assistant sends
the order, and the state stays "unknown" for ever. Owlnest keeps the last order
that went through Home Assistant, whoever gave it, so that a card can draw the
shutter where it should be. Nothing here ever moves a shutter.
"""
from __future__ import annotations

from collections.abc import Callable
import logging
import time
from typing import Any

from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er
from homeassistant.helpers.storage import Store

STORAGE_KEY = "owlnest.orders"
STORAGE_VERSION = 1
EVENT_CALL_SERVICE = "call_service"

# About how long a shutter takes from one end to the other, in seconds.
TRAVEL = 20.0

_LOGGER = logging.getLogger(__name__)

Send = Callable[[dict[str, Any]], None]


def _listed(value: Any) -> list[str]:
    if value is None:
        return []
    return [value] if isinstance(value, str) else [str(v) for v in value]


def shut_after(service: str, data: dict[str, Any], before: dict[str, float] | None, now: float) -> tuple[float, float] | None:
    """Where the shutter starts from and where this order takes it: 0 open, 1 closed. None if it says nothing."""
    start = before["shut"] if before else 0.0
    if service == "open_cover":
        return start, 0.0
    if service == "close_cover":
        return start, 1.0
    if service == "toggle":
        return start, 0.0 if start > 0.5 else 1.0
    if service == "set_cover_position":
        try:
            return start, 1.0 - min(100.0, max(0.0, float(data.get("position")))) / 100.0
        except (TypeError, ValueError):
            return None
    if service == "stop_cover" and before and now - before["at"] < TRAVEL:
        # Stopped on its way: about as far as it had the time to go.
        done = (now - before["at"]) / TRAVEL
        way = before["shut"] - before["from"]
        at = before["from"] + max(-done, min(done, way))
        return at, round(at, 2)
    return None


class OwlnestOrders:
    """The last order given to each silent shutter."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        self._store: Store = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self._orders: dict[str, dict[str, float]] = {}
        self._cards: list[Send] = []

    async def async_load(self) -> None:
        self._orders = await self._store.async_load() or {}

    @property
    def current(self) -> dict[str, float]:
        return {entity: order["shut"] for entity, order in self._orders.items()}

    def listen(self) -> Callable[[], None]:
        """Follow every order given through Home Assistant; returns how to stop."""
        return self._hass.bus.async_listen(EVENT_CALL_SERVICE, self._heard)

    def connect(self, send: Send) -> Callable[[], None]:
        """A card listens; it is told at once what is already known."""
        self._cards.append(send)
        send({"orders": self.current})

        def leave() -> None:
            if send in self._cards:
                self._cards.remove(send)

        return leave

    @callback
    def _heard(self, event: Event) -> None:
        if event.data.get("domain") != "cover":
            return
        service, data = str(event.data.get("service")), event.data.get("service_data") or {}
        now, changed = time.time(), False
        for entity in self._aimed_at(data):
            step = shut_after(service, data, self._orders.get(entity), now)
            if step is None:
                continue
            self._orders[entity] = {"from": step[0], "shut": step[1], "at": now}
            changed = True
        if not changed:
            return
        self._store.async_delay_save(lambda: self._orders, 5)
        for send in list(self._cards):
            try:
                send({"orders": self.current})
            except Exception:  # a closing connection must not silence the others
                _LOGGER.debug("A card could not be told about a shutter", exc_info=True)

    def _aimed_at(self, data: dict[str, Any]) -> list[str]:
        """The silent shutters this order is for: named, or in an area, a floor, a device, a label."""
        silent = [s.entity_id for s in self._hass.states.async_all("cover") if s.state == "unknown"]
        named = _listed(data.get("entity_id"))
        if not silent or "all" in named:
            return silent
        areas, devices, floors, labels = (set(_listed(data.get(k))) for k in ("area_id", "device_id", "floor_id", "label_id"))
        if not (areas or devices or floors or labels):
            return [e for e in silent if e in named]
        entities, device_reg, area_reg = er.async_get(self._hass), dr.async_get(self._hass), ar.async_get(self._hass)
        out = []
        for entity in silent:
            entry = entities.async_get(entity)
            device = device_reg.async_get(entry.device_id) if entry and entry.device_id else None
            area_id = (entry.area_id if entry else None) or (device.area_id if device else None)
            area = area_reg.async_get_area(area_id) if area_id else None
            marks = set().union(*(getattr(x, "labels", None) or () for x in (entry, device, area) if x))
            if (
                entity in named
                or area_id in areas
                or (device is not None and entry.device_id in devices)
                or (area is not None and getattr(area, "floor_id", None) in floors)
                or marks & labels
            ):
                out.append(entity)
        return out
