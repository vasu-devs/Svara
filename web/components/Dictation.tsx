import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

export type Transcript = { text: string; settled: number };
export const empty: Transcript = { text: "", settled: 0 };

const key = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") || word;

// A CPU stream can mark a whole chunk committed before a spoken edit
// replaces its last words. Compare successive hypotheses, ignoring case
// and punctuation as in T3. Never change or delay the recognized text.
export function preview(last: Transcript, text: string, committed: string): Transcript {
  if (committed !== text) return { text, settled: committed.length };
  const previous = last.text.match(/\S+/g) ?? [];
  let i = 0, settled = 0;
  for (const word of text.matchAll(/\S+/g)) {
    if (i === previous.length || key(previous[i]) !== key(word[0])) break;
    i++;
    settled = word.index + word[0].length;
  }
  return { text, settled };
}

// A native vertical slider gives the dot touch, drag and keyboard support.
// Only follow incoming words while the reader is at the end of the transcript.
export function ScrollDot({ target, text, live = false }: {
  target: RefObject<HTMLElement | null>;
  text: string;
  live?: boolean;
}) {
  const dot = useRef<HTMLInputElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    const node = target.current!;
    const slider = dot.current!;
    function sync() {
      const max = node.scrollHeight - node.clientHeight;
      atEnd.current = max - node.scrollTop <= 2;
      slider.hidden = max <= 1;
      slider.valueAsNumber = max > 1 ? 100 * node.scrollTop / max : 0;
    }
    function measure() {
      if (live && atEnd.current) node.scrollTop = node.scrollHeight;
      sync();
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    node.addEventListener("scroll", sync, { passive: true });
    return () => {
      observer.disconnect();
      node.removeEventListener("scroll", sync);
    };
  }, [target, text, live]);

  return (
    <input ref={dot} type="range" className="trial-dot" hidden defaultValue={0}
      aria-label="Scroll transcript" aria-orientation="vertical"
      onInput={(event) => {
        const node = target.current!;
        node.scrollTop = event.currentTarget.valueAsNumber / 100 * (node.scrollHeight - node.clientHeight);
      }}
    />
  );
}

export function Dictation({ value }: { value: Transcript }) {
  const field = useRef<HTMLDivElement>(null);
  return (
    <div className="trial-field">
      <div ref={field} data-dictation="" className="trial-text" aria-live="polite" aria-atomic="true">
        {Array.from(value.text.matchAll(/\s*\S+\s*/g), (part, i) =>
          <span key={i + "-" + key(part[0])} data-tentative={part.index + part[0].trimEnd().length > value.settled || undefined}>
            {part[0]}
          </span>
        )}
      </div>
      <ScrollDot target={field} text={value.text} live />
    </div>
  );
}

// A short history of the microphone's actual level, including while the
// first phrase is still being recognized. Never store audio between draws.
export function Meter({ node }: { node: AnalyserNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const samples = new Float32Array(node.fftSize);
    const levels = new Float32Array(19);
    ctx.fillStyle = getComputedStyle(ctx.canvas).color;
    const timer = window.setInterval(() => {
      node.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const n of samples) energy += n * n;
      levels.copyWithin(0, 1);
      levels[levels.length - 1] = Math.min(1, Math.sqrt(energy / samples.length) * 8);
      ctx.clearRect(0, 0, 152, 40);
      levels.forEach((level, i) => {
        const height = 4 + 36 * Math.sqrt(level);
        ctx.fillRect(2 + i * 8, (40 - height) / 2, 4, height);
      });
    }, 50);
    return () => clearInterval(timer);
  }, [node]);
  return <canvas className="trial-meter" ref={canvas} width={152} height={40} aria-hidden="true" />;
}
