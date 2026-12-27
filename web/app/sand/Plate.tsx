"use client";

import { useEffect, useRef, useState } from "react";
import { attach, patternCount } from "./grains";
import styles from "./sand.module.css";

const number = (n: number) => String(n).padStart(2, "0");

export function Plate() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const player = useRef<ReturnType<typeof attach> | null>(null);

  useEffect(() => {
    const palette = new URLSearchParams(window.location.search).get("palette");
    const root = document.documentElement;
    const theme = document.querySelector('meta[name="theme-color"]');
    const original = theme?.getAttribute("content");
    if (palette) {
      root.dataset.palette = palette;
      theme?.setAttribute("content", getComputedStyle(root).getPropertyValue("--ground").trim());
    }
    const field = attach(canvas.current!, setIndex);
    player.current = field;
    return () => {
      field.dispose();
      if (palette) {
        delete root.dataset.palette;
        if (original) theme?.setAttribute("content", original);
      }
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
        <div className={styles.pattern}>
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
            <span>Pattern</span>
            <small>
              {number(index + 1)} / {number(patternCount)}
            </small>
          </button>
          <button
            type="button"
            aria-label={playing ? "Pause sand animation" : "Play sand animation"}
            className={styles.play}
            onClick={() => {
              player.current?.play(!playing);
              setPlaying(!playing);
            }}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="currentColor">
              <path d={playing ? "M5 3h3v14H5zM12 3h3v14h-3z" : "M5 3l12 7-12 7z"} />
            </svg>
          </button>
        </div>
      </div>
    </>
  );
}
