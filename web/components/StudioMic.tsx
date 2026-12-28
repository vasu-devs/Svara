"use client";

import { useRef } from "react";

// This is both a sand surface and part of the trial button. A swipe should
// never open the dialog, even when the pointer returns to its starting point.
export function StudioMic() {
  const start = useRef({ x: 0, y: 0, moved: false });
  return (
    <span
      className="instrument"
      aria-hidden="true"
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        start.current = { x: event.clientX, y: event.clientY, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!event.isPrimary || !event.buttons) return;
        const p = start.current;
        if (Math.hypot(event.clientX - p.x, event.clientY - p.y) > 7) p.moved = true;
      }}
      onClick={(event) => {
        if (event.detail && start.current.moved) event.stopPropagation();
      }}
    />
  );
}
