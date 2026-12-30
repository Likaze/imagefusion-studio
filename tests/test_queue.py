"""Exercise scheduling and input ownership, without a model worker."""

from pathlib import Path
import tempfile
import sys
import unittest
import threading
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import app, render_queue


class Scheduling(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name)
        self.queue = render_queue.Queue()
        self.enterContext(
            patch.multiple(
                app,
                BASE=self.base,
                MODELS=self.base / "models",
                queue=self.queue,
                job={"state": "idle"},
                staged={},
                stop=threading.Event(),
                worker=None,
                check_report=None,
            )
        )
        app.prepare()
        self.enterContext(patch.object(app, "room"))
        self.enterContext(patch.object(app.traceback, "print_exc"))
        self.raw = (Path(__file__).resolve().parents[1] / "ui/before.png").read_bytes()
        self.calls = []
        self.enterContext(patch.object(app, "process", self.process))

    def process(self, key, cfg, files, tick, record):
        for path in files:
            self.calls.append((cfg["prompt"], path))
            record(f"Mica_{len(self.calls):05d}_.png", cfg)

    def submit(self, label, n=1):
        return app.begin(
            dict(
                action="run",
                key="fast",
                prompt=label,
                staged=[app.stage(self.raw) for _ in range(n)],
            )
        )["accepted"]

    def wait(self):
        for _ in range(15):
            app.worker.join(2)
            with app.lock:
                if self.queue.active is None:
                    return
        self.fail("worker did not finish")

    def test_pause_reorder_remove(self):
        app.control({"op": "pause"})
        self.submit("first")
        b = self.submit("second")
        c = self.submit("third")
        self.assertFalse(app.staged)
        self.assertEqual(len(list((self.base / "input").glob("*.png"))), 3)
        app.control(dict(op="remove", id=b))
        app.control(dict(op="first", id=c))
        self.assertIsNone(app.worker)
        app.control(dict(op="resume"))
        self.wait()
        self.assertEqual([s for s, _ in self.calls], ["third", "first"])
        self.assertFalse(list((self.base / "input").iterdir()))

    def test_retry_incomplete_batch(self):
        def partial(key, cfg, files, tick, record):
            self.process(key, cfg, files[:1], tick, record)
            raise ValueError("fake failure")

        with patch.object(app, "process", partial):
            a = self.submit("failed", 3)
            self.wait()
        self.assertEqual(len(list((self.base / "input").glob("*.png"))), 2)
        self.assertTrue(app.job["state"] == "error")
        app.control(dict(op="retry", id=a))
        self.wait()
        self.assertEqual(len(self.calls), 3)
        self.assertEqual(len({p for _, p in self.calls}), 3)
        self.assertFalse(list((self.base / "input").iterdir()))

    def test_append_while_busy_and_cancel_current(self):
        entered = threading.Event()
        release = threading.Event()

        def hold(key, cfg, files, tick, record):
            if cfg["prompt"] == "busy":
                entered.set()
                release.wait(3)
                tick("still active", 0, 0)
            self.process(key, cfg, files, tick, record)

        with patch.object(app, "process", hold):
            self.submit("busy")
            self.assertTrue(entered.wait(2))
            self.submit("next")
            self.assertEqual(len(self.queue.waiting), 1)
            with self.assertRaises(ValueError):
                app.begin(dict(action="install", key="fast"))
            app.stop.set()
            release.set()
            self.wait()
        self.assertEqual([s for s, _ in self.calls], ["next"])
        self.assertEqual(
            [t.result["state"] for t in self.queue.history], ["success", "cancelled"]
        )

    def test_bound_and_ownership(self):
        app.control(dict(op="pause"))
        for i in range(12):
            app.begin(dict(action="run", key="anime"))
        with self.assertRaises(ValueError):
            app.begin(dict(action="run", key="anime"))
        self.assertEqual(len(self.queue.waiting), 12)

    def test_release_vram_only_stops_selected_job(self):
        entered, release = threading.Event(), threading.Event()

        def hold(key, cfg, files, tick, record):
            entered.set()
            release.wait(3)
            tick("running", 0, 0)

        with patch.object(app, "process", hold):
            ident = self.submit("active")
            self.assertTrue(entered.wait(2))
            self.submit("waiting")
            with self.assertRaises(ValueError):
                app.release_vram("different")
            self.assertFalse(self.queue.paused)
            self.assertFalse(app.stop.is_set())
            state = app.release_vram(ident)
            self.assertTrue(state["queue"]["paused"])
            release.set()
            self.wait()
        self.assertEqual(app.job["state"], "cancelled")
        self.assertEqual(len(self.queue.waiting), 1)
        app.control(dict(op="resume"))
        self.wait()
        self.assertEqual([s for s, _ in self.calls], ["waiting"])
