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

        picker = page.locator("#drawing-model")
        prompt = page.locator("#mica-prompt")
        choice = page.get_by_label("图片尺寸", exact=True)
        status = page.locator(".projectBar>small")
        check = page.locator(".modelPicker input")
        expect(picker).to_have_value("krea")
        click("确认使用 Krea")
        click("本窗口确认使用")
        expect(check).to_be_checked()
        for i in range(80):
            (app.MODELS / "checkpoints" / f"本地-{i:03}.safetensors").write_bytes(
                b"fixture"
            )
        page.locator(".modelActions button").last.click()
        expect(picker.locator("option")).to_have_count(87)
        prompt.fill("新草稿")
        expect(status).to_have_text("草稿已保存")
        page.reload()
        click("恢复草稿")
        expect(prompt).to_have_value("新草稿")
        expect(check).not_to_be_checked()
        check.check()
        picker.select_option("anime")
        with page.expect_file_chooser() as pick:
            click("导入参考图")
        pick.value.set_files(ROOT / "ui/before.png")
        page.locator(".crop img").first.wait_for()
        choice.select_option("512×512")
        click("局部重绘")
        page.locator('[aria-label="绘制选区"]').click()
        page.once("dialog", lambda d: d.dismiss())
        page.keyboard.press("Escape")
        click("使用选区")
        paint = page.locator(".paintPreview")
        paint.wait_for()
        page.once("dialog", lambda d: d.dismiss())
        choice.select_option("768×768")
        expect(choice).to_have_value("512×512")
        expect(paint).to_be_visible()
        page.once("dialog", lambda d: d.dismiss())
        page.get_by_label("移除参考图").click()
        expect(paint).to_be_visible()
        for i in [1, 2, 3, 4, 5, 79]:
            picker.select_option(f"local:本地-{i:03}.safetensors")
        picker.select_option("anime")
        expect(paint).to_be_visible()
        page.keyboard.press("Control+s")
        field = page.get_by_label("工程名称")
        field.fill("原工程")
        field.press("Enter")
        expect(page.locator(".projectTabs button")).to_have_text("原工程")
        picker.select_option("krea")
        expect(check).to_be_checked()
        prompt.fill("Krea改动")
        page.keyboard.press("Control+s")
        expect(status).to_have_text("已保存")
        with app.db() as c:
            assert not app.projects.items(c, True)
            assert len(app.projects.items(c)) == 1
        page.reload()
        click("原工程")
        expect(prompt).to_have_value("Krea改动")
        picker.select_option("anime")
        expect(paint).to_be_visible()
        expect(choice).to_have_value("512×512")
        expect(status).to_have_text("已保存")

        def read():
            with app.db() as c:
                return c.execute(
                    "SELECT rev,body,previous FROM projects WHERE draft=0"
                ).fetchall()

        original = read()
        click("作品")
        for idx in [0, 1]:
            page.locator(".gallery > div > button").nth(idx).click()
            expect(page.locator("dialog.artPreview img")).to_be_visible()
            click("返回作品")
            assert read() == original
        page.locator(".gallery > div > button").first.click()
        click("在新画布编辑")
        expect(prompt).to_have_value("gallery2")
        prompt.fill("新画布内容")
        expect(status).to_have_text("草稿已保存")
        assert read() == original
        click("原工程")
        expect(paint).to_be_visible()
        expect(prompt).to_have_value("Krea改动")
        for w, h in [(1366, 768), (1024, 600), (824, 540), (390, 740)]:
            page.set_viewport_size(dict(width=w, height=h))
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            for button in (picker, page.locator("aside .renderBottom .primary")):
                button.scroll_into_view_if_needed()
                assert button.evaluate(
                    """b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}"""
                ), w
        assert not errors, errors
        browser.close()
        server.shutdown()
        print(
            "PASS draft, consent, 80 names, 6 switches, mask cancel, Ctrl+S, reload, gallery isolation, desktop and mobile"
        )


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as td:
        check(Path(td))
