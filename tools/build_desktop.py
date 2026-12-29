"""Build the Win32 host with Zig 0.13 and a hash-pinned WebView2 SDK."""

import argparse
import hashlib
import io
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VERSION = "1.0.2903.40"
URL = (
    f"https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/{VERSION}/"
    f"microsoft.web.webview2.{VERSION}.nupkg"
)
HASH = "ef128016dd1e51c59178c827ed5b8aa3322c57afa8675d930f8109505542ad74"


def build():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sdk", type=Path, help="Local Microsoft.Web.WebView2 .nupkg")
    parser.add_argument("--zig", help="Path to zig instead of python -m ziglang")
    args = parser.parse_args()
    if args.sdk:
        data = args.sdk.read_bytes()
    else:
        with urllib.request.urlopen(URL, timeout=90) as r:
            data = r.read()
    if hashlib.sha256(data).hexdigest() != HASH:
        raise ValueError("WebView2 SDK checksum mismatch")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        header = archive.read("build/native/include/WebView2.h")
        loader = archive.read("build/native/x64/WebView2Loader.dll")
    zig = [args.zig] if args.zig else [sys.executable, "-m", "ziglang"]
    with tempfile.TemporaryDirectory(dir=ROOT) as directory:
        tmp = Path(directory)
        (tmp / "WebView2.h").write_bytes(
            header.replace(b'"EventToken.h"', b'"eventtoken.h"')
        )
        subprocess.run(
            [
                *zig,
                "cc",
                "-target",
                "x86_64-windows-gnu",
                "-DWINVER=0x0A00",
                "-U_WIN32_WINNT",
                "-D_WIN32_WINNT=0x0A00",
                "-fms-extensions",
                "-fno-exceptions",
                "-fno-rtti",
                "-municode",
                "-Wl,--subsystem,windows",
                "-Os",
                "-s",
                "-I",
                str(tmp),
                "tools/launcher.c",
                "tools/window.cpp",
                "tools/launcher.rc",
                "-luser32",
                "-lole32",
                "-luuid",
                "-lshell32",
                "-o",
                str(tmp / "ImageFusion.exe"),
            ],
            cwd=ROOT,
            check=True,
        )
        (tmp / "WebView2Loader.dll").write_bytes(loader)
        for name in ("WebView2Loader.dll", "ImageFusion.exe"):
            (tmp / name).replace(ROOT / name)


if __name__ == "__main__":
    build()
