"""Bounded, local task statistics. Never record prompts, image names, paths or seeds."""

import json
import sys
import threading
import time
import sqlite3


def prepare(conn):
    conn.execute(
        "CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, stats TEXT NOT NULL)"
    )


def recent(conn):
    return [
        json.loads(row[0])
        for row in conn.execute("SELECT stats FROM runs ORDER BY id DESC LIMIT 10")
    ]


class Meter:
    def __init__(self, machine, data):
        self.machine = machine
        self.stop = threading.Event()
        self.start = time.monotonic()
        self.snapshot = dict(
            version="2.1.4",
            key=data["key"],
            started=int(time.time()),
            samples=0,
            gpuSamples=0,
            retry=False,
            windows=sys.platform == "win32",
            mode="tiles"
            if data.get("refine")
            else "mask"
            if data.get("mask")
            else "image"
            if data.get("staged")
            else "text",
        )
        # No filenames, local checkpoints, prompts or user-defined identifiers.
        guide = data.get("guide") or {}
        shape = data.get("shape")
        if (isinstance(guide, dict) and not guide.get("checkpoint") and
                isinstance(shape, list) and len(shape) == 2 and
                all(type(n) is int for n in shape) and data["key"] in ("anime", "krea")):
            variant = guide.get("variant", data["key"])
            if variant in ("anime", "krea", "kreaInt8", "kreaFP8", "kreaFP8Plain", "kreaMX", "kreaBF16"):
                self.snapshot.update(variant=variant, shape=shape, refs=len(data.get("staged") or []),
                                     control=bool(guide.get("control")), adapter=bool(guide.get("adapter")),
                                     styleRef=bool(guide.get("styleRef")))
        self.thread = None

    def sample(self):
        hw = self.machine()
        stat = self.snapshot
        if hw.get("ram") and 0 <= hw.get("free", -1) <= hw["ram"]:
            stat["samples"] += 1
            stat["ram"] = hw["ram"]
            stat["ramPeak"] = max(stat.get("ramPeak", 0), hw["ram"] - hw["free"])
        if hw.get("vram") and 0 <= hw.get("vfree", -1) <= hw["vram"]:
            stat["gpuSamples"] += 1
            stat["gpu"] = str(hw.get("gpu", ""))[:100]
            stat["vram"] = hw["vram"]
            stat["vramPeak"] = max(stat.get("vramPeak", 0), hw["vram"] - hw["vfree"])

    def watch(self):
        while not self.stop.is_set():
            try:
                self.sample()
            except (KeyError, ValueError, OSError, TypeError):
                pass
            self.stop.wait(1.5)

    def __enter__(self):
        if self.snapshot["windows"]:
            self.thread = threading.Thread(target=self.watch, daemon=True)
            self.thread.start()
        return self

    def __exit__(self, *exc):
        self.snapshot["duration"] = round(time.monotonic() - self.start, 2)
        self.stop.set()
        if self.thread:
            self.thread.join(timeout=0.2)

    def store(self, db, result, count, retried):
        stats = dict(self.snapshot, state=result, completed=count, retry=retried)
        try:
            with db() as conn:
                conn.execute("INSERT INTO runs(stats) VALUES(?)", (json.dumps(stats),))
                conn.execute(
                    "DELETE FROM runs WHERE id NOT IN (SELECT id FROM runs ORDER BY id DESC LIMIT 10)"
                )
        except sqlite3.Error:
            # Diagnostic logging must never turn a successful render into a failed one.
            pass
