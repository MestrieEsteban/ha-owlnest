"""Lets an assistant (Claude, ChatGPT, or an agent of Home Assistant) draw the home.

Home Assistant hands these tools to the assistants its owner connects, for
instance through its Model Context Protocol server: no key and no extra
service, the subscription the person already has is enough.

An assistant never writes to a home. It proposes one (see drafts.py), a card
shows it in 3D, and the person keeps it or not. Only administrators can use
the tools, as only they can edit a dashboard.
"""
from __future__ import annotations

from collections.abc import Callable
import json
import logging
from typing import Any

import voluptuous as vol

from homeassistant.core import HomeAssistant
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
    floor_registry as fr,
    llm,
)

from .drafts import OwlnestDrafts
from .plan import describe, has_walls, room_sizes
from .storage import OwlnestStorage

_LOGGER = logging.getLogger(__name__)

API_ID = "owlnest"

ROOM_TYPES = (
    "living, kitchen, dining, bedroom, bathroom, toilet, entrance, corridor, office, laundry, storage, garage, terrace"
)

PROMPT = (
    "Owlnest shows this home in 3D on the Home Assistant dashboard. "
    "To draw the home from a photo or a description, or to change it, call get_home_plan first, then draw_home_plan. "
    "To put lights in the right rooms of the 3D plan, use place_lights_on_plan. "
    "What you send is a proposal: it appears in 3D on the person's Owlnest card, and they choose to keep it."
)

# The same rules as src/ai/ask.ts, for an assistant that answers with a tool call.
FORMAT = f"""A home is one JSON object, shaped like this:
{{"units": "m", "floors": [{{"name": "Ground floor", "level": 0,
 "rooms": [
  {{"name": "Living room", "type": "living", "box": [0, 0, 5.4, 4.2]}},
  {{"name": "Kitchen", "type": "kitchen", "box": [5.4, 0, 8.6, 3.1]}},
  {{"name": "Hall", "type": "entrance", "points": [[5.4, 3.1], [8.6, 3.1], [8.6, 4.2], [5.4, 4.2]]}}],
 "openings": [
  {{"type": "door", "at": [8.6, 3.6], "between": ["Hall", "outside"], "entry": true}},
  {{"type": "open", "between": ["Living room", "Kitchen"]}},
  {{"type": "window", "at": [2.7, 0], "between": ["Living room", "outside"], "width_m": 1.4}}],
 "stairs": [{{"at": [7.8, 3.7], "shape": "straight"}}]}}]}}
Rules
- Metres. x goes to the right and y goes down, as on a sheet of paper.
- From a photo of a floor plan: look closely and copy the positions of the walls. When the sizes written on it are not enough to give metres, use "units": "image" and measure positions on the picture, with the same unit along both axes. Then add "size_m": [width, depth] or "area_m2" to every room where the plan tells them: Owlnest works out the scale. Never guess those two.
- "rooms": one entry for every closed space, halls, corridors, toilets, cupboards, garage, balconies and terraces included. "box" is [left, top, right, bottom]; use "points" going around any other shape. Rooms never overlap and leave no gap: neighbours share the same line, the middle of their wall.
- "type" is one of: {ROOM_TYPES}.
- "openings": every door, window and opening. "type" is door, window, slider (sliding glass door), passage (doorway with no door) or open (no wall at all, such as an open kitchen). "between" names the two rooms, or "outside". Add "entry": true to the front door. Every room needs a way in.
- "stairs": the middle of each staircase, on the level it starts from. "shape" is straight, l, u or spiral.
- Several levels: one entry in "floors" for each, "level" 0 at street level, 1 above, -1 for a basement, all in the same position on the sheet.
- Names in the person's language, as written on the plan. Use the names of the Home Assistant rooms where they are the same rooms: their lights are then placed by themselves. Two rooms never have the same name: number them.
- Owlnest furnishes the rooms and places the lights of Home Assistant. Add "lights": [{{"entity": "light.sofa", "room": "Living room"}}] to a floor only for a light whose room Home Assistant does not know.
"""

_NUMBERS = [vol.Coerce(float)]
_open = lambda keys: vol.Schema(keys, extra=vol.ALLOW_EXTRA)  # noqa: E731

