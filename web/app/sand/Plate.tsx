"use client";

import { useEffect, useRef, useState } from "react";
import { attach } from "./grains";
import styles from "./sand.module.css";

export function Plate() {
  const canvas = useRef<HTMLCanvasElement>(null);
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
    const field = attach(canvas.current!);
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
      <canvas
        ref={canvas}
        role="button"
        tabIndex={0}
        aria-label="Change sand pattern"
        aria-keyshortcuts="ArrowLeft ArrowRight"
        onClick={() => player.current?.change(1)}
        onKeyDown={(e) => {
          if (["ArrowLeft", "ArrowRight", "Enter", " "].includes(e.key)) {
            e.preventDefault();
            if (!e.repeat) player.current?.change(e.key === "ArrowLeft" ? -1 : 1);
          }
        }}
      />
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
    </>
  );
}
