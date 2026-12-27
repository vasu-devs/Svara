"use client";

import { useEffect, useRef, useState } from "react";
import { repair } from "@/lib/repair";
import { record, seconds } from "@/lib/record";
import { Glass } from "./Glass";

const example = "Send the report to Alice, sorry, to Bob before lunch.";
const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
type Phase = "write" | "permission" | "listening" | "loading" | "decoding" | "result";
const status = {
  write: "Speak or type a sentence",
  permission: "Allow microphone access to begin",
  listening: "Listening",
  loading: "Loading the English model…",
  decoding: "Transcribing on this device…",
  result: "Svara typed",
};

function Microphone() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <rect x="8.5" y="2" width="7" height="13" rx="3.5" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v4M9 22h6" />
    </svg>
  );
}

export function Trial() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Microphone /> Try in browser
      </button>
      {open && <Session dismiss={() => setOpen(false)} />}
    </>
  );
}

function Session({ dismiss }: { dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const worker = useRef<Worker | null>(null);
  const session = useRef<AbortController | null>(null);
  const stopRecording = useRef<(() => void) | null>(null);
  const meter = useRef<AnalyserNode | null>(null);
  const [phase, setPhase] = useState<Phase>("write");
  const [elapsed, setElapsed] = useState(0);
  const [downloaded, setDownloaded] = useState(0);
  const [original, setOriginal] = useState("");
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const canRecord = window.isSecureContext && window.origin !== "null" && !!navigator.mediaDevices?.getUserMedia
    && !!window.AudioWorkletNode && !!window.AudioContext && !!window.OfflineAudioContext && !!window.Worker;
  const editing = phase === "write" || phase === "result";

  function cancel() {
    session.current?.abort();
    session.current = null;
    worker.current?.terminate();
    worker.current = null;
    stopRecording.current = null;
    meter.current = null;
    setPhase("write");
    setText("");
  }

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    window.dispatchEvent(new Event("svara:trial"));
    function hide() {
      if (session.current && !session.current.signal.aborted) {
        cancel();
        setNotice("Recording cancelled when you left this tab.");
      }
    }
    function visibility() {
      if (document.hidden) hide();
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      session.current?.abort();
      worker.current?.terminate();
      element.close();
      window.dispatchEvent(new Event("svara:trial"));
    };
  }, []);

  useEffect(() => {
    if (phase !== "listening") return;
    const interval = setInterval(() => setElapsed((n) => Math.min(n + 1, seconds)), 1000);
    return () => clearInterval(interval);
  }, [phase]);

  function finish(heard: string) {
    setOriginal(heard);
    setText(repair(heard));
    setCopied(false);
    setNotice("");
    setPhase("result");
  }

  async function listen() {
    const current = new AbortController();
    const { signal } = current;
    session.current = current;
    setNotice("");
    setElapsed(0);
    setDownloaded(0);
    setPhase("permission");
    try {
      const samples = await record(signal, (stop, analyser) => {
        stopRecording.current = stop;
        meter.current = analyser;
        setPhase("listening");
      });
      if (signal.aborted) return;
      meter.current = null;
      stopRecording.current = null;
      if (!samples) throw new Error("silent");
      setPhase("loading");
      const engine = worker.current ??= new Worker(`${base}/dictation.js`, { type: "module" });
      const transcription = await new Promise<string>((resolve, reject) => {
        const failed = () => reject(new Error("model"));
        const timeout = window.setTimeout(failed, 120000);
        signal.addEventListener("abort", () => {
          clearTimeout(timeout);
          reject(signal.reason);
        }, { once: true });
        engine.onerror = failed;
        engine.onmessage = ({ data }) => {
          if (signal.aborted) return;
          if (data.type === "loading") setDownloaded(data.megabytes);
          if (data.type === "failed") failed();
          if (data.type === "decoding") setPhase("decoding");
          if (data.type === "partial") setText(data.text);
          if (data.type === "result") {
            clearTimeout(timeout);
            resolve(data.text);
          }
        };
        engine.postMessage(samples, [samples.buffer]);
      });
      if (signal.aborted) return;
      if (!transcription) throw new Error("silent");
      engine.onmessage = engine.onerror = null;
      session.current = null;
      finish(transcription);
    } catch (error) {
      if (signal.aborted) return;
      cancel();
      const reason = error instanceof Error ? error : null;
      setNotice(reason?.name === "NotAllowedError" ? "Microphone blocked. Allow access or type instead."
        : reason?.message === "model" ? "Couldn’t load the speech model. Check your connection or type instead."
        : reason?.message === "silent" ? "No speech detected. Try again or type instead."
        : "Couldn’t record. Check your microphone or type instead.");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      editor.current?.focus();
      editor.current?.select();
      setNotice("Text selected. Use your device’s Copy command.");
    }
  }

  const hasText = !!text.trim();
  return (
    <dialog ref={dialog} className="trial" aria-label="Try Svara in your browser" onCancel={dismiss}>
      <Glass meter={meter} />
      <div className="trial-top">
        <span>Svara</span>
        <button type="button" onClick={dismiss}>Close <span aria-hidden="true">×</span></button>
      </div>
      <div className="trial-body">
        <div role="status">
          {phase === "write" && !canRecord ? "Type a sentence or try the example" : status[phase]}
          {phase === "loading" && downloaded > 0 && ` ${downloaded} MB`}
          {phase === "listening" && ` · 0:${String(elapsed).padStart(2, "0")}`}
        </div>
        <textarea
          ref={editor} aria-label={phase === "result" ? "Svara typed" : "Your sentence"}
          value={text} readOnly={!editing} maxLength={1200} rows={3} spellCheck={false}
          placeholder={phase === "write" ? example : phase === "listening" ? "Go ahead, speak." : "…"}
          onChange={(e) => { setText(e.target.value); setCopied(false); setNotice(""); }}
        />
        {phase === "result" && original !== text && <p className="original">Original · {original}</p>}
        <div className="trial-actions">
          {phase === "write" && (
            <>
              {hasText ? <button onClick={() => finish(text)}>Clean up text</button>
                : canRecord && <button onClick={listen}><Microphone /> Start recording</button>}
              {hasText ? <button onClick={() => setText("")}>Clear</button>
                : <button onClick={() => finish(example)}>Try example</button>}
            </>
          )}
          {phase === "listening" && <button onClick={() => stopRecording.current?.()}>Stop recording</button>}
          {!editing && <button onClick={cancel}>Cancel</button>}
          {phase === "result" && (
            <>
              <button onClick={copy} disabled={!hasText} aria-live="polite">{copied ? "Copied" : "Copy text"}</button>
              <button onClick={() => { setText(""); setNotice(""); setPhase("write"); }}>Start over</button>
            </>
          )}
        </div>
        <p className="trial-note" aria-live="polite">
          {notice || (phase === "write" && !canRecord ? "Microphone unavailable here. Text stays on this device."
            : phase === "write" && !hasText ? "English · 20 seconds · About 65 MB on first use. Audio stays on this device."
            : phase === "listening" ? `Recording stops after ${seconds} seconds.`
            : phase === "loading" ? "Audio stays on this device."
            : phase === "result" ? "You can edit the text before copying." : "")}
        </p>
      </div>
    </dialog>
  );
}
