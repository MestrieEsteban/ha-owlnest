"""Owlnest WebSocket API — load, save and list scenes; follow the homes proposed by an assistant."""
from __future__ import annotations

import logging

import voluptuous as vol

_LOGGER = logging.getLogger(__name__)

from homeassistant.components.websocket_api import (
    ActiveConnection,
    async_register_command,
    async_response,
    require_admin,
    websocket_command,
)
from homeassistant.core import HomeAssistant, callback

from .drafts import OwlnestDrafts
from .orders import OwlnestOrders
from .storage import OwlnestStorage


def async_setup_websocket(hass: HomeAssistant, storage: OwlnestStorage, drafts: OwlnestDrafts, orders: OwlnestOrders) -> None:
    """Register all Owlnest WebSocket commands."""

    def _get_storage() -> OwlnestStorage | None:
        bucket = hass.data.get("owlnest", {})
        return next(iter(bucket.values()), None)

    @websocket_command({vol.Required("type"): "owlnest/list_scenes"})
    @async_response
    async def handle_list_scenes(hass: HomeAssistant, connection: ActiveConnection, msg: dict) -> None:
        try:
            s = _get_storage()
            if s is None:
                connection.send_error(msg["id"], "not_ready", "Storage not initialized"); return
            connection.send_result(msg["id"], {"scenes": s.list_scenes()})
        except Exception as exc:
            _LOGGER.exception("list_scenes failed")
            connection.send_error(msg["id"], "list_failed", str(exc))

    @websocket_command({vol.Required("type"): "owlnest/load_scene", vol.Required("scene_id"): str})
    @async_response
    async def handle_load_scene(hass: HomeAssistant, connection: ActiveConnection, msg: dict) -> None:
        try:
            s = _get_storage()
            if s is None:
                connection.send_error(msg["id"], "not_ready", "Storage not initialized"); return
            scene = s.get_scene(msg["scene_id"])
            if scene is None:
                connection.send_error(msg["id"], "not_found", f"Scene '{msg['scene_id']}' not found"); return
            connection.send_result(msg["id"], scene)
        except Exception as exc:
            _LOGGER.exception("load_scene failed")
            connection.send_error(msg["id"], "load_failed", str(exc))

    @websocket_command({vol.Required("type"): "owlnest/save_scene", vol.Required("scene_id"): str, vol.Required("data"): dict})
    @async_response
    async def handle_save_scene(hass: HomeAssistant, connection: ActiveConnection, msg: dict) -> None:
        try:
            s = _get_storage()
            if s is None:
                connection.send_error(msg["id"], "not_ready", "Storage not initialized"); return
            await s.async_save_scene(msg["scene_id"], msg["data"])
            connection.send_result(msg["id"], {"success": True})
        except Exception as exc:
            _LOGGER.exception("save_scene failed for '%s'", msg.get("scene_id"))
            connection.send_error(msg["id"], "save_failed", str(exc))

    @websocket_command({vol.Required("type"): "owlnest/delete_scene", vol.Required("scene_id"): str})
    @async_response
    async def handle_delete_scene(hass: HomeAssistant, connection: ActiveConnection, msg: dict) -> None:
        try:
            s = _get_storage()
            if s is None:
                connection.send_error(msg["id"], "not_ready", "Storage not initialized"); return
            deleted = await s.async_delete_scene(msg["scene_id"])
            connection.send_result(msg["id"], {"success": deleted})
        except Exception as exc:
            _LOGGER.exception("delete_scene failed")
            connection.send_error(msg["id"], "delete_failed", str(exc))

    # An assistant proposes a home (see llm_api.py); the cards of administrators
    # hear about it, say what they made of it, and tell when it is kept or not.
    @require_admin
    @websocket_command({vol.Required("type"): "owlnest/subscribe"})
    @callback
    def handle_subscribe(hass: HomeAssistant, connection: ActiveConnection, msg: dict) -> None:
        connection.send_result(msg["id"])
        connection.subscriptions[msg["id"]] = drafts.connect(lambda event: connection.send_event(msg["id"], event))

    @websocket_command({vol.Required("type"): "owlnest/orders"})
    @callback
    def handle_orders(hass: HomeAssistant, connection: ActiveConnection, msg: dict) -> None:
        connection.send_result(msg["id"])
        connection.subscriptions[msg["id"]] = orders.connect(lambda event: connection.send_event(msg["id"], event))

    @require_admin
    @websocket_command({vol.Required("type"): "owlnest/draft_report", vol.Required("draft_id"): str, vol.Required("report"): dict})
    @callback
    def handle_draft_report(hass: HomeAssistant, connection: ActiveConnection, msg: dict) -> None:
        drafts.report(msg["draft_id"], msg["report"])
        connection.send_result(msg["id"])

    @require_admin
    @websocket_command({vol.Required("type"): "owlnest/draft_done", vol.Required("draft_id"): str, vol.Required("kept"): bool})
    @callback
    def handle_draft_done(hass: HomeAssistant, connection: ActiveConnection, msg: dict) -> None:
        drafts.finish(msg["draft_id"], msg["kept"])
        connection.send_result(msg["id"])

    for handler in (
        handle_list_scenes, handle_load_scene, handle_save_scene, handle_delete_scene,
        handle_subscribe, handle_orders, handle_draft_report, handle_draft_done,
    ):
        try:
            async_register_command(hass, handler)
        except ValueError:
            _LOGGER.debug("WebSocket command '%s' already registered — skipping", handler.__name__)
