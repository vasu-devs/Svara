import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

const display = localFont({
  src: "./newsreader.woff2",
  weight: "200 800",
  variable: "--font-display",
  display: "swap",
});
const sans = Geist({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
const SITE =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (BASE ? "https://vasu-devs.github.io/Svara" : "https://svara.siddhvasudev.com");
const title = "Svara: voice typing that fixes itself";
const description =
  "Talk, and the words appear where your cursor is. Runs on your own computer, free and open source, for Linux, Windows and macOS.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title,
  description,
  icons: { icon: `${BASE}/favicon.svg` },
  openGraph: {
    title,
    description,
    type: "website",
    images: [{ url: `${SITE}/og.png`, width: 1200, height: 630 }],
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#151515",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${display.variable}`}>
      <body>{children}</body>
    </html>
  );
}
