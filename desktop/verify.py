"""Exercise the actual copy unpacked from a release zip, or a Linux checkout."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
reference = json.loads((ROOT / "desktop/t3-reference.json").read_text())
command = sys.argv[1:] or [sys.executable, "-m", "desktop.launch"]
with tempfile.TemporaryDirectory() as d:
    report = Path(d) / "transcripts.json"
    result = subprocess.run([*command, "--check", str(report),
                             *(str(ROOT / f"bench/corpus/{clip}.wav") for clip in reference)],
                            cwd=ROOT, timeout=900)
    if report.exists():
        print(report.read_text(encoding="utf-8"), flush=True)
    result.check_returncode()
    outputs = json.loads(report.read_text(encoding="utf-8"))
    for clip, text in reference.items():
        if outputs[clip]["final"] != text or outputs[clip]["live"] < 1:
            raise SystemExit(f"{clip} failed live parity with the custom T3 build, expected {text!r}")
    print(f"All {len(reference)} clips had live updates and exact final text.")
