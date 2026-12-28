"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { record } from "@/lib/record";
import { openSpeech, prepareSpeech, type LocalSpeech } from "@/lib/speech";
import { Dictation, Meter, ScrollDot, empty, preview } from "./Dictation";
import { SAID, UPDATES } from "./example";

type Phase = "ready" | "permission" | "loading" | "listening" | "finishing" | "result" | "replay";
const messages = {
  ready: "Voice typing",
  permission: "Allow microphone access to begin",
  loading: "Preparing WebGPU…",
  listening: "Listening",
  finishing: "Finishing…",
  result: "Svara typed",
  replay: "Example correction",
};

function Microphone() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <rect x="8.5" y="2" width="7" height="13" rx="3.5" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v4M9 22h6" />
    </svg>
  );
}

export function Trial({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog">
        {children ?? <><Microphone /> Try in browser</>}
      </button>
      {open && <Session dismiss={() => setOpen(false)} />}
    </>
  );
}

function Session({ dismiss }: { dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const session = useRef<AbortController | null>(null);
  const stopRecording = useRef<(() => void) | null>(null);
  const meter = useRef<AnalyserNode | null>(null);
  const speech = useRef<LocalSpeech | null>(null);
  const [engine, setEngine] = useState<"checking" | "unsupported" | "download" | "ready" | "error">("checking");
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState("");
  const [phase, setPhase] = useState<Phase>("ready");
  const [value, setValue] = useState(empty);
  const { text } = value;
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [exampleShown, setExampleShown] = useState(false);

  // Only inspect the cache when the dialog opens. The separate load button
  // authorizes the large download, and Start dictating authorizes the mic.
  useEffect(() => {
    let closed = false;
    setProgress("");
    async function check() {
      try {
        const local = await openSpeech(label => { if (!closed) setProgress(label); });
        if (closed) return local?.model.dispose();
        if (!local) return setEngine("unsupported");
        speech.current = local;
        const cached = await local.model.loadCachedModel();
        if (!closed) setEngine(cached ? "ready" : "download");
      } catch {
        if (!closed) setEngine("error");
      }
    }
    void check();
    return () => {
      closed = true;
      speech.current?.model.dispose();
      speech.current = null;
    };
  }, [attempt]);

  function reset() {
    if (session.current) {
      session.current.abort();
      // Release the worker even if a GPU pass is still running.
      setEngine("checking");
      setAttempt(value => value + 1);
    }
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
        setNotice("Stopped when you left this tab.");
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
      }, at));
      return () => timers.forEach(clearTimeout);
    }
  }, [phase]);

  async function start() {
    if (session.current) return;
    if (engine === "error") {
      setNotice("");
      setProgress("");
      setEngine("checking");
      setAttempt(value => value + 1);
      return;
    }
    const local = speech.current;
    if (!local || (engine !== "download" && engine !== "ready")) return;
    reset();
    const current = new AbortController();
    session.current = current;
    try {
      if (engine === "download") {
        setProgress("");
        setPhase("loading");
        await prepareSpeech(local.model, current.signal);
        if (!current.signal.aborted) {
          session.current = null;
          setEngine("ready");
          setPhase("ready");
        }
        return;
      }
      setPhase("permission");
      const final = await record(local.model, current.signal, {
        started(stop, analyser) {
          stopRecording.current = stop;
          meter.current = analyser;
          setPhase("listening");
        },
        update(words) {
          setValue(last => preview(last, words));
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
      const reason = error instanceof Error ? error : null;
      const blocked = reason?.name === "NotAllowedError";
      const silent = reason?.message === "silent";
      if (blocked || silent) session.current = null;
      reset();
      setNotice(engine === "download" ? "The model couldn’t load. Check your connection and try again."
        : blocked ? "Microphone blocked. Allow access or see the example."
        : silent ? "No speech detected. Try again."
        : "Local dictation stopped. Check your microphone and WebGPU.");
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
    <dialog ref={dialog} className="trial" aria-label="Try Svara in your browser" onCancel={dismiss}>
      <div className="trial-top">
        <span>Svara</span>
        <button type="button" onClick={dismiss}>Close <span aria-hidden="true">×</span></button>
      </div>
      <div className="trial-body">
        <div className="trial-status">
          {phase === "listening" && meter.current && <Meter node={meter.current} />}
          <span role="status">{exampleShown ? messages.replay
            : phase === "loading" ? progress || messages.loading : messages[phase]}</span>
        </div>
        {phase === "ready" ? <p className="trial-text">Speak naturally. Change your mind mid-sentence.</p>
          : phase === "result" ? <div className="trial-field">
            <textarea ref={editor} className="trial-text" aria-label="Svara typed"
              value={text} rows={3} spellCheck={false} autoComplete="off" autoCorrect="off"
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
            {engine !== "unsupported" && <button onClick={start} aria-describedby="trial-privacy" disabled={engine === "checking"}>
              {engine === "ready" ? <><Microphone />Start dictating</>
                : engine === "checking" ? progress || "Checking WebGPU…"
                : engine === "error" ? "Retry" : `Load model · ${speech.current?.size} MB`}
            </button>}
            <button onClick={play}>See example</button>
          </>}
          {phase === "listening" && <button onClick={() => stopRecording.current?.()}><span aria-hidden="true" className="stop-icon" />Stop</button>}
          {phase !== "ready" && phase !== "result" && <button onClick={reset}>Cancel</button>}
          {phase === "result" && <>
            <button onClick={copy} disabled={!text.trim()} aria-live="polite">{copied ? "Copied" : "Copy text"}</button>
            <button onClick={reset}>Start over</button>
          </>}
        </div>
        {notice && <p className="trial-note" role="alert">{notice}</p>}
        <p id="trial-privacy" className="trial-note" aria-live="polite">
          {phase === "result" ? "Edit or copy your text."
            : phase === "ready" && engine === "unsupported" ? <>WebGPU is unavailable in this browser.<br />Try the desktop app or see the example.</>
            : phase === "ready" && engine === "error" ? "Couldn’t start WebGPU. No audio was sent."
            : phase === "ready" || phase === "loading" ? <>
              WebGPU keeps your audio on this device.
              {engine === "download" && <><br />Load the English model before you speak.</>}
            </> : ""}
        </p>
      </div>
    </dialog>
  );
}
