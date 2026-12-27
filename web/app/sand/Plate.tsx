"use client";

import { useEffect, useRef, useState } from "react";
import { attach, patternCount } from "./grains";
import styles from "./sand.module.css";

const number = (n: number) => String(n).padStart(2, "0");

export function Plate() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(0);
  const player = useRef<ReturnType<typeof attach> | null>(null);

  useEffect(() => {
    const field = attach(canvas.current!, setIndex);
    player.current = field;
    return () => {
      field.dispose();
      player.current = null;
    };
  }, []);

  return (
    <>
      <canvas ref={canvas} aria-hidden="true" />
      <div className={styles.controls}>
        <span className={styles.hint}>Drag the sand</span>
        <a href="#example" aria-label="See Svara in action">
          <span>See it work</span>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="21"
            height="21"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.6"
          >
            <path d="M12 3v17m-7-7 7 7 7-7" />
          </svg>
        </a>
        <button
          type="button"
          aria-label={`Change pattern, ${index + 1} of ${patternCount}`}
          onClick={() => player.current?.change(1)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              player.current?.change(e.key === "ArrowLeft" ? -1 : 1);
            }
          }}
        >
          <span>
            <span className={styles.verb}>Change </span>pattern
          </span>
          <small aria-live="polite" aria-atomic="true">
            {number(index + 1)} / {number(patternCount)}
          </small>
        </button>
      </div>
    </>
  );
}
