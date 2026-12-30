import sqlite3
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import projects


class Projects(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "gallery.db"
        self.c = self.connect()
        self.recipe = dict(key="anime", draft="light", shape=[512, 512])
        self.args = dict(op="save", name="试画", doc=dict(recipe=self.recipe))

    def connect(self):
        c = sqlite3.connect(self.path)
        self.addCleanup(c.close)
        with c:
            projects.prepare(c)
        return c

    def do(self, **opts):
        with self.c:
            return projects.action(self.c, self.args | opts)

    def test_recovery_and_conflict(self):
        key = self.do()["id"]
        self.recipe["draft"] = "rain"
        self.do(id=key, rev=1)
        with self.assertRaises(ValueError):
            self.do(id=key, rev=1)
        self.c = self.connect()
        self.assertEqual(self.do(op="open", id=key)["doc"]["recipe"]["draft"], "rain")
        self.assertEqual(
            self.do(op="open", id=key, previous=True)["doc"]["recipe"]["draft"], "light"
        )
        with self.assertRaises(ValueError):
            self.do(name="试画")
        self.assertEqual(len(projects.items(self.c)), 1)

    def test_images_previous_and_gc(self):
        with self.c:
            img = projects.upload(self.c, b"reference")
            self.assertEqual(img, projects.upload(self.c, b"reference"))
        key = self.do(
            doc=dict(
                recipe=self.recipe,
                image=img,
                strokes=[dict(points=[[20, 25]], erase=False, diameter=7)],
            )
        )["id"]
        self.do(id=key, rev=1)
        self.c = self.connect()
        self.assertEqual(projects.image(self.c, img), b"reference")
        self.assertEqual(
            len(self.do(id=key, op="open", previous=True)["doc"]["strokes"]), 1
        )
        self.do(id=key, rev=2, op="delete")
        self.c = self.connect()
        with self.assertRaises(ValueError):
            projects.image(self.c, img)

    def test_invalid_inputs(self):
        for fields in [
            dict(art="../image.png"),
            dict(image="missing"),
            dict(strokes=[{}]),
        ]:
            with self.assertRaises(ValueError):
                self.do(doc=dict(recipe=self.recipe, **fields))
        self.assertFalse(projects.items(self.c))

    def test_rollback(self):
        key = self.do()["id"]
        self.recipe["draft"] = "uncommitted"
        projects.action(self.c, self.args | dict(id=key, rev=1))
        self.c.close()
        self.c = self.connect()
        self.assertEqual(self.do(id=key, op="open")["doc"]["recipe"]["draft"], "light")

    def test_wand_spans(self):
        with self.c:
            img = projects.upload(self.c, b"reference")
        stroke = dict(points=[], diameter=1, erase=False, spans=[[0, 8, 50]])
        key = self.do(doc=dict(recipe=self.recipe, image=img, strokes=[stroke]))["id"]
        self.assertEqual(self.do(op="open", id=key)["doc"]["strokes"], [stroke])
        stroke["spans"] = [[500, 8, 50]]
        with self.assertRaises(ValueError):
            self.do(doc=dict(recipe=self.recipe, image=img, strokes=[stroke]))

    def test_legacy_schema_migrates_without_changing_saved_revision(self):
        with sqlite3.connect(":memory:") as conn:
            conn.execute(
                "CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT UNIQUE,rev INTEGER,updated INTEGER,body TEXT,previous TEXT)"
            )
            conn.execute(
                """INSERT INTO projects VALUES ('a','原项目',7,10,'{"recipe":{"key":"anime","shape":[512,512],"draft":"old"}}',NULL)"""
            )
            projects.prepare(conn)
            projects.prepare(conn)
            old = projects.action(conn, {"op": "open", "id": "a"})
            self.assertEqual(old["rev"], 7)
            self.assertEqual(old["doc"]["recipe"]["draft"], "old")
            self.assertEqual(projects.items(conn, True), [])
            self.assertEqual(len(projects.items(conn)), 1)

    def test_nested_assets_survive_switch_autosave_and_restart(self):
        with self.c:
            image = projects.upload(self.c, b"reference")
        old = dict(
            recipe=self.recipe,
            image=image,
            strokes=[dict(erase=False, diameter=6, points=[[1, 2]])],
        )
        doc = dict(recipe=dict(key="krea", shape=[768, 768]), models=[old])
        key = self.do(doc=doc)["id"]
        for rev in (1, 2):
            doc["recipe"]["draft"] = "new " + str(rev)
            self.do(id=key, rev=rev, doc=doc)
        self.c = self.connect()
        self.assertEqual(projects.image(self.c, image), b"reference")
        for previous in (True, False):
            restored = self.do(id=key, op="open", previous=previous)["doc"]["models"][0]
            self.assertEqual(restored["strokes"], old["strokes"])
            self.assertEqual(restored["image"], image)
        for bad in [
            [old, old],
            [dict(old, models=[old])],
            [dict(old, image="missing")],
        ]:
            with self.assertRaises(ValueError):
                self.do(id=key, rev=3, doc=dict(doc, models=bad))
        self.assertEqual(self.do(id=key, op="open")["rev"], 3)

    def test_drafts_are_separate_and_promotion_is_atomic(self):
        key = self.do(op="draft")["id"]
        self.assertFalse(projects.items(self.c))
        draft = projects.items(self.c, True)[0]
        self.do(op="draft", id=key, rev=1, name=draft["name"])
        with self.assertRaises(ValueError):
            self.do(promote=dict(id=key, rev=1))
        self.assertFalse(projects.items(self.c))
        self.assertEqual(projects.items(self.c, True)[0]["id"], key)
        self.do(promote=dict(id=key, rev=2))
        self.assertFalse(projects.items(self.c, True))
        self.assertEqual(len(projects.items(self.c)), 1)

    def test_adapter_without_encoder_only_in_project(self):
        import guidance, presets
        guide = dict(adapter="ip.safetensors")
        recipe = dict(self.recipe, guide=guide)
        doc = dict(recipe=recipe, image=projects.upload(self.c, b"reference"))
        self.c.commit()
        key = self.do(op="draft", doc=doc)["id"]
        opened = self.do(op="open", id=key)["doc"]
        self.assertEqual(opened["recipe"]["guide"]["adapter"], guide["adapter"])
        with self.assertRaises(ValueError):
            presets.normalize(recipe)
        with self.assertRaises(ValueError):
            guidance.validate(guide, "anime", True, False)
        with self.assertRaises(ValueError):
            self.do(doc=dict(doc, recipe=dict(recipe, guide=dict(adapter="../bad.safetensors"))))
