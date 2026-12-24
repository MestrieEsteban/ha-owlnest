"""Tests des outils qu'OwlNest propose aux assistants (Claude, ChatGPT…).

Comme pour test_models.py, Home Assistant est remplacé par des doublures : on
teste ce qu'OwlNest fait, pas le serveur MCP de Home Assistant.

    python -m unittest discover checks
"""
import asyncio
import importlib
import json
import sys
import types
import unittest
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = json.loads((ROOT / "checks" / "fixtures" / "home.json").read_text(encoding="utf-8"))


def module(name, **content):
    """Une doublure, sans écraser celle qu'un autre fichier de tests a posée."""
    mod = sys.modules.get(name)
    if mod is None:
        mod = sys.modules[name] = types.ModuleType(name)
        if "." in name:
            parent, child = name.rsplit(".", 1)
            setattr(module(parent), child, mod)
    for key, value in content.items():
        setattr(mod, key, value)
    return mod


class Marker:
    def __init__(self, schema, description=None, default=None):
        self.schema, self.description, self.default = schema, description, default

    def __hash__(self):
        return hash(self.schema)

    def __eq__(self, other):
        return self.schema == getattr(other, "schema", other)


class Required(Marker):
    pass


class Optional(Marker):
    pass


class Schema:
    def __init__(self, schema, extra=0):
        self.schema, self.extra = schema, extra


class Coerce:
    def __init__(self, type):  # noqa: A002
        self.type = type


@dataclass
class ToolResult:
    data: dict
    error: bool = False


@dataclass(frozen=True)
class ToolAnnotations:
    read_only: bool = False
    destructive: bool = True
    idempotent: bool = False
    open_world: bool = True


class Tool:
    title = None


@dataclass
class API:
    hass: Any
    id: str
    name: str


@dataclass
class APIInstance:
    api: API
    api_prompt: str
    llm_context: Any
    tools: list


@dataclass
class ToolInput:
    tool_name: str
    tool_args: dict = field(default_factory=dict)


APIS = {}


def register_api(hass, api):
    if api.id in APIS:
        raise RuntimeError("already registered")
    APIS[api.id] = api
    return lambda: APIS.pop(api.id)


class Registry:
    """Un registre de Home Assistant, réduit à ce qu'on lui demande."""

    def __init__(self, items):
        self.items = items

    def async_list_areas(self):
        return self.items.values()

    def async_get_area(self, key):
        return self.items.get(key)

    async_get_floor = async_get = async_get_area


ns = types.SimpleNamespace
AREAS = Registry({"salon": ns(name="Salon", floor_id="rdc"), "chambre": ns(name="Chambre 1", floor_id=None)})
FLOORS = Registry({"rdc": ns(name="RDC")})
DEVICES = Registry({"spot": ns(area_id="salon")})
ENTITIES = Registry({
    "light.salon": ns(hidden_by=None, entity_category=None, area_id="salon", device_id=None),
    "light.spot": ns(hidden_by=None, entity_category=None, area_id=None, device_id="spot"),
    "light.led": ns(hidden_by=None, entity_category="config", area_id="salon", device_id=None),
})

module("voluptuous", Required=Required, Optional=Optional, Schema=Schema, Coerce=Coerce, ALLOW_EXTRA=1)
module("homeassistant.core", HomeAssistant=object, callback=lambda f: f)
llm = module(
    "homeassistant.helpers.llm", Tool=Tool, API=API, APIInstance=APIInstance, ToolInput=ToolInput, LLMContext=object,
    ToolResult=ToolResult, ToolAnnotations=ToolAnnotations, async_register_api=register_api,
)
module("homeassistant.helpers.area_registry", async_get=lambda hass: AREAS)
module("homeassistant.helpers.floor_registry", async_get=lambda hass: FLOORS)
module("homeassistant.helpers.device_registry", async_get=lambda hass: DEVICES)
module("homeassistant.helpers.entity_registry", async_get=lambda hass: ENTITIES)
module("homeassistant.helpers.storage", Store=object)

# Le paquet sans son __init__ : chaque module se charge à part.
package = module("owlnest_under_test")
package.__path__ = [str(ROOT / "custom_components" / "owlnest")]
plan = importlib.import_module("owlnest_under_test.plan")
drafts_module = importlib.import_module("owlnest_under_test.drafts")
llm_api = importlib.import_module("owlnest_under_test.llm_api")


class States(dict):
    def async_all(self, domain):
        return [s for s in self.values() if s.entity_id.startswith(domain + ".")]


