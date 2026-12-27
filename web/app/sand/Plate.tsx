"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./sand.module.css";

export function Plate() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(0);
  const player = useRef<{ change: (step: number) => void; dispose: () => void } | null>(null);

  useEffect(() => {
    let active = true;
    import("./grains").then(({ attach }) => {
      if (active && canvas.current) player.current = attach(canvas.current, setIndex);
    });
    return () => {
      active = false;
      player.current?.dispose();
      player.current = null;
    };
  }, []);

  return (
    <>
      <canvas ref={canvas} aria-hidden="true" />
      <div className={styles.controls}>
        <span>Drag the sand</span>
        <button
          type="button"
          onClick={() => player.current?.change(1)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              player.current?.change(e.key === "ArrowLeft" ? -1 : 1);
            }
          }}
        >
          Change pattern{" "}
          <small aria-live="polite" aria-atomic="true">
            0{index + 1} / 04
          </small>
        </button>
      </div>
    </>
  );
}
