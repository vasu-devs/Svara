import type { Layout, Paint, Reply } from "./engine";
import { ambientSpeed, patternCycle } from "./resonance";
import { lettering } from "./print";
import type { Stroke } from "./simulation";

export function attach(canvas: HTMLCanvasElement, software: boolean, onPaint: () => void, onLost: () => void) {
  const story = document.querySelector<HTMLElement>(".story")!;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const patterns = patternCycle();
  const { blend } = patterns;
  let worker: Worker | undefined;
  let local: Awaited<ReturnType<typeof import("./engine").createEngine>> | undefined;
  let busy = true, painted = false, reset = false;
  let deadline = 0;
  // A browser may drop a GPU process without dispatching contextlost.
  // A missing acknowledgement must not leave a dead canvas on screen.
  function watchWorker(ms: number) {
    clearTimeout(deadline);
    deadline = window.setTimeout(() => {
      if (busy && !document.hidden && !events.signal.aborted) onLost();
    }, ms);
  }
  let palette: Paint["palette"], layout: Layout | undefined, letters: Float32Array | undefined;

  function recolor() {
    const style = getComputedStyle(canvas);
    palette = {
      multicolor: style.getPropertyValue("--pigments").trim() === "1",
      light: document.documentElement.dataset.theme === "light",
      low: style.getPropertyValue("--grain-low").trim(),
      high: style.getPropertyValue("--grain-high").trim(),
    };
    schedule();
  }

  let w = 0, h = 0;
  let frame = 0, resizing = 0;
  let clock = 0, startedAt = -Infinity, movedAt = -Infinity;
  let stroke: Stroke | null = null;
  let settleUntil = 0;
  let touchRelease = false;
  let playing = true;
  let stepWhilePaused = false;
  let previous = 0, lastTravel = -1;
  let activeUntil = 0;

  let dictating = !!document.querySelector("dialog[open]");
  let easeUntil = 0;
  // During a hold, tick the pattern timer without repainting the entire bed.
  // Input, layout and theme changes can still request a paint.
  let needsPaint = true;
  function schedule() {
    needsPaint = true;
    tick();
  }
  function tick() {
    if (!frame && !busy && !document.hidden) frame = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    frame = 0;
    if (document.hidden || !w || !h) return;
    // Two late paints used to freeze the plate until the dialog closed.
    // Give speech a short breather, then retry at normal speed. The slower
    // cadence itself must never extend the grace period.
    if (dictating && previous && now - previous > (now < easeUntil ? 145 : 95)) {
      easeUntil = now + 1500;
    }
    const still = reduced.matches;
    // The same trial can open from the cover or the microphone below it.
    // Restore the opening behind the dialog without changing scroll position.
    const travel = dictating ? 0 : Math.max(0, window.scrollY / h);
    const cycle = !still && playing;
    const advancing = cycle || (!still && stepWhilePaused);
    const settling = !still && now < settleUntil;
    // Prioritize direct input. Let the slow ambient blend and the banks
    // use fewer draws when nobody is moving the pointer or scrolling.
    if (travel !== lastTravel || now - movedAt < 100) activeUntil = now + 125;
    const interval = dictating ? (now < easeUntil ? 80 : 49)
      : now < activeUntil ? 14
      : patterns.manual || settling ? 31
      : travel >= .8 ? 65 : 48;
    if (!still && !reset && now - previous < interval && (advancing || settling || travel !== lastTravel)) return tick();
    lastTravel = travel;
    const delta = Math.min(90, Math.max(0, now - previous));
    previous = now;
    if (advancing) {
      patterns.advance(delta);
      if (!patterns.manual) stepWhilePaused = false;
    }
    const holding = patterns.holding && travel === 0 && !dictating;
    if (holding && !needsPaint) return tick();
    needsPaint = false;
    const moving = advancing && !holding;
    if (cycle && !holding) clock += delta * ambientSpeed / 1000;
    const replayMs = cycle ? now - startedAt : Infinity;
    // Bound the integrator step after a slow frame or a tab switch.
    const dt = moving || settling ? Math.min(0.04, delta / 1000) : 0;
    const paint: Paint = {
      layout, palette, letters, blend, scroll: travel * h, stroke, still, seconds: clock,
      dt, moving, replayMs, reset, sleep: !moving && !settling && !stroke,
    };
    reset = false;
    layout = palette = letters = undefined;
    busy = true;
    if (worker) {
      watchWorker(2500);
      worker.postMessage(paint, paint.letters ? [paint.letters.buffer] : []);
    } else if (local) receive({ type: "painted", turning: local.paint(paint) });
    if (stroke) {
      stroke.x += stroke.dx;
      stroke.y += stroke.dy;
      stroke.dx = stroke.dy = 0;
      if (touchRelease) leave();
    }
    if (moving || settling) needsPaint = true;
    if (!busy && (needsPaint || cycle)) tick();
  }

  function receive(reply: Reply) {
    if (events.signal.aborted) return;
    if (reply.type === "failed") return onLost();
    clearTimeout(deadline);
    busy = false;
    if (reply.type === "ready") {
      canvas.dataset.motion = reply.motion;
      canvas.dataset.simulation = reply.simulation;
      schedule();
      return;
    }
    if (!painted) {
      painted = true;
      onPaint();
    }
    if (reply.turning) needsPaint = true;
    if (needsPaint || (!reduced.matches && playing)) tick();
  }

  function settle() {
    patterns.change(0, true);
    stepWhilePaused = false;
    clock = 0;
    startedAt = -Infinity;
    reset = true;
    cancel();
    settleUntil = 0;
  }

  function change(step: number) {
    patterns.change(step, reduced.matches);
    stepWhilePaused = !playing && !reduced.matches;
    schedule();
  }

  function toggleMotion() {
    if (reduced.matches) return;
    playing = !playing;
    stepWhilePaused = false;
    previous = performance.now();
    schedule();
  }

  const mark = story.querySelector(".imprint")!;
  const instrument = story.querySelector(".instrument")!;
  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    const m = instrument.getBoundingClientRect();
    const text = story.querySelector("#download")!.getBoundingClientRect();
    const logo = mark.getBoundingClientRect();
    const nav = story.querySelector("footer nav")!.getBoundingClientRect();
    const credits = story.querySelector("footer > p")!.getBoundingClientRect();
    const y = window.scrollY;
    layout = { width, height, ratio: devicePixelRatio || 1, arrangement: {
      mx: m.left + m.width / 2, my: m.top + y + m.height / 2,
      scale: Math.min(m.width / 500, m.height / 555),
      logo: { x: logo.x, top: logo.top + y, width: logo.width, height: logo.height },
      stacked: text.top >= m.bottom, navY: nav.top + y + nav.height / 2, creditsY: credits.top + y,
      left: text.left, right: text.right, floor: text.bottom + y, top: text.top + y,
    } };
    if (w !== width || h !== height) cancel();
    w = width;
    h = height;
    schedule();
  }

  let tap: PointerEvent | undefined;
  function control(e: PointerEvent) {
    return e.target instanceof Element && !e.target.closest(".instrument") &&
      e.target.closest("a,button,input,textarea,pre,code,summary,.trial-body");
  }
  function leave() {
    if (stroke) settleUntil = performance.now() + 1250;
    touchRelease = false;
    stroke = null;
    schedule();
  }
  function move(e: PointerEvent) {
    if (!e.isPrimary) return;
    const x = e.clientX, y = e.clientY;
    if (tap && Math.hypot(x - tap.clientX, y - tap.clientY) > 7) tap = undefined;
    if (reduced.matches) return;
    if (control(e)) {
      if (stroke) leave();
      return;
    }
    if (stroke && x === stroke.x + stroke.dx && y === stroke.y + stroke.dy) return;
    touchRelease = false;
    const now = performance.now();
    if (!stroke || now - movedAt > 190) stroke = { x, y, dx: 0, dy: 0 };
    stroke.dx = x - stroke.x;
    stroke.dy = y - stroke.y;
    movedAt = now;
    settleUntil = now + 1050;
    schedule();
  }
  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0 || control(e)) return;
    if (e.target instanceof Element && e.target.closest("#intro")) tap = e;
    move(e);
  }
  function up(e: PointerEvent) {
    if (!e.isPrimary) return;
    if (
      tap?.pointerId === e.pointerId &&
      !control(e) &&
      Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) <= 7
    )
      change(1);
    tap = undefined;
    if (control(e)) leave();
    // A quick tap can begin and end between paints. Give the last segment
    // one simulation step before lifting the finger.
    else if (e.pointerType !== "mouse" && stroke) {
      touchRelease = true;
      settleUntil = performance.now() + 1050;
      schedule();
    }
  }
  function cancel() {
    tap = undefined;
    leave();
  }
  function replay(event: Event) {
    if (!playing || reduced.matches) return;
    startedAt = (event as CustomEvent<number>).detail;
    schedule();
  }
  function repaint() {
    clearTimeout(resizing);
    resizing = window.setTimeout(resize, 100);
  }
  const observe = new ResizeObserver(repaint);
  const events = new AbortController();
  const options = { signal: events.signal, passive: true };
  window.addEventListener("pointerdown", down, options);
  window.addEventListener("pointermove", move, options);
  window.addEventListener("pointerup", up, options);
  window.addEventListener("pointercancel", cancel, options);
  window.addEventListener("scroll", () => {
    // Scroll moves the targets under the pointer. Keep its position in
    // viewport coordinates, but never count a vertical swipe as a tap.
    tap = undefined;
    schedule();
  }, options);
  window.addEventListener("blur", cancel, options);
  window.addEventListener("svara:play", replay, options);
  window.addEventListener("svara:trial", () => {
    dictating = !!document.querySelector("dialog[open]");
    easeUntil = 0;
    cancel();
  }, options);
  document.documentElement.addEventListener("pointerleave", cancel, options);
  reduced.addEventListener("change", settle, options);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(deadline);
    else if (busy && worker) watchWorker(painted ? 2500 : 8000);
    cancel();
  }, options);
  function sampleLetters() {
    if (events.signal.aborted) return;
    letters = lettering(mark);
    if (letters) story.dataset.sand = "";
    resize();
  }
  async function start() {
    if (!software && typeof Worker !== "undefined" && canvas.transferControlToOffscreen) {
      worker = new Worker(new URL("./grains.worker.ts", import.meta.url), { type: "module", name: "svara-sand" });
      worker.onmessage = (event: MessageEvent<Reply>) => receive(event.data);
      worker.onerror = worker.onmessageerror = onLost;
      watchWorker(8000);
      const surface = canvas.transferControlToOffscreen();
      worker.postMessage({ surface }, [surface]);
    } else {
      const { createEngine } = await import("./engine");
      if (events.signal.aborted) return;
      const engine = await createEngine(canvas, software);
      if (events.signal.aborted) return engine.dispose();
      local = engine;
      receive(local.ready);
    }
  }
  resize();
  observe.observe(canvas);
  observe.observe(story);
  observe.observe(instrument);
  document.fonts.ready.then(sampleLetters);
  void start().catch(() => { if (!events.signal.aborted) onLost(); });
  return {
    change,
    recolor,
    toggleMotion,
    dispose() {
      events.abort();
      delete story.dataset.sand;
      clearTimeout(resizing);
      clearTimeout(deadline);
      cancelAnimationFrame(frame);
      observe.disconnect();
      worker?.terminate();
      local?.dispose();
    },
  };
}
