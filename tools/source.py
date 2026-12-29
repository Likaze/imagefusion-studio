"""Small developer distribution. Runtime dependencies are not duplicated."""

from pathlib import Path
import json
import zipfile
import hashlib
from package import ROOT, GROUPS


def main():
    version = json.loads((ROOT / "package.json").read_text())["version"]
    dest = ROOT / f"ImageFusion-Studio-{version}-source.zip"
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED, compresslevel=7) as z:
        for pattern in GROUPS:
            if pattern in ("ImageFusion.exe", "WebView2Loader.dll"):
                continue
            files = sorted(ROOT.glob(pattern))
            if not files:
                raise FileNotFoundError(pattern)
            for f in files:
                if f.is_symlink() or not f.is_file():
                    raise ValueError(f)
                z.write(f, "ImageFusion/" + f.relative_to(ROOT).as_posix())
    with zipfile.ZipFile(dest) as z:
        assert z.testzip() is None
        print(
            dest.name,
            len(z.namelist()),
            dest.stat().st_size,
            hashlib.sha256(dest.read_bytes()).hexdigest(),
        )


if __name__ == "__main__":
    main()
