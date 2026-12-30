"""Isolated browser regression for model switching, previews and draft recovery."""

from pathlib import Path
import json, os, shutil, sys, tempfile, threading
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
import app, install, run


def check(base):
    for mod in (app, install, run):
        mod.BASE = base
        mod.MODELS = base / "models"
    install.CACHE = base / "downloads"
    app.prepare()
    with app.db() as c:
        for i in [1, 2]:
            name = f"Mica_0000{i}_.png"
            shutil.copyfile(ROOT / "ui/before.png", base / "output" / name)
            c.execute(
                "INSERT INTO art VALUES (?,?)",
                (
                    name,
                    json.dumps(
                        dict(
                            key="anime",
                            shape=[768, 768],
                            seed=i,
                            draft="gallery" + str(i),
                        )
                    ),
                ),
            )
    with (
        app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv("MICA_TEST_BROWSER") or None, headless=True
        )
        page = browser.new_page(viewport={"width": 1366, "height": 768}, locale="zh-CN")
        page.set_default_timeout(4800)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://127.0.0.1:%d/#%s" % (server.server_port, app.KEY))

        def click(s):
            page.get_by_text(s, exact=True).first.click()

        click("作品")
        cards = page.locator(".gallery > div")
        expect(cards).to_have_count(2)
        page.once("dialog", lambda d: d.dismiss())
        cards.first.get_by_title("删除作品").click()
        assert len(app.gallery()) == 2
        cards.first.get_by_title("预览作品").click()
        page.locator("dialog.artPreview img").wait_for()
        page.once("dialog", lambda d: d.accept())
        page.locator("dialog.artPreview .deleteArt").click()
        expect(cards).to_have_count(1)
        expect(page.locator("dialog.artPreview")).to_have_count(0)
        assert app.gallery()[0]["file"] == "Mica_00001_.png"
        page.reload()
        click("作品")
        expect(cards).to_have_count(1)
        page.once("dialog", lambda d: d.accept())
        cards.first.get_by_title("删除作品").click()
        expect(cards).to_have_count(0)
        assert not app.gallery()
        assert len(list((base / "trash").glob("*.png"))) == 2
        click("撤销删除")
        expect(cards).to_have_count(1)
        page.reload()
        click("作品")
        click("回收站")
        expect(cards).to_have_count(1)
        cards.first.get_by_text("恢复作品").click()
        expect(cards).to_have_count(0)
        click("返回作品")
        expect(cards).to_have_count(2)
        assert len(app.gallery()) == 2
        assert not errors, errors
        browser.close()
        server.shutdown()
        print("PASS gallery cancel, delete via preview, reload, delete via card, trash")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as td:
        check(Path(td))
