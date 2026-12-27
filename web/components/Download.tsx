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
    const wide = window.matchMedia("(min-width: 661px)");
    const update = () => setTarget(wide.matches ? desktopDownload(navigator.userAgent) : undefined);
    update();
    wide.addEventListener("change", update);
    return () => wide.removeEventListener("change", update);
  }, []);
  return (
    <div className="download-nav">
      <a href="#download" className={target ? "all-platforms" : undefined}>
        {target ? "All platforms" : "Download"} <span aria-hidden="true">↓</span>
      </a>
      {target && (
        <a href={base + target[1]} className="direct-download">
          Download for {target[0]} <span aria-hidden="true">↓</span>
        </a>
      )}
    </div>
  );
}
