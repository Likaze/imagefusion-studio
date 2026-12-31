"""Open the ComfyUI editor shipped with the installed desktop runtime."""
import subprocess
import sys
import threading
import webbrowser

import run

_lock = threading.Lock()
_process = None
_port = None


def open_editor():
    global _process, _port
    if sys.platform != "win32" or not run.runtime_ready():
        raise ValueError("请先在 Windows 模型页安装本地 ComfyUI 引擎")
    with _lock:
        if _process is not None and _process.poll() is None:
            webbrowser.open(f"http://127.0.0.1:{_port}/")
            return
        number = run.port()
        args = run.launch_options(number, False, False)
        args.remove("--disable-auto-launch")
        args.append("--auto-launch")
        plugin = run.BASE / "custom_nodes" / run.guidance.PLUGIN / "__init__.py"
        if plugin.is_file():
            args.extend(["--whitelist-custom-nodes", run.guidance.PLUGIN])
        _process = subprocess.Popen(
            args, cwd=run.PORTABLE, creationflags=subprocess.CREATE_NEW_CONSOLE
        )
        _port = number