class Storage:
    def __init__(self, scenes):
        self.scenes = scenes

    def list_scenes(self):
        return list(self.scenes)

    def get_scene(self, scene_id):
        return self.scenes.get(scene_id)


def make_hass():
    states = States()
    for entity, name in (("light.salon", "Lampe du salon"), ("light.spot", "Spot"), ("light.led", "Voyant"), ("switch.prise", "Prise")):
        states[entity] = ns(entity_id=entity, name=name, state="off")

    async def get_user(user_id):
        return {"admin": ns(is_admin=True), "guest": ns(is_admin=False)}.get(user_id)

    return ns(states=states, auth=ns(async_get_user=get_user))


class Card:
    """Une carte ouverte : elle répond à chaque proposition, comme src/ai/drafts.ts."""

    def __init__(self, drafts, report=None):
        self.heard = []
        self.drafts, self.answer = drafts, report
        self.leave = drafts.connect(self.receive)

    def receive(self, message):
        self.heard.append(message)
        if message["draft"] and self.answer is not None:
            asyncio.get_running_loop().call_soon(self.drafts.report, message["draft"]["id"], dict(self.answer))


HOUSE = {"plan": FIXTURE["plan"]}
SMALL = {"units": "m", "floors": [{"rooms": [{"name": "Salon", "box": [0, 0, 5, 4]}]}]}


class AssistantTest(unittest.TestCase):
    def setUp(self):
        self.drafts = drafts_module.OwlnestDrafts()
        self.hass = make_hass()
        self.card = None

    def call(self, name, args=None, scenes=None, user="admin", card=None):
        """Un appel d'outil, tel que le serveur MCP le fait."""
        async def go():
            if card is not None:
                if self.card:
                    self.card.leave()
                self.card = Card(self.drafts, card)
            api = llm_api.OwlnestAPI(self.hass, Storage({"maison": HOUSE} if scenes is None else scenes), self.drafts)
            context = ns(context=ns(user_id=user) if user else None)
            instance = await api.async_get_api_instance(context)
            tool = next(t for t in instance.tools if t.name == name)
            return await tool.async_call(self.hass, ToolInput(name, args or {}), context)
        return asyncio.run(go())


class PlanTest(unittest.TestCase):
    def test_describes_the_home_as_the_card_does(self):
        # Le même exemple est vérifié côté carte par src/plan/brief.test.mjs.
        self.assertEqual(plan.describe(FIXTURE["plan"]), FIXTURE["brief"])

    def test_room_sizes(self):
        sizes = plan.room_sizes(FIXTURE["plan"])
        self.assertEqual(len(sizes), sum(len(f["rooms"]) for f in FIXTURE["brief"]["floors"]))
        self.assertTrue(all(s["m2"] > 0.5 for s in sizes), sizes)

    def test_nothing_drawn(self):
        for empty in (None, {}, {"walls": []}, {"walls": [], "floors": [{"doc": {"walls": []}}]}):
            self.assertFalse(plan.has_walls(empty))
        self.assertTrue(plan.has_walls({"walls": [], "floors": [{"doc": {"walls": [{}]}}]}))

    def test_a_broken_wall_does_not_stop_the_reading(self):
        broken = json.loads(json.dumps(FIXTURE["plan"]))
        broken["walls"].append({"id": "lost", "a": "nowhere", "b": broken["nodes"][0]["id"]})
        broken["openings"].append({"id": "o", "wall": "gone", "offset": 1, "width": 1, "kind": "door"})
        self.assertEqual(plan.describe(broken), FIXTURE["brief"])


