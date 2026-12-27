"""Show the actual local model load, then hand the warmed engine to dictation."""
import os
from pathlib import Path
import queue
import sys
import threading


def stored_mb(folder):
    total = 0
    for root, _, files in os.walk(folder):
        for name in files:
            try:
                total += (Path(root) / name).stat().st_size
            except OSError:  # A completed download is atomically renamed.
                continue
    return total // (1024 * 1024)


def prepare(cfg, *, verifying=False):
    """Run before any listeners or audio capture. Closing the window cancels startup."""
    import tkinter as tk
    from tkinter import font, ttk
    from mywhisper.asr.live import DATA
    from mywhisper.transcriber import Transcriber

    speech = Transcriber(cfg["model"], lazy=True)
    key = cfg["recording"]["hotkey"].title()
    if key.lower() == "super + shift + f23":
        key = "Copilot"
    hint = f"Hold {key} to dictate. Double-tap for hands-free typing."
    if sys.platform == "darwin":
        hint += " Allow Microphone, Accessibility and Input Monitoring when prompted."
    root = tk.Tk()
    root.title("Svara")
    root.resizable(False, False)
    root.minsize(424, 0)
    blue, white, gold = "#172cc0", "#fffdf4", "#ffda86"
    root.configure(bg=blue, padx=28, pady=24)
    face = font.nametofont("TkDefaultFont").actual("family")
    heading = "Times New Roman" if sys.platform in ("darwin", "win32") else "Serif"

    def label(text, family, size, color, space):
        view = tk.Label(root, text=text, font=(family, size), bg=blue, fg=color,
                        anchor="w", justify="left", wraplength=380, padx=0, pady=0)
        view.pack(fill="x", pady=(0, space))
        return view

    label("Svara", heading, 31, white, 16)
    status = label("Preparing English dictation…", face, 13, white, 8)
    detail = label("The first download is about 730 MB. You can dictate offline after setup.",
                   face, 11, white, 16)
    bar = ttk.Progressbar(root, mode="indeterminate", length=380)
    retry = ttk.Button(root, text="Try again")
    foot = label(hint, face, 10, gold, 0)
    results = queue.Queue()
    done = False

    def load():
        results.put(speech.ensure())

    def poll():
        nonlocal done
        try:
            success = results.get_nowait()
        except queue.Empty:
            count = stored_mb(DATA / "speech")
            if count:
                status.configure(text=f"Preparing English dictation · {count:,} MB on disk")
            root.after(400, poll)
            return
        bar.stop()
        bar.pack_forget()
        if success:
            done = True
            status.configure(text="Speech model loaded")
            detail.configure(text="Your voice stays on this computer.")
            root.after(150 if verifying else 1750, root.destroy)
        elif verifying:
            root.destroy()
        else:
            status.configure(text="Couldn’t load the speech model")
            detail.configure(text="Check your internet connection and free disk space, then try again.")
            retry.pack(anchor="w", before=foot, pady=(0, 18))

    def start():
        retry.pack_forget()
        status.configure(text="Preparing English dictation…")
        detail.configure(text="The first download is about 730 MB. You can dictate offline after setup.")
        bar.pack(fill="x", before=foot, pady=(0, 18))
        bar.start(24)
        threading.Thread(target=load, daemon=True, name="prepare-model").start()
        root.after(100, poll)

    retry.configure(command=start)
    start()
    root.mainloop()
    if not done:
        if verifying:
            raise RuntimeError("Setup could not prepare the model") from speech.error
        raise SystemExit(0)
    return speech


def already_running():
    from tkinter import messagebox
    messagebox.showinfo("Svara", "Svara is already running. Quit the other copy before reopening it.")
