"""Run real WebGPU inference with a public sample and no network during dictation."""
import argparse
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import time
import wave
from urllib.parse import unquote, urlparse

from playwright.sync_api import expect, sync_playwright


HERE = Path(__file__).resolve().parent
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


def static_site(route, root):
    path = unquote(urlparse(route.request.url).path).removeprefix("/Svara/").lstrip("/")
    file = (root / (path or "index.html")).resolve()
    if not file.is_relative_to(root) or not file.is_file():
        return route.abort()
    route.fulfill(path=file)


def watch_sand(page):
    # Count actual paints on both drawing paths, not animation callbacks.
    page.add_init_script("""
        window.sandPaints = 0;
        // The offscreen renderer acknowledges a frame only after draw
        // submission. Keep the draw hooks for browsers without workers.
        window.Worker = class extends Worker {
          constructor(url, options) {
            super(url, options);
            if (options?.name === "svara-sand") {
              this.addEventListener("message", ({data}) => {
                if (data.type === "painted") window.sandPaints++;
              });
            }
          }
        };
        for (const [proto, name] of [
          [WebGL2RenderingContext.prototype, "drawArrays"],
          [WebGL2RenderingContext.prototype, "drawArraysInstanced"],
          [CanvasRenderingContext2D.prototype, "putImageData"],
        ]) {
          const draw = proto[name];
          proto[name] = function (...args) {
            if (this.canvas.dataset.motion) sandPaints++;
            return draw.apply(this, args);
          };
        }
    """)


def delay_frames(page):
    # Reproduce two late paints during setup, before opening the microphone.
    # Previously these stopped all future animation until the dialog closed.
    page.evaluate("""async () => {
        for (let i = 0; i < 2; i++) {
          const end = performance.now() + 125;
          while (performance.now() < end) {}
          await new Promise(resolve => setTimeout(resolve, 200));
        }
    }""")


def check(context, site, clip, expected, static, correction=False):
    if static:
        context.route("https://svara.test/**", lambda route: static_site(route, static.resolve()))
    requests, sockets, errors, downloads = [], [], [], []
    context.on("request", lambda r: requests.append((r.method, r.url)))
    page = context.new_page()
    page.set_default_timeout(55000)
    page.on("websocket", lambda socket: sockets.append(socket.url))
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("download", lambda item: downloads.append(item.suggested_filename))

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    page.add_init_script("""
        const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        window.tracks = [];
        window.asks = 0;
        navigator.mediaDevices.getUserMedia = async options => {
          window.asks++;
          const stream = await get(options);
          tracks.push(...stream.getTracks());
          window.micStart = performance.now();
          return stream;
        };
    """)
    watch_sand(page)
    page.goto(site, wait_until="networkidle")
    page.wait_for_selector('canvas[data-simulation="blood"][data-motion]')
    page.wait_for_function("sandPaints > 1")
    button("Try in browser").click()
    page.get_by_role("button", name=re.compile(r"^(Load model|Start dictating|Retry)")).wait_for()
    expect(page.locator("#trial-privacy")).to_contain_text("WebGPU keeps your audio on this device")
    load = page.get_by_role("button", name="Load model")
    if load.is_visible():
        load.click()
    page.wait_for_function("""() => document.querySelector('dialog [role=alert]') ||
        document.querySelector('dialog').innerText.includes('Start dictating')""", timeout=300000)
    assert not page.locator("dialog [role=alert]").count(), page.locator("dialog").inner_text()
    assert page.evaluate("asks === 0")
    assert all(method == "GET" and "/dictate/" not in url for method, url in requests)
    # Observe context requests (includes dedicated workers) as well as cutting
    # connectivity. Fail even an unsuccessful attempt to transmit the recording.
    context.set_offline(True)
    checkpoint = len(requests)
    delay_frames(page)
    button("Start dictating").click()
    button("Stop").wait_for()
    expect(page.get_by_role("timer")).to_have_count(0)
    first = page.wait_for_function("document.querySelector('[data-tentative]') && performance.now()", timeout=10000)
    delay = (first.json_value() - page.evaluate("micStart")) / 1000
    field = page.locator("[data-dictation]")
    assert float(field.evaluate("e => parseFloat(getComputedStyle(e).fontSize)")) <= 19
    expect(field.locator("[data-tentative]").first).to_have_css("opacity", "0.5")
    paints = page.evaluate("sandPaints")
    with wave.open(str(clip)) as source:
        duration = source.getnframes() / source.getframerate()
    page.wait_for_function("ms => performance.now() - micStart >= ms", arg=duration * 1000 + 400)
    during = field.inner_text()
    page.wait_for_function("n => sandPaints > n + 1", arg=paints, timeout=3000)
    button("Stop").click()
    stopped = time.monotonic()
    button("Copy text").wait_for()
    elapsed = time.monotonic() - stopped
    result = page.locator("textarea").input_value()
    assert page.evaluate("tracks.length === 1 && tracks[0].readyState === 'ended'")
    assert re.sub(r"[^a-z0-9]", "", result.lower()) == re.sub(r"[^a-z0-9]", "", expected.lower()), result
    if correction:
        # A verbatim transcript may have more words than the expected edit.
        # Require the correction before Stop as well as in the editor.
        assert during.strip() == result.strip() == expected.strip(), (during, result, expected)
    assert len(during.split()) >= 0.8 * len(result.split()), "Recognition fell behind speech"
    assert elapsed < 4, f"Stop took {elapsed:.2f}s"
    button("Copy text").click()
    assert page.evaluate("navigator.clipboard.readText()") == result
    check_scroll(page, result)
    button("Start over").click()
    button("Start dictating").click()
    button("Stop").wait_for()
    button("Close").click()
    page.wait_for_function("tracks.length === 2 && tracks.every(track => track.readyState === 'ended')")
    assert not requests[checkpoint:], "Network activity during offline dictation"
    assert not sockets and not downloads and not errors, (sockets, downloads, errors)
    print(f"WebGPU offline, {delay:.2f}s to first text, {len(during.split())}/{len(result.split())} "
          f"words before Stop, {elapsed:.2f}s to final, no network requests or sockets during dictation")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--site", help="HTTPS website to test")
    target.add_argument("--static", type=Path, help="Directory containing the GitHub Pages export")
    parser.add_argument("--chromium", help="Optional path to a local Chromium executable")
    parser.add_argument("--browser-arg", action="append", default=[], help="Extra browser flag, repeat as needed")
    sample = parser.add_mutually_exclusive_group()
    sample.add_argument("--correction", type=Path, help="Local test WAV with expected corrected text in a sibling .txt")
    sample.add_argument("--sustained", action="store_true", help="Time a 24-second public benchmark")
    args = parser.parse_args()
    with TemporaryDirectory() as folder, sync_playwright() as pw:
        clip = args.correction.resolve() if args.correction else CLIP
        if args.sustained:
            clip = Path(folder) / "sustained.wav"
            expected = sustained_clip(clip)
        else:
            expected = clip.with_suffix(".txt").read_text(encoding="utf-8")
        browser = pw.chromium.launch(headless=True, executable_path=args.chromium,
            ignore_default_args=["--enable-unsafe-swiftshader"], args=[
                "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
                f"--use-file-for-fake-audio-capture={clip}%noloop", *args.browser_arg,
            ])
        try:
            context = browser.new_context(permissions=["microphone", "clipboard-read", "clipboard-write"])
            check(context, args.site or "https://svara.test/Svara/", clip, expected, args.static, correction=bool(args.correction))
        finally:
            browser.close()
