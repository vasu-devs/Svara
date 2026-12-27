"""The live engine: text that corrects itself while you are still speaking.

A Node child process (`engine/`) hosts the speech pipeline of T3 Code (MIT; see
engine/NOTICE.md), with the live preview and spoken repairs written for it by
Svara's author. It hears the current phrase again on every update, drops hesitations
and applies spoken repairs ("to Alice, sorry, to Bob" -> "to Bob"), so unlike
the other backends it hands back finished prose rather than raw words.

Two ways in:
- `open(on_update, words)` -> `LiveSession`: the app's path. Feed audio as it
  arrives; every update is the whole text so far.
- `transcribe` / `transcribe_partial`: the ordinary backend protocol, used for
  crash recovery and `--test`.

Audio and text cross a pipe to the child and nothing else.
"""

import json
import logging
import os
import queue
import shutil
import struct
import subprocess
import sys
import threading
from pathlib import Path
from typing import Callable

import numpy as np

from .base import BackendCaps, Segment

log = logging.getLogger(__name__)

PARAKEET = "handy-computer/parakeet-unified-en-0.6b-gguf"
NANO = "handy-computer/cohere-transcribe-2.0-nano-gguf"
MODELS = {"parakeet": PARAKEET, "nano": NANO}


def engine_root() -> Path:
    if getattr(sys, "frozen", False):
        folder = Path(sys.executable).resolve().parent
        if sys.platform == "darwin":
            folder = folder.parent / "Resources"
        return folder / "engine"
    return Path(__file__).resolve().parents[2] / "engine"


