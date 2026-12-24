"""Tests de custom_components/owlnest/orders.py : le dernier ordre des volets muets.

Comme les autres, sans Home Assistant : des doublures, juste ce que le module
demande.

    python -m unittest discover checks
"""
import asyncio
import importlib
import sys
import types
import unittest
from pathlib import Path

# Les doublures de Home Assistant sont celles de l'autre fichier : une seule fois pour les deux.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_assistant as doubles  # noqa: E402

ns = types.SimpleNamespace


class Store:
    """Un fichier de Home Assistant, en mémoire."""

    files: dict = {}

    def __init__(self, _hass, _version, key):
        self.key = key

    async def async_load(self):
        return Store.files.get(self.key)

    def async_delay_save(self, data, _delay):
        Store.files[self.key] = data()


doubles.module("homeassistant.core", HomeAssistant=object, Event=object, callback=lambda f: f)
doubles.module("homeassistant.helpers.storage", Store=Store)
orders_module = importlib.import_module("owlnest_under_test.orders")

ENTITIES = doubles.Registry({
    "cover.salon": ns(area_id="salon", device_id=None, labels=set()),
    "cover.chambre": ns(area_id=None, device_id="moteur", labels={"nuit"}),
})
DEVICES = doubles.Registry({"moteur": ns(area_id="chambre", labels=set())})
AREAS = doubles.Registry({"salon": ns(floor_id="rdc", labels=set()), "chambre": ns(floor_id="etage", labels=set())})


class Bus:
    def __init__(self):
        self.heard = None

    def async_listen(self, kind, fn):
        assert kind == "call_service"
        self.heard = fn
        return lambda: setattr(self, "heard", None)

    def order(self, service, domain="cover", **data):
        self.heard(ns(data={"domain": domain, "service": service, "service_data": data}))


class OrdersTest(unittest.TestCase):
    def setUp(self):
        Store.files = {}
        orders_module.er.async_get = lambda hass: ENTITIES
        orders_module.dr.async_get = lambda hass: DEVICES
        orders_module.ar.async_get = lambda hass: AREAS
        self.clock = 1000.0
        orders_module.time = ns(time=lambda: self.clock)
        self.states = {"cover.salon": "unknown", "cover.chambre": "unknown", "cover.bavard": "open"}
        self.hass = ns(bus=Bus(), states=ns(async_all=lambda domain: [ns(entity_id=e, state=s) for e, s in self.states.items()]))
        self.orders = orders_module.OwlnestOrders(self.hass)
        self.stop = self.orders.listen()
        self.told = []
        self.leave = self.orders.connect(self.told.append)
        self.order = self.hass.bus.order

    def tearDown(self):
        # Les autres tests gardent leurs registres.
        orders_module.er.async_get = lambda hass: doubles.ENTITIES
        orders_module.dr.async_get = lambda hass: doubles.DEVICES
        orders_module.ar.async_get = lambda hass: doubles.AREAS

    def test_un_ordre_par_nom(self):
        self.assertEqual(self.told, [{"orders": {}}])
        self.order("close_cover", entity_id="cover.salon")
        self.assertEqual(self.told[-1], {"orders": {"cover.salon": 1.0}})
        self.order("set_cover_position", entity_id=["cover.salon", "cover.chambre"], position=30)
        self.assertEqual(self.orders.current, {"cover.salon": 0.7, "cover.chambre": 0.7})
        self.order("toggle", entity_id="cover.salon")
        self.assertEqual(self.orders.current["cover.salon"], 0.0)

    def test_celui_qui_parle_n_a_pas_besoin_de_nous(self):
        self.order("close_cover", entity_id="cover.bavard")
        self.order("turn_on", domain="light", entity_id="cover.salon")
        self.assertEqual(self.orders.current, {})
        self.assertEqual(len(self.told), 1)

    def test_piece_etage_appareil_etiquette_ou_tous(self):
        for target, expected in (
            ({"area_id": "salon"}, ["cover.salon"]), ({"area_id": ["chambre"]}, ["cover.chambre"]), ({"floor_id": "etage"}, ["cover.chambre"]),
            ({"device_id": "moteur"}, ["cover.chambre"]), ({"label_id": "nuit"}, ["cover.chambre"]), ({"entity_id": "all"}, ["cover.salon", "cover.chambre"]),
        ):
            self.orders._orders = {}
            self.order("close_cover", **target)
            self.assertEqual(list(self.orders.current), expected, target)

    def test_arrete_en_route(self):
        self.order("close_cover", entity_id="cover.salon")
        self.clock += 5
        self.order("stop_cover", entity_id="cover.salon")
        self.assertEqual(self.orders.current["cover.salon"], 0.25)
        # Une fois arrivé, « stop » ne dit rien : c'est souvent la position favorite.
        self.clock += 60
        self.order("stop_cover", entity_id="cover.salon")
        self.assertEqual(self.orders.current["cover.salon"], 0.25)
        self.order("open_cover", entity_id="cover.salon")
        self.clock += 1
        self.order("stop_cover", entity_id="cover.salon")
        self.assertEqual(self.orders.current["cover.salon"], 0.2)

    def test_un_ordre_illisible_ne_casse_rien(self):
        self.order("set_cover_position", entity_id="cover.salon")
        self.order("set_cover_position", entity_id="cover.salon", position="haut")
        self.order("close_cover")
        self.hass.bus.heard(ns(data={"domain": "cover", "service": "close_cover", "service_data": None}))
        self.assertEqual(self.orders.current, {})

    def test_retenu_apres_un_redemarrage(self):
        self.order("close_cover", entity_id="cover.salon")
        again = orders_module.OwlnestOrders(self.hass)
        asyncio.run(again.async_load())
        self.assertEqual(again.current, {"cover.salon": 1.0})

    def test_une_carte_fermee_ne_gene_pas_les_autres(self):
        def broken(_message):
            if self.orders.current:
                raise RuntimeError("closed")

        self.orders.connect(broken)
        self.order("close_cover", entity_id="cover.salon")
        self.assertEqual(self.told[-1], {"orders": {"cover.salon": 1.0}})
        self.leave()
        self.order("open_cover", entity_id="cover.salon")
        self.assertEqual(self.told[-1], {"orders": {"cover.salon": 1.0}})
        self.stop()
        self.assertIsNone(self.hass.bus.heard)


if __name__ == "__main__":
    unittest.main()
