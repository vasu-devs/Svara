"use client";

import { useEffect, useState } from "react";

function desktopDownload(ua: string) {
  if (/Android|iPhone|iPad|iPod|CrOS|Mobile/i.test(ua)) return;
  if (/Windows/i.test(ua) && /Win64|WOW64|x86_64|x64/i.test(ua))
    return ["Windows", "Windows-x64-Setup.exe"];
  // Safari can report Intel on Apple silicon. Identify the supported chip explicitly.
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints < 2)
    return ["Mac (Apple silicon)", "macOS-arm64.pkg"];
  if (/Linux (?:x86_64|amd64)/i.test(ua)) {
    if (/Ubuntu|Debian|Mint/i.test(ua)) return ["Linux (DEB)", "Linux-x64.deb"];
    if (/Fedora/i.test(ua)) return ["Linux (RPM)", "Linux-x64.rpm"];
    if (/CachyOS|Arch Linux/i.test(ua)) return ["Arch Linux", "Linux-x64.pkg.tar.zst"];
    return ["Linux", "Linux-x64.AppImage"];
  }
}

export function Download({ base }: { base: string }) {
  const [target, setTarget] = useState<string[]>();
  useEffect(() => {
    setTarget(desktopDownload(navigator.userAgent));
  }, []);

  return (
    <a href={target ? base + target[1] : "#download"} className={target ? "direct-download" : undefined}>
      {target ? `Download for ${target[0]}` : "View downloads"}
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 3v13m-5-5 5 5 5-5M4 20h16" />
      </svg>
    </a>
  );
}
