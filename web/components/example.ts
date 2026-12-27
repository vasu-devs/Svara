export const SAID = "Send the report to Alice, sorry, to Bob before lunch.";
export const FINAL = "Send the report to Bob before lunch.";

// What the Linux engine really wrote for this sentence, and when: milliseconds
// into the recording, the settled words, then the words that can still change.
export const UPDATES: [number, string, string][] = [
  [1291, "", "Send the report"],
  [1688, "", "Send the report to the"],
  [1890, "", "Send the report to Alice"],
  [2089, "Send ", "the report to Alice"],
  [2492, "Send the report ", "to Alice"],
  [2906, "Send the report to ", "Alice, sorry or"],
  [3110, "Send the report to Alice ", "sorry or to Bob"],
  [3308, "Send the report to ", "Bob"],
  [3710, "Send the report to ", "Bob before"],
  [3906, "Send the report to ", "Bob before lunch"],
  [4309, "Send the report to Bob ", "before lunch"],
  [4907, FINAL, ""],
];