class ToolsTest(AssistantTest):
    def test_only_administrators(self):
        for user in ("guest", "unknown", None):
            for tool, args in (("get_home_plan", {}), ("draw_home_plan", {"home": SMALL}), ("place_lights_on_plan", {"lights": []})):
                result = self.call(tool, args, user=user)
                self.assertTrue(result.error)
                self.assertIn("administrator", result.data["error"])
        self.assertIsNone(self.drafts.current)

    def test_reading_the_home(self):
        result = self.call("get_home_plan")
        self.assertFalse(result.error)
        self.assertEqual(result.data["home"], FIXTURE["brief"])
        known = result.data["home_assistant"]
        self.assertEqual(known["rooms"], [{"name": "Salon", "floor": "RDC"}, {"name": "Chambre 1"}])
        lights = {x["entity_id"]: x for x in known["lights"]}
        self.assertNotIn("light.led", lights, "un voyant n'est pas une lampe")
        self.assertEqual((lights["light.salon"]["room"], lights["light.salon"]["on_plan"]), ("Salon", True))
        self.assertEqual((lights["light.spot"]["room"], lights["light.spot"]["on_plan"]), ("Salon", False), "la pièce de son appareil")
        self.assertIn('"rooms"', result.data["format"])
        json.dumps(result.data)

    def test_an_odd_plan_does_not_break_the_conversation(self):
        with self.assertLogs(level="ERROR"):
            result = self.call("get_home_plan", scenes={"abimee": {"plan": {"walls": [{"id": "w"}], "nodes": 5}}})
        self.assertTrue(result.error)
        self.assertIn("log", result.data["error"])

    def test_no_home_yet(self):
        result = self.call("get_home_plan", scenes={"vide": {"anchors": []}})
        self.assertIsNone(result.data["home"])
        self.assertIn("photo", result.data["message"])
        self.assertTrue(self.call("place_lights_on_plan", {"lights": [{"entity_id": "light.salon", "room": "Salon"}]}, scenes={}).error)

    def test_several_homes(self):
        scenes = {"a": HOUSE, "vide": {}, "b": HOUSE}
        result = self.call("get_home_plan", scenes=scenes)
        self.assertEqual((result.data["home_id"], result.data["other_homes"]), ("a", ["b"]))
        self.assertTrue(self.call("get_home_plan", {"home_id": "z"}, scenes=scenes).error)
        self.assertEqual(self.call("get_home_plan", {"home_id": "b"}, scenes=scenes).data["home_id"], "b")

    def test_drawing_with_a_card_open(self):
        report = {"rooms": 1, "area": 20, "scale": "guessed", "dropped": 2, "apart": ["Cellier"]}
        result = self.call("draw_home_plan", {"home": SMALL, "your_name": "  Claude \n"}, card=report)
        self.assertFalse(result.error)
        self.assertEqual((result.data["status"], result.data["rooms"]), ("offered", 1))
        self.assertEqual(len(result.data["advice"]), 3, "l'échelle devinée, la pièce à l'écart et les ouvertures perdues")
        draft = self.card.heard[0]["draft"]
        self.assertEqual((draft["home"], draft["from"], draft["change"]), (SMALL, "Claude", False))
        self.assertNotIn("scene_id", draft, "une maison neuve va sur la carte qu'on regarde")
        self.assertEqual(self.drafts.current["id"], draft["id"], "elle attend la réponse de la personne")
        shown = self.call("draw_home_plan", {"home": SMALL}, card={"rooms": 1, "shown": True, "scale": "given"})
        self.assertEqual(shown.data["status"], "shown")
        self.assertNotIn("advice", shown.data)
        self.assertNotIn("shown", shown.data)

    def test_changing_the_home(self):
        self.call("draw_home_plan", {"home": SMALL, "change": True}, card={})
        self.assertEqual((self.drafts.current["change"], self.drafts.current["scene_id"]), (True, "maison"))
        # Rien n'est encore gardé : la correction porte sur la proposition à l'écran.
        self.call("draw_home_plan", {"home": SMALL, "change": True}, scenes={}, card={})
        self.assertTrue(self.drafts.current["change"])
        self.assertNotIn("scene_id", self.drafts.current)

    def test_drawing_with_no_card(self):
        result = self.call("draw_home_plan", {"home": json.dumps(SMALL)})
        self.assertEqual(result.data["status"], "waiting")
        self.assertEqual(self.drafts.current["home"], SMALL, "un objet envoyé en texte est compris")
        # La carte qu'on ouvre ensuite en entend parler tout de suite.
        heard = []
        self.drafts.connect(heard.append)
        self.assertEqual(heard[0]["draft"]["id"], self.drafts.current["id"])

    def test_nothing_to_draw(self):
        for home in ({}, {"floors": []}, {"floors": [{"rooms": [{"name": "Salon"}]}]}, "blabla", None, [1]):
            result = self.call("draw_home_plan", {"home": home}, card={})
            self.assertTrue(result.error, home)
            self.assertIn("box", result.data["error"])
        self.assertIsNone(self.drafts.current)

    def test_what_the_card_refuses_is_told_and_forgotten(self):
        result = self.call("draw_home_plan", {"home": SMALL}, card={"error": "no-rooms"})
        self.assertTrue(result.error)
        self.assertIn("no-rooms", result.data["error"])
        self.assertIsNone(self.drafts.current)

    def test_placing_lights(self):
        wish = [{"entity_id": "light.salon", "room": "Cuisine"}, {"entity_id": "light.spot", "room": "Salon"}, {"room": "Salon"}, 3]
        result = self.call("place_lights_on_plan", {"lights": wish}, card={"placed": 2})
        self.assertEqual(result.data["placed"], 2)
        self.assertEqual([x["entity"] for x in self.drafts.current["lights"]], ["light.salon", "light.spot"])
        self.assertEqual(self.drafts.current["lights"][0]["name"], "Lampe du salon")
        for bad in ([{"entity_id": "light.nope", "room": "Salon"}], [{"entity_id": "switch.prise", "room": "Salon"}], [], None):
            self.assertTrue(self.call("place_lights_on_plan", {"lights": bad}, card={}).error, bad)

    def test_works_without_the_recent_classes(self):
        # Avant ToolResult et ToolAnnotations, un outil rendait un simple dictionnaire.
        kept = {k: llm.__dict__.pop(k) for k in ("ToolResult", "ToolAnnotations")}
        try:
            self.assertEqual(self.call("get_home_plan")["home"], FIXTURE["brief"])
            self.assertIn("error", self.call("get_home_plan", user="guest"))
        finally:
            for k, v in kept.items():
                setattr(llm, k, v)

    def test_tools_say_what_they_are(self):
        api = llm_api.OwlnestAPI(self.hass, Storage({}), self.drafts)
        tools = {t.name: t for t in asyncio.run(api.async_get_api_instance(None)).tools}
        self.assertEqual(set(tools), {"get_home_plan", "draw_home_plan", "place_lights_on_plan"})
        self.assertTrue(tools["get_home_plan"].annotations.read_only)
        for name, tool in tools.items():
            self.assertFalse(tool.annotations.destructive)
            self.assertEqual(tool.integration, "owlnest")
            self.assertIsInstance(tool.parameters, Schema)
            # Certains assistants coupent les descriptions trop longues.
            self.assertLess(len(tool.description), 900, name)

    def test_registering(self):
        storage = Storage({})
        undo = llm_api.async_register_assistant_tools(self.hass, storage, self.drafts)
        self.assertIn("owlnest", APIS)
        # Une deuxième fois (rechargement mal terminé) : la carte se charge quand même.
        with self.assertLogs("owlnest_under_test.llm_api", "WARNING"):
            self.assertIsNone(llm_api.async_register_assistant_tools(self.hass, storage, self.drafts))
        undo()
        self.assertNotIn("owlnest", APIS)


