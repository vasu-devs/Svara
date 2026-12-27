"""Record and copy on desktops without Hyprland's global input APIs."""
import queue
import threading


def record(backend, stream, stop, update):
    """Read on a worker thread. The microphone closes before the final decode."""
    session = backend.open(lambda settled, moving: update(settled + moving))
    try:
        with stream as mic:
            while not stop.is_set():
                data, overflow = mic.read(1600)
                if overflow:
                    raise OSError("Audio input overflow")
                session.feed(data[:, 0])
        return session.finish()
    finally:
        if not session.closed:
            session.cancel()


def run(config_path):
    import tkinter as tk
    from tkinter import messagebox
    from mywhisper import config
    from mywhisper.__main__ import _single_instance
    from mywhisper.asr.live import LiveBackend, dictionary_words
    from desktop.prepare import stored_mb
    from mywhisper.asr.live import DATA
    import sounddevice as sd

    try:
        root = tk.Tk()
    except tk.TclError:
        raise SystemExit("Svara needs an X11 or XWayland display for --window. Run --help for CLI options.")
    root.withdraw()
    if not _single_instance():
        messagebox.showinfo("Svara", "Svara is already running. Quit the other copy first.", parent=root)
        root.destroy()
        return 0
    cfg = config.load(config_path)
    model = dict(cfg["model"], live=cfg["asr"]["live"])
    words = dictionary_words(config.merged_dictionary(cfg))
    root.title("Svara")
    root.minsize(425, 300)
    root.configure(bg="#172cc0", padx=24, pady=22)
    root.columnconfigure(0, weight=1)
    root.rowconfigure(2, weight=1)
    root.option_add("*Font", "Sans 11")
    tk.Label(root, text="Svara", font="Serif 27", bg="#172cc0", fg="#fffdf4").grid(
        row=0, column=0, sticky="w")
    status = tk.StringVar(value="Loading speech model. First use downloads about 730 MB.")
    tk.Label(root, textvariable=status, anchor="w", justify="left", wraplength=370,
             bg="#172cc0", fg="#fffdf4").grid(row=1, columnspan=2, sticky="ew", pady=(7, 16))
    text = tk.Text(root, wrap="word", width=42, height=8, padx=14, pady=13, font="Sans 15",
                   bg="#fffdf4", fg="#131938", relief="flat", highlightthickness=0, undo=True)
    text.grid(row=2, columnspan=2, sticky="nsew", pady=(0, 18))
    events = queue.Queue()
    stop = threading.Event()
    backend = None
    listening = False

    def progress():
        if backend is not None or str(action["state"]) != "disabled":
            return
        size = stored_mb(DATA / "speech")
        if size:
            status.set(f"Preparing English dictation · {size:,} MB on disk")
        root.after(500, progress)

    def load():
        try:
            engine = LiveBackend(model)
            engine.words = words
            events.put(("ready", engine))
        except Exception:
            events.put(("failed", "Check your connection and available disk space, then retry."))

    def capture():
        try:
            stream = sd.InputStream(device=cfg["audio"].get("input_device"),
                                    channels=1, samplerate=16000, dtype="float32")
            result = record(backend, stream, stop, lambda words: events.put(("live", words)))
            events.put(("final", result))
        except Exception:
            events.put(("error", "Recording failed. Check your microphone and try again."))

    thread = None

    def start():
        nonlocal listening, thread
        if backend is None:
            action.configure(state="disabled")
            status.set("Loading speech model…")
            threading.Thread(target=load, daemon=True).start()
            root.after(500, progress)
        elif listening:
            stop.set()
            status.set("Finishing…")
            action.configure(state="disabled")
        else:
            listening = True
            stop.clear()
            text.configure(state="disabled")
            action.configure(text="Stop")
            copy.configure(state="disabled")
            status.set("Listening…")
            thread = threading.Thread(target=capture, daemon=True)
            thread.start()

    def copy_text():
        words = text.get("1.0", "end-1c")
        if words:
            root.clipboard_clear()
            root.clipboard_append(words)
            status.set("Copied. Paste wherever you need it.")

    def refresh():
        nonlocal backend, listening
        while True:
            try:
                kind, value = events.get_nowait()
            except queue.Empty:
                break
            if kind == "live":
                text.configure(state="normal")
                text.delete("1.0", "end")
                text.insert("1.0", value)
                text.see("end")
                text.configure(state="disabled")
                continue
            listening = False
            text.configure(state="normal")
            if kind == "ready":
                backend = value
                status.set("Press Record to start a new dictation.")
            elif kind == "final":
                if value:
                    text.delete("1.0", "end")
                    text.insert("1.0", value)
                    text.see("end")
                status.set("Edit or copy your text." if value else "No speech heard. Try again.")
            else:
                status.set(value)
                if backend is not None and not backend.alive:
                    backend.close()
                    backend = None
            copy.configure(state="normal")
            action.configure(state="normal", text="Record" if backend is not None else "Retry")
        root.after(50, refresh)

    def button(label, command, color):
        return tk.Button(root, text=label, command=command, bg=color, fg="#111c52",
                         activebackground="#fffdf4", relief="flat", padx=18, pady=7)

    action = button("Record", start, "#ffda86")
    action.grid(row=3, column=0, sticky="w")
    copy = button("Copy text", copy_text, "#fffdf4")
    copy.grid(row=3, column=1, sticky="e")
    root.deiconify()
    refresh()
    start()
    try:
        root.mainloop()
    finally:
        stop.set()
        if thread is not None:
            thread.join(timeout=2)
        if backend is not None:
            backend.close()
    return 0
