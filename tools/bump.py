"""Update the coordinated Windows / package versions before rebuilding."""

from pathlib import Path
import json
import sys
import re


def bump(new):
    root = Path(__file__).resolve().parents[1]
    if not re.fullmatch(r"\d+\.\d+\.\d+(-beta\.\d+)?", new):
        raise ValueError(new)
    old = json.loads((root / "package.json").read_text())["version"]
    for name in (
        ".github/workflows/check.yml",
        "package.json",
        "package-lock.json",
        "engine/install.py",
        "engine/metrics.py",
        "src/main.tsx",
        "tests/test_release.py",
        "tools/check.py",
        "tools/launcher.rc",
        "tools/package.py",
        "README.md",
        "RESUME.md",
    ):
        file = root / name
        raw = file.read_bytes()
        if old.encode() not in raw:
            raise ValueError(name)
        data = raw.replace(old.encode(), new.encode(), 2 if name == "package-lock.json" else -1)
        if name.endswith(".rc") or name == "tests/test_release.py":
            data = data.replace(
                (old.split("-")[0].replace(".", ",") + ",0").encode(),
                (new.split("-")[0].replace(".", ",") + ",0").encode(),
            )
        file.write_bytes(data)


if __name__ == "__main__":
    bump(sys.argv[1])