class DraftsTest(unittest.TestCase):
    def test_only_the_first_card_is_heard_and_the_others_forget(self):
        async def go():
            drafts = drafts_module.OwlnestDrafts()
            first, second = Card(drafts, {"rooms": 1}), Card(drafts, {"rooms": 2})
            answer = await drafts.propose({"kind": "home"})
            self.assertEqual(answer, {"rooms": 1})
            draft_id = drafts.current["id"]
            drafts.finish("other", True)
            self.assertIsNotNone(drafts.current, "la réponse à une proposition remplacée ne compte pas")
            drafts.finish(draft_id, True)
            self.assertIsNone(drafts.current)
            self.assertTrue(drafts.last_kept)
            self.assertEqual((first.heard[-1], second.heard[-1]), ({"draft": None}, {"draft": None}))
            first.leave()
            second.leave()
            self.assertFalse(drafts.watched)
        asyncio.run(go())

    def test_a_silent_card(self):
        async def go():
            drafts = drafts_module.OwlnestDrafts()
            Card(drafts)
            self.assertIsNone(await drafts.propose({"kind": "home"}, wait=0.02))
            self.assertIsNotNone(drafts.current, "la proposition attend toujours")
        asyncio.run(go())

    def test_a_new_proposal_frees_the_one_before(self):
        async def go():
            drafts = drafts_module.OwlnestDrafts()
            Card(drafts)
            before = asyncio.create_task(drafts.propose({"kind": "home", "n": 1}, wait=5))
            await asyncio.sleep(0)
            after = asyncio.create_task(drafts.propose({"kind": "home", "n": 2}, wait=0.02))
            self.assertIsNone(await asyncio.wait_for(before, 1))
            self.assertIsNone(await after)
            self.assertEqual(drafts.current["n"], 2)
        asyncio.run(go())

    def test_a_closing_connection_does_not_silence_the_others(self):
        async def go():
            drafts = drafts_module.OwlnestDrafts()

            def broken(message):
                raise ConnectionError
            drafts.connect(broken)
            Card(drafts, {"rooms": 3})
            self.assertEqual(await drafts.propose({"kind": "home"}), {"rooms": 3})
        asyncio.run(go())


if __name__ == "__main__":
    unittest.main()
