"""Compare the loopback microphone stream with the packaged Record function. No GUI."""
import asyncio
import os
from pathlib import Path
import sys
import threading
import time
import wave

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from prepare import PYTHON

if not PYTHON.exists():
    raise SystemExit("Run python3 trial/prepare.py first.")
if Path(sys.executable).resolve() != PYTHON:
    os.execv(PYTHON, [str(PYTHON), "-I", "-B", str(Path(__file__).resolve()), *sys.argv[1:]])

from server import FRAME, PACKAGE, RELEASE, Trial, config, configure_hosted_worker, load, np, web
from aiohttp.test_utils import TestClient, TestServer
from window import record


class Clip:
    """The same mono floats and pacing on both input paths."""

    def __init__(self, path):
        with wave.open(str(path)) as source:
            if (source.getnchannels(), source.getsampwidth(), source.getframerate()) != (1, 2, 16000):
                raise ValueError("Expected 16 kHz mono PCM16 WAV")
            self.pcm = np.frombuffer(source.readframes(source.getnframes()), "<i2").astype("<f4") / 32768
        self.stop = threading.Event()

    def __enter__(self):
        self.start = time.monotonic()
        self.offset = 0
        self.stop.clear()
        return self

    def __exit__(self, *_):
        self.stop.set()

    def read(self, count):
        data = self.pcm[self.offset:self.offset + count]
        self.offset += len(data)
        time.sleep(max(0, self.start + self.offset / 16000 - time.monotonic()))
        if self.offset == len(self.pcm):
            self.stop.set()
        return data.reshape(-1, 1), False


def desktop(paths):
    # Collect references before enabling the server-only worker profile.
    # Running the candidate on both sides would hide recognition regressions.
    cfg = config.load(PACKAGE / "config-linux.yaml")
    cfg["asr"]["live"]["device"] = "cpu"
    engine = load(cfg)
    results = {}
    try:
        for path in paths:
            clip = Clip(path)
            changes = []
            results[path] = record(engine, clip, clip.stop, changes.append)
            if not changes or not results[path]:
                raise AssertionError(f"{path.name} missing desktop result or live updates")
    finally:
        engine.close()
    return results


async def check(trial, client, url, path, direct):
    clip = Clip(path)
    async with client.ws_connect(url, origin=trial.origin) as socket:
        assert await socket.receive_json() == {"ready": RELEASE["sha256"], "seconds": trial.seconds}

        stopped = first = None

        async def feed():
            nonlocal stopped
            with clip:
                while not clip.stop.is_set():
                    frame, _ = await asyncio.to_thread(clip.read, FRAME)
                    await socket.send_bytes(frame.tobytes())
            stopped = time.monotonic()
            await socket.send_str("stop")

        result = None
        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(feed())
            async for message in socket:
                event = message.json()
                if "update" in event:
                    assert event["update"].startswith(event["committed"])
                if event.get("update") and first is None and stopped is None:
                    first = time.monotonic() - clip.start
                if "final" in event:
                    result = event["final"]
        if first is None or stopped is None or result != direct:
            raise AssertionError(f"{path.name} failed desktop comparison")
        print(f"{path.name} matched desktop, first text {first:.2f}s, "
              f"after stop {time.monotonic() - stopped:.2f}s", flush=True)


async def main(paths):
    references = await asyncio.to_thread(desktop, paths)
    configure_hosted_worker()
    app = web.Application()
    trial = Trial("https://svara.siddhvasudev.com", hosted=True)
    url = "/dictate/" + RELEASE["tag"]
    app.router.add_get(url, trial.handle)
    app.router.add_get(url + "/ready", trial.warm)
    try:
        async with TestClient(TestServer(app)) as client:
            assert trial.seconds == RELEASE["trialSeconds"]
            assert (await client.get(url + "/ready")).status == 204
            assert not trial.turn.locked()
            for origin in (None, "https://unrelated.invalid", "https://svara.vasudev.live"):
                headers = {"Origin": origin} if origin else {}
                assert (await client.get(url, headers=headers)).status == 403
            print("Hosted trial rejects missing and untrusted origins", flush=True)
            for path in paths:
                await check(trial, client, url, path, references[path])
    finally:
        trial.engine.close()


if __name__ == "__main__":
    files = [Path(p) for p in sys.argv[1:]] or sorted((HERE.parents[1] / "bench/corpus").glob("sample-*.wav"))
    if not files:
        raise SystemExit("No speech samples found.")
    asyncio.run(main(files))
