"""Tests de custom_components/owlnest/frontend.py : la carte envoyée compressée.

    python -m unittest discover checks
"""
import asyncio
import gzip
import importlib
import sys
import tempfile
import types
import unittest
from pathlib import Path

# Les doublures de Home Assistant sont celles de l'autre fichier : une seule fois pour tous.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_assistant as doubles  # noqa: E402

ns = types.SimpleNamespace
loaded: list = []


async def integration(_hass, _domain):
    return ns(version="9.9.9")


doubles.module("homeassistant.core", HomeAssistant=object, Event=object, callback=lambda f: f)
doubles.module("homeassistant.loader", async_get_integration=integration)
doubles.module("homeassistant.components.frontend", add_extra_js_url=lambda _hass, url: loaded.append(url))
frontend = importlib.import_module("owlnest_under_test.frontend")

CARD = b"customElements.define('ha-3d-floorplan', class extends HTMLElement {});\n" * 400


class Compress(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.folder = Path(self.dir.name)
        self.card = self.folder / "ha-3d-floorplan.js"
        self.card.write_bytes(CARD)
        self.packed = self.folder / "ha-3d-floorplan.js.gz"

    def test_copy_holds_the_card(self):
        self.assertTrue(frontend.compress(self.card))
        self.assertEqual(gzip.decompress(self.packed.read_bytes()), CARD)
        self.assertLess(self.packed.stat().st_size, len(CARD) / 10)
        self.assertEqual(sorted(p.name for p in self.folder.iterdir()), [self.card.name, self.packed.name])

    def test_done_once(self):
        frontend.compress(self.card)
        before = self.packed.stat().st_mtime_ns
        self.assertFalse(frontend.compress(self.card))
        self.assertEqual(self.packed.stat().st_mtime_ns, before)

    def test_new_card_never_hidden_by_the_old_copy(self):
        frontend.compress(self.card)
        # Même taille, un seul caractère de différence, et une date plus ancienne que la copie.
        self.card.write_bytes(CARD.replace(b"class", b"klass", 1))
        self.assertTrue(frontend.compress(self.card))
        self.assertEqual(gzip.decompress(self.packed.read_bytes()), self.card.read_bytes())

    def test_broken_copy_is_made_again(self):
        for broken in (b"", b"abc", b"not a gzip file at all"):
            self.packed.write_bytes(broken)
            self.assertTrue(frontend.compress(self.card))
            self.assertEqual(gzip.decompress(self.packed.read_bytes()), CARD)

    def test_no_outdated_copy_left_when_writing_fails(self):
        self.packed.write_bytes(gzip.compress(b"the previous card"))
        (self.folder / "ha-3d-floorplan.js.gz.tmp").mkdir()  # l'écriture échoue
        self.assertFalse(frontend.compress(self.card))
        self.assertFalse(self.packed.exists())
        self.assertEqual(self.card.read_bytes(), CARD)

    def test_only_the_big_files(self):
        (self.folder / "demo.glb").write_bytes(b"glTF" * 500)
        (self.folder / "furniture").mkdir()
        (self.folder / "furniture" / "chair.glb").write_bytes(b"glTF" * 500)
        frontend.compress_all(self.folder)
        frontend.compress_all(self.folder)
        self.assertEqual(
            sorted(str(p.relative_to(self.folder)).replace("\\", "/") for p in self.folder.rglob("*.gz*")),
            ["demo.glb.gz", "ha-3d-floorplan.js.gz"],
        )


class Register(unittest.TestCase):
    def test_card_is_ready_before_it_is_announced(self):
        steps: list = []
        # Lu au moment de l'appel : un autre fichier de tests a pu poser sa propre doublure entre-temps.
        http = sys.modules.get("homeassistant.components.http") or doubles.module("homeassistant.components.http")
        http.StaticPathConfig = lambda url, path, cache_headers: (url, path, cache_headers)

        async def job(work, *args):
            steps.append(work.__name__)

        async def register(paths):
            steps.append(paths[0][0])

        hass = ns(data={}, async_add_executor_job=job, http=ns(async_register_static_paths=register))
        asyncio.run(frontend.async_register_card(hass))
        asyncio.run(frontend.async_register_card(hass))  # une seconde entrée ne refait rien
        self.assertEqual(steps, ["compress_all", "/owlnest_frontend"])
        self.assertEqual(loaded, ["/owlnest_frontend/ha-3d-floorplan.js?v=9.9.9"])


if __name__ == "__main__":
    unittest.main()
