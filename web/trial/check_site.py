"""Exercise a deployed Svara page using only the public benchmark recording."""
import argparse
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import time
import wave
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


HERE = Path(__file__).resolve().parent
RELEASE = json.loads((HERE / "release.json").read_text())
CLIP = HERE.parents[1] / "bench/corpus/sample-short.wav"


def sustained_clip(target):
    # Use the public fixture words in a longer stream so a slow decoder
    # cannot pass just because a two-word preview happened before Stop.
    words = []
    with wave.open(str(target), "wb") as output:
        output.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        for kind in ("long", "short", "technical", "short"):
            path = CLIP.with_name(f"sample-{kind}.wav")
            with wave.open(str(path)) as part:
                assert (part.getnchannels(), part.getsampwidth(), part.getframerate()) == (1, 2, 16000)
                output.writeframes(part.readframes(part.getnframes()))
            words.append(path.with_suffix(".txt").read_text().strip())
    return " ".join(words)


def check_scroll(page, result):
    editor = page.locator("textarea")
    dot = page.get_by_role("slider", name="Scroll transcript")
    expect(editor).to_have_css("scrollbar-width", "none")
    editor.fill((result + " ") * 6)
    dot.press("Home")
    assert editor.evaluate("e => e.scrollTop === 0 && e.scrollHeight > e.clientHeight")
    dot.press("End")
    assert editor.evaluate("e => e.scrollHeight - e.clientHeight - e.scrollTop < 2")
    editor.fill("Short edit")
    expect(dot).to_be_hidden()
    editor.fill(result)


def check(browser, site, clip, expected):
    context = browser.new_context(permissions=["microphone", "clipboard-read", "clipboard-write"])
    page = context.new_page()
    page.set_default_timeout(55000)
    requests, downloads, sockets, events = [], [], [], []

    def connected(socket):
        sockets.append(socket.url)
        socket.on("framereceived", lambda data: events.append(json.loads(data)))

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    page.on("websocket", connected)
    page.on("download", lambda item: downloads.append(item.suggested_filename))
    page.on("request", lambda request: requests.append(urlparse(request.url)))
    page.add_init_script("""
        const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        window.tracks = [];
        document.addEventListener("click", e => {
          if (e.target.closest('button[aria-describedby="trial-privacy"]')) {
            window.startClick = performance.now();
          }
        }, true);
        navigator.mediaDevices.getUserMedia = async options => {
          const stream = await get(options);
          tracks.push(...stream.getTracks());
          window.micStart = performance.now();
          return stream;
        };
    """)
    page.goto(site, wait_until="networkidle")
    button("Try in browser").click()
    expect(page.locator("#trial-privacy")).to_contain_text("Your audio streams to Svara’s servers as you speak")
    expect(page.locator("#trial-privacy")).to_contain_text(f'{RELEASE["trialSeconds"]} seconds')
    assert not sockets and page.evaluate("tracks.length === 0")
    button("Start dictating").click()
    button("Stop").wait_for()
    assert sockets == [site.replace("https://", "wss://") + "/dictate/" + RELEASE["tag"]]
    assert {"ready": RELEASE["sha256"], "seconds": RELEASE["trialSeconds"]} in events
    first = page.wait_for_function("document.querySelector('[data-tentative]') && performance.now()", timeout=10000)
    start, mic = page.evaluate("[startClick, micStart]")
    print(f"Click to microphone {(mic-start)/1000:.2f}s, microphone to first text {(first.json_value()-mic)/1000:.2f}s")
    limit = RELEASE["trialSeconds"]
    expect(page.get_by_role("timer")).to_contain_text(f"/ {limit // 60}:{limit % 60:02d}")
    expect(page.locator(".trial-dot")).to_be_hidden()
    field = page.locator("[data-dictation]")
    assert field.inner_text().strip()
    assert float(field.evaluate("e => parseFloat(getComputedStyle(e).fontSize)")) <= 19
    expect(field.locator("[data-tentative]").first).to_have_css("opacity", "0.5")
    with wave.open(str(clip)) as source:
        duration = source.getnframes() / source.getframerate()
    page.wait_for_function("ms => performance.now() - micStart >= ms", arg=duration * 1000 + 400)
    during = field.inner_text()
    button("Stop").click()
    stopped = time.monotonic()
    button("Copy text").wait_for()
    elapsed = time.monotonic() - stopped
    result = page.locator("textarea").input_value()
    assert any(item.get("update") and "committed" in item for item in events)
    assert events[-1]["final"] == result
    if expected:
        # Permit punctuation, capitalization and the C-Translate 2 spelling.
        assert re.sub(r"[^a-z0-9]", "", result.lower()) == re.sub(r"[^a-z0-9]", "", expected.lower())
        assert len(during.split()) >= 0.8 * len(result.split()), "Recognition fell behind speech"
        assert elapsed < 4, f"Stop took {elapsed:.2f}s"
    else:
        assert re.sub(r"[^a-z ]", "", result.lower()) == "hello world this is a svara benchmark clip"
    assert page.evaluate("tracks.length === 1 && tracks[0].readyState === 'ended'")
    if expected:
        check_scroll(page, result)
    button("Copy text").click()
    assert page.evaluate("navigator.clipboard.readText()") == result
    assert not downloads
    for request in requests:
        assert request.hostname not in ("localhost", "127.0.0.1", "::1")
        assert not re.search(r"\.(gguf|onnx|wasm|exe|zip|appimage|deb|rpm|pkg)$", request.path, re.I)
    print(site, RELEASE["tag"], f"{len(during.split())}/{len(result.split())} words before Stop, {elapsed:.2f}s to final")
    context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", default="https://svara.siddhvasudev.com")
    parser.add_argument("--chromium", help="Optional path to a local Chromium executable")
    parser.add_argument("--sustained", action="store_true", help="Time a 24-second public benchmark")
    args = parser.parse_args()
    with TemporaryDirectory() as folder, sync_playwright() as pw:
        clip = Path(folder) / "sustained.wav" if args.sustained else CLIP
        expected = sustained_clip(clip) if args.sustained else None
        chromium = pw.chromium.launch(headless=True, executable_path=args.chromium, args=[
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
            f"--use-file-for-fake-audio-capture={clip}%noloop",
        ])
        try:
            check(chromium, args.site.rstrip("/"), clip, expected)
        finally:
            chromium.close()
