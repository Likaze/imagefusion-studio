"""Single owner per data directory and a live connection per desktop window."""

import contextlib
import http.client
import os
import re
import subprocess
import sys
import threading
import time
import webbrowser


def try_lock(f):
    f.seek(0)
    if sys.platform == "win32":
        import msvcrt

        try:
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            return False
    else:
        import fcntl

        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return False
    return True


def contact(session, headless):
    """Only contact a local listener. No proxy, redirects or shell."""
    try:
        url = session.read_text(encoding="ascii").strip()
    except (OSError, UnicodeError):
        return None
    match = re.fullmatch(r"http://127\.0\.0\.1:([0-9]{1,5})/#([0-9a-f]{48})", url)
    if not match or not 0 < int(match[1]) < 65536:
        return None
    with contextlib.closing(
        http.client.HTTPConnection("127.0.0.1", int(match[1]), timeout=2)
    ) as conn:
        try:
            conn.request(
                "POST",
                "/activate",
                b"{}",
                {"X-Mica": match[2], "X-IFS-Open": "0" if headless else "1"},
            )
            response = conn.getresponse()
            if response.status == 200 and response.getheader("X-IFS-Owner") == "1":
                return url
        except (OSError, http.client.HTTPException):
            pass
    return None


@contextlib.contextmanager
def ownership(base, headless):
    base.mkdir(exist_ok=True, parents=True)
    session = base / "session.txt"
    with (base / "instance.lock").open("a+b") as guard:
        end = time.monotonic() + 55
        while not try_lock(guard):
            url = contact(session, headless)
            if url:
                print(url, flush=True)
                yield None
                return
            if time.monotonic() >= end:
                raise RuntimeError(
                    "工作室正在退出或未响应。请确认旧版本已退出，稍后再试。"
                )
            time.sleep(0.18)
        temp = base / "session.new"

        def publish(url):
            temp.write_text(url, encoding="ascii")
            os.replace(temp, session)

        try:
            yield publish
        finally:
            for path in (session, temp):
                with contextlib.suppress(OSError):
                    path.unlink()


def launch_window(base, url, desktop):
    webbrowser.open(url, new=1)


class NativeWindow:
    """One window process per session. Managed by the Windows lock below."""

    def __init__(self, root, url):
        self.root = root
        self.url = url
        self.process = None

    def show(self):
        if self.process and self.process.poll() is None:
            self.process.stdin.write(b"F")
            return False
        self.stop()
        self.process = subprocess.Popen(
            [str(self.root / "ImageFusion.exe"), "--window"],
            stdin=subprocess.PIPE,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            bufsize=0,
            cwd=self.root,
        )
        self.process.stdin.write((self.url + "\n").encode("ascii"))
        return True

    def stop(self):
        p, self.process = self.process, None
        if p is None:
            return
        with contextlib.suppress(OSError):
            p.stdin.close()  # EOF asks the STA thread to close the controller.
        try:
            p.wait(timeout=3)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


class Windows:
    """Track the desktop host and live pages, including browser fallback."""

    def __init__(self, enabled, opener, fallback, busy, native=None):
        self.native = native
        self.enabled = enabled
        self.opener = opener
        self.fallback = fallback
        self.busy = busy
        self.lock = threading.Lock()
        self.closing = threading.Event()
        self.count = 0
        self.pending = None
        self.idle = None
        self.failed = False

    def activate(self, show=True):
        with self.lock:
            if self.closing.is_set():
                return False
            if not show:
                return True
            self.idle = None
            if self.native:
                try:
                    if self.native.show():
                        self.pending = (time.monotonic() + 35, False)
                    return True
                except OSError:
                    self.fallback_now(time.monotonic())
                    return True
            if self.enabled:
                self.pending = (time.monotonic() + 10, False)
        threading.Thread(target=self.opener, daemon=True).start()
        return True

    def fallback_now(self, now):
        if self.native:
            self.native.stop()
            self.native = None
        self.pending = (now + 25, True)
        threading.Thread(target=self.fallback, daemon=True).start()

    def close(self):
        with self.lock:
            self.closing.set()

    def attach(self, handler):
        with self.lock:
            if not self.enabled or self.closing.is_set():
                handler.send_response(204)
                handler.end_headers()
                return
            self.count += 1
            self.pending = self.idle = None
        try:
            handler.send_response(200)
            handler.send_header("Content-Type", "application/octet-stream")
            handler.send_header("Cache-Control", "no-store")
            handler.send_header("X-Content-Type-Options", "nosniff")
            handler.send_header("Connection", "close")
            handler.end_headers()
            while not self.closing.is_set():
                handler.wfile.write(b".")
                handler.wfile.flush()
                self.closing.wait(1)
        except OSError:
            pass
        finally:
            with self.lock:
                self.count -= 1
                if not self.count:
                    self.idle = time.monotonic()

    def step(self, now):
        with self.lock:
            if self.closing.is_set():
                return
            if self.native and self.native.process:
                code = self.native.process.poll()
                if code is not None:
                    self.native.stop()
                    if code != 0:
                        self.fallback_now(now)
                        return
                    # Closing before the first frame is an intentional exit.
                    self.pending = None
                    self.idle = now
                elif not self.pending:
                    return
            if self.pending:
                until, used = self.pending
                if now < until:
                    return
                if not used:
                    self.fallback_now(now)
                    return
                self.pending = None
                if not self.count:
                    self.failed = True
                    self.idle = now - 4
            if self.count or self.idle is None or now - self.idle < 3 or self.busy():
                return
            self.closing.set()

    def monitor(self, http):
        while not self.closing.wait(0.25):
            self.step(time.monotonic())
        if self.native:
            self.native.stop()
        http.shutdown()
