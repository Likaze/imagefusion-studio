"""Optional local browser regression. Uses isolated files and no model downloads.

Install Playwright and its Chromium browser in a development environment.
Run python tests/ui_smoke.py or set MICA_TEST_BROWSER to a local Chromium.
The fixture simply returns its input to test UI state, never model quality.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import zipfile
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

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
    sent = []

    def process(key, config, files, tick, record):
        assert key == "anime" and len(files) == 1 and files[0]
        jobs.append(config.copy())
        if "_mask" in config:
            sent.extend(
                [files[0].read_bytes(), (base / "input" / config["_mask"]).read_bytes()]
            )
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

        def change_mode(name):
            page.locator('button[title="设置与硬件"]').click()
            button = page.locator(".modeChoice button").filter(has_text=name)
            button.click()
            expect(button).to_have_attribute("aria-pressed", "true")
            page.locator("button[aria-label=关闭]").first.click()
            assert status()["pro"] == (name == "专业版")

        def open_flow():
            page.locator(".flowLaunch").click()
            page.locator(".flowGroup").first.wait_for()

        def save_recipe(name):
            click("配方")
            field = page.get_by_label("配方名称")
            expect(field).to_be_enabled()
            field.fill(name)
            click("保存当前")
            page.get_by_text("已保存在本机", exact=True).wait_for()
            page.get_by_label("关闭配方").click()

        def select_recipe(name):
            page.locator(".recipeList button").filter(has_text=name).first.click()

        choice = page.locator('[aria-label="图片尺寸"]')
        try:
            page.goto(home + "#" + app.KEY)
            click("模型")
            page.get_by_label("维护组件").select_option("fast")
            click("校验本地文件")
            expect(page.locator(".maintResult strong").first).to_have_text("缺失")
            page.get_by_label("已有模型目录").fill(str(base / "models"))
            click("校验并导入")
            expect(page.locator(".maintResult strong").first).to_have_text("缺失")
            expect(page.get_by_text("查看补装清单", exact=True)).to_be_visible()
            click("创作")
            model = page.get_by_label("绘画模型", exact=True)
            expect(model).to_have_value("krea")
            expect(page.get_by_label("本次允许实验模型")).not_to_be_checked()
            page.locator("#mica-prompt").fill("a red flower")
            model.select_option("local:local-test.safetensors")
            expect(page.locator("#mica-prompt")).to_have_value("a red flower")
            model.select_option("anime")
            click("填入示例")
            page.get_by_title("任务队列").click()
            click("暂停队列")
            page.get_by_text("恢复队列", exact=True).wait_for()
            page.locator("button[aria-label=关闭]").first.click()
            click("加入队列 · 已暂停")
            page.get_by_title("任务队列").click()
            page.get_by_title("移出队列").click()
            expect(page.get_by_title("移出队列")).to_have_count(0)
            click("恢复队列")
            page.get_by_text("暂停队列", exact=True).wait_for()
            page.locator("button[aria-label=关闭]").first.click()
            assert not jobs
            # Low-memory hosts default to 512; the mask conflict needs a larger recipe.
            choice.select_option("768×768")
            expect(choice).to_have_value("768×768")
            save_recipe("整图大画幅")
            with page.expect_file_chooser() as pick:
                click("导入参考图")
            pick.value.set_files(ROOT / "ui/before.png")
            page.locator(".crop img").first.wait_for()
            choice.select_option("512×512")
            click("局部重绘")
            brush = page.locator('[aria-label="绘制选区"]')
            brush.wait_for()
            click("魔棒")
            brush.click()
            expect(page.locator('[aria-label="撤销一笔"]')).to_be_enabled()
            page.keyboard.press("Control+z")
            click("画笔")
            brush.click()
            page.keyboard.press("Control+z")
            assert page.locator('[aria-label="撤销一笔"]').is_disabled()
            brush.click()
            click("使用选区")
            page.locator(".paintPreview").wait_for()
            prompt = page.locator("textarea:visible").first.input_value()
            assert prompt and page.locator(".flowLaunch").count()==1
            model.select_option("krea")
            expect(page.locator(".paintPreview")).to_have_count(0)
            model.select_option("anime")
            expect(page.locator(".paintPreview")).to_be_visible()
            expect(page.locator("#mica-prompt")).to_have_value(prompt)
            click("工程")
            page.get_by_label("工程名称").fill("选区草稿")
            click("保存为工程")
            expect(page.locator(".projectTabs button")).to_have_text("选区草稿")
            page.locator("#mica-prompt").fill("rain")
            expect(page.locator(".projectBar>small")).to_have_text("待保存")
            expect(page.locator(".projectBar>small")).to_have_text("已保存")
            page.reload()
            click("创作")
            page.locator(".projectTabs button").click()
            expect(page.locator("#mica-prompt")).to_have_value("rain")
            expect(page.locator(".paintPreview")).to_be_visible()
            click("工程")
            click("恢复上一版")
            expect(page.locator("#mica-prompt")).to_have_value(prompt)
            expect(page.locator(".projectBar>small")).to_have_text("已保存")
            click("工程")
            click("转为临时画布")
            change_mode("专业版")
            open_flow()
            click("采样生成")
            wire = page.locator(".flowWire:visible").first
            source = wire.get_attribute("aria-label").split()[-1]
            wire.click()
            expect(page.locator("#flow-node-" + source)).to_be_focused()
            steps = page.locator('input[aria-label="采样步数"]')
            assert steps.input_value() == "12"
            steps.press("ArrowRight")
            page.locator("select[aria-label=采样器]").select_option("euler")
            page.locator("#workflow-seed").fill("4711")
            with page.expect_download() as download:
                click("导出工作流")
            with zipfile.ZipFile(download.value.path()) as z:
                assert not z.testzip() and len(z.namelist()) == 4
                graph = json.loads(
                    z.read(next(f for f in z.namelist() if f.endswith(".json")))
                )
                nodes = {n["class_type"]: n["inputs"] for n in graph.values()}
                assert "ImageCompositeMasked" in nodes
                sampler = nodes["KSampler"]
                assert sampler["seed"] == 4711 and sampler["steps"] == 13
                assert sampler["sampler_name"] == "euler"
                originals = [
                    z.read("input/" + nodes[k]["image"])
                    for k in ("LoadImage", "LoadImageMask")
                ]
                assert all(run.validate_png(png) == [512, 512] for png in originals)
                assert originals[0] != originals[1]
            click("应用设置")
            change_mode("普通版")
            assert page.locator(".flowLaunch").count()==1
            assert page.locator(".paintPreview").is_visible()
            assert page.locator("textarea:visible").first.input_value() == prompt
            assert page.locator(".taskHeading .flowLaunch.changed").is_visible()
            save_recipe("试画 13 步")
            click("配方")
            select_recipe("整图大画幅")
            expect(page.get_by_text("套用配方", exact=True)).to_be_disabled()
            page.get_by_label("关闭配方").click()
            draft = page.locator("#mica-prompt")
            draft.fill("different subject")
            click("配方")
            select_recipe("试画 13 步")
            click("套用配方")
            assert (
                draft.input_value() == prompt
                and page.locator(".paintPreview").is_visible()
            )
            click("撤销配方")
            assert draft.input_value() == "different subject"
            draft.fill(prompt)
            assert not jobs and not app.staged
            click("重绘选区")
            image = page.locator(".createdImage.comparable")
            image.wait_for()
            assert (
                len(jobs) == 1 and jobs[0]["shape"] == [512, 512] and jobs[0]["_mask"]
            )
            assert jobs[0]["tuning"] == {"steps": 13, "sampler": "euler"}
            assert jobs[0]["seed"] == 4711 and jobs[0]["draft"] == prompt
            assert originals == sent
            assert not app.staged and not list((base / "input").glob("*.png"))
            assert app.gallery()[0]["masked"] and "_mask" not in app.gallery()[0]
            before = page.locator('img[alt="重绘前"]')
            assert not before.is_visible()
            image.hover()
            page.mouse.down()
            before.wait_for()
            page.mouse.up()
            before.wait_for(state="hidden")
            page.keyboard.down("Space")
            before.wait_for()
            page.keyboard.up("Space")
            before.wait_for(state="hidden")
            page.once("dialog", lambda dialog: dialog.accept())
            page.locator('[aria-label="移除参考图"]').click()
            click("试画精修")
            assert choice.input_value() == "768×768" and len(jobs) == 1
            click("返回试画")
            assert choice.input_value() == "512×512"
            click("试画精修")
            tiles = page.get_by_role("checkbox", name="分块精修")
            assert not tiles.is_checked()
            click("开始精修")
            image.wait_for()
            assert (
                len(jobs) == 2
                and jobs[1]["shape"] == [768, 768]
                and jobs[1]["denoise"] == 0.25
            )
            assert "_mask" not in jobs[1] and not jobs[1]["tuning"]
            assert not jobs[1]["refine"]
            tiles.check()
            change_mode("专业版")
            open_flow()
            assert page.locator('input[aria-label="每块采样步数"]').input_value() == "4"
            color = page.locator('input[aria-label="原图配色"]')
            assert color.input_value() == "0.7"
            color.press("ArrowLeft")
            page.locator(".flowGroup summary").filter(has_text="分块精修").click()
            assert page.locator(".flowTile").count() == 4
            page.locator(".flowTile summary").last.click()
            upstream = page.locator(".flowTile").last.locator(
                "button[aria-label*='samples_to']"
            )
            upstream.click()
            expect(
                page.locator(".flowTile").nth(2).locator("div[id]").last
            ).to_be_focused()
            with page.expect_download() as export:
                click("导出工作流")
            with zipfile.ZipFile(export.value.path()) as z:
                g = json.loads(
                    z.read(next(f for f in z.namelist() if f.endswith(".json")))
                )
                assert sum(x["class_type"] == "KSampler" for x in g.values()) == 4
                assert (
                    next(
                        x["inputs"]["strength"]
                        for x in g.values()
                        if x["class_type"] == "ColorTransfer"
                    )
                    == 0.65
                )
            click("应用设置")
            change_mode("普通版")
            assert tiles.is_checked()
            choice.select_option("1024×1024")
            assert tiles.is_checked()
            choice.select_option("768×768")
            save_recipe("保留配色")
            click("开始分块精修")
            page.wait_for_function(
                "() => !!document.querySelector('.createdImage img[src]') && !document.querySelector('aside fieldset[disabled]')"
            )
            assert len(jobs) == 3 and jobs[-1]["origin"] == "Mica_00001_.png"
            assert jobs[-1]["refine"] and jobs[-1]["tuning"] == {"match": 0.65}
            assert jobs[-1]["denoise"] == 0.22
            assert not app.staged
            click("作品")
            tile_entry = page.locator(".gallery > div").filter(has_text="分块精修")
            tile_entry.locator("button").first.click()
            click("在新画布编辑")
            image.wait_for()
            assert tiles.is_checked()
            assert choice.input_value() == "768×768"
            choice.select_option("768×1024")
            assert not tiles.count()
            choice.select_option("768×768")
            assert not tiles.is_checked()
            click("作品")
            page.locator(".gallery > div").filter(has_text="分块精修").locator(
                "button"
            ).first.click()
            click("在新画布编辑")
            image.wait_for()
            click("继续增强")
            page.locator(".frame img").first.wait_for()
            click("作品")
            assert page.locator(".gallery > div").count() == 3
            change_mode("专业版")
            page.reload()
            open_flow()
            page.keyboard.press("Escape")
            change_mode("普通版")
            page.reload()
            page.locator(".taskHeading").wait_for()
            assert page.locator(".flowLaunch").count()==1
            click("创作")
            model.select_option("anime")
            choice.select_option("768×768")
            draft.fill("a new landscape")
            click("配方")
            select_recipe("保留配色")
            assert page.get_by_text("套用配方", exact=True).is_disabled()
            select_recipe("试画 13 步")
            page.get_by_label("保留当前画面描述").check()
            click("套用配方")
            assert (
                choice.input_value() == "512×512"
                and draft.input_value() == "a new landscape"
            )
            click("撤销配方")
            assert (
                choice.input_value() == "768×768"
                and draft.input_value() == "a new landscape"
            )
            click("配方")
            select_recipe("试画 13 步")
            page.get_by_label("配方名称").fill("试画 13 步")
            click("保存当前")
            page.get_by_text("已存在同名配方，请换个名字", exact=True).wait_for()
            page.get_by_label("移除配方").click()
            click("确认移除")
            page.get_by_text("已移除配方，作品仍在本机", exact=True).wait_for()
            assert len(app.gallery()) == 3
            page.get_by_label("关闭配方").click()
            with app.db() as c:
                app.presets.add(
                    c,
                    dict(
                        name="缺少光影",
                        recipe=dict(
                            key="anime",
                            shape=[768, 768],
                            layers=[
                                dict(
                                    role="光影",
                                    strength=0.25,
                                    file="morning.safetensors",
                                )
                            ],
                            draft="rain",
                        ),
                    ),
                )
            click("配方")
            select_recipe("缺少光影")
            click("跳过缺失项并套用")
            assert draft.input_value() == "rain"
            # A saved model choice may never grant consent to an experimental
            # engine or automatically start an additional model download.
            with app.db() as c:
                app.presets.add(
                    c,
                    dict(
                        name="实验配方",
                        recipe=dict(
                            key="krea",
                            shape=[768, 768],
                            draft="harbour",
                            tuning={"steps": 5},
                            experimental=True,
                        ),
                    ),
                )
            click("配方")
            select_recipe("实验配方")
            click("套用配方")
            expect(draft).to_have_value("harbour")
            expect(page.locator("aside .renderBottom .primary")).to_have_text("确认使用 Krea")
            expect(page.get_by_label("本次允许实验模型")).not_to_be_checked()
            click("撤销配方")
            expect(draft).to_have_value("rain")
            expect(page.get_by_label("本次允许实验模型")).to_have_count(0)
            assert len(jobs) == 3
            assert not errors, errors
            print(
                "PASS modes, mask ZIP, parameters, undo, compare, refine, tiles, recipe book, gallery and local-only requests"
            )
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d:
        smoke(Path(d))
