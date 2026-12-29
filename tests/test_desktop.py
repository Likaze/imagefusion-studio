"""Desktop lifecycle without requiring a graphical OS or GPU."""

import sys
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import desktop


class WindowTests(unittest.TestCase):
    def setUp(self):
        self.root = Path("ImageFusion 测试")
        self.url = "http://127.0.0.1:1234/#" + "a" * 48
        self.browser = threading.Event()
        self.native = desktop.NativeWindow(self.root, self.url)
        self.win = desktop.Windows(
            True, self.fail, self.browser.set, lambda: False, self.native
        )
        self.proc = Mock()
        self.proc.poll.return_value = None
        handle = patch.object(desktop.subprocess, "Popen", return_value=self.proc)
        self.spawn = handle.start()
        self.addCleanup(handle.stop)

    def test_activate_uses_pipe_only_and_focus_does_not_reset_watchdog(self):
        self.win.activate(False)
        self.spawn.assert_not_called()
        self.win.activate()
        deadline = self.win.pending
        self.assertNotIn(self.url, str(self.spawn.call_args))
        self.proc.stdin.write.assert_called_once_with((self.url + "\n").encode("ascii"))
        self.win.activate()
        self.proc.stdin.write.assert_called_with(b"F")
        self.assertEqual(deadline, self.win.pending)
        self.assertEqual(self.spawn.call_count, 1)
        self.win.close()
        self.assertFalse(self.win.activate())
        self.win.monitor(Mock())
        self.proc.stdin.close.assert_called_once()
        self.assertFalse(self.browser.is_set())

    def test_failed_runtime_falls_back_once(self):
        self.win.activate()
        self.proc.poll.return_value = 1
        self.win.step(50)
        self.assertTrue(self.browser.wait(2))
        self.assertIsNone(self.win.native)
        self.win.step(76)
        self.assertTrue(self.win.failed)
        self.assertTrue(self.win.closing.is_set())

    def test_missing_host(self):
        self.spawn.side_effect = FileNotFoundError()
        self.win.activate()
        self.assertTrue(self.browser.wait(2))
        self.assertIsNone(self.win.native)

    def test_startup_timeout_stops_host_before_fallback(self):
        self.win.activate()
        self.win.step(self.win.pending[0] + 1)
        self.proc.stdin.close.assert_called_once()
        self.assertTrue(self.browser.wait(2))
        self.assertIsNone(self.win.native)

    def test_close_while_loading_does_not_reopen_browser(self):
        self.win.activate()
        self.proc.poll.return_value = 0
        self.win.step(20)
        self.win.step(24)
        self.assertTrue(self.win.closing.is_set())
        self.assertFalse(self.browser.is_set())

    def test_wait_for_work_and_reopen(self):
        self.win.activate()
        self.win.busy = lambda: True
        self.proc.poll.return_value = 0
        self.win.step(20)
        self.win.step(28)
        self.assertFalse(self.win.closing.is_set())
        self.win.activate()
        self.assertEqual(self.spawn.call_count, 2)
        self.proc.poll.return_value = None
        self.win.pending = None
        self.win.busy = lambda: False
        self.win.idle = time.monotonic() - 10
        self.win.step(time.monotonic())
        self.assertFalse(self.win.closing.is_set())
