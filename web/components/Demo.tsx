"use client";

import { useEffect, useRef, useState } from "react";
import { VoiceWave } from "./VoiceWave";
import { LEAD_IN } from "./voice";

const SAID = "Send the report to Alice, sorry, to Bob before lunch.";
const FINAL = "Send the report to Bob before lunch.";

// What the Linux engine really wrote for this sentence, and when: milliseconds
// into the recording, the settled words, then the words that can still change.
const UPDATES: [number, string, string][] = [
  [1291, "", "Send the report"],
  [1688, "", "Send the report to the"],
  [1890, "", "Send the report to Alice"],
  [2089, "Send ", "the report to Alice"],
  [2492, "Send the report ", "to Alice"],
  [2906, "Send the report to ", "Alice, sorry or"],
  [3110, "Send the report to Alice ", "sorry or to Bob"],
  [3308, "Send the report to ", "Bob"],
  [3710, "Send the report to ", "Bob before"],
  [3906, "Send the report to ", "Bob before lunch"],
  [4309, "Send the report to Bob ", "before lunch"],
  [4907, FINAL, ""],
];

export function Demo() {
  const [[settled, moving], setText] = useState<[string, string]>([FINAL, ""]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const root = useRef<HTMLButtonElement>(null);
  const timers = useRef<number[]>([]);
  const corrected = (settled + moving).startsWith("Send the report to Bob");

  function stop() {
    timers.current.forEach(clearTimeout);
  }

  function play() {
    stop();
    const start = performance.now();
    setStartedAt(start);
    window.dispatchEvent(new CustomEvent("svara:play", { detail: start }));
    setText(["", ""]);
    timers.current = UPDATES.map(([ms, a, b]) =>
      window.setTimeout(() => {
        setText([a, b]);
      }, ms - LEAD_IN),
    );
  }

  useEffect(() => {
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < 0.5) return;
        seen.disconnect();
        if (!timers.current.length && !matchMedia("(prefers-reduced-motion: reduce)").matches) play();
      },
      { threshold: 0.5 },
    );
    seen.observe(root.current!);
    return () => {
      seen.disconnect();
      stop();
    };
  }, []);

  return (
    <button
      ref={root}
      className="demo"
      onClick={play}
      aria-label={`Spoken example. “${SAID}” Svara types “${FINAL}” Replay correction.`}
    >
      <span className="label">You say</span>
      <span className="said">
        “Send the report to <span className={corrected ? "corrected" : undefined}>Alice, sorry, to</span> Bob
        before lunch.”
      </span>
      <VoiceWave startedAt={startedAt} />
      <span className="label">
        Svara types
        <span className="replay">
          <svg
            aria-hidden="true"
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 11a9 9 0 1 1 2 7M3 4v7h7" />
          </svg>
          Replay
        </span>
      </span>
      <span className="typed" data-complete={settled === FINAL || undefined}>
        {settled}
        <i>{moving}</i>
        <b />
      </span>
    </button>
  );
}
