"""Krea reference flows with a local test image, no downloads or GPU calls."""
from pathlib import Path
from unittest.mock import patch
import json, os, sys, tempfile, threading, zipfile
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
import app, install, run


def check(base, compact):
    for mod in (app, install, run):
        mod.BASE = base
        mod.MODELS = base / "models"
    install.CACHE = base / "downloads"
    app.prepare()
    (base / "mode.pro").touch()
    for i in range(5):
        (app.MODELS / "loras" / f"krea2_{i}.safetensors").write_bytes(b"fixture")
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
        expect(picker).to_have_value("krea")
        page.locator("#mica-prompt").fill("watercolor cat")
        click("自定义尺寸")
        width = page.get_by_label("宽度 (px)", exact=True)
        width.fill("1206")
        page.get_by_label("高度 (px)", exact=True).fill("1484")
        expect(page.get_by_text("应用尺寸", exact=True)).to_be_disabled()
        page.get_by_text("对齐到", exact=False).click()
        click("应用尺寸")
        size = page.get_by_label("图片尺寸", exact=True)
        expect(size).to_have_value("1208×1488")
        size.select_option("1920×1080")
        with page.expect_file_chooser() as pick:
            click("导入参考图")
        pick.value.set_files(ROOT / "ui/before.png")
        page.locator(".crop img").first.wait_for()
        expect(size).to_have_value("1920×1080")
        page.get_by_label("重绘强度", exact=True).press("ArrowLeft")
        node, graph = export()
        assert node["KSampler"]["denoise"] == 0.5
        encoder = "VAEEncodeTiled" if compact else "VAEEncode"
        latent = graph[str(node["KSampler"]["latent_image"][0])]
        assert latent["class_type"] == encoder, (encoder, latent["class_type"])
        assert node["VAEDecodeTiled"]["tile_size"] == (384 if compact else 512)
        assert node["ImageScale"]["width"] == 1920 and node["ImageScale"]["height"] == 1080
        page.locator(".advanced summary").click()
        expect(page.locator(".loraMix select")).to_have_count(5)
        for i in range(5):
            page.locator(".loraMix select").nth(i).select_option(f"krea2_{i}.safetensors")
        page.locator(".advanced summary").click()
        picker.select_option("kreaInt8")
        ref = page.get_by_label("参考方式")
        ref.select_option("style")
        expect(page.get_by_label("重绘强度", exact=True)).to_have_count(0)
        click("安装画风参考 LoRA · 457 MB")
        expect(page.locator(".files")).to_contain_text("krea2_style_reference.safetensors")
        page.keyboard.press("Escape")
        node, graph = export()
        assert "int8_convrot" in node["UNETLoader"]["unet_name"]
        assert node["FluxKontextMultiReferenceLatentMethod"]["reference_latents_method"]=="index_timestep_zero"
        assert len([n for n in graph.values() if n["class_type"]=="LoraLoaderModelOnly"]) == 6
        assert "TextEncodeQwenImageEditPlus" in node and node["KSampler"]["denoise"] == 1
        thumbs = page.locator(".stylePhoto img")
        with page.expect_file_chooser() as pick:
            page.get_by_label("添加画风参考图",exact=True).click()
        pick.value.set_files(ROOT / "ui/after.png")
        expect(thumbs).to_have_count(2)
        node, graph = export()
        assert "image2" in node["TextEncodeQwenImageEditPlus"]
        assert "image3" not in node["TextEncodeQwenImageEditPlus"]
        assert len([n for n in graph.values() if n["class_type"]=="LoadImage"]) == 2
        page.get_by_label("移除画风参考图 1").click()
        expect(thumbs).to_have_count(1)
        expect(thumbs.first).to_have_attribute("alt","after.png")
        page.get_by_label("移除画风参考图 1").click()
        with page.expect_file_chooser() as pick:
            click("导入参考图")
        pick.value.set_files([ROOT / name for name in ["ui/before.png","ui/after.png","docs/compare.png","docs/studio.png"]])
        expect(thumbs).to_have_count(4)
        node, graph = export()
        assert len([n for n in graph.values() if n["class_type"]=="ReferenceLatent"]) == 1
        for count, name in [(5,"docs/IFS-Models.png"),(6,"ui/after.png")]:
            with page.expect_file_chooser() as pick:
                page.get_by_label("添加画风参考图",exact=True).click()
            pick.value.set_files(ROOT/name)
            expect(thumbs).to_have_count(count)
            node, graph = export()
            assert len([n for n in graph.values() if n["class_type"]=="LoadImage"]) == count
            assert len([n for n in graph.values() if n["class_type"]=="ReferenceLatent"]) == count-3
        expect(ref).to_have_value("style")
        expect(page.locator(".morePhotos")).to_have_count(0)
        expect(page.get_by_text("3–6 张为实验模式",exact=False)).to_be_visible()
        picker.select_option("anime")
        expect(thumbs).to_have_count(0)
        picker.select_option("kreaInt8")
        expect(thumbs).to_have_count(6)
        expect(page.locator(".projectBar>small")).to_have_text("草稿已保存",timeout=15000)
        page.reload()
        click("恢复草稿")
        expect(ref).to_have_value("style")
        expect(picker).to_have_value("kreaInt8")
        picker.select_option("krea")
        expect(thumbs).to_have_count(6)
        node, graph = export()
        assert "nvfp4" in node["UNETLoader"]["unet_name"]
        assert len([n for n in graph.values() if n["class_type"]=="LoadImage"]) == 6
        assert "image3" in node["TextEncodeQwenImageEditPlus"]
        assert "ReferenceLatent" in node
        for index in [6,5,4]:
            page.get_by_label(f"移除画风参考图 {index}").click()
        expect(thumbs).to_have_count(3)
        node, graph = export()
        assert "image3" in node["TextEncodeQwenImageEditPlus"] and "ReferenceLatent" not in node
        page.once("dialog",lambda d:d.dismiss())
        ref.select_option("image")
        expect(thumbs).to_have_count(3)
        page.once("dialog",lambda d:d.accept())
        ref.select_option("image")
        click("局部重绘")
        page.locator('[aria-label="绘制选区"]').click()
        click("使用选区")
        page.locator(".paintPreview").wait_for()
        node, _ = export()
        assert "LoadImageMask" in node and "ImageCompositeMasked" in node
        assert "nvfp4" in node["UNETLoader"]["unet_name"]
        assert "TextEncodeQwenImageEditPlus" not in node
        assert not errors, errors
        browser.close()
        server.shutdown()
        print("PASS custom sizes, reference image, six LoRA nodes, INT8 style, 1–6 references, removal, draft, NVFP4 mask ZIP")


if __name__ == "__main__":
    # Exercise both graphs independently of available RAM on the CI runner.
    for compact in (False, True):
        with tempfile.TemporaryDirectory() as td, patch.object(app, "compact_mode", return_value=compact):
            check(Path(td), compact)
