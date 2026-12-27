"""Exercise native event construction without installing hooks or sending keys."""
import sys
import unittest
from unittest import mock

from desktop.launch import configure
from mywhisper import hotkey


class DesktopDefaults(unittest.TestCase):
    def test_live_typing_without_legacy_updater(self):
        cfg = configure()
        self.assertEqual(cfg["model"]["backend"], "live")
        self.assertEqual(cfg["model"]["live"]["model"], "parakeet")
        self.assertEqual(cfg["streaming"]["mode"], "live")
        self.assertFalse(cfg["update"]["check"])

    def test_hold_and_lock_use_the_shared_gesture(self):
        cfg = configure()
        events = []
        listener = hotkey.create_listener(
            cfg["recording"], lambda: events.append("start"),
            lambda: events.append("commit"), lambda: events.append("cancel"),
            lambda: events.append("lock"), lambda: False)
        if sys.platform == "darwin":
            self.assertIsInstance(listener, hotkey.OptionKeyListener)
            self.assertEqual(listener.spec, "right option")
        elif sys.platform == "win32":
            self.assertEqual(listener.vks, {0xA5})
        for stamp in (1, 2, 3, 3.07, 3.25, 3.32, 5, 5.05):
            listener._edge(not listener.held, stamp)
        self.assertEqual(events, ["start", "commit", "start", "cancel", "start", "lock", "commit"])

    @unittest.skipUnless(sys.platform == "darwin", "requires Quartz")
    def test_mac_correction_events(self):
        from mywhisper import injector_macos as driver
        from mywhisper.injection.resolver import is_terminal_app
        self.assertTrue(is_terminal_app("com.apple.Terminal", {}))
        # Build actual CGEvents, but give the module no route to the event tap.
        cg = driver.cg
        with mock.patch.object(driver, "cg", wraps=cg) as api:
            api.kCGHIDEventTap = cg.kCGHIDEventTap
            api.CGEventPost = mock.Mock()
            driver.backspace(5)
            driver.type_text("Bób.")
        events = [call.args[1] for call in api.CGEventPost.call_args_list]
        self.assertEqual(len(events), 18)
        self.assertEqual([cg.CGEventGetIntegerValueField(e, cg.kCGKeyboardEventKeycode)
                          for e in events[:10]], [51] * 10)
        self.assertEqual([cg.CGEventGetType(e) for e in events],
                         [cg.kCGEventKeyDown, cg.kCGEventKeyUp] * 9)
        self.assertEqual("".join(c.args[2] for c in api.CGEventKeyboardSetUnicodeString.call_args_list[::2]),
                         "Bób.")

    @unittest.skipUnless(sys.platform == "win32", "requires Win32")
    def test_windows_correction_events(self):
        from mywhisper import injector_win as driver
        with mock.patch.object(driver, "_send") as send:
            driver.backspace(5)
            driver.type_text("Bób.")
        events = [event.ki for call in send.call_args_list for event in call.args[0]]
        self.assertEqual(len(events), 18)
        self.assertEqual([e.wVk for e in events[:10]], [driver.VK_BACK] * 10)
        self.assertEqual("".join(chr(e.wScan) for e in events[10::2]), "Bób.")
        self.assertTrue(all(e.dwFlags & driver.KEYEVENTF_UNICODE for e in events[10:]))

    @unittest.skipUnless(sys.platform in ("darwin", "win32"), "native tray platforms")
    def test_status_menu_without_starting_a_tray(self):
        from mywhisper import tray
        if not tray.AVAILABLE:
            self.skipTest("pystray is installed in the desktop packaging job")
        app = mock.Mock(cfg=configure(), paused=False)
        app.transcriber.ready = False
        app.transcriber.error = None
        with mock.patch.object(tray.pystray, "Icon") as icon:
            tray.Tray(app)
        menu = icon.call_args.args[-1]
        self.assertIn("Preparing", menu.items[0].text)
        app.transcriber.ready = True
        self.assertIn(app.cfg["recording"]["hotkey"].title(), menu.items[0].text)
        self.assertEqual(menu.items[-1].text, "Quit Svara")


if __name__ == "__main__":
    unittest.main()
