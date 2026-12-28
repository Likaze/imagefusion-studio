"""Real browser, two service lifetimes. Redirect only the OS window opener to Playwright."""

from contextlib import contextmanager
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BOOT = """
import sys
sys.path.insert(0, 'engine')
import app, desktop
def open_window(base,url,desktop):
    with (base / 'opened.txt').open('a') as log:
        log.write('D' if desktop else 'B')
desktop.launch_window = open_window
app.main()
"""
PYTHON = [sys.executable, "-I", "-B", "-u", "-X", "utf8"]


@contextmanager
def owner(root):
    proc = subprocess.Popen(
        PYTHON + ["-c", BOOT, "--desktop"],
        cwd=root,
        stdout=subprocess.PIPE,
        encoding="utf-8",
    )
    try:
        url = proc.stdout.readline().strip()
        assert url.startswith("http://127.0.0.1:")
        assert (root / "data/session.txt").read_text() == url
        yield proc, url
        assert proc.wait(12) == 0
        assert not (root / "data/session.txt").exists()
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        proc.stdout.close()


def open_page(browser, url):
    page = browser.new_page()
    page.set_default_timeout(10000)
    page.goto(url)
    page.locator(".brand").wait_for()
    assert "ImageFusion Studio" in page.title()
    return page


def run():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        root = Path(tmp) / "IFS 重启"
        for folder in ("engine", "ui"):
            shutil.copytree(
                ROOT / folder,
                root / folder,
                ignore=shutil.ignore_patterns("__pycache__"),
            )
        (root / "data").mkdir()
        (root / "data/session.txt").write_text("http://127.0.0.1:1/#" + "a" * 48)
        browser = pw.chromium.launch(
            executable_path=os.getenv("MICA_TEST_BROWSER") or None, headless=True
        )
        with owner(root) as (proc, url):
            first = open_page(browser, url)
            first.close()
            again = subprocess.run(
                PYTHON + ["engine/app.py", "--desktop"],
                cwd=root,
                timeout=7,
                capture_output=True,
                encoding="utf-8",
                check=True,
            )
            assert again.stdout.strip() == url
            second = open_page(browser, url)
            second.reload()
            second.locator(".brand").wait_for()
            second.wait_for_timeout(5500)
            assert proc.poll() is None
            second.close()
        assert (root / "data/opened.txt").read_text() == "DD"
        with owner(root) as (proc, other):
            assert other != url
            page = open_page(browser, other)
            page.get_by_title("设置与硬件").click()
            page.get_by_role("button", name="退出工作室").click()
            page.get_by_role("button", name="确认退出").click()
        browser.close()
        print(
            "PASS stale session, rapid reopen, reload, last window close, fresh launch, explicit quit"
        )


if __name__ == "__main__":
    run()
