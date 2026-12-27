"""Bake the release's exact model files into the private service, never the page."""
from hashlib import file_digest
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile

from prepare import APP, HOME

# Matching SpeechModelStore, silero.ts and CleanupTagger from the bundled engine.
MODELS = (
    ("parakeet-unified-en-0.6b-gguf", "7e948f21b7bdbac698d3318db9d350f1096f3b6c",
     "parakeet-unified-en-0.6b-Q8_0.gguf", "4b50b6dd862bf6e346929aaf4f5eaacec003bfa3f56462d6c874b41ef2f38795"),
    ("silero-vad-v6.2-gguf", "97bbd75179f535e4708bccdf61e9278b8b60dfc7",
     "silero-vad-v6.2-F32.gguf", "0d871a800c420fdd5d1b17a3aea4296d1c39608f0ff4a9295eb76457eb1c88e6"),
)
CLEANUP = "e8e468e3e36b45a0c62f6aab136a49ecb0de451e43690f02bffe5303140c42ce"


def fetch(url, target, digest):
    print(f"Preparing {target.name}", flush=True)
    with urlopen(url, timeout=120) as response, target.open("wb") as out:
        shutil.copyfileobj(response, out, 1024 * 1024)
    with target.open("rb") as source:
        if file_digest(source, "sha256").hexdigest() != digest:
            raise ValueError(f"Unexpected model file: {target.name}")


def prepare_models():
    engine = (APP / "usr/svara/engine/dist/svara-engine.mjs").read_text()
    if any(pin not in engine for pin in (CLEANUP, *(model[3] for model in MODELS))):
        raise ValueError("Update the model pins to match this desktop release.")
    speech = HOME / "models/speech"
    models = speech / "models"
    tagger = speech / "cleanup/tagger-3"
    models.mkdir(parents=True, exist_ok=True)
    tagger.mkdir(parents=True, exist_ok=True)
    for repo, revision, name, digest in MODELS:
        fetch(f"https://huggingface.co/handy-computer/{repo}/resolve/{revision}/{name}",
              models / name, digest)
    with TemporaryDirectory() as tmp:
        archive = Path(tmp) / "HexCleanupTagger-3-onnx.zip"
        fetch(f"https://github.com/anomalyco/hex/releases/download/model-cleanup-tagger-3/{archive.name}",
              archive, CLEANUP)
        with ZipFile(archive) as source:
            for name in ("cleanup_tagger_v3.int8.onnx", "tokenizer.json", "runtime.json"):
                entry, = (key for key in source.namelist() if Path(key).name == name)
                with source.open(entry) as part, (tagger / name).open("wb") as out:
                    shutil.copyfileobj(part, out)
    (tagger / ".pin").write_text(CLEANUP)


if __name__ == "__main__":
    prepare_models()
