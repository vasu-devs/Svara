import type { ParakeetTranscriber, TranscriptionWord } from "parakeet.wgsl";

const rate = 16000;

// The canonical WAV path feeds the worker directly. Other containers can use
// a disk-backed decoder, so only construct mono PCM16 in memory here.
function wav(samples: Int16Array) {
  const header = new DataView(new ArrayBuffer(44));
  header.setUint32(0, 0x52494646); // RIFF
  header.setUint32(4, 36 + samples.byteLength, true);
  header.setUint32(8, 0x57415645); // WAVE
  header.setUint32(12, 0x666d7420); // fmt
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, rate, true);
  header.setUint32(28, rate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  header.setUint32(36, 0x64617461); // data
  header.setUint32(40, samples.byteLength, true);
  return new Blob([header, samples], { type: "audio/wav" });
}

export type LocalSpeech = {
  model: ParakeetTranscriber;
  size: number;
};

export async function openSpeech(progress: (label: string) => void): Promise<LocalSpeech | null> {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia ||
    !window.AudioWorkletNode || !window.AudioContext || !("gpu" in navigator && navigator.gpu)) return null;
  const base = (process.env.NEXT_PUBLIC_BASE_PATH || "") + "/parakeet/";
  const path = base + "index.js";
  const runtime: typeof import("parakeet.wgsl") =
    await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ path);
  const support = await runtime.checkSupport();
  if (!support.supported || support.adapter?.isFallbackAdapter) return null;

  const model = runtime.createTranscriber({
    workerFactory: () => new Worker(base + "mic.js", { type: "module", name: "svara-speech" }),
    onLoadProgress({ phase, fraction }) {
      if (phase === "weights" || phase === "cache") {
        progress(`Loading speech model · ${Math.round(fraction * 100)}%`);
      } else if (phase === "pipelines") progress("Preparing WebGPU…");
      else if (phase === "retry") progress("Retrying model download…");
    },
  });
  return { model, size: support.executionProfile?.precision === "fp16" ? 405 : 441 };
}

// Compile the model on silence. Loading, retries and cache writes finish
// before microphone permission is requested. Never show the warmup output.
export async function prepareSpeech(model: ParakeetTranscriber, signal: AbortSignal) {
  await model.transcribe(wav(new Int16Array(rate / 2)), { signal });
}

