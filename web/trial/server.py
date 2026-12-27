"""Serve the exported site and bridge microphone frames to the released Linux app."""
import argparse
import asyncio
from contextlib import suppress
import os
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from prepare import APP, HOME, PYTHON, RELEASE

if not PYTHON.is_file():
    raise SystemExit("Run python3 trial/prepare.py to verify the matching download first.")
if Path(sys.executable).resolve() != PYTHON:
    os.execv(PYTHON, [str(PYTHON), "-I", "-B", str(Path(__file__).resolve()), *sys.argv[1:]])

# Match desktop/linux/entry.py, without starting a GUI, global hooks, or history.
PACKAGE = APP / "usr/svara"
os.environ["PATH"] = f"{PYTHON.parent}:{os.environ['PATH']}"
os.environ["SVARA_STATE_DIR"] = str(HOME / "state")
os.environ.setdefault("SVARA_ENGINE_DIR", str(HOME / "models"))
sys.path[:0] = [str(PACKAGE), str(HOME / "packages")]
import numpy as np
from aiohttp import WSMsgType, web
from mywhisper import config
from mywhisper.asr.live import FRAME, LiveBackend, dictionary_words


def load(cfg):
    backend = LiveBackend(dict(cfg["model"], live=cfg["asr"]["live"]))
    backend.words = dictionary_words(config.merged_dictionary(cfg))
    return backend


class Trial:
    def __init__(self, origin):
        self.origin = origin
        self.cfg = config.load(PACKAGE / "config-linux.yaml")
        self.seconds = self.cfg["recording"]["max_seconds"]
        self.engine = load(self.cfg)
        self.turn = asyncio.Lock()

    async def handle(self, request):
        # Only the intended page may open a microphone session, including on localhost.
        if request.headers.get("Origin") != self.origin:
            raise web.HTTPForbidden()
        if self.origin.startswith("http://") and request.host != self.origin[7:]:
            raise web.HTTPForbidden()
        # aiohttp rejects messages at or above max_msg_size.
        socket = web.WebSocketResponse(compress=False, max_msg_size=FRAME * 4 + 1,
                                       receive_timeout=6, autoping=False)
        await socket.prepare(request)
        # A quick Record after Cancel may arrive while the old session
        # is still releasing the decoder. Allow it to finish, with a bound.
        try:
            await asyncio.wait_for(self.turn.acquire(), timeout=2)
        except TimeoutError:
            await socket.close(code=1013)
            return socket

        session = None
        try:
            if not self.engine.alive:
                self.engine.close()
                self.engine = await asyncio.to_thread(load, self.cfg)
            loop = asyncio.get_running_loop()
            updates = asyncio.Queue()

            # Use the same callback and finish result as desktop/linux/window.py.
            def preview(settled, moving):
                loop.call_soon_threadsafe(updates.put_nowait, settled + moving)

            session = await asyncio.to_thread(self.engine.open, preview)
            await socket.send_json({"ready": RELEASE["sha256"], "seconds": self.seconds})
            sender = asyncio.create_task(self.send_updates(socket, updates))
            try:
                async with asyncio.timeout(self.seconds + 8):
                    complete = await self.receive(socket, session)
            finally:
                sender.cancel()
                with suppress(asyncio.CancelledError, ConnectionError):
                    await sender
            if complete:
                final = await asyncio.to_thread(session.finish)
                await socket.send_json({"final": final})
        except (ConnectionError, TimeoutError):
            await socket.close(code=1001)
        except Exception:
            # Do not put samples, transcripts or internal errors on the wire or in logs.
            await socket.close(code=1011)
        finally:
            try:
                if session and not session.closed:
                    await asyncio.to_thread(session.cancel)
            finally:
                self.turn.release()
        return socket

    @staticmethod
    async def send_updates(socket, updates):
        while True:
            await socket.send_json({"update": await updates.get()})

    async def receive(self, socket, session):
        # Do not let queued frames outrun a real microphone by more than
        # a short network burst. Never take audio past the package limit.
        loop = asyncio.get_running_loop()
        start = loop.time()
        last = False
        async for message in socket:
            if message.type is WSMsgType.TEXT and message.data == "stop":
                return True
            data = message.data
            if (last or message.type is not WSMsgType.BINARY or not data or len(data) % 4
                    or session.fed + len(data) // 4 > min(self.seconds, loop.time() - start + 2) * 16000):
                break
            samples = np.frombuffer(data, dtype="<f4")
            if not np.isfinite(samples).all() or np.abs(samples).max() > 4:
                break
            last = len(samples) < FRAME
            await asyncio.to_thread(session.feed, samples)
        if not socket.closed:
            await socket.close(code=1008)
        return False


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("--port", type=int, default=8716)
    cli.add_argument("--open", action="store_true", help="Open the local site once the engine is listening")
    cli.add_argument("--origin", help="Exact HTTPS website origin behind a TLS proxy")
    cli.add_argument("--site", type=Path, default=HERE.parent / "out")
    args = cli.parse_args()
    local = f"http://127.0.0.1:{args.port}"
    if args.origin and not args.origin.startswith("https://"):
        cli.error("Remote trials require the HTTPS origin of the website.")
    app = web.Application()
    trial = Trial(args.origin or local)
    app.router.add_get("/dictate/" + RELEASE["tag"], trial.handle)
    if (args.site / "index.html").is_file():
        async def index(request):
            return web.FileResponse(args.site / "index.html")

        async def sand(request):
            return web.FileResponse(args.site / "sand/index.html")

        app.router.add_get("/Svara/", index)
        app.router.add_get("/Svara/sand/", sand)
        app.router.add_static("/Svara/", args.site)

    def ready(_):
        print(f"Svara {RELEASE['tag']} · {local}/Svara/", flush=True)
        if args.open:
            import webbrowser
            webbrowser.open(local + "/Svara/")

    try:
        web.run_app(app, host="127.0.0.1", port=args.port, access_log=None, print=ready,
                    shutdown_timeout=5)
    finally:
        trial.engine.close()


if __name__ == "__main__":
    main()
