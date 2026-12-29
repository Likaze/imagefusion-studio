"""Compile an NSIS 3 installer from the portable build's validated file list."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PureWindowsPath
import re
import shutil
import subprocess
import tempfile
import zipfile
import package


def removal(names):
    dirs, seen, files = set(), set(), []
    for name in names:
        path = PureWindowsPath(name)
        if (
            not re.fullmatch(r"[A-Za-z0-9_./+ -]+", name)
            or path.as_posix() != name
            or path.anchor
            or not path.parts
            or any(part.endswith((".", " ")) or part == ".." for part in path.parts)
            or path.parts[0].lower() == "data"
            or name.lower() in seen
        ):
            raise ValueError(name)
        seen.add(name.lower())
        if name != "ImageFusion.exe":
            files.append(f'Delete "$INSTDIR\\{path}"')
        dirs.update(p for p in path.parents if p.parts)
    for parent in sorted(dirs, key=lambda d: (-len(d.parts), str(d))):
        files.append(f'RMDir "$INSTDIR\\{parent}"')
    return "\n".join(files) + "\n"


def verify(exe, payload, seven, root):
    unpack = root / "inspect"
    subprocess.run([seven, "x", "-y", "-bd", "-o" + str(unpack), str(exe)],
                   check=True, stdout=subprocess.DEVNULL)
    for entry in payload.rglob("*"):
        if entry.is_file():
            out = unpack / entry.relative_to(payload)
            if out.read_bytes() != entry.read_bytes():
                raise ValueError(f"Payload mismatch: {out.name}")
    if (unpack / "data").exists():
        raise ValueError("Unexpected user data")
    print("Verified every embedded program file against the release manifest.")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--makensis", default="makensis")
    ap.add_argument("--sevenzip", help="Optional 7z executable to verify the NSIS archive")
    args = ap.parse_args()
    version = json.loads((package.ROOT / "package.json").read_text())["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Use a numeric release version")
    output = package.ROOT / f"ImageFusion-Studio-{version}-Setup-x64.exe"
    with tempfile.TemporaryDirectory(dir=package.ROOT) as temp:
        root = Path(temp)
        portable = root / "release.zip"
        package.build(portable)
        payload = root / "payload"
        with zipfile.ZipFile(portable) as src:
            names = [name.removeprefix("ImageFusion/") for name in src.namelist()]
            instructions = removal(names)
            total = sum(item.file_size for item in src.infolist())
            src.extractall(root)
        (root / "ImageFusion").rename(payload)
        (root / "version.nsh").write_text(
            f'!define VERSION "{version}"\n!define SIZE_KIB {(total + 1023) // 1024}\n')
        (root / "remove.nsh").write_text(instructions)
        shutil.copyfile(package.ROOT / "tools/installer.nsi", root / "installer.nsi")
        flag = "/" if os.name == "nt" else "-"
        log = subprocess.run(
            [args.makensis, flag+"INPUTCHARSET", "UTF8",
             *(["/OUTPUTCHARSET", "UTF8"] if os.name == "nt" else []),
             flag+"V4", "installer.nsi"],
            cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        )
        report = log.stdout.decode("utf-8", errors="replace")
        required = [
            r'WriteUninstaller: "$INSTDIR\Uninstall.exe"',
            r'CreateShortcut: "$DESKTOP\$LinkName.lnk"->"$INSTDIR\ImageFusion.exe"',
            r'CreateShortcut: "$SMPROGRAMS\$LinkName.lnk"->"$INSTDIR\ImageFusion.exe"',
            "Uninstall code+data:",
        ]
        if log.returncode or not all(row in report for row in required):
            raise RuntimeError("NSIS build or shortcut verification failed: " + report[-1600:])
        for line in report.splitlines():
            if line.lower().startswith("warning") or any(row in line for row in required):
                print(line)
        exe = root / "ImageFusion-x64.exe"
        if args.sevenzip:
            verify(exe, payload, args.sevenzip, root)
        exe.replace(output)
        print(output.name, len(names), "files", output.stat().st_size,
              hashlib.sha256(output.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
