"""Build on the target OS and verify the archive after extraction."""
import os
import plistlib
from pathlib import Path
import shutil
import subprocess
import sys
import urllib.request

root = Path(__file__).resolve().parent.parent
os.chdir(root)
mac = sys.platform == "darwin"
if sys.platform not in ("win32", "darwin"):
    raise SystemExit("Use run.sh for Linux")
target = "macOS-arm64" if mac else "Windows-x64"
archive = root / "dist" / f"Svara-{target}.zip"
app = root / "dist" / ("Svara.app" if mac else "Svara")
resources = app / "Contents/Resources" if mac else app
engine = resources / "engine"
node = Path(shutil.which("node"))
expected_platform = "darwin-arm64" if mac else "win32-x64"


def run(*args, **kwargs):
    subprocess.run(list(args), check=True, **kwargs)


def ignore_other_platforms(path, names):
    # onnxruntime ships all targets in one tarball, even on Windows.
    path = Path(path)
    if path.name == "napi-v6" and path.parent.parent.name == "onnxruntime-node":
        return set(names) - {sys.platform}
    if path.name == sys.platform and path.parent.name == "napi-v6":
        return set(names) - {"arm64" if mac else "x64"}
    return {".bin", ".package-lock.json", ".cache"}


platform = subprocess.check_output([node, "-p", "process.platform+'-'+process.arch"], text=True).strip()
if platform != expected_platform:
    raise SystemExit(f"Expected {expected_platform}, got {platform}")
# Keep licences of packages inlined into the JS bundle before pruning dev dependencies.
notices = root / "build/notices"
notices.mkdir(parents=True, exist_ok=True)
for module in ["effect", "@effect/platform-node", "yauzl", "pend"]:
    for path in (root / "engine/node_modules" / module).glob("LICENSE*"):
        shutil.copy2(path, notices / f"{module.replace('/', '-')}-{path.name}")
run(shutil.which("npm"), "prune", "--omit=dev", "--no-save", "--no-audit", "--no-fund", cwd="engine")
run(sys.executable, "-m", "PyInstaller", "--noconfirm", "--windowed", "--onedir",
    "--name", "Svara", "--paths", str(root), "--specpath", "build",
    "--icon", str(root / ("assets/icon.png" if mac else "assets/icon.ico")),
    "--hidden-import", "pystray._darwin" if mac else "pystray._win32",
    "--osx-bundle-identifier", "com.siddhvasudev.svara", str(root / "desktop/launch.py"))
shutil.copytree("engine/dist", engine / "dist")
shutil.copytree("engine/node_modules", engine / "node_modules", ignore=ignore_other_platforms)
shutil.copy2(node, engine / node.name)
shutil.copytree(notices, engine / "notices")
for path in ["LICENSE", "engine/NOTICE.md", "engine/vendor/t3code/LICENSE", "engine/vendor/hex/LICENSE"]:
    shutil.copy2(path, engine / "notices" / path.replace("/", "-"))
version = subprocess.check_output([node, "--version"], text=True).strip()
urllib.request.urlretrieve(f"https://raw.githubusercontent.com/nodejs/node/{version}/LICENSE",
                           engine / "notices/Node-LICENSE")
unpacked = root / "build/Extracted Svara"
unpacked.mkdir(exist_ok=True)
if mac:
    path = app / "Contents/Info.plist"
    plist = plistlib.loads(path.read_bytes())
    plist.update(LSUIElement=True, NSMicrophoneUsageDescription="Svara uses your microphone for on-device voice typing.")
    path.write_bytes(plistlib.dumps(plist))
    run("codesign", "--force", "--deep", "--sign", "-", app)
    run("ditto", "-c", "-k", "--keepParent", app, archive)
    run("ditto", "-x", "-k", archive, unpacked)
    run("codesign", "--verify", "--deep", "--strict", unpacked / app.name)
    executable = unpacked / app.name / "Contents/MacOS/Svara"
else:
    shutil.make_archive(str(archive.with_suffix("")), "zip", app.parent, app.name)
    shutil.unpack_archive(archive, unpacked)
    executable = unpacked / app.name / "Svara.exe"
print(f"Checking extracted {archive.name} ({archive.stat().st_size:,} bytes)", flush=True)
run(sys.executable, "desktop/verify.py", executable)
