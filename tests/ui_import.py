"""Check SDXL import with a synthetic header, without model downloads."""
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

        from test_model_library import fixture
        click("添加模型")
        upload=page.locator(".importModel input[type=file]")
        def submit(keys):
            upload.set_input_files(dict(name="demo.safetensors",mimeType="application/octet-stream",buffer=fixture(keys)))
            click("检查并复制到模型库")
        submit(["lora_up.weight"])
        expect(page.locator(".importModel [role=status]")).to_contain_text("LoRA")
        page.on("dialog",lambda d:d.accept())
        submit(["unknown"])
        expect(page.locator(".importModel")).to_have_count(0)
        picker=page.locator("#drawing-model")
        picker.select_option("local:demo.safetensors")
        expect(picker).to_have_value("local:demo.safetensors")
        assert not errors, errors
        browser.close()
        server.shutdown()
        print("PASS model import, LoRA rejection and model selection")

if __name__=="__main__":
    with tempfile.TemporaryDirectory() as td:
        check(Path(td))
