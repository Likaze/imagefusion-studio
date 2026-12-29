"""Local preferences and declarative workflow exchange, no engine or download."""

import os
from pathlib import Path
import sys
import threading
import tempfile
import json
from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import app, install, run


def check(base):
    for m in (app, install, run):
        m.BASE = base
        m.MODELS = base / "models"
    install.CACHE = base / "cache"
    app.prepare()
    with (
        app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv("MICA_TEST_BROWSER") or None, headless=True
        )
        p = browser.new_page(viewport={"width": 1366, "height": 768})
        p.set_default_timeout(6000)
        p.goto("http://127.0.0.1:%d/#%s" % (server.server_port, app.KEY))

        def click(text):
            p.get_by_text(text, exact=True).first.click()

        try:
            p.get_by_title("设置与硬件").click()
            p.get_by_label("Language", exact=True).select_option("en")
            expect(p.locator("html")).to_have_attribute("lang", "en")
            p.reload()
            click("Create")
            expect(p.locator("#drawing-model")).to_have_value("krea")
            p.locator("#mica-prompt").fill("作品")
            click("Presets")
            item = dict(
                format="imagefusion.workflows/1",
                workflows=[
                    dict(
                        name="Sample",
                        recipe=dict(key="krea", shape=[768, 768], draft="Sky"),
                    )
                ],
            )
            with p.expect_file_chooser() as fc:
                click("Import workflow")
            fc.value.set_files(
                dict(
                    name="sample.json",
                    mimeType="application/json",
                    buffer=json.dumps(item).encode(),
                )
            )
            with p.expect_download() as dl:
                click("Export workflow")
            assert (
                json.loads(dl.value.path().read_text())["workflows"][0]["recipe"][
                    "draft"
                ]
                == "Sky"
            )
            p.keyboard.press("Escape")
            p.get_by_title("Settings & hardware").click()
            p.get_by_label("Language", exact=True).select_option("ja")
            expect(p.locator("html")).to_have_attribute("lang", "ja")
            p.keyboard.press("Escape")
            expect(p.locator("#mica-prompt")).to_have_value("作品")
            expect(p.get_by_text("画像生成", exact=True)).to_be_visible()
            print(
                "PASS language persistence, workflow pack round trip and unchanged user text"
            )
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d:
        check(Path(d))
