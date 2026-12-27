"""The live engine's path through the app: what ends up in the text field.

A child process stands in for the model (`fake_engine.mjs`). Set
SVARA_LIVE_CLIP to a 16 kHz mono WAV to run the real engine instead and print
what it wrote.

Run:  .venv/bin/python -m unittest tests.test_live_engine -v
"""

import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
import wave
from pathlib import Path
from unittest import mock

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from mywhisper import config as config_mod
from mywhisper.asr import live
from tests.test_livepath import FakeRecorder

FAKE = Path(__file__).with_name("fake_engine.mjs")
CLIP = os.environ.get("SVARA_LIVE_CLIP")
REAL_OPEN = live.LiveBackend.open
WANT = "Send the report to Bob before lunch."


class Field:
    """A text field: what the injector's keystrokes leave behind."""

    def __init__(self):
        self.text, self.history, self.pasted, self.erased = "", [], [], 0
        self.streams = True

    def streams_into(self, _ctx=None):
        return self.streams

    def inject_stream(self, text, _ctx=None):
        self.text += text
        self.history.append(self.text)
        return len(text)

    def retract(self, n):
        self.text = self.text[:-n]
        self.erased += n

    def inject(self, text, _ctx=None):
        self.pasted.append(text)
        return self.inject_stream(text)


class InlineField:
    """A field that takes the Wayland inline preview."""

    active, generation = True, 1

    def __init__(self):
        self.shown, self.committed = [], []

    def preedit(self, text):
        self.shown.append(text)

    def commit(self, text):
        self.committed.append(text)

    def clear(self):
        self.shown.append("")


@unittest.skipUnless(shutil.which("node"), "needs Node.js")
class LiveEngineCase(unittest.TestCase):
    def setUp(self):
        if not CLIP:
            patch = mock.patch.object(live, "ENGINE", FAKE)
            patch.start()
            self.addCleanup(patch.stop)

    def app(self, audio, terminal=False, mode="live", held=False):
        tmp = Path(tempfile.mkdtemp(prefix="svara-live-"))
        self.addCleanup(shutil.rmtree, tmp, True)
        cfg = config_mod.load(None)
        cfg["model"].update(backend="live", language="en")
        cfg["ui"].update(tray=False, overlay=False, sounds=False)
        cfg["injection"]["inline_preview"] = False
        cfg["context"]["enabled"] = False
        cfg["update"]["check"] = False
        cfg["streaming"]["mode"] = mode
        self.recorder = FakeRecorder(audio, 16000)
        listener = mock.MagicMock(held=held, locked=False)
        patches = [mock.patch("mywhisper.app.Recorder", return_value=self.recorder),
                   mock.patch("mywhisper.app.Overlay"),
                   mock.patch("mywhisper.app.create_listener", return_value=listener),
                   mock.patch("mywhisper.paths.base_dir", return_value=tmp)]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        from mywhisper.app import MyWhisperApp
        app = MyWhisperApp(cfg, no_tray=True)
        self.addCleanup(app.transcriber.unload)
        self.addCleanup(app._shutdown.set)
        app.injector = self.field = Field()
        app.history = mock.MagicMock()
        if terminal:
            app.context_provider = mock.MagicMock()
            app.context_provider.capture.return_value = (
                mock.MagicMock(is_terminal=True, app="kitty", title=""), [])
        threading.Thread(target=app._worker, daemon=True).start()
        return app

    def speak(self, app, seconds):
        app.start_recording()
        time.sleep(seconds)
        app.stop_recording()
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline and (app._stopping or app._processing_pending
                                               or self.recorder.recording or not app._queue.empty()):
            time.sleep(0.05)
        self.assertFalse(app._processing_pending, "the dictation never finished")