ENGINE = engine_root() / "dist" / "svara-engine.mjs"
DATA = Path(os.environ.get("SVARA_ENGINE_DIR") or Path(
    os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "svara" / "engine")
FRAME = 1600                 # 100 ms at 16 kHz, the cadence the engine was tuned on
DOWNLOAD_TIMEOUT_S = 3600    # first run fetches about 700 MB
REPLY_TIMEOUT_S = 30


class EngineError(RuntimeError):
    """The child process failed or answered with an error. Never carries text."""


def dictionary_words(cfg: dict | None) -> list[dict]:
    """Svara's dictionary in the engine's shape: a spelling and what it is
    misheard as. Spellings must be unique, and the engine takes 100 of them."""
    cfg = cfg or {}
    aliases: dict[str, list[str]] = {str(w).strip(): [] for w in cfg.get("words") or []}
    for heard, typed in (cfg.get("replacements") or {}).items():
        aliases.setdefault(str(typed).strip(), []).append(str(heard).strip())
    seen: set[str] = set()
    out = []
    terms = {t.lower() for t in aliases}
    for term, heard in aliases.items():
        if not term or len(term) > 50 or term.lower() in seen:
            continue
        seen.add(term.lower())
        keep = []
        for h in heard:
            if h and len(h) <= 50 and h.lower() not in seen and h.lower() not in terms and len(keep) < 8:
                seen.add(h.lower())
                keep.append(h)
        out.append({"term": term, "aliases": keep})
    return out[:100]


class TypedText:
    """What to have typed while the engine is still changing its mind.

    The engine hears the phrase again five times a second, and a comma or a word
    far back can flip each time. In a preview that costs nothing; by keystroke it
    means erasing and retyping everything after it. So punctuation and capitals
    wait for the finished text, and a different word has to hold for `HOLD`
    updates (about half a second) before what is typed is changed."""

    HOLD = 3

    def __init__(self):
        self.words: list[str] = []
        self._change: tuple | None = None
        self._held = 0

    def update(self, settled: str, moving: str) -> str:
        words, done = (settled + moving).split(), len(settled.split())
        plain = [_plain(w) for w in words]
        same = 0
        for typed, heard in zip(self.words, plain):
            if _plain(typed) != heard:
                break
            same += 1
        if same == len(self.words):
            self._change = None
            self.words += words[same:done]
        elif same < len(words):      # fewer words than typed is not a change yet
            change = (same, plain[same])
            self._held = self._held + 1 if change == self._change else 1
            self._change = change
            if self._held >= self.HOLD:
                self._change = None
                self.words = self.words[:same] + words[same:done]
        return " ".join(self.words)


def _plain(word: str) -> str:
    return "".join(c for c in word.lower() if c.isalnum()) or word


class LiveSession:
    """One dictation. `feed` never blocks on recognition; `finish` does."""

    def __init__(self, backend: "LiveBackend", on_update: Callable[[str, str], None]):
        self._backend = backend
        self._on_update = on_update
        self._final: queue.Queue = queue.Queue()
        self._rest = np.empty(0, np.float32)
        self.fed = 0                 # samples handed over, so the caller knows where to resume
        self.closed = False

    def feed(self, audio: np.ndarray, flush: bool = False) -> None:
        self.fed += len(audio)
        audio = np.concatenate([self._rest, audio])
        whole = len(audio) if flush else len(audio) // FRAME * FRAME
        for i in range(0, whole, FRAME):
            pcm = (np.clip(audio[i:min(i + FRAME, whole)], -1, 1) * 32767).astype("<i2")
            self._backend._send(b"A", pcm.tobytes())
        self._rest = audio[whole:]

    def finish(self) -> str:
        try:
            self.feed(np.empty(0, np.float32), flush=True)
        except EngineError:
            pass                     # `_end` meets the same fault and cleans up
        # Slow machines need longer for longer audio; nobody waits on a stuck one.
        return self._end("finish", REPLY_TIMEOUT_S + self.fed / 16000)

    def cancel(self) -> None:
        if not self.closed:
            self._end("cancel", REPLY_TIMEOUT_S)

    def _end(self, command: str, timeout: float) -> str:
        """The last word on this session; only then may the next one start."""
        try:
            self._backend._command(type=command)
            event = self._final.get(timeout=timeout)
        except queue.Empty:
            self._backend.close()
            raise EngineError("the speech engine did not answer") from None
        finally:
            self.closed = True
            self._backend._session = None
            self._backend._turn.release()
        if event["type"] == "error":
            raise EngineError(event.get("message") or "the speech engine failed")
        return event.get("text") or ""


class LiveBackend:
    compute_used = "int8"

    def __init__(self, mcfg: dict):
        self.cfg = mcfg
        live = mcfg.get("live") or {}
        self._model = MODELS.get(live.get("model", "parakeet"), live.get("model"))
        self.device_used = live.get("device", "auto")
        self.capabilities = BackendCaps(
            name="live", streaming_native=True, multilingual=self._model != PARAKEET,
            word_timings=False, translate=False, hotwords=True)
        self.model = self._model
        self.words: list[dict] = []
        self._write = threading.Lock()
        self._replies: queue.Queue = queue.Queue()
        self._session: LiveSession | None = None
        self._turn = threading.Lock()   # held from `open` until that session ends
        if getattr(sys, "frozen", False):
            node = engine_root() / ("node.exe" if os.name == "nt" else "node")
            if not node.is_file():
                raise EngineError("Missing bundled runtime. Extract the whole Svara archive.")
        else:
            node = live.get("node") or shutil.which("node")
        if not node:
            raise EngineError("Node.js 22.15 or newer is needed for the live engine")
        if not ENGINE.is_file():
            raise EngineError(f"{ENGINE} is missing: run ./run.sh to fetch it")
        env = {**os.environ, "SVARA_ENGINE_DIR": str(DATA), "SVARA_MODEL": self._model,
               "SVARA_ACCELERATION": self.device_used}
        self._child = subprocess.Popen(
            [node, str(ENGINE)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, env=env,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        threading.Thread(target=self._read, daemon=True, name="live-engine").start()
        try:
            self._command(type="prepare")
            self._reply(DOWNLOAD_TIMEOUT_S)
        except BaseException:
            self.close()
            raise
        log.info("live engine ready (%s, %s)", self._model, self.device_used)

    # -- the pipe -------------------------------------------------------------

    def _send(self, kind: bytes, payload: bytes) -> None:
        with self._write:
            try:
                self._child.stdin.write(kind + struct.pack("<I", len(payload)) + payload)
                self._child.stdin.flush()
            except (OSError, ValueError) as e:
                raise EngineError("the speech engine stopped") from e

    def _command(self, **message) -> None:
        self._send(b"J", json.dumps(message).encode())

    def _read(self) -> None:
        for line in self._child.stdout:
            try:
                event = json.loads(line)
            except ValueError:
                log.warning("the speech engine printed something that is not an event")
                continue
            kind, session = event["type"], self._session
            if kind == "update":
                if session is not None:
                    try:
                        session._on_update(event["committed"], event["tentative"])
                    except Exception:  # noqa: BLE001 — a display fault must not stop the reader
                        log.warning("live update could not be shown", exc_info=True)
            elif kind == "downloading":
                log.info("downloading %s (%d MB), once", event["model"], event["bytes"] // 1_000_000)
            elif session is not None and kind in ("final", "cancelled", "error"):
                session._final.put(event)
            else:
                self._replies.put(event)
        gone = {"type": "error", "message": "the speech engine stopped"}
        self._replies.put(gone)
        if self._session is not None:
            self._session._final.put(gone)

    def _reply(self, timeout: float) -> dict:
        try:
            event = self._replies.get(timeout=timeout)
        except queue.Empty:
            raise EngineError("the speech engine did not answer") from None
        if event["type"] == "error":
            raise EngineError(event.get("message") or "the speech engine failed")
        return event

    @property
    def alive(self) -> bool:
        return self._child.poll() is None

    def close(self) -> None:
        """Closing stdin asks the child to leave; it is killed if it lingers."""
        try:
            self._child.stdin.close()
            self._child.wait(3)
        except (OSError, ValueError, subprocess.TimeoutExpired):
            self._child.kill()
            self._child.wait()
        self._child.stdout.close()

    def __del__(self):
        if getattr(self, "_child", None) is not None and self._child.poll() is None:
            self._child.kill()

    # -- dictation --------------------------------------------------------------

    def open(self, on_update: Callable[[str, str], None], recorded: bool = False) -> LiveSession:
        """`recorded` audio is already complete: heard once at the end, no updates.
        One session at a time: a dictation started while the last one is still
        being finished waits here, and its audio waits in the recorder."""
        if not self._turn.acquire(timeout=REPLY_TIMEOUT_S):
            raise EngineError("the speech engine is still busy")
        try:
            self._command(type="start", recorded=recorded, options={
                "speechLanguage": self.cfg.get("language") or "en",
                "speechCustomWords": self.words})
            self._reply(REPLY_TIMEOUT_S)
        except BaseException:
            self._turn.release()
            raise
        self._session = LiveSession(self, on_update)
        return self._session

    def transcribe(self, audio: np.ndarray, prompt: str | None = None) -> list[Segment]:
        session = self.open(lambda *_: None, recorded=True)
        session.feed(np.asarray(audio, np.float32))
        text = session.finish().strip()
        return [Segment(text, 0.0, len(audio) / 16000)] if text else []

    def transcribe_partial(self, audio, prompt: str | None = None) -> list[Segment]:
        return self.transcribe(audio)
