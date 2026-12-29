"""Run in an isolated fresh studio and compare exact PNG bytes from two save paths."""

import os
from pathlib import Path
import tempfile
import sys
import threading
import json
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
import app, install, run, composite


def check(base):
    for m in (app, install, run):
        m.BASE = base
        m.MODELS = base / "models"
    install.CACHE = base / "downloads"
    app.prepare()
    with (
        app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = pw.chromium.launch(
            executable_path=os.getenv("MICA_TEST_BROWSER") or None, headless=True
        )
        page = b.new_page(viewport=dict(width=1366, height=768), accept_downloads=True)
        page.set_default_timeout(7000)
        # Mirror only the WebView2 outbound state channel.
        page.add_init_script("""
        window.chrome ??= {};
        window.hostMessages = [];
        window.chrome.webview = {postMessage: value => window.hostMessages.push(value)};
        """)
        errors = []
        home = f"http://127.0.0.1:{server.server_port}/"
        page.on("pageerror", lambda e: errors.append(str(e)))

        def guard(route):
            if route.request.url.startswith(
                ("http:", "https:")
            ) and not route.request.url.startswith(home):
                errors.append(route.request.url)
                return route.abort()
            route.continue_()

        page.route("**/*", guard)
        dlg = page.locator("dialog.mix")

        def hit(t):
            dlg.get_by_text(t, exact=True).first.click()

        def open_mix():
            page.locator(".pickTrigger").click()
            dlg.locator(".mixSource").first.wait_for()

        def stroke():
            c = dlg.locator('canvas[aria-label="合成画布"]')
            r = c.bounding_box()
            page.mouse.move(r["x"] + 0.33 * r["width"], r["y"] + 0.5 * r["height"])
            page.mouse.down()
            page.mouse.move(
                r["x"] + 0.72 * r["width"], r["y"] + 0.58 * r["height"], steps=9
            )
            page.mouse.up()

        try:
            page.goto(home + "#" + app.KEY)

            def tap(txt):
                page.get_by_text(txt, exact=True).first.click()

            tap("增强")
            expect(page.locator(".frame .tag.l")).to_have_text("输入图")
            expect(page.locator(".frame .tag.r")).to_have_text("超分 2×")
            page.wait_for_function("hostMessages.includes('idle')")
            with page.expect_file_chooser() as select:
                page.keyboard.press("Control+o")
            select.value.set_files([])
            with page.expect_download() as output:
                page.keyboard.press("Control+s")
            assert (
                output.value.path().read_bytes() == (ROOT / "ui/after.png").read_bytes()
            )
            tap("创作")
            page.get_by_label("绘画模型", exact=True).select_option("anime")
            tap("中文选词")
            tap("海边电车")
            tap("雪山")
            tap("接着选画风")
            tap("返回选词")
            expect(page.get_by_text("海边电车", exact=True)).to_have_attribute(
                "aria-pressed", "true"
            )
            tap("接着选画风")
            tap("透明水彩")
            tap("应用画风")
            assert "a red coastal train" in page.locator("#mica-prompt").input_value()
            tap("撤销上次填入")
            assert not page.locator("#mica-prompt").input_value()
            tap("增强")
            tap("用作参考")
            page.locator(".art .crop img").first.wait_for()
            tap("增强")
            tap("用作参考")
            page.locator(".modal").get_by_text("取消", exact=True).click()
            tap("提取描述")
            page.locator(".reader .photo").wait_for()
            tap("只借光影与配色")
            assert page.locator("#mica-prompt").input_value()
            page.get_by_label("移除参考图").click()
            tap("增强")
            open_mix()
            expect(dlg.locator(".mixSource")).to_have_count(2)
            hit("候选图")
            hit("合成图")
            stroke()
            page.wait_for_function("hostMessages.at(-1) === 'dirty'")
            expect(dlg.get_by_text("存入作品")).to_be_enabled()
            hit("来源图")
            page.keyboard.press("Control+z")
            expect(dlg.get_by_text("存入作品")).to_be_disabled()
            page.keyboard.press("Control+y")
            hit("还原笔")
            stroke()
            expect(dlg.get_by_text("存入作品")).to_be_disabled()
            page.keyboard.press("Control+z")
            hit("取用笔")
            page.keyboard.down("Space")
            expect(
                dlg.get_by_role("button", name="候选图", exact=True)
            ).to_have_attribute("aria-pressed", "true")
            page.keyboard.up("Space")
            hit("差异图")
            dlg.get_by_label("黑底").click()
            dlg.get_by_label("100% 查看").click()
            hit("适应")
            with page.expect_file_chooser() as chooser:
                hit("添加改图")
            chooser.value.set_files(ROOT / "ui/before.png")
            expect(dlg.locator(".mixError")).to_contain_text("同尺寸")
            with page.expect_file_chooser() as chooser:
                hit("添加改图")
            chooser.value.set_files(ROOT / "ui/after.png")
            expect(dlg.locator(".mixSource")).to_have_count(3)
            hit("还原笔")
            hit("取用笔")
            expect(dlg.locator(".mixSource").nth(2)).to_have_attribute(
                "aria-pressed", "true"
            )
            hit("图层与对齐")
            dlg.get_by_label("混合模式").select_option("滤色")
            dlg.get_by_label("新笔迹与下方蒙版叠加").check()
            with page.expect_download() as layer_download:
                hit("保存图层 .ifs")
            archive = base / "test.ifs"
            layer_download.value.save_as(archive)
            dlg.get_by_label("混合模式").select_option("正常")
            page.once("dialog", lambda d: d.accept())
            with page.expect_file_chooser() as select_file:
                hit("打开工程")
            select_file.value.set_files(archive)
            expect(dlg.get_by_label("混合模式")).to_have_value("滤色")
            expect(dlg.get_by_label("新笔迹与下方蒙版叠加")).to_be_checked()
            hit("图层与对齐")
            hit("来源图")
            hit("存入作品")
            expect(dlg.locator(".mixSave")).to_contain_text("已存入作品 · 回读通过")
            page.wait_for_function("hostMessages.at(-1) === 'clean'")
            entry = app.gallery()[0]
            assert entry["key"] == "mix"
            saved = (base / "output" / entry["file"]).read_bytes()
            assert composite.inspect_png(saved) == [1536, 1034]
            with page.expect_download() as dl:
                hit("导出 PNG")
            assert dl.value.path().read_bytes() == saved
            hit("合成图")
            page.keyboard.press("Escape")
            page.get_by_text("作品", exact=True).click()
            thumb = page.locator(".gallery img").first
            thumb.wait_for()
            assert thumb.evaluate(
                "async e=>{await e.decode();return e.naturalWidth<=448 && e.naturalWidth>0}"
            )
            page.locator(".gallery>div").filter(has_text="局部合成").locator(
                "button"
            ).first.click()
            tap("打开增强")
            page.get_by_text(entry["file"], exact=True).wait_for()
            open_mix()
            expect(dlg.locator(".mixSource")).to_have_count(1)
            expect(dlg.locator(".mixSource")).to_contain_text("原始像素")
            dlg.locator("input[type=file][accept='image/png']").set_input_files(
                ROOT / "ui/after.png"
            )
            expect(dlg.locator(".mixSource")).to_have_count(2)
            stroke()
            page.keyboard.press("Escape")
            hit("继续编辑")
            hit("局部取用")
            hit("放弃修改")
            page.locator("button[title=切换深色]").click()
            page.get_by_text("重新查看示例", exact=True).click()
            open_mix()
            dlg.get_by_label("从作品添加版本").select_option(entry["file"])
            expect(dlg.locator(".mixSource")).to_have_count(3)
            for width, height in ((1280, 720), (900, 640), (390, 844)):
                page.set_viewport_size(dict(width=width, height=height))
                page.wait_for_timeout(140)
                assert dlg.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
                assert dlg.locator(".mixArea").bounding_box()["height"] > 130
                assert dlg.locator(".mixPanel").evaluate(
                    "e=>e.scrollWidth<=e.clientWidth+1"
                )
            assert not errors, errors
            print(
                "PASS import, brush/restore, source map, export readback, save/reopen, history, dark, phone and offline"
            )
        except Exception:
            print(errors, page.locator("body").inner_text()[-680:])
            raise
        finally:
            b.close()
            server.shutdown()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d:
        check(Path(d))