@unittest.skipIf(CLIP, "the fake engine's cases")
class TestLivePath(LiveEngineCase):
    audio = np.zeros(16000 * 2, np.float32)

    def test_a_spoken_repair_is_rewritten_in_the_field(self):
        app = self.app(self.audio)
        self.speak(app, 2.0)
        self.assertEqual(self.field.text, WANT + " ")
        self.assertFalse(any("  " in t for t in self.field.history), self.field.history)
        self.assertTrue(any("Alice" in t for t in self.field.history), self.field.history)
        self.assertFalse(self.field.pasted, "live typing must not paste the text a second time")
        app.history.record.assert_called_once()
        self.assertEqual(app.history.record.call_args.args[0], WANT)
        self.assertTrue(self.recorder.discarded, "the recovery audio must go once the text is in")

    def test_an_inline_field_previews_everything_and_commits_once(self):
        app = self.app(self.audio, held=True)
        app.ime = InlineField()
        self.speak(app, 2.0)
        self.assertIn("Send the report to Alice sorry to ", app.ime.shown)
        self.assertEqual(app.ime.committed, [WANT + " "])
        self.assertEqual(self.field.text, "", "nothing may be typed as well")

    def test_a_sentence_that_vanishes_for_a_moment_stays_put(self):
        app = self.app(self.audio)
        app.ime = InlineField()
        app.recorder._recording = True
        ctx = app._stream_ctx = {"mode": "live"}
        for settled, moving in [("Send the report ", "to Alice"), ("", "Alice"), ("", "R"),
                                ("Send the report to ", "Bob"), ("", "Bob"), ("", "Bob")]:
            app._show_live(ctx, settled, moving)
        self.assertEqual(app.ime.shown, ["Send the report to Alice ", "Send the report to Bob ", "Bob "])

    def test_a_new_dictation_waits_for_the_last_one(self):
        backend = live.LiveBackend({})
        self.addCleanup(backend.close)
        first, second = backend.open(lambda *_: None), []
        waiting = threading.Thread(target=lambda: second.append(backend.open(lambda *_: None)))
        waiting.start()
        time.sleep(0.2)
        self.assertEqual(second, [], "the new session must not replace one still being finished")
        first.feed(self.audio[:1600])
        self.assertEqual(first.finish(), WANT)
        waiting.join(5)
        second[0].feed(self.audio[:1600])
        self.assertEqual(second[0].finish(), WANT)

    def test_a_dead_engine_does_not_block_the_next_session(self):
        backend = live.LiveBackend({})
        session = backend.open(lambda *_: None)
        backend._child.kill()
        backend._child.wait()
        with self.assertRaises(live.EngineError):
            session.finish()
        self.assertFalse(backend._turn.locked())
        backend.close()

    def test_a_finished_recording_is_heard_whole(self):
        backend = live.LiveBackend({})
        self.addCleanup(backend.close)
        updates = []
        with mock.patch.object(live.LiveBackend, "open", autospec=True, side_effect=lambda b, _u, recorded=False:
                               (updates.append(recorded), REAL_OPEN(b, updates.append, recorded))[1]):
            self.assertEqual(backend.transcribe(self.audio)[0].text, WANT)
        self.assertEqual(updates, [True], "one recorded session and no live updates")

    def test_guesses_are_not_typed(self):
        app = self.app(self.audio)
        self.speak(app, 0.35)
        self.assertNotIn("Send the report to Alice sorry", " ".join(self.field.history))

    def test_a_held_key_gets_one_paste(self):
        app = self.app(self.audio, held=True)
        self.speak(app, 1.0)
        self.assertEqual(self.field.pasted, [WANT])
        self.assertEqual(self.field.erased, 0)

    def test_cancel_leaves_nothing_and_the_next_dictation_works(self):
        app = self.app(self.audio, held=True)
        app.start_recording()
        time.sleep(0.6)
        app.cancel_recording(quiet=True)
        time.sleep(0.4)
        self.assertEqual(self.field.text, "")
        self.speak(app, 1.0)
        self.assertEqual(self.field.pasted, [WANT])

    def test_a_stopped_engine_is_started_again(self):
        app = self.app(self.audio, held=True)
        app.transcriber.backend._child.kill()
        app.transcriber.backend._child.wait()
        self.speak(app, 1.5)
        self.assertEqual(self.field.pasted, [WANT])

    def test_a_failing_engine_keeps_the_recovery_audio(self):
        with mock.patch.dict(os.environ, FAKE_ENGINE_FAILS="1"):
            app = self.app(self.audio, held=True)
            app._notify = mock.MagicMock()
            self.speak(app, 0.6)
        self.assertEqual(self.field.text, "")
        self.assertFalse(self.recorder.discarded)
        app._notify.assert_called_once()

    def test_a_terminal_never_gets_a_newline(self):
        app = self.app(self.audio, terminal=True)
        ctx = {"screen": __import__("mywhisper.streaming", fromlist=["LiveScreen"]).LiveScreen()}
        app._type_live(ctx, "first\nsecond", mock.MagicMock(is_terminal=True))
        self.assertEqual(self.field.text, "first second ")


