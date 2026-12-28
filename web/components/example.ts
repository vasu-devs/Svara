import { cleanSpeech } from "../lib/speech";

// On-demand illustration for browsers without WebGPU. Run the real text
// cleanup on the sample. No model, recording or microphone is involved.
export const SAID = "Let’s meet on Friday, sorry, on Saturday.";
export const UPDATES: [number, string, string][] = [
  [0, "", "Let’s meet"],
  [450, "Let’s meet ", "on Friday"],
  [1050, "Let’s meet ", "on Friday, sorry,"],
  [1600, "Let’s meet ", "on Friday, sorry, on Saturday."],
  [2350, cleanSpeech(SAID), ""],
];
