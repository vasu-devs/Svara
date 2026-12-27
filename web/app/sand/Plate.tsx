"use client";

import { useEffect, useRef, useState } from "react";
import { attach } from "./grains";
import styles from "./sand.module.css";

export function ThemeToggle() {
  const [light, setLight] = useState(false);
  const manual = useRef(false);

  useEffect(() => {
    const root = document.documentElement;
    setLight(root.dataset.theme === "light");
    try {
      const saved = localStorage.getItem("svara-theme");
      manual.current = saved === "light" || saved === "dark";
    } catch {}
    const system = matchMedia("(prefers-color-scheme: light)");
    function follow() {
      if (manual.current) return;
      root.dataset.theme = system.matches ? "light" : "dark";
      setLight(system.matches);
    }
    system.addEventListener("change", follow);
    return () => system.removeEventListener("change", follow);
  }, []);

  function toggle() {
    manual.current = true;
    const next = light ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    setLight(!light);
    try {
      localStorage.setItem("svara-theme", next);
    } catch {
      // Browsers that block storage can still change the current page.
    }
  }

  const label = light ? "Switch to dark mode" : "Switch to light mode";
  return (
    <button type="button" className={styles.theme} onClick={toggle} aria-label={label} title={label}>
      <svg
        aria-hidden="true"
        width="21"
        height="21"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {light ? (
          <path d="M20.8 14A9.2 9.2 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z" />
        ) : (
          <>
            <circle cx="12" cy="12" r="4.25" />
            <path d="M12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2M4.57 4.57l1.42 1.42M18.01 18.01l1.42 1.42M19.43 4.57l-1.42 1.42M5.99 18.01l-1.42 1.42" />
          </>
        )}
      </svg>
    </button>
  );
}

export function Plate() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<ReturnType<typeof attach> | null>(null);

  useEffect(() => {
    const palette = new URLSearchParams(window.location.search).get("palette");
    const root = document.documentElement;
    const theme = document.querySelector('meta[name="theme-color"]');
    const original = theme?.getAttribute("content");
    if (palette) root.dataset.palette = palette;
    const field = attach(canvas.current!);
    player.current = field;
    function recolor() {
      theme?.setAttribute("content", getComputedStyle(root).getPropertyValue("--ground").trim());
      field.recolor();
    }
    recolor();
    const observer = new MutationObserver(recolor);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      observer.disconnect();
      field.dispose();
      if (palette) delete root.dataset.palette;
      if (original) theme?.setAttribute("content", original);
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
        aria-keyshortcuts="ArrowLeft ArrowRight P"
        onClick={() => player.current?.change(1)}
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          if (e.key.toLowerCase() === "p" && !e.repeat) player.current?.toggleMotion();
          if (["ArrowLeft", "ArrowRight", "Enter", " "].includes(e.key)) {
            e.preventDefault();
            if (!e.repeat) player.current?.change(e.key === "ArrowLeft" ? -1 : 1);
          }
        }}
      />
      <div className={styles.controls}>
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
      </div>
    </>
  );
}
