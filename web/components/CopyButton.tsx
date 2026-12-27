"use client";

import { useState } from "react";

const LABEL = { idle: "Copy", copied: "Copied", failed: "Select it" };

export function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<keyof typeof LABEL>("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      // Blocked, or not a secure page: the commands are selectable text anyway.
      setState("failed");
    }
    setTimeout(() => setState("idle"), 1600);
  }

  return (
    <button className="copy" onClick={copy} aria-live="polite">
      {LABEL[state]}
    </button>
  );
}
