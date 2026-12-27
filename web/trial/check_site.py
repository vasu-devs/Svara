"""Exercise a deployed Svara page using only the public benchmark recording."""
import argparse
import json
from pathlib import Path
import re
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


HERE = Path(__file__).resolve().parent
RELEASE = json.loads((HERE / "release.json").read_text())
CLIP = HERE.parents[1] / "bench/corpus/sample-short.wav"


def check(browser, site):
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
        navigator.mediaDevices.getUserMedia = async options => {
          const stream = await get(options);
          tracks.push(...stream.getTracks());
          window.micStart = performance.now();
          return stream;
        };
    """)
    page.goto(site, wait_until="networkidle")
    button("Try in browser").click()
    expect(page.locator("#trial-privacy")).to_contain_text("Audio goes to Svara")
    assert not sockets and page.evaluate("tracks.length === 0")
    button("Record and send").click()
    button("Stop").wait_for()
    assert sockets == [site.replace("https://", "wss://") + "/dictate/" + RELEASE["tag"]]
    assert {"ready": RELEASE["sha256"], "seconds": RELEASE["trialSeconds"]} in events
    page.wait_for_function("document.querySelector('[data-tentative]') !== null", timeout=10000)
    field = page.locator("[data-dictation]")
    assert field.inner_text().strip()
    assert float(field.evaluate("e => parseFloat(getComputedStyle(e).fontSize)")) <= 19
    expect(field.locator("[data-tentative]").first).to_have_css("opacity", "0.5")
    page.wait_for_function("performance.now() - micStart >= 4750")
    button("Stop").click()
    button("Copy text").wait_for()
    result = page.locator("textarea").input_value()
    assert any(item.get("update") and "committed" in item for item in events)
    assert events[-1]["final"] == result
    assert re.sub(r"[^a-z ]", "", result.lower()) == "hello world this is a svara benchmark clip"
    assert page.evaluate("tracks.length === 1 && tracks[0].readyState === 'ended'")
    button("Copy text").click()
    assert page.evaluate("navigator.clipboard.readText()") == result
    assert not downloads
    for request in requests:
        assert request.hostname not in ("localhost", "127.0.0.1", "::1")
        assert not re.search(r"\.(gguf|onnx|wasm|exe|zip|appimage|deb|rpm|pkg)$", request.path, re.I)
    print(site, RELEASE["tag"], result)
    context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", default="https://svara.siddhvasudev.com")
    parser.add_argument("--chromium", help="Optional path to a local Chromium executable")
    args = parser.parse_args()
    with sync_playwright() as pw:
        chromium = pw.chromium.launch(headless=True, executable_path=args.chromium, args=[
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
            f"--use-file-for-fake-audio-capture={CLIP}%noloop",
        ])
        try:
            check(chromium, args.site.rstrip("/"))
        finally:
            chromium.close()
