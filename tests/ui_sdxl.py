"""SDXL custom size and IP-Adapter groups with a local test image, no downloads or GPU calls."""
from pathlib import Path
import json, os, sys, tempfile, threading, zipfile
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
    for folder in ["ipadapter", "clip_vision"]:
        (app.MODELS / folder / f"{folder}.safetensors").write_bytes(b"fixture")
    with (
        app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv("MICA_TEST_BROWSER") or None, headless=True
        )
        page = browser.new_page(viewport={"width": 1366, "height": 768}, locale="zh-CN")
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://127.0.0.1:%d/#%s" % (server.server_port, app.KEY))

        def click(s):
            page.get_by_text(s, exact=True).first.click()

        def export():
            page.locator(".flowLaunch").click()
            page.locator(".flowGroup").first.wait_for()
            with page.expect_download() as d:
                click("导出工作流")
            with zipfile.ZipFile(d.value.path()) as z:
                graph = json.loads(z.read(next(f for f in z.namelist() if f.endswith(".json"))))
                nodes = {n["class_type"]:n["inputs"] for n in graph.values()}
                exports = {k for k in z.namelist() if k.startswith("input/")}
                referenced = {"input/"+n["inputs"]["image"] for n in graph.values()
                              if n["class_type"] in ("LoadImage", "LoadImageMask")}
                assert exports == referenced
                assert all(z.read(f).startswith(bytes([137])+b"PNG") for f in exports)
            page.get_by_label("关闭工作流").click()
            return nodes, graph

        picker = page.locator("#drawing-model")
        picker.select_option("anime")
        page.locator("#mica-prompt").fill("test portrait")
        expect(page.locator(".proMeta")).to_have_count(1)
        click("自定义尺寸")
        page.get_by_label("宽度 (px)", exact=True).fill("512")
        page.get_by_label("高度 (px)", exact=True).fill("1080")
        click("应用尺寸")
        size = page.get_by_label("图片尺寸", exact=True)
        expect(size).to_have_value("512×1080")
        with page.expect_file_chooser() as pick:
            click("导入参考图")
        pick.value.set_files([ROOT/"ui/before.png",ROOT/"ui/after.png"])
        thumbs = page.locator(".stylePhoto img")
        expect(thumbs).to_have_count(2)
        click("⇄ 横竖互换")
        expect(size).to_have_value("1080×512")
        click("⇄ 横竖互换")
        expect(size).to_have_value("512×1080")
        tiles = page.locator(".stylePhoto")
        tiles.first.drag_to(tiles.nth(1))
        expect(thumbs.first).to_have_attribute("alt", "after.png")
        page.get_by_label("向前移动 2",exact=True).click()
        expect(thumbs.first).to_have_attribute("alt", "before.png")
        with page.expect_file_chooser() as one:
            page.get_by_label("替换这张参考图 2",exact=True).click()
        one.value.set_files(ROOT / "docs/studio.png")
        expect(thumbs.nth(1)).to_have_attribute("alt", "studio.png")
        expect(thumbs.first).to_have_attribute("alt", "before.png")
        page.locator('button[title="设置与硬件"]').click()
        pro = page.locator(".modeChoice button").filter(has_text="专业版")
        pro.click()
        expect(pro).to_have_attribute("aria-pressed","true")
        page.locator("button[aria-label=关闭]").first.click()
        expect(page.locator(".stepCard")).to_have_count(3)
        click("切到普通版")
        expect(page.locator(".proMeta")).to_contain_text("24 步")
        node, graph = export()
        assert node["IPAdapterAdvanced"]["combine_embeds"]=="average"
        assert node["EmptyLatentImage"]["height"]==1080 and node["KSampler"]["steps"]==24
        assert len([n for n in graph.values() if n["class_type"]=="LoadImage"]) == 2
        click("切到专业版")
        click("光辉控制设置")
        page.locator(".guidance summary").filter(has_text="参考控制").click()
        page.get_by_label("多图融合方式").select_option("concat")
        page.locator(".boardPanel").get_by_text("完成",exact=True).click()
        click("切到普通版")
        with page.expect_file_chooser() as pick:
            page.get_by_label("添加人物参考图",exact=True).click()
        pick.value.set_files([ROOT/name for name in ["ui/before.png","docs/studio.png","docs/compare.png","docs/IFS-Models.png"]])
        expect(thumbs).to_have_count(6)
        expect(page.locator(".projectBar>small")).to_have_text("草稿已保存",timeout=15000)
        page.reload()
        click("恢复草稿")
        expect(thumbs).to_have_count(6)
        expect(size).to_have_value("512×1080")
        node, graph = export()
        assert node["IPAdapterAdvanced"]["combine_embeds"]=="concat"
        assert len([n for n in graph.values() if n["class_type"]=="ImageBatch"])==5
        assert len([n for n in graph.values() if n["class_type"]=="LoadImage"])==6
        page.get_by_label("移除人物参考图 2").click()
        expect(thumbs).to_have_count(5)
        picker.select_option("krea")
        expect(thumbs).to_have_count(0)
        picker.select_option("anime")
        expect(thumbs).to_have_count(5)
        assert not errors,errors
        browser.close()
        server.shutdown()
        print("PASS SDXL 512x1080, 2/6 refs, avg & concat, draft, mode and model switching")

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as td:
        check(Path(td))
