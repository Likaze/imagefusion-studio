"""Lifecycle of the loopback ComfyUI server used by the embedded editor."""
import subprocess
import sys
import threading
import time

import run

_lock = threading.Lock()
_process = None
_port = None


def close_editor():
    global _process
    with _lock:
        run.shutdown(_process)
        _process = None


def open_editor():
    global _process, _port
    if sys.platform != "win32" or not run.runtime_ready():
        raise ValueError("请先在 Windows 模型页安装本地 ComfyUI 引擎")
    with _lock:
        if _process is None or _process.poll() is not None:
            _port = run.port()
            args = run.launch_options(_port, False, False)
            # Native mode follows the user's ComfyUI node installation.
            for option in ("--disable-all-custom-nodes", "--offline", "--disable-metadata", "--cache-none"):
                if option in args:
                    args.remove(option)
            with (run.BASE / "native-editor.log").open("ab") as log:
                _process = subprocess.Popen(args, cwd=run.PORTABLE, stdout=log,
                                            stderr=log, creationflags=run.CREATE_FLAGS)
        process, port = _process, _port
    for _ in range(600):
        if process.poll() is not None:
            raise ValueError("原生引擎已退出，请查看 data/native-editor.log")
        try:
            run.api(port, "system_stats", timeout=1)
            return {"port":port}
        except OSError:
            time.sleep(.3)
    raise ValueError("引擎仍在启动，可稍后重试并查看 data/native-editor.log")
