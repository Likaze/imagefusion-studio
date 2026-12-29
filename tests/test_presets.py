"""Creation recipes must survive a new app process and never change previous art."""

import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from test_core import app
import presets


def recipe(**params):
    return (
        dict(
            draft="rain at dusk",
            key="anime",
            shape=[768, 768],
            style=1,
            lighting=True,
            negative="watermark",
            layers=[dict(role="角色", file="rain/blue.safetensors", strength=0.85)],
            tuning={"steps": 8, "cfg": 5.0, "sampler": "euler", "scheduler": "normal"},
            seed=0,
            denoise=0.25,
        )
        | params
    )


class Recipes(unittest.TestCase):
    def test_storage_lifetime(self):
        with (
            tempfile.TemporaryDirectory() as root,
            patch.object(app, "BASE", Path(root)),
            patch.object(app, "MODELS", Path(root, "models")),
        ):
            with app.db() as c:
                c.execute("CREATE TABLE art(file TEXT PRIMARY KEY,info TEXT)")
                c.execute("INSERT INTO art VALUES ('prior.png','{}')")
            app.prepare()
            with app.db() as c:
                a = presets.add(c, dict(name="  风雨桥 ", recipe=recipe()))
            app.prepare()
            with app.db() as c:
                stored = presets.list_all(c)
                self.assertEqual(stored, [a])
                self.assertEqual(a["recipe"], recipe(refine=False))
                self.assertEqual(a["name"], "风雨桥")
                b = presets.add(c, dict(name="雾", recipe=recipe(seed=None)))
                self.assertNotIn("seed", b["recipe"])
                self.assertEqual(presets.list_all(c), [b, a])
                with self.assertRaises(ValueError):
                    presets.add(
                        c, dict(name="风雨桥", recipe=recipe(draft="unwanted copy"))
                    )
                with self.assertRaises(ValueError):
                    presets.remove(c, dict(id=a["id"], name="雾"))
                self.assertEqual(presets.list_all(c), [b, a])
                presets.remove(c, a)
                self.assertEqual(presets.list_all(c), [b])
                self.assertEqual(
                    c.execute("SELECT * from art").fetchall(), [("prior.png", "{}")]
                )

    def test_only_needed_settings(self):
        example = recipe(
            origin="test_private",
            reference="test_private",
            prompt="test_private",
            staged=["test_private"],
            mask="test_private",
            token="test_private",
        )
        example["layers"][0]["description"] = "test_private"
        got = presets.normalize(example)
        self.assertNotIn("test_private", json.dumps(got))
        self.assertEqual(got["layers"], recipe()["layers"])

    def test_both_models_and_refinement(self):
        tile = presets.normalize(
            recipe(refine=True, tuning={"match": 0.7, "steps": 4}, denoise=0.22)
        )
        self.assertEqual(tile["tuning"]["match"], 0.7)
        fast = presets.normalize(
            recipe(key="krea", tuning={"steps": 8}, experimental=True)
        )
        self.assertNotIn("experimental", fast)
        self.assertEqual(fast["key"], "krea")

    def test_reject_incompatible(self):
        layer = recipe()["layers"][0]
        for override in [
            dict(key="fast"),
            dict(style=24),
            dict(style=False),
            dict(draft="x" * 2401),
            dict(key="krea"),
            dict(shape=[32, 32]),
            dict(shape=[512, 512], refine=True),
            dict(denoise=3),
            dict(denoise=float("nan")),
            dict(seed=True),
            dict(seed=-1),
            dict(layers=[dict(layer, file="../outside.safetensors")]),
            dict(layers=[layer, layer]),
            dict(layers=[dict(layer, strength=2.1)]),
            dict(tuning={"wrong": "test"}),
        ]:
            with self.subTest(override=override), self.assertRaises(ValueError):
                presets.normalize(recipe(**override))
        with sqlite3.connect(":memory:") as c:
            presets.prepare(c)
            for name in (None, "  ", "a\nb", "a" * 41):
                with self.assertRaises(ValueError):
                    presets.add(c, dict(name=name, recipe=recipe()))
            self.assertEqual(presets.list_all(c), [])


class WorkflowPacks(unittest.TestCase):
    def test_import_and_rollback(self):
        c = sqlite3.connect(":memory:")
        self.addCleanup(c.close)
        presets.prepare(c)
        item = dict(name="Daylight", recipe=recipe())
        pack = dict(format="imagefusion.workflows/1", workflows=[item])
        with c:
            self.assertEqual(presets.import_pack(c, pack)[0]["recipe"]["seed"], 0)
        with self.assertRaises(ValueError), c:
            presets.import_pack(
                c, dict(pack, workflows=[dict(item, name="Night"), item])
            )
        self.assertEqual(len(presets.list_all(c)), 1)
        for malicious in [
            dict(item, code="bad"),
            dict(name="unsafe", recipe=recipe(experimental=True)),
            dict(
                name="external",
                recipe=recipe(guide={"checkpoint": "../escaped.safetensors"}),
            ),
        ]:
            with self.assertRaises(ValueError), c:
                presets.import_pack(c, dict(pack, workflows=[malicious]))