class TestTypedText(unittest.TestCase):
    def test_punctuation_and_unsettling_never_retype(self):
        t = live.TypedText()
        self.assertEqual(t.update("this is Vasu and I ", "am"), "this is Vasu and I")
        self.assertEqual(t.update("this ", "is Vasu, and I am"), "this is Vasu and I")
        self.assertEqual(t.update("This is Vasu, and I am ", "here"), "this is Vasu and I am")

    def test_a_flickering_word_is_left_alone_and_a_real_change_lands(self):
        t = live.TypedText()
        t.update("send it to Alice ", "")
        for word in ("Bob", "Alice", "Bob", "Alice"):
            self.assertEqual(t.update("send it to ", word), "send it to Alice")
        for _ in range(live.TypedText.HOLD - 1):
            self.assertEqual(t.update("send it to ", "Bob today"), "send it to Alice")
        self.assertEqual(t.update("send it to Bob ", "today"), "send it to Bob")

    def test_losing_the_sentence_for_a_moment_erases_nothing(self):
        t = live.TypedText()
        t.update("send it to Alice ", "")
        self.assertEqual(t.update("", ""), "send it to Alice")


class TestDictionary(unittest.TestCase):
    def test_replacements_become_aliases_and_spellings_stay_unique(self):
        got = live.dictionary_words({"words": ["Svara", "svara", "Codex"],
                                     "replacements": {"get hub": "GitHub", "codex": "Codex",
                                                      "git hub": "GitHub"}})
        self.assertEqual(got, [{"term": "Svara", "aliases": []}, {"term": "Codex", "aliases": []},
                               {"term": "GitHub", "aliases": ["get hub", "git hub"]}])
        self.assertEqual(live.dictionary_words(None), [])


@unittest.skipUnless(CLIP, "set SVARA_LIVE_CLIP to run the real engine")
class TestRealEngine(LiveEngineCase):
    def setUp(self):
        super().setUp()
        with wave.open(CLIP) as w:
            self.audio = np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(np.float32) / 32768
        self.seconds = len(self.audio) / 16000 + 0.1

    def test_held_key(self):
        app = self.app(self.audio, held=True)
        self.speak(app, self.seconds)
        print("HELD:", self.field.pasted)
        self.assertEqual(len(self.field.pasted), 1)
        self.assertEqual(self.field.erased, 0)

    def test_inline(self):
        app = self.app(self.audio, held=True)
        app.ime = InlineField()
        self.speak(app, self.seconds)
        for shown in dict.fromkeys(app.ime.shown):
            print("  inline:", shown)
        print("INLINE:", app.ime.committed)
        self.assertEqual(len(app.ime.committed), 1)
        self.assertEqual(self.field.text, "")

    def test_hands_free(self):
        app = self.app(self.audio)
        self.speak(app, self.seconds)
        for step in self.field.history:
            print("  field:", step)
        print("FINAL:", self.field.text, "| erased", self.field.erased)
        self.assertTrue(self.field.text.strip())
        self.assertEqual(app.history.record.call_args.args[0], self.field.text.strip())


if __name__ == "__main__":
    unittest.main()
