"""Owlnest — Home Assistant companion integration for 3D floorplan scenes."""
from __future__ import annotations

import logging

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .drafts import OwlnestDrafts
from .frontend import async_register_card
from .models import async_setup_models
from .orders import OwlnestOrders
from .storage import OwlnestStorage
from .websocket import async_setup_websocket

DOMAIN = "owlnest"
DRAFTS = "owlnest_drafts"
ORDERS = "owlnest_orders"
_LOGGER = logging.getLogger(__name__)

try:
    from .llm_api import async_register_assistant_tools
except ImportError:  # Home Assistant before 2024.6 has no tools for assistants
    async_register_assistant_tools = None
except Exception:  # an extra must never keep the card from loading
    _LOGGER.warning("The Owlnest tools for assistants do not work with this Home Assistant", exc_info=True)
    async_register_assistant_tools = None


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    storage = OwlnestStorage(hass)
    await storage.async_load()

    hass.data.setdefault(DOMAIN, {})
    hass.data[DOMAIN][entry.entry_id] = storage

    # Kept from one reload to the next: open cards are still listening to it.
    drafts = hass.data.setdefault(DRAFTS, OwlnestDrafts())
    # The last order given to the shutters that never say where they are.
    orders = hass.data.get(ORDERS)
    if orders is None:
        orders = hass.data[ORDERS] = OwlnestOrders(hass)
        await orders.async_load()
    entry.async_on_unload(orders.listen())
    async_setup_websocket(hass, storage, drafts, orders)

    # Claude, ChatGPT and the others can propose a home, once the owner connects them.
    if async_register_assistant_tools is not None:
        undo = async_register_assistant_tools(hass, storage, drafts)
        if undo is not None:
            entry.async_on_unload(undo)

    # The card travels with the integration: see frontend.py for why.
    await async_register_card(hass)
    # Models dropped on the card are converted in the browser and sent here.
    await async_setup_models(hass)

    _LOGGER.info("Owlnest integration loaded — %d scene(s) in storage", len(storage.list_scenes()))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    hass.data[DOMAIN].pop(entry.entry_id, None)
    return True
