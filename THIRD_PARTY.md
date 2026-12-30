The application source is MIT licensed. Third-party terms apply independently.

- Desktop builds ship the x64 WebView2Loader.dll from Microsoft.Web.WebView2 1.0.2903.40, unmodified. See licenses/WebView2.txt and https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2903.40 . The system WebView2 Runtime is not bundled.
- React, React DOM and Scheduler, Tailwind CSS and Lucide React are included in the compiled UI. See licenses/.
- The portable distribution includes unmodified Python 3.13.15 embeddable x64 files from https://www.python.org/ftp/python/3.13.15/python-3.13.15-embed-amd64.zip with python/LICENSE.txt.
- ComfyUI runs in a separate process. Its official Windows archive and 7zr are retrieved only on request. See https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.50.0 and https://www.7-zip.org/license.txt.
- No model weights are included. Review the following original terms before downloading, redistributing, or commercial deployment. Model URLs and SHA-256 values are pinned in engine/models.json and engine/krea.json.
  - https://github.com/xinntao/Real-ESRGAN
  - https://huggingface.co/Comfy-Org/SeedVR2
  - https://huggingface.co/OnomaAIResearch/Illustrious-xl-early-release-v0/blob/main/TERM_OF_USE
  - https://huggingface.co/Comfy-Org/Krea-2
  - https://huggingface.co/ostris/krea2_turbo_style_reference (optional style LoRA)
- Workflow references from https://github.com/Comfy-Org/workflow_templates and https://github.com/Comfy-Org/ComfyUI. No upstream workflow templates bundled.
- The summer fireworks illustration was supplied for this demo. The output was computed locally using RealESRGAN_x4plus_anime_6B and Lanczos resampling. The demo artwork, its derivatives and the corresponding images in the documentation are excluded from the MIT code license. No separate rights to the artwork are granted here.

## Components added in 0.2

- ONNX Runtime Web 1.22.0 (MIT) ships as the WebAssembly and JavaScript files under ui/. License and notices are provided under licenses/onnxruntime*.txt. https://github.com/microsoft/onnxruntime
- websocket-client 1.8.0 is included as an unmodified Python wheel for local progress messages. See licenses/websocket-client.txt and the wheel metadata. https://github.com/websocket-client/websocket-client
- Optional local tagger. The quantized WD ViT v3 ONNX model comes from the third-party repository https://huggingface.co/Bloodvarth/atelier-models and the selected_tags.csv table comes from https://huggingface.co/SmilingWolf/wd-vit-tagger-v3. Check both model cards for applicable terms, limitations and attribution. Exact revisions are in engine/tagger.json. Neither file ships in the portable ZIP.
- The reference analysis and style picker are independent Mica implementations. The project does not include any code, workflows, catalog data, artwork or LoRA files from ComfyUI-RefStyleLoRA. Its author maintains the reference project at https://github.com/xih512750-cmd/ComfyUI-RefStyleLoRA.
- No LoRA is downloaded automatically. Local adapters, sidecar files, prompts and images remain subject to their own terms. The MIT license on this application does not grant rights to model weights or third-party content.

## Components added in 1.0

- The PNG reader and encoder in src/png.ts adapt the earlier PatchPick project. Copyright (c) 2026 PatchPick contributors. MIT terms are reproduced in licenses/PatchPick.txt. The Mica compositing UI and tiled history are implemented here. No PatchPick model or external server is needed.
- Tools, tests and CI use development packages listed in package-lock.json or installed separately. They are not required to use the Windows app. The separate developer distribution omits the Windows launcher executable and embedded Python. It retains the compiled UI, ONNX Runtime Web, the WebSocket wheel and their notices.

- Optional SDXL reference controls can use user-provided ControlNet weights and https://github.com/cubiq/ComfyUI_IPAdapter_plus. The custom node and its weights are installed separately by the user.

- The optional Windows installer uses NSIS 3.11 (NSIS contributors). See https://nsis.sourceforge.io/License .

## 节点界面和可选模型

- [React Flow](https://github.com/xyflow/xyflow) 与运行时依赖的许可文本见 licenses/xyflow.txt。
- [Krea 2 LoRAs](https://huggingface.co/collections/krea/krea-2-loras) 由用户选择后从官方仓库下载，适用 Krea 2 Community License。各模型卡列有触发词。下载元数据见 engine/lora_store.py。
- [skytnt/anime-aesthetic](https://huggingface.co/skytnt/anime-aesthetic) 由用户选择后下载。作者页面未标明许可，使用前请核对权限，尤其是商用或再分发。[官方演示](https://huggingface.co/spaces/skytnt/anime-aesthetic-predict/blob/main/app.py) 给出了输入处理方法。
- 不随软件分发这些权重，不向评分服务上传图片。下载模型时会连接 Hugging Face。

- [JujoHotaru SDXL LoRA](https://huggingface.co/JujoHotaru/lora/blob/main/sdxl/README.md) 按需下载 Darkness v2、Face Light Up v2 和 Anti 2.5D v1，适用作者仓库的使用条款。
