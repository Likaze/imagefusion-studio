"""Run delayed local image tasks against the real UI and a temporary SQLite database."""
from pathlib import Path
import json, os, shutil, sys, tempfile, threading
from unittest.mock import patch
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
import app
import install
import run


def smoke(base: Path):
    for module in (app, install, run):
        module.BASE = base
        module.MODELS = base / "models"
    install.CACHE = base / "cache"
    app.prepare()
    (app.MODELS / "checkpoints" / "local-test.safetensors").write_bytes(b"fixture")
    jobs = []
    resume = threading.Event()
    (app.MODELS / "ipadapter" / "a.safetensors").write_bytes(b"fixture")

    def process(key, config, files, tick, record):
        assert key == "anime" and len(files) == 1 and files[0]
        jobs.append(config.copy())
        if not resume.wait(20):
            raise RuntimeError("Timed out")
        out = f"Mica_{len(jobs):05d}_.png"
        shutil.copyfile(files[0], base / "output" / out)
        record(out, {**config, "inputSize": [512, 512], "seed": 1})

    status = app.status

    def state():
        data = status()
        data["runtime"] = True
        data["packs"]["anime"]["ready"] = True
        return data

    with (
        patch.object(app, "process", process),
        patch.object(app, "status", state),
        app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            headless=True, executable_path=os.getenv("MICA_TEST_BROWSER") or None
        )
        page = browser.new_page(viewport={"width": 1366, "height": 768})
        page.set_default_timeout(6500)
        errors = []
        home = f"http://127.0.0.1:{server.server_port}/"
        page.on("pageerror", lambda e: errors.append(str(e)))

        def guard(route):
            if route.request.url.startswith(
                ("http:", "https:")
            ) and not route.request.url.startswith(home):
                errors.append("Unexpected external request")
                return route.abort()
            route.continue_()

        page.route("**/*", guard)

        def click(text):
            page.get_by_text(text, exact=True).first.click()


        def draft():
            with app.db() as c:
                return json.loads(c.execute("SELECT body FROM projects ORDER BY rowid DESC LIMIT 1").fetchone()[0])

        try:
            page.goto(home + "#" + app.KEY)
            page.locator("#drawing-model").select_option("anime")
            prompt = page.locator("#mica-prompt")
            prompt.fill("ORIGINAL A")
            with page.expect_file_chooser() as pick:
                click("导入参考图")
            pick.value.set_files(ROOT / "ui/before.png")
            page.locator(".crop img").first.wait_for()
            click("开始创作")
            for _ in range(50):
                if jobs:
                    break
                page.wait_for_timeout(100)
            assert jobs[0]["draft"] == "ORIGINAL A"
            with page.expect_file_chooser() as pick:
                click("更换参考图")
            pick.value.set_files(ROOT / "ui/after.png")
            prompt.fill("DIFFERENT B")
            page.wait_for_timeout(1800)
            assert draft()["recipe"]["draft"] == "DIFFERENT B"
            resume.set()
            expect(page.get_by_text("上一张已保存到作品，当前画布未改变")).to_be_visible(timeout=9000)
            page.wait_for_timeout(750)
            assert not draft().get("art") and not page.locator(".createdImage").count()
            assert app.gallery()[0]["draft"] == "ORIGINAL A"
            page.locator(".advanced > summary").click()
            page.locator(".guidance summary").filter(has_text="参考控制").click()
            page.get_by_label("IP-Adapter",exact=True).select_option("a.safetensors")
            prompt.fill("draft C")
            expect(page.locator(".projectBar>small")).to_have_text("草稿已保存")
            assert draft()["recipe"]["draft"] == "draft C"
            assert draft()["recipe"]["guide"]["adapter"] == "a.safetensors"
            page.reload()
            click("恢复草稿")
            expect(prompt).to_have_value("draft C")
            expect(page.locator(".missingParts")).to_contain_text("CLIP Vision")
            click("作品")
            page.locator(".gallery > div").first.get_by_title("预览作品").click()
            click("在新画布编辑")
            expect(prompt).to_have_value("ORIGINAL A")
            expect(page.locator(".createdImage img").first).to_be_visible()
            assert draft()["recipe"]["draft"] in ("draft C", "ORIGINAL A")
            page.wait_for_timeout(1300)
            doc = draft()
            with app.db() as c:
                assert run.validate_png(c.execute("SELECT png FROM project_images WHERE id=?", (doc["image"],)).fetchone()[0]) == [768,517]
            assert not errors, errors
            print("PASS delayed result isolation, incomplete adapter autosave, restart and reference restoration")
        finally:
            resume.set()
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as td:
        smoke(Path(td))
