"""The portable recorder never opens a display, mic or keyboard in these tests."""
import os
import sys
import threading
import unittest
from unittest.mock import Mock, patch

import numpy as np

from desktop.linux.entry import global_input
from desktop.linux.window import record


@unittest.skipUnless(sys.platform == "linux", "Linux AppImage")
class AppImageTests(unittest.TestCase):
    @patch("desktop.linux.entry.shutil.which", return_value="/usr/bin/hyprctl")
    @patch("desktop.linux.entry.os.access", return_value=True)
    def test_global_input_requires_a_session_and_permissions(self, access, which):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(global_input())
            os.environ["HYPRLAND_INSTANCE_SIGNATURE"] = "test"
            os.environ["WAYLAND_DISPLAY"] = "wayland-test"
            self.assertTrue(global_input())
            access.return_value = False
            self.assertFalse(global_input())
            access.return_value = True
            which.return_value = None
            self.assertFalse(global_input())

    def test_record_closes_input_before_finishing(self):
        stream, backend = Mock(), Mock()
        stop = threading.Event()
        samples = np.ones((1600, 1), dtype=np.float32)
        session = backend.open.return_value
        session.closed = False
        stream.__enter__ = Mock(return_value=stream)
        stream.__exit__ = Mock(return_value=False)
        stream.read.return_value = (samples, False)
        session.feed.side_effect = lambda _: stop.set()

        def finish():
            stream.__exit__.assert_called_once()
            session.closed = True
            return "Hello"

        session.finish.side_effect = finish
        self.assertEqual(record(backend, stream, stop, Mock()), "Hello")
        stream.__enter__.assert_called_once()
        np.testing.assert_array_equal(session.feed.call_args.args[0], samples[:, 0])
        session.cancel.assert_not_called()

    def test_failed_input_releases_session(self):
        backend, stream = Mock(), Mock()
        stream.__enter__ = Mock(side_effect=OSError("no input"))
        stream.__exit__ = Mock()
        backend.open.return_value.closed = False
        with self.assertRaises(OSError):
            record(backend, stream, threading.Event(), Mock())
        backend.open.return_value.cancel.assert_called_once()
