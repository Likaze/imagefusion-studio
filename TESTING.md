# ImageFusion Studio 测试记录和实机验收

## 1.0.2 演示图

- 输入为 768 × 517 的 RGB PNG。界面和文档均使用同一组输入图和输出图。
- 通过应用的保真放大工作流在 Linux CPU 上运行 ComfyUI 和 RealESRGAN_x4plus_anime_6B。模型原生放大 4 倍，随后用 Lanczos 缩放至 1536 × 1034，最终倍率为 2×。
- 本对照展示单张样图的增强效果，不能证明可以恢复所有原始细节。下面的 1.0.0 测试保留当时使用的列车样图记录。

## 1.0.1 启动修复

- 在 Linux 临时目录运行 `python tests/ui_restart.py`。用 Playwright 控制 Chromium，替代操作系统启动 Edge 的步骤。验证残留会话、关闭后立即重开、刷新、关闭最后一个窗口、重新启动以及设置中退出。
- 使用 `python -B -m unittest discover -s tests -p "test_re*.py"` 检查重启、旧作品、配方和迁移。Windows x64 启动器为交叉编译产物。
- Windows 实机仍需验证。双击 `ImageFusion.exe`，关窗后立刻再开一次，再关窗等 10 秒后重开。最后从设置中退出并再次启动。检查是否出现空白窗口、重复进程或残留会话。此项不需要下载模型。

## 1.0.0 历史测试记录

| 检查 | 方法与结果 |
|---|---|
| 构建 | TypeScript 严格检查、esbuild、Tailwind 和 Zig 0.13 Windows x64 交叉编译完成。启动器版本 1.0.0 |
| 自动化 | 66 项 Python 测试、13 项 Node 测试。覆盖工作流、取消和重试、升级、配方、像素校验和错误文件 |
| 浏览器 | Linux Chromium 临时目录测试。覆盖中文选词和返回、提词、参考图、选区、撤销重做、导出、配方、模式切换、工作流、深色和窄窗口。自动化检查意外外部请求 |
| 真正的本机识图 | WD ViT v3 INT8 使用 ONNX Runtime Web 分析列车样图，结果含 train、mountain、sky、water。已将这些词带入画风选择并填回创作 |
| 作品处理 | 从作品页打开本次实际生成的放大图并恢复原试画，局部取用后保存。另用示例比较导出的 PNG 与存入作品的 PNG，文件内容一致 |
| 迁移 | 临时旧目录含作品、收藏、模型占位文件、配方、偏好和断点文件。验证了复制、拒绝覆盖、数据库错误和复制中断。另测旧库启动、中文目录移动和重启 |
| 分发 | 便携包按文件清单记录 SHA-256。运行 `python tools/verify_release.py` 可从空目录检查文件并启动、关闭服务。在 Linux 上用主机 Python 运行这一步，在 Windows 上使用包内解释器 |

## 本版真实推理

在独立目录使用 ComfyUI 0.50.0 和锁定权重。测试机没有 NVIDIA 设备，测试脚本为引擎指定 CPU、半精度 UNet 与文本编码器、全精度 VAE、分块解码和受限的计算缓存。自检核对内置节点，推理走实际任务和保存接口。便携版保持 Windows NVIDIA 路线，不提供自动 CPU 回退。

| 操作 | 设置 | 结果 | 单次任务总耗时 |
|---|---|---|---:|
| 文生图 | Illustrious XL，512 方图，8 步，Euler，Normal，CFG 5，种子 4711 | 512 × 512 PNG | 530.23 秒 |
| 保真放大 | 将上一张作为输入，Real-ESRGAN Anime 6B，2×，Lanczos | 1024 × 1024 PNG | 56.37 秒 |

耗时含模型校验、启动和保存，只用于记录本次测试。输出图片可读，任务完成后临时输入清空。试画有山、水面和拱形结构，提示词指定的红色列车不清晰。这个结果可以验证运行链路，不能保证画面一定符合描述。

正向词为 `masterpiece, best quality, scenery, no humans, a little red train crossing an arched stone bridge over a turquoise mountain lake, clouds, golden late afternoon light, reflections, distant peaks, summer, detailed anime background`。负面词为 `low quality, blurry, watermark, text`。不叠加 LoRA。同一种子在不同硬件和精度下仍可能得到不同结果。

## 尚待实测

- 当前环境不能运行 Windows 桌面程序。未在 Windows 上实测 Edge 启动、引擎下载解压、CUDA 与 RTX 5060 Laptop 8 GB 显存和 16 GB 内存。未实际运行随附的在线 CI。没有测 Windows 性能、签名或进行完整的商业授权审查。
- Krea 2 Turbo 的实际出图与 1024 分块精修仍未验证。上一版 768 分块精修、SeedVR2、局部重绘的实跑记录见上文。模拟测试不能替代实机。
- 仅验证了已有本地模型。此轮未重新从网络下载大模型和 Windows 引擎。下载站点和配额可能变化。

## Windows 复测步骤

1. 在可写的新目录完整解压。运行 Check.cmd，确认发行文件通过。不要随包分发旧版 data。首次启动验证示例对比、中文选词和局部取用。
2. 在增强页按需准备保真放大。核对下载量、可用空间和许可后安装。在下载过程中取消再继续，确认进度正常。设置里检查 CUDA、PyTorch 和所需节点。
3. 用样图运行 2×，核对 1536×1034。切换专业版，调整缩放算法，再导出工作流。导出不应触发新推理。
4. 用光辉 XL 先试 512 方图，再做 768 精修。检查最近任务时关闭其他占用 GPU 的软件。记录驱动、GPU、RAM 及整机采样最高值。请勿为了触发恢复测试故意耗尽内存。
5. 重启后再打开作品。模型齐全后离线复测。检查配方、收藏、前后对比和局部取用。需要回退时直接使用保留的旧版目录。

## 开发者

`npm ci`、`npm run build`、`npm test` 用于构建和单元测试。浏览器测试另装 Playwright 和 Chromium，运行 `python tests/ui_smoke.py` 和 `python tests/ui_pick.py`。前者使用临时任务回包，后者运行真实浏览器合成路径。两项都不下载模型。不要将生成的 data、浏览器资料、日志和本机地址提交到仓库。
