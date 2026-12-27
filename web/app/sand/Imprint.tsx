import { screen4 } from "./dither";

// A single 4-cell strip tiles across the lettering. Thin the ink towards
// the baseline using the same thresholds as the moving plate. No frame loop.
const dots = Array.from({ length: 80 }, (_, y) =>
  screen4.slice((y % 4) * 4, (y % 4 + 1) * 4)
    .map((threshold, x) => threshold < 1 - 0.84 * (y / 80) ** 1.45
      ? `M${3 * x} ${3 * y}h3v3h-3z` : "")
    .join("")
).join("");

export function Imprint() {
  return (
    <svg aria-hidden="true" viewBox="0 0 740 240" className="imprint">
      <defs>
        <pattern id="screen" patternUnits="userSpaceOnUse" width="12" height="240">
          <path d={dots} fill="white" />
        </pattern>
        <mask id="print">
          <rect width="740" height="240" fill="url(#screen)" />
        </mask>
        <linearGradient id="pigment" x2="0" y2="1">
          <stop offset=".18" stopColor="var(--ink)" />
          <stop offset=".68" stopColor="var(--grain-high)" />
          <stop offset="1" stopColor="var(--grain-low)" />
        </linearGradient>
      </defs>
      <text x="370" y="222" textAnchor="middle" textLength="740" lengthAdjust="spacingAndGlyphs"
        fontSize="300" fontWeight="500" letterSpacing="-17" mask="url(#print)" fill="url(#pigment)">
        Svara
      </text>
    </svg>
  );
}
