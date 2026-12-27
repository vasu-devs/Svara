"""Stage the verified desktop package without installing or starting the app."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.request import urlretrieve

HERE = Path(__file__).resolve().parent
RELEASE = json.loads((HERE / "release.json").read_text())
HOME = Path(os.getenv("SVARA_TRIAL_HOME", HERE / ".runtime")).resolve()
APP = HOME / RELEASE["sha256"] / "opt/svara"
PYTHON = APP / "usr/bin/python3.12"


def prepare(archive):
    with archive.open("rb") as src:
        if hashlib.file_digest(src, "sha256").hexdigest() != RELEASE["sha256"]:
            raise SystemExit("This package does not match the website’s download. Check release.json.")
    if not PYTHON.is_file():
        with tempfile.TemporaryDirectory(dir=HOME) as tmp:
            subprocess.run(["bsdtar", "-xf", archive, "-C", tmp, "opt/svara"], check=True)
            APP.parent.parent.mkdir(exist_ok=True)
            Path(tmp, "opt").rename(APP.parent)
    # Install the transport separately. Keep the distributed Python, NumPy,
    # LiveBackend, Node, native recognizer and cleanup pipeline untouched.
    subprocess.run(["uv", "pip", "install", "--python", PYTHON, "--only-binary", ":all:",
                    "--target", HOME / "packages", "aiohttp==3.14.5"], check=True)


if __name__ == "__main__":
    HOME.mkdir(parents=True, exist_ok=True)
    if len(sys.argv) > 1:
        prepare(Path(sys.argv[1]).resolve())
    else:
        with tempfile.TemporaryDirectory(dir=HOME) as tmp:
            path = Path(tmp) / RELEASE["asset"]
            urlretrieve(f"https://github.com/vasu-devs/Svara/releases/download/{RELEASE['tag']}/{path.name}", path)
            prepare(path)
    print(f"Staged {RELEASE['tag']}. Run python3 trial/server.py to load the models.")