HOME = _open({
    vol.Optional("units", description='"m" for metres, or "image" for positions measured on a photo'): str,
    vol.Required("floors", description="One entry per level"): [_open({
        vol.Optional("name"): str,
        vol.Optional("level", description="0 at street level, 1 above, -1 for a basement"): int,
        vol.Required("rooms"): [_open({
            vol.Required("name"): str,
            vol.Optional("type", description=f"One of: {ROOM_TYPES}"): str,
            vol.Optional("box", description="[left, top, right, bottom]"): _NUMBERS,
            vol.Optional("points", description="[[x, y], ...] around a room that is not a rectangle"): [_NUMBERS],
            vol.Optional("size_m", description="[width, depth], only when written on the plan"): _NUMBERS,
            vol.Optional("area_m2", description="Only when written on the plan"): vol.Coerce(float),
        })],
        vol.Optional("openings"): [_open({
            vol.Required("type", description="door, window, slider, passage or open"): str,
            vol.Optional("at", description="[x, y], the middle of the opening"): _NUMBERS,
            vol.Optional("between", description='The names of the two rooms, or "outside"'): [str],
            vol.Optional("width_m"): vol.Coerce(float),
            vol.Optional("entry", description="true for the front door"): bool,
        })],
        vol.Optional("stairs"): [_open({
            vol.Required("at"): _NUMBERS,
            vol.Optional("shape", description="straight, l, u or spiral"): str,
        })],
    })],
})

_YOU = vol.Optional("your_name", description="Your own name, shown to the person: Claude, ChatGPT…")
_WHICH = vol.Optional("home_id", description="Only when get_home_plan listed several homes")


def _result(data: dict[str, Any], error: bool = False) -> Any:
    """Recent versions of Home Assistant want a ToolResult, older ones a dict."""
    kind = getattr(llm, "ToolResult", None)
    return data if kind is None else kind(data=data, error=error)


class ToolError(Exception):
    """Something the assistant can put right, said in plain words."""


class OwlnestTool(llm.Tool):
    """What the three tools have in common."""

    integration = API_ID
    read_only = False

    def __init__(self, storage: OwlnestStorage, drafts: OwlnestDrafts) -> None:
        self._storage = storage
        self._drafts = drafts
        hints = getattr(llm, "ToolAnnotations", None)
        if hints is not None:
            # Nothing is lost by a proposal: the saved home only changes if the person keeps it.
            self.annotations = hints(
                read_only=self.read_only, destructive=False, idempotent=self.read_only, open_world=False
            )

    async def async_call(self, hass: HomeAssistant, tool_input: llm.ToolInput, llm_context: llm.LLMContext) -> Any:
        """Check who is asking, then do it."""
        user_id = llm_context.context.user_id if llm_context.context else None
        user = await hass.auth.async_get_user(user_id) if user_id else None
        if user is None or not user.is_admin:
            return _result({"error": "Only an administrator of Home Assistant can see or draw the home in Owlnest."}, True)
        try:
            return _result(await self.run(hass, dict(tool_input.tool_args or {})))
        except ToolError as err:
            return _result({"error": str(err)}, True)
        except Exception:  # an odd plan must not break the conversation
            _LOGGER.exception("The Owlnest tool %s failed", self.name)
            return _result({"error": "Owlnest could not do this. The details are in the log of Home Assistant."}, True)

    async def run(self, hass: HomeAssistant, args: dict[str, Any]) -> dict[str, Any]:
        """The work of the tool."""
        raise NotImplementedError

    def homes(self) -> dict[str, dict[str, Any]]:
        """The saved scenes where something is drawn."""
        scenes = ((i, self._storage.get_scene(i)) for i in self._storage.list_scenes())
        return {i: s for i, s in scenes if s and has_walls(s.get("plan"))}

    def pick(self, asked: Any) -> tuple[str | None, dict[str, Any] | None]:
        """The home in question, and its scene. (None, None) when nothing is drawn yet."""
        homes = self.homes()
        if asked:
            scene = homes.get(str(asked)) or self._storage.get_scene(str(asked))
            if scene is None:
                raise ToolError(f"There is no home called {asked}. Known homes: {', '.join(homes) or 'none'}.")
            return str(asked), scene
        if not homes:
            return None, None
        scene_id = next(iter(homes))
        return scene_id, homes[scene_id]

    async def offer(self, draft: dict[str, Any]) -> dict[str, Any]:
        """Send a proposal to the cards, and tell the assistant what they made of it."""
        report = await self._drafts.propose(draft)
        if report is None:
            waiting = (
                "The card did not answer in time: the proposal is waiting on it."
                if self._drafts.watched
                else "No Owlnest card is open on an administrator's screen. The proposal is waiting:"
                " it will be offered as soon as the person opens their dashboard."
            )
            return {"status": "waiting", "message": waiting}
        if report.get("error"):
            raise ToolError(f"Owlnest could not draw this: {report['error']}")
        shown = report.pop("shown", False)
        return {
            "status": "shown" if shown else "offered",
            "message": (
                "The proposal is on the person's screen, in 3D. They choose to keep it, or tell you what to change."
                if shown
                else "The proposal is waiting on the person's Owlnest card: they press See to look at it in 3D, then keep it or not."
            ),
            **report,
        }


