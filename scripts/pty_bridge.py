#!/usr/bin/env python3
"""Minimal zero-dependency PTY bridge for Electron main process.

Usage:
  pty_bridge.py --cols 100 --rows 28 -- /path/to/cmd [args...]

Protocol:
  stdout -> raw PTY byte stream from child process
  stdin  -> NDJSON lines:
            {"t":"in","d":"<base64 bytes>"}
            {"t":"resize","cols":120,"rows":36}
"""
import argparse
import base64
import errno
import fcntl
import json
import os
import pty
import select
import signal
import struct
import sys
import termios
import time


def set_winsize(fd: int, cols: int, rows: int) -> None:
    cols = max(20, min(400, int(cols)))
    rows = max(5, min(160, int(rows)))
    winsize = struct.pack("HHHH", rows, cols, 0, 0)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)


def write_all(fd: int, data: bytes, should_stop) -> None:
    view = memoryview(data)
    offset = 0
    while offset < len(view) and not should_stop():
        try:
            written = os.write(fd, view[offset:])
            if written <= 0:
                break
            offset += written
        except OSError as exc:
            if exc.errno in (errno.EAGAIN, errno.EWOULDBLOCK, errno.EINTR):
                select.select([], [fd], [], 0.05)
                continue
            break


def main() -> int:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--cols", type=int, default=100)
    parser.add_argument("--rows", type=int, default=28)
    known, rest = parser.parse_known_args()
    if rest and rest[0] == "--":
        rest = rest[1:]
    if not rest:
        sys.stderr.write("pty_bridge: missing command\n")
        return 2

    cmd = rest[0]
    os.environ.setdefault("TERM", "xterm-256color")
    os.environ.setdefault("COLORTERM", "truecolor")

    master_fd, slave_fd = pty.openpty()
    try:
        set_winsize(slave_fd, known.cols, known.rows)
    except OSError:
        pass

    pid = os.fork()
    if pid == 0:
        try:
            os.setsid()
            fcntl.ioctl(slave_fd, termios.TIOCSCTTY, 0)
        except OSError:
            pass
        os.dup2(slave_fd, 0)
        os.dup2(slave_fd, 1)
        os.dup2(slave_fd, 2)
        if slave_fd > 2:
            os.close(slave_fd)
        if master_fd > 2:
            os.close(master_fd)
        try:
            os.execvpe(cmd, rest, os.environ)
        except OSError as exc:
            sys.stderr.write(f"pty_bridge exec failed ({cmd}): {exc}\n")
            os._exit(127)

    try:
        os.close(slave_fd)
    except OSError:
        pass

    terminating = False
    term_deadline = None
    reaped_status = None

    def terminate_child(_signum=None, _frame=None):
        nonlocal terminating, term_deadline
        if terminating:
            return
        terminating = True
        term_deadline = time.monotonic() + 0.65
        try:
            os.killpg(pid, signal.SIGTERM)
        except OSError:
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass

    signal.signal(signal.SIGTERM, terminate_child)
    signal.signal(signal.SIGINT, terminate_child)

    stdin_fd = sys.stdin.fileno()
    stdout_fd = sys.stdout.fileno()
    os.set_blocking(master_fd, False)
    os.set_blocking(stdout_fd, False)
    stdin_open = True
    stdin_buf = b""
    pending_input = bytearray()
    watch_fds = [master_fd, stdin_fd]

    def shutdown_deadline_reached():
        return term_deadline is not None and time.monotonic() >= term_deadline

    def drain_master():
        while True:
            try:
                r, _, _ = select.select([master_fd], [], [], 0)
            except (InterruptedError, OSError):
                break
            if master_fd not in r:
                break
            try:
                chunk = os.read(master_fd, 16384)
            except OSError as exc:
                if exc.errno in (errno.EAGAIN, errno.EINTR):
                    continue
                break
            if not chunk:
                break
            write_all(stdout_fd, chunk, shutdown_deadline_reached)

    while master_fd in watch_fds:
        try:
            writable_fds = [master_fd] if pending_input and not terminating else []
            readable, writable, _ = select.select(watch_fds, writable_fds, [], 0.25)
        except InterruptedError:
            readable, writable = [], []
        except OSError:
            break

        if master_fd in readable:
            try:
                chunk = os.read(master_fd, 16384)
            except OSError as exc:
                if exc.errno in (errno.EIO, errno.EBADF):
                    chunk = b""
                elif exc.errno in (errno.EAGAIN, errno.EINTR):
                    chunk = None
                else:
                    chunk = b""
            if chunk == b"":
                watch_fds.remove(master_fd)
            elif chunk:
                write_all(stdout_fd, chunk, shutdown_deadline_reached)

        if master_fd in writable and master_fd in watch_fds:
            try:
                del pending_input[:os.write(master_fd, pending_input)]
            except OSError as exc:
                if exc.errno not in (errno.EAGAIN, errno.EWOULDBLOCK, errno.EINTR):
                    pending_input.clear()

        if stdin_open and stdin_fd in readable:
            try:
                in_chunk = os.read(stdin_fd, 8192)
            except OSError:
                in_chunk = b""
            if not in_chunk:
                stdin_open = False
                if stdin_fd in watch_fds:
                    watch_fds.remove(stdin_fd)
                terminate_child()
            else:
                stdin_buf += in_chunk
                if len(stdin_buf) > 2 * 1024 * 1024:
                    stdin_buf = b""
                    terminate_child()
                    continue
                while b"\n" in stdin_buf:
                    line, stdin_buf = stdin_buf.split(b"\n", 1)
                    text = line.decode("utf-8", errors="ignore").strip()
                    if not text:
                        continue
                    try:
                        msg = json.loads(text)
                    except json.JSONDecodeError:
                        continue
                    if not isinstance(msg, dict):
                        continue
                    t = msg.get("t")
                    if t == "in" and isinstance(msg.get("d"), str):
                        try:
                            raw = base64.b64decode(msg["d"])
                        except Exception:
                            raw = b""
                        if len(pending_input) + len(raw) > 2 * 1024 * 1024:
                            pending_input.clear()
                            terminate_child()
                            break
                        pending_input.extend(raw)
                    elif t == "resize":
                        cols = msg.get("cols", 100)
                        rows = msg.get("rows", 28)
                        try:
                            set_winsize(master_fd, cols, rows)
                            os.killpg(pid, signal.SIGWINCH)
                        except (OSError, TypeError, ValueError, OverflowError):
                            pass

        if reaped_status is None:
            try:
                wpid, wstatus = os.waitpid(pid, os.WNOHANG)
                if wpid == pid:
                    reaped_status = wstatus
                    drain_master()
                    break
            except ChildProcessError:
                reaped_status = 0
                break
            except OSError:
                pass

        if terminating and term_deadline is not None and time.monotonic() >= term_deadline and reaped_status is None:
            try:
                os.killpg(pid, signal.SIGKILL)
            except OSError:
                try:
                    os.kill(pid, signal.SIGKILL)
                except OSError:
                    pass
            term_deadline = None
            break

    try:
        os.close(master_fd)
    except OSError:
        pass

    exit_code = 0
    if reaped_status is None:
        if terminating:
            try:
                os.killpg(pid, signal.SIGKILL)
            except OSError:
                pass
        try:
            _, reaped_status = os.waitpid(pid, 0)
        except OSError:
            reaped_status = None
    if reaped_status is not None:
        if os.WIFEXITED(reaped_status):
            exit_code = os.WEXITSTATUS(reaped_status)
        elif os.WIFSIGNALED(reaped_status):
            exit_code = 128 + os.WTERMSIG(reaped_status)
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
