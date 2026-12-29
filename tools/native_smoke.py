"""Windows-only native smoke test. Use a fresh copy and only address its own HWND."""

import ctypes
import shutil
import subprocess
import sys
import tempfile
import time
from ctypes import wintypes
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
from desktop import NativeWindow


def smoke(root):
    u = ctypes.WinDLL("user32")
    callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    ready = []

    @callback
    def identify(hwnd, _):
        pid = wintypes.DWORD()
        handle = wintypes.HWND(hwnd)
        u.GetWindowThreadProcessId(handle, ctypes.byref(pid))
        if pid.value == host.process.pid:
            title = ctypes.create_unicode_buffer(120)
            u.GetWindowTextW(handle, title, len(title))
            if title.value == "ImageFusion Studio" and u.IsWindowVisible(handle):
                ready.append(handle)
        return True

    def until(check):
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline:
            assert host.process.poll() is None, (
                "WebView2 host exited before the UI was ready"
            )
            if check():
                return
            time.sleep(0.15)
        raise TimeoutError("WebView2 UI did not reach the expected state")

    proc = subprocess.Popen(
        [
            str(root / "python/python.exe"),
            "-I",
            "-B",
            "-X",
            "utf8",
            "engine/app.py",
            "--headless",
        ],
        cwd=root,
        stdout=subprocess.PIPE,
    )
    try:
        url = proc.stdout.readline().strip().decode("ascii")
        assert url.startswith("http://127.0.0.1:")
        host = NativeWindow(root, url)
        try:
            assert host.show()
            until(lambda: u.EnumWindows(identify, 0) and ready)
            assert len(ready) == 1
            hwnd = ready[0]
            u.ShowWindowAsync(hwnd, 6)
            until(lambda: u.IsIconic(hwnd))
            assert not host.show()
            until(lambda: not u.IsIconic(hwnd))
            u.PostMessageW(hwnd, 0x0010, 0, 0)
            assert host.process.wait(10) == 0
        finally:
            host.stop()
    finally:
        proc.kill()
        proc.wait()
        proc.stdout.close()


if __name__ == "__main__":
    if sys.platform != "win32":
        raise SystemExit("Requires Windows x64 and WebView2 Runtime")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        folder = Path(tmp) / "ImageFusion 桌面测试"
        folder.mkdir()
        for name in ("engine", "ui", "python"):
            shutil.copytree(ROOT / name, folder / name)
        for name in ("ImageFusion.exe", "WebView2Loader.dll"):
            shutil.copy2(ROOT / name, folder / name)
        smoke(folder)
        print("PASS native WebView2 first render, minimize, reactivate and close")