class GetHomePlan(OwlnestTool):
    """Read the home."""

    name = "get_home_plan"
    title = "See the home"
    description = (
        "Read the person's home in Owlnest, the 3D plan of their Home Assistant dashboard: floors, rooms with their"
        " sizes, doors, windows, stairs and lights. Also gives the rooms and lights Home Assistant knows, and the"
        " format for drawing a home. Call it before draw_home_plan or place_lights_on_plan."
    )
    parameters = vol.Schema({_WHICH: str})
    read_only = True

    async def run(self, hass: HomeAssistant, args: dict[str, Any]) -> dict[str, Any]:
        scene_id, scene = self.pick(args.get("home_id"))
        plan = scene.get("plan") if scene else None
        drawn = has_walls(plan)
        out: dict[str, Any] = {}
        if drawn:
            out["home"] = describe(plan)
            out["room_sizes"] = room_sizes(plan)
        else:
            out["home"] = None
            out["message"] = "No home is drawn yet: ask the person for a photo of their floor plan, or for a description."
        homes = list(self.homes())
        if len(homes) > 1:
            out["home_id"] = scene_id
            out["other_homes"] = [i for i in homes if i != scene_id]
        if self._drafts.current is not None:
            out["proposal"] = "A proposal is waiting for the person's answer. This is still the home without it."
        elif self._drafts.last_kept is not None:
            out["proposal"] = "The person kept the last proposal." if self._drafts.last_kept else "The person did not keep the last proposal."
        placed = {
            it["entity"]
            for doc in ([plan, *(f.get("doc") or {} for f in plan.get("floors") or [])] if drawn else [])
            for it in doc.get("items") or []
            if it.get("entity")
        }
        out["home_assistant"] = known_home(hass, placed)
        out["format"] = FORMAT
        return out


class DrawHomePlan(OwlnestTool):
    """Propose a home."""

    name = "draw_home_plan"
    title = "Draw the home"
    description = (
        "Draw the person's home in 3D in Owlnest, or change it. Use it when they share a floor plan (photo, scan,"
        " sketch), describe their home, or ask for a change such as a wider kitchen or one more room. Send the whole"
        " home, every floor included, in the format given by get_home_plan. It appears in 3D on their Owlnest card;"
        " they choose to keep it, or tell you what to change. Furniture and lights are placed by Owlnest."
    )
    parameters = vol.Schema({
        vol.Required("home", description="The whole home: floors, rooms, openings, stairs"): HOME,
        vol.Optional(
            "change",
            description="true when this is the current home with changes: its furniture, lights and colours stay."
            " false for a home drawn from scratch",
        ): bool,
        _YOU: str,
        _WHICH: str,
    })

    async def run(self, hass: HomeAssistant, args: dict[str, Any]) -> dict[str, Any]:
        home = _object(args.get("home"))
        if not _rooms(home):
            raise ToolError('No room found. Every room needs a "box" or "points".\n' + FORMAT)
        scene_id, _scene = self.pick(args.get("home_id"))
        change = bool(args.get("change"))
        # A change starts from what the card shows: the saved home, or the proposal
        # the person is looking at. A new home goes to the card they have open.
        report = await self.offer({
            "kind": "home",
            "home": home,
            "change": change,
            "from": _name(args),
            **({"scene_id": scene_id} if scene_id and (args.get("home_id") or change) else {}),
        })
        advice = []
        if report.get("scale") == "guessed":
            advice.append(
                "The scale was guessed from usual room sizes. Ask the person for one real measurement, such as the"
                ' width of a room, and send the home again with "size_m" on that room.'
            )
        if report.get("apart"):
            advice.append(
                f"These rooms do not touch the rest of the home: {', '.join(report['apart'])}. Unless that is right,"
                " send the home again with neighbours sharing the same line."
            )
        if report.get("dropped"):
            advice.append(
                f"{report['dropped']} opening(s) could not be placed: check that the two rooms named in \"between\" touch each other."
            )
        return {**report, **({"advice": advice} if advice else {})}


