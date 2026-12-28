# ImageFusion Studio 1.0.2 开发存档

本版可独立使用。便携包包含 Windows 启动器、嵌入式 Python、预构建 UI、源码、测试和第三方声明。开发者源码包保留 UI 和运行依赖，省略 Windows EXE 和 Python。没有捆绑模型、LoRA 或用户数据。

## 产品和实现

默认极简。将常用任务放在同一张图旁，参数和工作流留在专业模式。优先维持从图片或中文选词开始、确认创作、精修和取用、核对导出的流程。推理仍由独立的 ComfyUI 运行，不依赖第三方自定义节点。

| 位置 | 职责 |
|---|---|
| src/main.tsx、src/main.css | 切页、画布、设置、作品、任务和状态。作品缩略图限制解码并发 |
| src/Words.tsx、src/assist.tsx、src/insight.ts | 中文选词、提词、画风、LoRA。选画风时保留上一步未提交的输入 |
| src/Pick.tsx、src/patch.ts、src/png.ts | 局部取用、64×64 像素分块历史、按来源写入、PNG 编解码和逐像素回读 |
| src/LocalEdit.tsx | 给生成模型的局部重绘选区。局部取用独立运行 |
| src/Workflow.tsx、src/Presets.tsx | 受控参数面板与配方。专业模式和极简模式共享设置 |
| engine/desktop.py | 单实例锁、服务响应确认、窗口连接和空闲退出 |
| engine/app.py、engine/composite.py、engine/metrics.py | 仅回环地址的会话服务、SQLite 作品与配方、合成 PNG 校验和最近十次任务 |
| engine/graph.py、engine/workflow.py、engine/run.py | 执行和预览共享的节点图，分块精修、批量执行和显存重试 |
| engine/install.py、engine/diagnose.py | 分段下载与校验、CUDA 独立探测和节点检查 |
| tools | 启动器、迁移、白名单打包、源码分发和解压复查 |

## 继续开发

从 README 和 TESTING 开始。现有主要边界是 Windows 全新安装、实机峰值与 CUDA 兼容性。先验证目标笔记本，再决定是否调整默认尺寸。版本号涉及 package.json、锁文件、启动器资源、检查与打包脚本、engine/metrics.py、安装请求标识、设置页、版本测试和文档。源码包解压后，可直接用本机 Python 3.12+ 运行 `python engine/app.py` 查看离线界面。

修改图结构时同步检查预览、导出、诊断、实际执行和作品恢复。保持 Krea 单独确认，配方不能开启实验权限。合成作品使用独立文件名，旧版无法解释该类型，回退时使用原来的旧数据。先将两个版本复制到独立目录，避免混用作品库。