// A speaker can finish a question, then restart with a different recipient.
// Keep the cue in the split so an uncertain match is reproduced verbatim.
const restart = /(\s+(?:(?:um+|uh+)[,.]?\s+)?(?:no|sorry|i mean|actually)[,.]?\s+(?:(?:let['’]?s|let us)\s+)?)/gi;
const messageTo = /\b(write|send|forward|email|mail|text|deliver|address) ((?:[\p{L}\p{N}’'-]+ ){0,5})to /iu;
const recipient = /^\p{L}[\p{L}\p{M}]*(?:['’-][\p{L}\p{M}]+)*(?: \p{Lu}[\p{L}\p{M}'’-]+){0,2}(?=[ ,.!?;:]|$)/u;

function reviseRecipient(before: string, after: string) {
  const retry = messageTo.exec(after.slice(0, 160));
  if (!retry || retry.index !== 0) return;

  // Don't reach through another sentence, a refusal or a quoted example.
  const left = before.replace(/[,.?!;:—–]$/, "");
  const clause = left.slice(-160).split(/[.!?;\n]/).at(-1)!;
  if (/\b(?:no|not|never|and|or)\b|n['’]t\b|["“”`]|(?:^|\s)['‘]/i.test(clause)) return;
  const first = messageTo.exec(clause);
  if (!first || first[1].toLowerCase() !== retry[1].toLowerCase()) return;

  // "Send it" can refer to "send the report". "Send the invitation" can't.
  const object = retry[2].trim().toLowerCase();
  if (object !== first[2].trim().toLowerCase() &&
      !(first[2] && /^(?:it|this|that|them)$/.test(object))) return;

  const old = clause.slice(first.index + first[0].length);
  const replacement = after.slice(retry[0].length);
  const next = recipient.exec(replacement)?.[0];
  if (!old || recipient.exec(old)?.[0] !== old || !next || next.length < 2) return;
  if (/^(?:a|an|the|no|not|and|or|uh|um|do|be|send|write|make)$/i.test(next)) return;
  const tail = replacement.slice(next.length);
  if (/^,? (?:too|as well|also|in addition)\b/i.test(tail)) return;

  // Keep details like "before lunch" and any sentences that follow.
  const revised = next + tail.replace(/^,? instead(?=[,.!?]|$)/i, "");
  return left.slice(0, -old.length) +
    (before.endsWith("?") ? revised.replace(/^([^.!?\n]*?)(?:[.!?]|[,;:]?$)/, "$1?") : revised);
}

function repairRecipients(text: string) {
  const parts = text.split(restart);
  let result = parts[0];
  for (let i = 1; i < parts.length; i += 2) {
    result = reviseRecipient(result, parts[i + 1]) ?? result + parts[i] + parts[i + 1];
  }
  if (result === text) return text;
  return result.replace(/^(?:um+|uh+),?\s+(\p{L})/iu, (_, initial: string) => initial.toUpperCase());
}

// Keep explicit restarts ("for Monday, sorry, for Tuesday") separate
// from ordinary apologies. Use the desktop English dictionary spellings.
export function cleanSpeech(text: string) {
  return repairRecipients(text)
    .replace(/\b(to|for|at|on|in|from|with)\s+[\p{L}’'-]+[, ]+(?:sorry|i mean|make that)[, ]+(?:(?:uh|um|or)[, ]+)?\1\s+(?=[\p{L}\d])/giu, "$1 ")
    .replace(/\bC[ -]?Translate(?: ?2| two| to(?= and))\b/gi, "CTranslate2")
    .replace(/\b(?:cubernets|kuber nets)\b(?= cluster\b)/gi, "Kubernetes")
    .replace(/\bfaster whisper\b(?= (?:model|on|using)\b)/gi, "faster-whisper")
    .trim();
}

// End a long window between words, preferably at a sentence boundary
// or a pause. The unfinished tail is decoded again with the next phrase.
function boundary(words: readonly TranscriptionWord[]) {
  let count = 0, score = -Infinity;
  for (let i = 1; i < words.length; ++i) {
    const prev = words[i - 1], next = words[i];
    if (prev.endSeconds < 5 || next.startSeconds > 10) continue;
    const quality = next.startSeconds - prev.endSeconds + (/[.?!]$/.test(prev.text) ? 1 : 0);
    if (quality >= score) {
      score = quality;
      count = i;
    }
  }
  return count;
}

// A single WebGPU job at a time. While it runs, coalesce previews into
// the next snapshot instead of building up an inference queue.
export function recognize(model: ParakeetTranscriber, signal: AbortSignal,
  update: (text: string) => void, complete: (text: string) => void, fail: (error: unknown) => void) {
  const pcm = new Int16Array(20 * rate);
  let used = 0, decoded = 0, lastVoice = 0;
  let busy = false, stopped = false;
  let prefix = "", draft = "";

  async function pump() {
    if (busy || signal.aborted) return;
    if (!lastVoice || decoded === used || (decoded > lastVoice + rate * .6)) {
      if (stopped) complete(cleanSpeech(prefix + draft));
      return;
    }
    if (!stopped && (used < rate * .9 || used - decoded < rate * .5)) return;
    busy = true;
    const end = used;
    try {
      const result = await model.transcribe(wav(pcm.subarray(0, end)), { signal });
      if (signal.aborted) return;
      decoded = end;
      draft = result.text;
      if (end >= 12 * rate && !stopped) {
        const split = boundary(result.words);
        const cut = split ? Math.round(rate *
          (result.words[split - 1].endSeconds + result.words[split].startSeconds) / 2) : end;
        prefix += (split ? result.words.slice(0, split).map(w => w.text).join(" ") : draft) + " ";
        draft = result.words.slice(split || result.words.length).map(w => w.text).join(" ");
        pcm.copyWithin(0, cut, used);
        used -= cut;
        decoded -= cut;
        lastVoice = Math.max(0, lastVoice - cut);
      }
      update(cleanSpeech(prefix + draft));
      busy = false;
      void pump();
    } catch (error) {
      if (!signal.aborted) fail(error);
    }
  }

  return (frame: Float32Array | null) => {
    if (signal.aborted || stopped) return;
    if (!frame) stopped = true;
    else {
      if (used + frame.length > pcm.length) return fail(new Error("overloaded"));
      let energy = 0;
      for (const sample of frame) {
        pcm[used++] = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
        energy += sample * sample;
      }
      if (energy > frame.length * .002 ** 2) lastVoice = used;
      // Long idle periods must neither trigger hallucinations nor grow memory.
      if (!busy && used - lastVoice > rate * 1.6 && decoded >= lastVoice) {
        if (draft) prefix += draft + " ";
        draft = "";
        pcm.copyWithin(0, used - rate * .3, used);
        used = rate * .3;
        lastVoice = decoded = 0;
      }
    }
    void pump();
  };
}