class PlaceLightsOnPlan(OwlnestTool):
    """Propose rooms for the lights."""

    name = "place_lights_on_plan"
    title = "Place the lights"
    description = (
        "Put lights of Home Assistant in rooms of the 3D plan in Owlnest, or move them to another room. Each one"
        " becomes a lamp that can be switched on from the plan. Use the entity ids and the room names given by"
        " get_home_plan. The result appears on the person's Owlnest card, where they choose to keep it."
    )
    parameters = vol.Schema({
        vol.Required("lights", description="The lights to place or move"): [_open({
            vol.Required("entity_id", description="light.something"): str,
            vol.Required("room", description="The name of a room of the plan"): str,
        })],
        _YOU: str,
        _WHICH: str,
    })

    async def run(self, hass: HomeAssistant, args: dict[str, Any]) -> dict[str, Any]:
        scene_id, scene = self.pick(args.get("home_id"))
        plan = scene.get("plan") if scene else None
        if not has_walls(plan):
            raise ToolError("No home is drawn yet: draw it first with draw_home_plan.")
        raw = args.get("lights")
        if isinstance(raw, str):
            raw = _json(raw)
        lights, unknown = [], []
        for item in raw if isinstance(raw, list) else []:
            entity = str(item.get("entity_id") or item.get("entity") or "") if isinstance(item, dict) else ""
            room = str(item.get("room") or "") if isinstance(item, dict) else ""
            if not entity or not room:
                continue
            state = hass.states.get(entity)
            if state is None or not entity.startswith("light."):
                unknown.append(entity)
            else:
                lights.append({"entity": entity, "room": room, "name": state.name})
        if unknown:
            raise ToolError(f"Not a light of Home Assistant: {', '.join(unknown)}. Use the entity ids given by get_home_plan.")
        if not lights:
            raise ToolError("Give at least one light, with its entity_id and the name of its room.")
        report = await self.offer({"kind": "lights", "lights": lights, "from": _name(args), "scene_id": scene_id})
        if report.get("not_placed"):
            report["advice"] = ["Some rooms were not found on the plan. Use the room names given by get_home_plan."]
        return report


def _name(args: dict[str, Any]) -> str:
    return " ".join(str(args.get("your_name") or "").split())[:40]


def _json(text: str) -> Any:
    try:
        return json.loads(text)
    except ValueError:
        return None


def _object(value: Any) -> dict[str, Any]:
    """Some assistants send an object as text."""
    value = _json(value) if isinstance(value, str) else value
    return value if isinstance(value, dict) else {}


def _rooms(home: dict[str, Any]) -> list[dict[str, Any]]:
    floors = home.get("floors")
    lists = [f.get("rooms") for f in floors if isinstance(f, dict)] if isinstance(floors, list) else []
    lists.append(home.get("rooms"))
    return [r for rooms in lists if isinstance(rooms, list) for r in rooms if isinstance(r, dict) and (r.get("box") or r.get("points"))]


def known_home(hass: HomeAssistant, placed: set[str]) -> dict[str, Any]:
    """The rooms and lights of Home Assistant, as an assistant needs them to name rooms and place lamps."""
    areas, floors = ar.async_get(hass), fr.async_get(hass)
    entities, devices = er.async_get(hass), dr.async_get(hass)
    rooms = []
    for area in areas.async_list_areas():
        floor = floors.async_get_floor(area.floor_id) if area.floor_id else None
        rooms.append({"name": area.name, **({"floor": floor.name} if floor else {})})
    lights = []
    for state in hass.states.async_all("light"):
        entry = entities.async_get(state.entity_id)
        if entry is not None and (entry.hidden_by or entry.entity_category):
            continue
        area_id = entry.area_id if entry else None
        if entry is not None and not area_id and entry.device_id:
            device = devices.async_get(entry.device_id)
            area_id = device.area_id if device else None
        area = areas.async_get_area(area_id) if area_id else None
        lights.append({
            "entity_id": state.entity_id,
            "name": state.name,
            "room": area.name if area else None,
            "on_plan": state.entity_id in placed,
        })
    return {"rooms": rooms, "lights": lights[:200]}


class OwlnestAPI(llm.API):
    """The tools, as one set the owner of the home can share or not."""

    def __init__(self, hass: HomeAssistant, storage: OwlnestStorage, drafts: OwlnestDrafts) -> None:
        super().__init__(hass=hass, id=API_ID, name="Owlnest")
        self._owlnest_tools = [kind(storage, drafts) for kind in (GetHomePlan, DrawHomePlan, PlaceLightsOnPlan)]

    async def async_get_api_instance(self, llm_context: llm.LLMContext) -> llm.APIInstance:
        """The tools for one conversation."""
        return llm.APIInstance(api=self, api_prompt=PROMPT, llm_context=llm_context, tools=list(self._owlnest_tools))


def async_register_assistant_tools(
    hass: HomeAssistant, storage: OwlnestStorage, drafts: OwlnestDrafts
) -> Callable[[], None] | None:
    """Offer the tools; returns what takes them back, on versions that can."""
    try:
        undo = llm.async_register_api(hass, OwlnestAPI(hass, storage, drafts))
    except Exception:  # never keep the card from loading because of an extra
        _LOGGER.warning("The Owlnest tools for assistants could not be registered", exc_info=True)
        return None
    return undo if callable(undo) else None
