"""Exercise the production sand worker and its recovery path without a microphone."""
import argparse
from pathlib import Path

from playwright.sync_api import sync_playwright

from check_site import static_site, watch_sand


def check(context, site):
    requests, errors = [], []
    context.on("request", lambda request: requests.append(request.url))
    page = context.new_page()
    page.set_default_timeout(15000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    watch_sand(page)
    # Hold a reference only in the test. Count outstanding paint requests
    # independently of the renderer so a growing queue fails this check.
    page.add_init_script("""
        window.queued = window.peak = 0;
        window.Worker = class extends Worker {
          constructor(url, options) {
            super(url, options);
            if (options?.name !== "svara-sand") return;
            window.sandWorker = this;
            this.addEventListener("message", ({data}) => {
              if (data.type === "painted") queued--;
            });
          }
          postMessage(message, ...args) {
            if (this === window.sandWorker && message.blend) {
              window.peak = Math.max(peak, ++window.queued);
            }
            super.postMessage(message, ...args);
          }
        };
    """)
    page.goto(site, wait_until="domcontentloaded")
    page.wait_for_function("window.sandPaints > 5")
    page.wait_for_selector('canvas[data-simulation="blood"]')
    page.wait_for_function("document.querySelectorAll('canvas').length === 1")
    assert page.evaluate("!!window.sandWorker"), "Worker failed to start"
    first = page.screenshot()
    page.wait_for_function("n => sandPaints > n + 5", arg=page.evaluate("sandPaints"))
    assert page.screenshot() != first
    page.evaluate("""async () => {
      for (let i = 1; i <= 60; i++) {
        scrollTo({top: innerHeight * i / 60, behavior: 'instant'});
        await new Promise(requestAnimationFrame);
      }
    }""")
    assert page.evaluate("peak === 1")
    assert page.locator(".downloads a").count() == 3
    assert not any("parakeet" in url for url in requests)
    # Kill just this page's test renderer between frames. A real GPU stall
    # can stop the replies without producing an error event.
    page.evaluate("sandWorker.terminate()")
    page.evaluate("scrollTo({top: document.body.scrollHeight, behavior: 'instant'})")
    page.wait_for_function("""() => {
      const canvas = document.querySelector('canvas[data-motion="2d"]');
      if (!canvas) return false;
      try { return !!canvas.getContext('2d'); } catch { return false; }
    }""", timeout=9000)
    page.wait_for_function("n => sandPaints > n + 3", arg=page.evaluate("sandPaints"))
    assert page.locator('.story[data-sand] .imprint').is_visible()
    assert page.evaluate("document.querySelector('canvas').width >= innerWidth")
    assert not errors, errors
    print("Worker movement, single pending frame, downloads and automatic recovery passed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--site")
    target.add_argument("--static", type=Path)
    parser.add_argument("--chromium")
    parser.add_argument("--browser-arg", action="append", default=[])
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=args.chromium, args=args.browser_arg)
        try:
            context = browser.new_context(viewport={"width": 1212, "height": 637}, device_scale_factor=1.5,
                                          reduced_motion="no-preference")
            if args.static:
                context.route("https://svara.test/**", lambda route: static_site(route, args.static.resolve()))
            check(context, args.site or "https://svara.test/Svara/")
        finally:
            browser.close()
