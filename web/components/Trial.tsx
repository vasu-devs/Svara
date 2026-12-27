"use client";

import { useEffect, useRef, useState } from "react";
import { record, trialEndpoint } from "@/lib/record";
import release from "@/trial/release.json";
import { Dictation, Meter, ScrollDot, empty, preview } from "./Dictation";
import { SAID, UPDATES } from "./example";
import { LEAD_IN } from "./voice";

type Phase = "ready" | "permission" | "connecting" | "waiting" | "listening" | "finishing" | "result" | "replay";
const messages = {
  ready: "Try saying",
  permission: "Allow microphone access to begin",
  connecting: "Connecting to Svara…",
  waiting: "Waiting for a free microphone session…",
  listening: "Listening",
  finishing: "Finishing…",
  result: "Svara typed",
  replay: "Recorded on Svara for Linux",
};

function duration(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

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
  function start() {
    // Warm only our own service, without opening a session or the microphone.
    if (endpoint?.startsWith("wss://" + location.host + "/")) {
      void fetch(endpoint.replace(/^wss:/, "https:") + "/ready", { cache: "no-store" }).catch(() => {});
    }
    setOpen(true);
  }
  return (
    <>
      <button type="button" onClick={start} aria-haspopup="dialog">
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
  const [value, setValue] = useState(empty);
  const { text } = value;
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
    setValue(empty);
    setCopied(false);
  }

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    window.dispatchEvent(new Event("svara:trial"));
    function hide() {
      if (session.current) {
        reset();
        setNotice("Dictation stopped when you left this tab.");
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
      const timers = UPDATES.map(([at, stable, pending], index) => window.setTimeout(() => {
        setValue({ text: stable + pending, settled: stable.length });
        if (index === UPDATES.length - 1) setPhase("result");
      }, at - LEAD_IN));
      return () => timers.forEach(clearTimeout);
    }
    if (phase !== "listening") return;
    const start = performance.now();
    const interval = window.setInterval(() => setElapsed(Math.round((performance.now() - start) / 1000)), 1000);
    return () => clearInterval(interval);
  }, [phase]);

  async function listen() {
    if (!endpoint || session.current) return;
    reset();
    const current = new AbortController();
    session.current = current;
    setElapsed(0);
    setPhase("connecting");
    try {
      const final = await record(endpoint, current.signal, {
        waiting() { setPhase("waiting"); },
        permission() { setPhase("permission"); },
        started(stop, analyser, seconds) {
          setLimit(seconds);
          stopRecording.current = stop;
          meter.current = analyser;
          setPhase("listening");
        },
        update(words, committed) {
          setValue((last) => preview(last, words, committed));
        },
        finishing() {
          meter.current = null;
          setPhase("finishing");
        },
      });
      if (current.signal.aborted) return;
      if (!final.trim()) throw new Error("silent");
      session.current = stopRecording.current = null;
      setValue({ text: final, settled: final.length });
      setPhase("result");
    } catch (error) {
      if (current.signal.aborted) return;
      reset();
      const reason = error instanceof Error ? error : null;
      setNotice(reason?.name === "NotAllowedError" ? "Microphone blocked. Allow access or see the example."
        : reason?.message === "busy" ? "Svara is busy. Try again in a moment."
        : reason?.message === "silent" ? "No speech detected. Try again."
        : reason?.message === "version" ? "The trial and download differ. Refresh to try again."
        : reason?.message === "timeout" || reason?.message === "unavailable" ? "Can’t reach Svara. Retry or see the example."
        : "Couldn’t start dictation. Check your microphone and try again.");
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
      <div className="trial-top">
        <span>Svara</span>
        <button type="button" onClick={dismiss}>Close <span aria-hidden="true">×</span></button>
      </div>
      <div className="trial-body">
        <div className="trial-status">
          {phase === "listening" && meter.current && <Meter node={meter.current} />}
          <span role="status">{exampleShown ? messages.replay : messages[phase]}</span>
          {phase === "listening" && <span role="timer" aria-live="off">{duration(Math.min(elapsed, limit))} / {duration(limit)}</span>}
        </div>
        {phase === "ready" ? <p className="trial-text">“{SAID}”</p>
          : phase === "result" ? <div className="trial-field">
            <textarea ref={editor} className="trial-text" aria-label="Svara typed"
              value={text} rows={3} spellCheck={false}
              onChange={(e) => {
                setValue({ text: e.target.value, settled: e.target.value.length });
                setCopied(false);
                setNotice("");
              }}
            />
            <ScrollDot target={editor} text={text} />
          </div>
          : <Dictation value={value} />}
        {exampleShown && <p className="original">“{SAID}”</p>}
        <div className="trial-actions">
          {phase === "ready" && <>
            {endpoint && <button onClick={listen} aria-describedby="trial-privacy"><Microphone />Start dictating</button>}
            <button onClick={play}>See example</button>
          </>}
          {phase === "listening" && <button onClick={() => stopRecording.current?.()}><span aria-hidden="true" className="stop-icon" />Stop</button>}
          {phase !== "ready" && phase !== "result" && <button onClick={endpoint ? reset : dismiss}>Cancel</button>}
          {phase === "result" && <>
            <button onClick={copy} disabled={!text.trim()} aria-live="polite">{copied ? "Copied" : "Copy text"}</button>
            {endpoint ? <button onClick={reset}>Start over</button> : <button onClick={play}>Replay</button>}
          </>}
        </div>
        {notice && <p className="trial-note" role="alert">{notice}</p>}
        <p id="trial-privacy" className="trial-note" aria-live="polite">
          {phase === "ready" ? (remote
            ? <>Your audio streams to Svara’s servers as you speak.<br />Up to {release.trialSeconds} seconds. We don’t save audio or text.</>
            : "English · Audio stays on this computer.")
            : phase === "result" ? "Edit or copy your text." : ""}
        </p>
      </div>
    </dialog>
  );
}
