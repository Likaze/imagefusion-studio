"""Test model-specific controls, real image import, and work graph export, offline."""
import json
import os
import sys
import tempfile
import threading
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright, expect
from test_release import png

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
import app, install, run


def check(base):
    for mod in (app, install, run):
        mod.BASE = base
        mod.MODELS = base / "models"
    install.CACHE = base / "cache"
    app.prepare()
    (app.MODELS / "checkpoints" / "example.safetensors").write_bytes(b"fixture")
    with app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv("MICA_TEST_BROWSER") or None)
        page = browser.new_page(viewport={"width": 1366, "height": 768}, locale="zh-CN")
        page.set_default_timeout(7000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"http://127.0.0.1:{server.server_port}/#{app.KEY}")
        def click(s):
            page.get_by_text(s, exact=True).first.click()

        def upload(files):
            with page.expect_file_chooser() as choice:
                click("批量导入")
            choice.value.set_files(files)

        picker = page.locator("#drawing-model")
        expect(picker).to_have_value("krea")
        for name in ["anime", "local:example.safetensors", "krea"]:
            picker.select_option(name)
            count = int(name != "krea")
            expect(page.get_by_text("导入参考图", exact=True)).to_be_visible()
            expect(page.get_by_text("负面提示词", exact=True)).to_have_count(count)
            expect(page.get_by_label("图片尺寸", exact=True).locator('option[value="512×512"]')).to_have_count(count)
        click("增强")
        sample = base / "test.png"
        sample.write_bytes(png(1206, 1484))
        upload([sample])
        field = page.locator("#scale-input")
        action = page.locator("aside button.primary")
        dims = page.locator(".dimensions b")
        expect(dims).to_have_text("2412 × 2968")
        for name in ("细节增强", "保真放大"):
            click(name)
            for label, target in (("2×", "2412 × 2968"), ("4×", "4824 × 5936")):
                click(label)
                expect(dims).to_have_text(target)
                expect(action).to_be_enabled()
            field.fill("2.25")
            expect(dims).to_have_text("2714 × 3339")
            expect(action).to_be_enabled()
            field.fill("12")
            expect(page.get_by_role("alert")).to_contain_text("16384")
            expect(action).to_be_disabled()
            field.fill("")
            expect(action).to_be_disabled()
            click("4×")
        click("细节增强")
        expect(field).to_have_value("4")
        page.get_by_title("设置与硬件").click()
        page.locator(".modeChoice button").filter(has_text="专业版").click()
        page.locator("button[aria-label=关闭]").first.click()
        page.locator(".flowLaunch").click()
        page.locator(".flowGroup").first.wait_for()
        expect(page.locator(".flowKnobs")).to_contain_text("色彩校正")
        expect(page.locator(".flowKnobs")).not_to_contain_text("缩放算法")
        with page.expect_download() as download:
            page.locator(".flowFooter button").filter(has_text="导出").click()
        with zipfile.ZipFile(download.value.path()) as archive:
            graph = json.loads(archive.read(next(n for n in archive.namelist() if n.endswith(".json"))))
            resize = next(n["inputs"] for n in graph.values() if n["class_type"] == "ImageScale")
            assert (resize["width"], resize["height"]) == (4824, 5936)
        page.get_by_label("关闭工作流").click()
        click("切到普通版")
        click("保真放大")
        page.locator(".flowLaunch").click()
        page.locator(".flowGroup").first.wait_for()
        expect(page.locator(".flowKnobs")).not_to_contain_text("色彩校正")
        expect(page.locator(".flowKnobs")).not_to_contain_text("缩放算法")
        page.get_by_label("关闭工作流").click()
        wide = base / "wide.png"
        wide.write_bytes(png(6000, 90))
        click("细节增强")
        upload([sample, wide])
        expect(page.get_by_role("alert")).to_contain_text("第 2 张")
        expect(action).to_be_disabled()
        field.fill("2")
        expect(action).to_be_enabled()
        for w in (1024, 1366, 1920):
            page.set_viewport_size({"width": w, "height": 768})
            assert page.locator(".factors").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        assert not errors, errors
        browser.close()
        server.shutdown()
        print("PASS model controls, presets, manual scale, workflow export and batch limits")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        check(Path(tmp))
