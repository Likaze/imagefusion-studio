"""Read-only file checks and a tiny optional CUDA test. No network requests."""

import hashlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))


def webview_version():
    import ctypes

    loader = ctypes.WinDLL(str(ROOT / "WebView2Loader.dll"))
    probe = loader.GetAvailableCoreWebView2BrowserVersionString
    probe.argtypes = [ctypes.c_wchar_p, ctypes.POINTER(ctypes.c_wchar_p)]
    probe.restype = ctypes.c_long
    version = ctypes.c_wchar_p()
    if probe(None, ctypes.byref(version)) < 0:
        return None
    try:
        return version.value
    finally:
        ctypes.windll.ole32.CoTaskMemFree(version)


def main():
    problems = []
    manifest = ROOT / "checksums.txt"
    print("ImageFusion Studio 2.0.1 · 本机自检")
    if manifest.is_file():
        entries = manifest.read_text(encoding="utf-8").splitlines()
        for line in entries:
            h, name = line.split("  ", 1)
            path = ROOT / name
            if (
                not path.resolve().is_relative_to(ROOT)
                or not path.is_file()
                or hashlib.sha256(path.read_bytes()).hexdigest() != h
            ):
                problems.append(name + " 缺失或已改变")
        if problems:
            print(*problems, sep="\n")
            print("请确认解压完整。主动改过代码也会触发提示。")
            return 1
        print(f"通过 · {len(entries)} 个发行文件")
    else:
        print("源码模式 · 未发现 checksums.txt，跳过整包校验")
    import install
    import run

    m = run.machine()
    print(f"本盘剩余 {m['disk'] / 1e9:.1f} GB")
    if m["windows"]:
        if (ROOT / "ImageFusion.exe").is_file():
            try:
                version = webview_version()
            except (AttributeError, OSError):
                version = None
            if version:
                print("桌面窗口 · WebView2", version)
            else:
                problems.append("WebView2 不可用，请修复运行时或改用 Start.cmd。")
        print(f"内存可用 {m['free'] / 2**30:.1f} / {m['ram'] / 2**30:.1f} GiB")
        if m["gpu"]:
            print(
                f"{m['gpu']} · 可用显存 {m['vfree'] / 2**30:.1f} / {m['vram'] / 2**30:.1f} GiB"
            )
        else:
            problems.append(
                "未检测到 NVIDIA GPU，请检查驱动。中文选词和局部取用仍可用。"
            )
        if len(str(install.BASE)) > 82:
            problems.append("请移动到短路径，例如 D:\\ImageFusion")
    else:
        print("非 Windows 环境 · 跳过显卡和便携引擎检测")
    if not install.runtime_ready():
        print("未安装生图引擎 · 首次使用时按需下载")
    elif m["windows"]:
        print("正在检查 CUDA 与 PyTorch…", flush=True)
        try:
            subprocess.run(
                [
                    str(install.PY),
                    "-s",
                    "-c",
                    "import torch; print(torch.__version__,torch.version.cuda); print(torch.cuda.get_device_name(0)); print(torch.ones(1,device='cuda').sum().item())",
                ],
                cwd=install.PORTABLE,
                check=True,
                timeout=90,
            )
        except (OSError, subprocess.SubprocessError):
            problems.append("CUDA 自检失败，请检查驱动和引擎文件。")
    for pack in install.ALL_PACKS.values():
        files = pack["files"]
        if not any((install.MODELS / f["file"]).exists() for f in files):
            print(pack["title"], "· 未安装（可选）")
            continue
        print(pack["title"], "· 正在校验", flush=True)
        for f in files:
            if not install.verify(f, install.MODELS / f["file"], lambda *args: None):
                problems.append("请检查 " + f["file"])
    if problems:
        print(*problems, sep="\n")
    else:
        print("检查完成。未下载或修改模型。")
    return int(bool(problems))


if __name__ == "__main__":
    sys.exit(main())
