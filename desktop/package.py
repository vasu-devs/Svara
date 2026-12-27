"""Produce a native installer. Exercise the actual installation on a clean CI host."""
import os
import plistlib
from pathlib import Path
import shutil
import subprocess
import sys
import urllib.request

root = Path(__file__).resolve().parent.parent
os.chdir(root)
sys.path.insert(0, str(root))
from mywhisper import __version__
mac = sys.platform == "darwin"
if sys.platform not in ("win32", "darwin"):
    raise SystemExit("Use run.sh for Linux")
target = "macOS-arm64" if mac else "Windows-x64"
installer = root / "dist" / (f"Svara-{target}.pkg" if mac else f"Svara-{target}-Setup.exe")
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
if mac:
    path = app / "Contents/Info.plist"
    plist = plistlib.loads(path.read_bytes())
    plist.update(LSUIElement=True, CFBundleVersion=__version__, CFBundleShortVersionString=__version__,
                 NSMicrophoneUsageDescription="Svara uses your microphone for on-device voice typing.")
    path.write_bytes(plistlib.dumps(plist))
    run("codesign", "--force", "--deep", "--sign", "-", app)
    # Install into Applications even when another copy is in Downloads.
    payload = root / "build/pkg-root"
    payload.mkdir(exist_ok=True)
    run("ditto", app, payload / app.name)
    components = root / "build/components.plist"
    components.write_bytes(plistlib.dumps([dict(RootRelativeBundlePath=app.name,
        BundleHasStrictIdentifier=True, BundleIsRelocatable=False,
        BundleIsVersionChecked=True, BundleOverwriteAction="upgrade")]))
    run("pkgbuild", "--identifier", "com.siddhvasudev.svara",
        "--version", __version__, "--install-location", "/Applications",
        "--root", payload, "--component-plist", components, installer)
else:
    iscc = shutil.which("iscc") or str(Path(os.environ["ProgramFiles(x86)"]) / "Inno Setup 6/ISCC.exe")
    run(iscc, "/Qp", f"/DSvaraVersion={__version__}", root / "desktop/windows.iss")

print(f"Built {installer.name} ({installer.stat().st_size:,} bytes)", flush=True)
# Installing into the real application directories is only for disposable hosted runners.
if os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("SVARA_CI_HOST") == "github-hosted":
    if mac:
        destination = Path("/Applications/Svara.app")
        if destination.exists():
            raise SystemExit(f"Unexpected existing installation: {destination}")
        run("sudo", "-n", "installer", "-pkg", installer, "-target", "/")
        run("codesign", "--verify", "--deep", "--strict", destination)
        executable = destination / "Contents/MacOS/Svara"
    else:
        destination = Path(os.environ["LOCALAPPDATA"]) / "Programs/Svara"
        if destination.exists():
            raise SystemExit(f"Unexpected existing installation: {destination}")
        run(installer, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/SP-", timeout=200)
        executable = destination / "Svara.exe"
        link = Path(os.environ["APPDATA"]) / "Microsoft/Windows/Start Menu/Programs/Svara.lnk"
        if not link.is_file():
            raise SystemExit("The Start menu shortcut is missing")
    print(f"Checking installed app and first-run setup at {executable}", flush=True)
    run(sys.executable, "desktop/verify.py", executable, env={**os.environ, "SVARA_VERIFY_SETUP": "1"})
    if not mac:
        run(destination / "unins000.exe", "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", timeout=120)
        if executable.exists() or link.exists():
            raise SystemExit("Windows uninstall left a program or shortcut")
elif os.environ.get("GITHUB_ACTIONS") == "true":
    raise SystemExit("The installation test needs a disposable GitHub-hosted runner.")
