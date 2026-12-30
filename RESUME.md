# ImageFusion Studio 2.1.4 开发指南

v2.1.4 为原作者最终版。新增架构需同时适配 engine/model_library.py 的识别、guidance.py 的资源检查和 graph.py 的推理图。外部目录配置位于 data/external-checkpoints.json，不随程序发布。欢迎 Fork 后继续开发。Windows 安装与卸载、原生窗口和 GPU 推理仍需实机验证。桌面窗口需要系统 WebView2 运行时。便携包包含 Windows 启动器、嵌入式 Python、预构建 UI、源码、测试和第三方声明。开发者源码包保留 UI 和运行依赖，省略 Windows EXE 和 Python。没有捆绑模型、LoRA 或用户数据。

## 产品和实现

默认普通版，专业版提供简化的节点画布。优先维持从图片或中文选词开始、确认创作、精修和取用、核对导出的流程。推理由独立的 ComfyUI 运行。IP-Adapter 另需手动安装并授权第三方节点。

| 位置 | 职责 |
|---|---|
| src/main.tsx、src/main.css | 切页、画布、设置、作品、任务和状态。作品缩略图限制解码并发 |
| src/Guidance.tsx、src/Regions.tsx、engine/guidance.py | 本地 SDXL、参考控制、插件授权、区域提示词 |
| src/Projects.tsx、engine/projects.py | 工程快照、参考图和选区、上一版恢复、并发写入保护 |
| src/Queue.tsx、engine/render_queue.py、engine/app.py | 串行队列、取消和重试 |
| src/LayerControls.tsx、src/layerFile.ts、src/wand.ts | 图层与 .ifs 文件、魔棒连通选区 |
| src/Maintenance.tsx、engine/maintenance.py | 已有模型的校验与导入 |
| src/locale.ts、src/thumbCache.ts、engine/presets.py | 常用控件翻译、缩略图缓存、工作流包校验和导入 |
| src/Words.tsx、src/assist.tsx、src/insight.ts | 中文选词、提词、画风、LoRA。选画风时保留上一步未提交的输入 |
| src/Pick.tsx、src/patch.ts、src/png.ts | 局部取用、64×64 像素分块历史、按来源写入、PNG 编解码和逐像素回读 |
| src/LocalEdit.tsx | 给生成模型的局部重绘选区。局部取用独立运行 |
| src/Workflow.tsx、src/Presets.tsx | 受控参数面板与配方。专业模式和普通模式共享设置 |
| tools/window.cpp、tools/launcher.c | 桌面宿主、进程组和 WebView2 消息循环 |
| src/desktop.ts | 发送任务和未保存状态 |
| engine/desktop.py | 单实例锁、服务响应确认、窗口连接和空闲退出 |
| engine/app.py、engine/composite.py、engine/metrics.py | 仅回环地址的会话服务、SQLite 作品与配方、合成 PNG 校验和最近十次任务 |
| engine/graph.py、engine/workflow.py、engine/run.py | 执行和预览共享的节点图，分块精修、批量执行和显存重试 |
| engine/install.py、engine/diagnose.py | 分段下载与校验、CUDA 独立探测和节点检查 |
| tools | 启动器、迁移、白名单打包、源码分发和解压复查 |

## 继续开发

从 README 和 TESTING 开始。现有主要边界是 Windows 全新安装、实机峰值与 CUDA 兼容性。先验证目标笔记本，再决定是否调整默认尺寸。版本号涉及 package.json、锁文件、启动器资源、检查与打包脚本、engine/metrics.py、安装请求标识、设置页、版本测试和文档。源码包解压后，可直接用本机 Python 3.12+ 运行 `python engine/app.py` 查看离线界面。

修改图结构时同步检查预览、导出、诊断、实际执行和作品恢复。保持 Krea 单独确认，配方不能开启实验权限。合成作品使用独立文件名，旧版无法解释该类型，回退时使用原来的旧数据。先将两个版本复制到独立目录，避免混用作品库。


## 本地复查

1. 修改创作页时，在 src/main.tsx 搜索 drawing-model。Krea 和光辉共用这个选择框，本地 SDXL 使用同一列表的分组。切换不下载模型。Krea 和 SDXL 都能图生图和局部重绘。画风参考使用 Krea 专用 LoRA。区域提示词仅在 SDXL 下开放。
2. 用 npm ci、npm run build、npm test 依次安装依赖、构建和测试。预构建资源也需提交。语言翻译依赖 package.json 中的 JSX runtime 别名。
3. 安装 Playwright 后依次运行 tests/ui_enhance.py、tests/ui_recovery.py、tests/ui_language.py、tests/ui_pick.py、tests/ui_smoke.py、tests/ui_restart.py。可用 MICA_TEST_BROWSER 指定 Chromium。使用临时数据目录，无需模型。
4. 用 python tools/build_desktop.py、python tools/package.py、python tools/verify_release.py 生成并检查便携包。更新版本可用 python tools/bump.py 后接版本号，再重新构建前端与启动器。
5. 在已有便携版构建环境中安装 NSIS 3，运行 `python tools/build_installer.py` 生成安装程序。可加 `--sevenzip 7z` 解包比对安装内容。运行 `python tools/source.py` 生成开发者源码包。
6. 迁移前关闭旧程序并备份 data，把旧版文件夹拖到全新解压目录的 Migrate.cmd。回退用旧目录。自装节点需单独检查来源和版本。

## 2.1 调音台

- src/Board.tsx、src/board.css 负责 React Flow 排布。src/main.tsx 在两种模式间共享任务、图像与调参状态。
- src/Rack.tsx 生成候选权重。engine/run.py 用相同 seed 依次执行，ui/tag-worker.js 在独立 Web Worker 中按 768 px RGB 黑边填充、NCHW 输入评分。
- engine/lora_store.py 保存固定版本、文件大小、触发词和 SHA-256，接收本地文件时采用流式复制。同名文件拒绝覆盖。
