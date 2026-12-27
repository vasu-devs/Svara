"use client";

import { useEffect, useRef, useState } from "react";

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
const LEAD_IN = 700; // the recording opens with a little silence; skip most of it

export function Demo() {
  const [[settled, moving], setText] = useState<[string, string]>([FINAL, ""]);
  const [waiting, setWaiting] = useState(true);
  const root = useRef<HTMLButtonElement>(null);
  const timers = useRef<number[]>([]);

  function stop() {
    timers.current.forEach(clearTimeout);
  }

  function play() {
    stop();
    setWaiting(false);
    setText(["", ""]);
    timers.current = UPDATES.map(([ms, a, b]) => window.setTimeout(() => setText([a, b]), ms - LEAD_IN));
  }

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        seen.disconnect();
        play();
      },
      { threshold: 0.6 },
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
      aria-label={`Example. Said out loud: “${SAID}” Svara types: “${FINAL}” Play it again.`}
    >
      <span className="typed" data-waiting={waiting || undefined}>
        {settled}
        <i>{moving}</i>
        <b />
      </span>
      <span className="said">Said out loud: “{SAID}”</span>
    </button>
  );
}
