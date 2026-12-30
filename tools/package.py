"""Build the portable zip from an explicit allowlist. No data directories."""

import hashlib
import io
import struct
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PY_URL = "https://www.python.org/ftp/python/3.13.15/python-3.13.15-embed-amd64.zip"
PY_HASH = "d1f04d990aee1253d8569e8e5104e30fa9f5fa830899f14843448872d936a2cf"
ZIP = ROOT / "ImageFusion-Studio-2.1.4-win64.zip"
GROUPS = [
    "ImageFusion.exe",
    "WebView2Loader.dll",
    "tools/window.cpp",
    "Start.cmd",
    "Check.cmd",
    "Migrate.cmd",
    "CHANGELOG.md",
    "TESTING.md",
    ".github/workflows/check.yml",
    "README.md",
    "docs/studio.png",
    "docs/IFS-Models.png",
    "docs/compare.png",
    "RESUME.md",
    "THIRD_PARTY.md",
    "LICENSE",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    ".gitignore",
    "engine/*.py",
    "engine/models.json",
    "engine/krea.json",
    "engine/tagger.json",
    "engine/vendor/websocket_client-1.8.0-py3-none-any.whl",
    "licenses/*.txt",
    "src/*.ts",
    "src/*.tsx",
    "src/*.css",
    "ui/index.html",
    "ui/app.js",
    "ui/style.css",
    "ui/mark.svg",
    "ui/before.png",
    "ui/after.png",
    "ui/tag-worker.js",
    "ui/ort.wasm.min.js",
    "ui/ort-wasm-simd-threaded.wasm",
    "ui/ort-wasm-simd-threaded.mjs",
    "tests/*.py",
    "tests/*.cjs",
    "tools/*.py",
    "tools/launcher.c",
    "tools/launcher.rc",
    "tools/installer.nsi",
    "tools/mica.ico",
    "tools/python-files.txt",
]


def digest(b):
    return hashlib.sha256(b).hexdigest()


def python_files():
    manifest = (ROOT / "tools/python-files.txt").read_text().splitlines()
    archive = None
    if not (ROOT / "python/python.exe").is_file():
        with urllib.request.urlopen(PY_URL, timeout=120) as r:
            blob = r.read()
        if digest(blob) != PY_HASH:
            raise ValueError("Python archive checksum mismatch")
        archive = zipfile.ZipFile(io.BytesIO(blob))
    for row in manifest:
        h, name = row.split("  ", 1)
        if Path(name).name != name:
            raise ValueError("Invalid filename")
        data = archive.read(name) if archive else (ROOT / "python" / name).read_bytes()
        if digest(data) != h:
            raise ValueError("Unexpected Python file: " + name)
        yield "python/" + name, data


def files():
    for pattern in GROUPS:
        paths = sorted(ROOT.glob(pattern))
        if not paths:
            raise FileNotFoundError(pattern)
        for f in paths:
            if f.is_symlink() or not f.is_file():
                raise ValueError(str(f))
            yield f.relative_to(ROOT).as_posix(), f.read_bytes()
    yield from python_files()


def build(destination=ZIP):
    checks = {}
    temp = destination.with_suffix(".zip.tmp")
    with zipfile.ZipFile(temp, "w", zipfile.ZIP_DEFLATED, compresslevel=7) as z:
        for name, data in files():
            if name in checks or name.lower().endswith(
                (
                    ".pth",
                    ".safetensors",
                    ".ckpt",
                    ".gguf",
                    ".pt",
                    ".onnx",
                    ".bin",
                    ".log",
                    ".db",
                )
            ):
                raise ValueError(name)
            if (
                name == "WebView2Loader.dll"
                and digest(data)
                != "462b36fd1be6ca9f7563466a89e57c41ef4a4def3e0a84fa885d203aea4a3aaf"
            ):
                raise ValueError("Unexpected WebView2 loader")
            if name.endswith((".exe", ".dll")) and (
                data[:2] != b"MZ"
                or data[struct.unpack_from("<I", data, 60)[0] :][:6]
                != b"PE\x00\x00\x64\x86"
            ):
                raise ValueError("Expected Windows x64: " + name)
            checks[name] = digest(data)
            z.writestr("ImageFusion/" + name, data)
        z.writestr(
            "ImageFusion/checksums.txt",
            "".join(h + "  " + name + "\n" for name, h in checks.items()),
        )
    with zipfile.ZipFile(temp) as z:
        if z.testzip():
            raise ValueError("Bad archive")
        for k, h in checks.items():
            if digest(z.read("ImageFusion/" + k)) != h:
                raise ValueError(k)
    temp.replace(destination)
    print(
        destination,
        len(checks) + 1,
        "files",
        destination.stat().st_size,
        "bytes",
        digest(destination.read_bytes()),
    )


if __name__ == "__main__":
    build()
