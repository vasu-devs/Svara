"use client";

import { useEffect, useRef, useState } from "react";
import { record, trialEndpoint } from "@/lib/record";
import release from "@/trial/release.json";
import { Glass } from "./Glass";

const example = "Send the report to Alice, sorry, to Bob before lunch.";
// Text only. Captured through the release's Record function and the trial
// transport. Never used as a microphone result.
const replay: [number, string][] = [
  [1237, "Send the report"],
  [1648, "Send the report to the"],
  [1846, "Send the report to Alice"],
  [2648, "Alice"],
  [2863, "R"],
  [3052, "Send the report to Alice sorry or to Bob"],
  [3265, "Send the report to Bob"],
  [3656, "Send the report to Bob before"],
  [3865, "Send the report to Bob before lunch"],
  [4868, "Send the report to Bob before lunch."],
  [6307, "Send the report to Bob before lunch."],
];
type Phase = "ready" | "permission" | "connecting" | "listening" | "finishing" | "result" | "replay";
const messages = {
  ready: "Try saying",
  permission: "Allow microphone access to begin",
  connecting: "Connecting to Svara…",
  listening: "Listening",
  finishing: "Finishing…",
  result: "Svara typed",
  replay: "Recorded on Svara for Linux",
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
  const [endpoint, setEndpoint] = useState<string | null>();
  useEffect(() => setEndpoint(trialEndpoint() ?? null), []);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog">
        {endpoint !== null ? <><Microphone /> Try in browser</> : <>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><path d="M4 2 14 8 4 14Z" /></svg>
          Watch demo
        </>}
      </button>
      {open && <Session endpoint={endpoint ?? undefined} dismiss={() => setOpen(false)} />}
    </>
  );
}

function Session({ endpoint, dismiss }: { endpoint?: string; dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const session = useRef<AbortController | null>(null);
  const stopRecording = useRef<(() => void) | null>(null);
  const meter = useRef<AnalyserNode | null>(null);
  const [phase, setPhase] = useState<Phase>(endpoint ? "ready" : "replay");
  const [limit, setLimit] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [exampleShown, setExampleShown] = useState(!endpoint);
  const remote = endpoint?.startsWith("wss:");

  function reset() {
    session.current?.abort();
    session.current = stopRecording.current = meter.current = null;
    setPhase("ready");
    setExampleShown(false);
    setNotice("");
    setText("");
    setCopied(false);
  }

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    window.dispatchEvent(new Event("svara:trial"));
    function hide() {
      if (session.current) {
        reset();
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
      element.close();
      window.dispatchEvent(new Event("svara:trial"));
    };
  }, []);

  useEffect(() => {
    if (phase === "replay") {
      const timers = replay.map(([at, words], index) => window.setTimeout(() => {
        setText(words);
        if (index === replay.length - 1) setPhase("result");
      }, at - 700));
      return () => timers.forEach(clearTimeout);
    }
    if (phase !== "listening") return;
    const interval = window.setInterval(() => setElapsed((n) => n + 1), 1000);
    return () => clearInterval(interval);
  }, [phase]);

  useEffect(() => {
    const field = editor.current;
    if (field && phase !== "result") field.scrollTop = field.scrollHeight;
  }, [text, phase]);

  async function listen() {
    if (!endpoint || session.current) return;
    reset();
    const current = new AbortController();
    session.current = current;
    setElapsed(0);
    setPhase("connecting");
    try {
      const final = await record(endpoint, current.signal, {
        permission() { setPhase("permission"); },
        started(stop, analyser, seconds) {
          setLimit(seconds);
          stopRecording.current = stop;
          meter.current = analyser;
          setPhase("listening");
        },
        update: setText,
        finishing() {
          meter.current = null;
          setPhase("finishing");
        },
      });
      if (current.signal.aborted) return;
      if (!final.trim()) throw new Error("silent");
      session.current = stopRecording.current = null;
      setText(final);
      setPhase("result");
    } catch (error) {
      if (current.signal.aborted) return;
      reset();
      const reason = error instanceof Error ? error : null;
      setNotice(reason?.name === "NotAllowedError" ? "Microphone blocked. Allow access or play the example."
        : reason?.message === "busy" ? "Someone else is recording. Try again in a moment."
        : reason?.message === "silent" ? "No speech detected. Try again."
        : reason?.message === "version" ? "The trial and download differ. Refresh to try again."
        : reason?.message === "timeout" || reason?.message === "unavailable" ? "Can’t reach Svara. Retry or play the example."
        : "Couldn’t record. Check your microphone and try again.");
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

  function play() {
    reset();
    setExampleShown(true);
    setPhase("replay");
  }

  return (
    <dialog ref={dialog} className="trial" aria-label={endpoint ? "Try Svara in your browser" : "Svara desktop replay"} onCancel={dismiss}>
      <Glass meter={meter} />
      <div className="trial-top">
        <span>Svara</span>
        <button type="button" onClick={dismiss}>Close <span aria-hidden="true">×</span></button>
      </div>
      <div className="trial-body">
        <div role="status">
          {exampleShown ? messages.replay : messages[phase]}
          {phase === "listening" && " · " + Math.floor(elapsed / 60) + ":" + String(elapsed % 60).padStart(2, "0")}
        </div>
        <textarea ref={editor} aria-label={phase === "result" ? "Svara typed" : "Dictation"}
          value={text} readOnly={phase !== "result"} rows={3} spellCheck={false}
          placeholder={phase === "ready" ? "“" + example + "”" : phase === "listening" ? "Go ahead, speak." : "…"}
          onChange={(e) => { setText(e.target.value); setCopied(false); setNotice(""); }}
        />
        {exampleShown && <p className="original">“{example}”</p>}
        <div className="trial-actions">
          {phase === "ready" && <>
            {endpoint && <button onClick={listen} aria-describedby="trial-privacy"><Microphone />{remote ? "Record and send" : "Record"}</button>}
            <button onClick={play}>Play example</button>
          </>}
          {phase === "listening" && <button onClick={() => stopRecording.current?.()}>Stop</button>}
          {phase !== "ready" && phase !== "result" && <button onClick={endpoint ? reset : dismiss}>Cancel</button>}
          {phase === "result" && <>
            <button onClick={copy} disabled={!text.trim()} aria-live="polite">{copied ? "Copied" : "Copy text"}</button>
            {endpoint ? <button onClick={reset}>Start over</button> : <button onClick={play}>Replay</button>}
          </>}
        </div>
        {notice && <p className="trial-note" role="alert">{notice}</p>}
        <p id="trial-privacy" className="trial-note" aria-live="polite">
          {phase === "ready" ? (remote
            ? <>Up to {release.trialSeconds} seconds. Audio goes to Svara for transcription.<br />We don’t save your audio or text.</>
            : "English · Audio stays on this computer.")
            : phase === "listening" && limit - elapsed <= 10 ? "Recording stops in " + Math.max(0, limit - elapsed) + " seconds."
            : phase === "result" ? "Edit or copy your text." : ""}
        </p>
      </div>
    </dialog>
  );
}
