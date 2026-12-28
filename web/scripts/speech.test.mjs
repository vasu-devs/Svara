import assert from "node:assert/strict";
import test from "node:test";
import { cleanSpeech, recognize } from "../lib/speech.ts";

const prompt = "Um let's do one thing. Can I write this message to Maya?";
const corrected = "Let's do one thing. Can I write this message to Sam?";

test("replace a recipient across a sentence break, with or without ASR punctuation", () => {
  for (const restart of ["Um no let's write it to Sam", "Um, no, let's write it to Sam.",
    "Uh, no. Let’s write it to Sam.", "No, write this message to Sam."]) {
    assert.equal(cleanSpeech(prompt + " " + restart), corrected);
  }
  assert.equal(cleanSpeech("Can I write to Lee? No, write to Sam. No, write to Jo before lunch. Thanks."),
    "Can I write to Jo before lunch? Thanks.");
  assert.equal(cleanSpeech("Can I write to Lee? No, write to Sam, no, write to Jo."),
    "Can I write to Jo?");
  assert.equal(cleanSpeech("Send the file to Mary Ann. No, let's send it to Luis before lunch."),
    "Send the file to Luis before lunch.");
  assert.equal(cleanSpeech("Please forward this to Élodie, sorry, forward it to Zoë."),
    "Please forward this to Zoë.");
  assert.equal(cleanSpeech("Can I write to Lee? No, let's write to Anne-Marie instead."),
    "Can I write to Anne-Marie?");
});

test("keep existing short repairs and dictionary spellings", () => {
  assert.equal(cleanSpeech("Send the report to Alice, sorry or to Bob before lunch."),
    "Send the report to Bob before lunch.");
  assert.equal(cleanSpeech("Schedule it for Monday, I mean for Tuesday."), "Schedule it for Tuesday.");
  assert.equal(cleanSpeech("C Translate two and faster whisper on the GPU."),
    "CTranslate2 and faster-whisper on the GPU.");
});

test("leave incomplete corrections, refusals, quotes and separate instructions intact", () => {
  for (const literal of [
    "Can I write this to Maya? Um no let's write it to",
    "Can I write this to Maya? Um no let's write it to S-",
    "Can I write this to Maya? No problem. Let's write it to Sam.",
    "Can I write this to Maya? Let's write it to Sam too.",
    "I spoke to Maya. No, let's write it to Sam.",
    "Send the report to Maya. No, send the invitation to Sam.",
    "Send this to Maya and Lee. No, send it to Sam.",
    "Don't send this to Maya. No, send it to Sam.",
    "I said no to Sam.",
    "Send it to Maya. Actually, send it to Sam as well.",
    "Send it to Maya. No, send it to Sam, too.",
    "He said 'write it to Maya. No, write it to Sam.'",
    "Send this to Maya. Noah sent it to Sam.",
    "She said, “Send this to Maya. No, send it to Sam.”",
    "I wrote to Maya. Sorry to hear that.",
  ]) assert.equal(cleanSpeech(literal), literal);
});

// Drive recognize(), including commits of the raw prefix, without a GPU.
for (const split of ["same window", "silence", "word boundary"]) {
  test("live and final text agree across " + split, async () => {
    const updates = [];
    const finish = Promise.withResolvers();
    const first = "Can I write this to Maya?";
    const next = "Um, no, let's write it to Sam.";
    const model = { async transcribe() {
      if (updates.length) return { text: split === "silence" ? next :
        split === "word boundary" ? "Maya? " + next : first + " " + next, words: [] };
      return { text: first, words: first.split(" ").map((text, i) => ({
        text, startSeconds: i + 1, endSeconds: i + 1.5,
      })) };
    } };
    const feed = recognize(model, new AbortController().signal, x => updates.push(x),
      finish.resolve, finish.reject);
    feed(new Float32Array(16000 * (split === "word boundary" ? 12 : 1)).fill(.1));
    await Promise.resolve();
    assert.equal(updates.at(-1), first);
    if (split === "silence") feed(new Float32Array(16000 * 2));
    feed(new Float32Array(16000).fill(.1));
    await Promise.resolve();
    assert.equal(updates.at(-1), "Can I write this to Sam?");
    feed(null);
    assert.equal(await finish.promise, updates.at(-1));
  });
}
