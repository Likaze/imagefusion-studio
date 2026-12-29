"""Clean-room ZIP verification. On Windows use the shipped interpreter."""

from pathlib import Path
import json
import hashlib
import subprocess
import sys
import tempfile
import zipfile
from urllib.request import build_opener, ProxyHandler, Request

ROOT = Path(__file__).resolve().parents[1]


def verify():
    version = json.loads((ROOT / "package.json").read_text())["version"]
    archive = ROOT / f"ImageFusion-Studio-{version}-win64.zip"
    with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(archive) as z:
        entries = z.namelist()
        assert z.testzip() is None
        assert len(entries) == len(set(entries))
        assert all(
            s.startswith("ImageFusion/")
            and not s.startswith(("ImageFusion/data/", "ImageFusion/node_modules/"))
            and ".." not in Path(s).parts
            for s in entries
        )
        rows = z.read("ImageFusion/checksums.txt").decode().splitlines()
        assert len(rows) == len(entries) - 1
        for row in rows:
            digest, name = row.split("  ", 1)
            assert (
                hashlib.sha256(z.read("ImageFusion/" + name)).hexdigest() == digest
            ), name
        assert all(
            "ImageFusion/" + f in entries
            for f in (
                "ImageFusion.exe",
                "WebView2Loader.dll",
                "licenses/WebView2.txt",
                "tools/window.cpp",
                "Start.cmd",
                "Migrate.cmd",
                "Check.cmd",
                "ui/app.js",
                "ui/before.png",
                "ui/after.png",
                "docs/studio.png",
                "docs/compare.png",
                "engine/krea.json",
                "src/Krea.tsx",
                "engine/metrics.py",
                "engine/desktop.py",
                "engine/composite.py",
                "src/Words.tsx",
                "src/Pick.tsx",
                "python/python.exe",
                "licenses/PatchPick.txt",
            )
        )
        z.extractall(tmp)
        cwd = Path(tmp) / "ImageFusion"
        exe = (
            str(cwd / "python" / "python.exe")
            if sys.platform == "win32"
            else sys.executable
        )
        proc = subprocess.Popen(
            [exe, "-I", "-B", "-X", "utf8", "engine/app.py", "--headless"],
            cwd=cwd,
            stdout=subprocess.PIPE,
            text=True,
            encoding="utf-8",
        )
        try:
            home, token = proc.stdout.readline().strip().split("#")
            local = build_opener(ProxyHandler({}))

            def call(name, data=None):
                req = Request(home + name, data=data, headers={"X-Mica": token})
                with local.open(req, timeout=15) as r:
                    return json.load(r)

            state = call("state")
            assert (
                not state["gallery"]
                and not state["runtime"]
                and not state["pro"]
                and not state["runs"]
            )
            assert not any(p["ready"] for p in state["packs"].values())
            assert call("presets") == []
            assert call("mode", b'{"pro":true}')["pro"]
            assert call("state")["pro"]
            call("quit", b"{}")
            assert proc.wait(timeout=10) == 0
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()
            proc.stdout.close()
        if sys.platform == "win32":
            subprocess.run(
                [exe, "-I", "-B", "-X", "utf8", "tools/native_smoke.py"],
                cwd=cwd,
                check=True,
                timeout=120,
            )
    print(
        f"PASS {len(entries)} entries, clean portable service, offline first launch, settings and shutdown. Host: {sys.platform}"
    )


if __name__ == "__main__":
    verify()
