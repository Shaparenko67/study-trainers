"""Study Cards desktop integration: native kitty sessions and Hyprland preview placement."""
import json
import os
import re
import shlex
import shutil
import stat
import subprocess
import time
from pathlib import Path


class DesktopError(RuntimeError):
    pass


def run(args, timeout=3):
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return None


def kitty_remote(socket, *args):
    executable = shutil.which("kitten") or shutil.which("kitty")
    if executable:
        return run([executable, "@", "--to", socket, *args])


def socket_paths():
    """Only inspect this user's Unix sockets, not arbitrary remote endpoints."""
    paths = sorted(Path("/tmp").glob("kitty-*"), key=lambda p: int(p.name[6:]) if p.name[6:].isdigit() else 0)
    own = os.environ.get("KITTY_LISTEN_ON", "")
    if own.startswith("unix:/"):
        paths.insert(0, Path(own[5:]))
    for path in dict.fromkeys(paths):
        try:
            info = path.stat()
            if stat.S_ISSOCK(info.st_mode) and info.st_uid == os.getuid():
                yield "unix:" + str(path)
        except OSError:
            continue


def kitty_state(socket):
    result = kitty_remote(socket, "ls")
    if result and result.returncode == 0:
        try:
            return json.loads(result.stdout)
        except ValueError:
            pass
    return []


def session_tabs(state, name):
    return [tab for window in state for tab in window.get("tabs", [])
            if any(w.get("session_name") == name for w in tab.get("windows", []))]


def instances():
    result = []
    for socket in socket_paths():
        # Quick-access terminal panels have their own remote socket; never target them.
        pid = socket.rsplit("-", 1)[-1]
        if pid.isdigit():
            try:
                args = Path(f"/proc/{pid}/cmdline").read_bytes().split(b"\0")
                if b"+kitten" in args and b"panel" in args:
                    continue
            except OSError:
                pass
        state = kitty_state(socket)
        if state:
            result.append((socket, state))
    return result


def session_file(root):
    name = re.sub(r"[^A-Za-z0-9._-]", "_", root.name)
    directory = Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "kitty-sessions"
    directory.mkdir(parents=True, exist_ok=True)
    file = directory / (name + ".kitty-session")
    # Match the user's normal directory-session format. Never overwrite an existing one.
    if not file.exists():
        try:
            with file.open("x", encoding="utf-8") as out:
                out.write(f"layout splits\ncd {shlex.quote(str(root))}\nlaunch --title {shlex.quote(name)}\nfocus\nfocus_os_window\n")
        except FileExistsError:
            pass
    return name, file


def kitty_session(root, terminal):
    name, file = session_file(root)
    live = instances()
    if not live:
        # If there is a live kitty but remote control is unavailable, do not multiply windows.
        for socket in socket_paths():
            pid = socket.rsplit("-", 1)[-1]
            if pid.isdigit() and Path(f"/proc/{pid}").exists():
                raise DesktopError("Не удалось подключиться к запущенному kitty через remote control.")
        subprocess.Popen([terminal, "--session", str(file)], start_new_session=True)
        until = time.monotonic() + 8
        while time.monotonic() < until and not live:
            time.sleep(.15)
            live = instances()
    if not live:
        raise DesktopError("Не удалось запустить сессию kitty.")
    socket, state = next(((s, st) for s, st in live if session_tabs(st, name)), live[0])
    arg = name if session_tabs(state, name) else str(file)
    result = kitty_remote(socket, "action", "goto_session", shlex.quote(arg))
    if not result or result.returncode:
        raise DesktopError("Не удалось переключиться на сессию kitty " + name)
    until = time.monotonic() + 5
    while time.monotonic() < until:
        tabs = session_tabs(kitty_state(socket), name)
        if tabs:
            return socket, name, tabs
        time.sleep(.12)
    raise DesktopError("Сессия kitty не появилась: " + name)


def nvim_in_session(server, socket, tabs):
    result = run(["nvim", "--server", server, "--remote-expr",
                  'json_encode([getenv("KITTY_LISTEN_ON"),getenv("KITTY_WINDOW_ID")])'])
    if result and result.returncode == 0:
        try:
            listen, wid = json.loads(result.stdout or result.stderr)
            return listen == socket and str(wid) in {
                str(w.get("id")) for tab in tabs for w in tab.get("windows", [])}
        except (ValueError, TypeError):
            pass
    return False


def kitty_launch_nvim(socket, name, tabs, root, command):
    tab = next((t for t in tabs if t.get("is_active")), tabs[0])
    result = kitty_remote(socket, "launch", "--match", "id:" + str(tab["id"]),
                          "--type=tab", "--add-to-session", ".", "--cwd", str(root),
                          "--tab-title", name, *command)
    if not result or result.returncode:
        raise DesktopError("Не удалось открыть Neovim в сессии kitty " + name)
    return (result.stdout or "").strip()


def hypr_json(kind):
    if not shutil.which("hyprctl"):
        return None
    result = run(["hyprctl", kind, "-j"])
    if result and result.returncode == 0:
        try:
            return json.loads(result.stdout)
        except ValueError:
            pass


def terminal_workspace(clients):
    """The active kitty window is authoritative; otherwise use the sole kitty OS window with our PID."""
    active = hypr_json("activewindow") or {}
    if active.get("class", "").lower() == "kitty":
        return active.get("workspace", {}).get("id")
    socket = os.environ.get("KITTY_LISTEN_ON", "")
    pid = socket.rsplit("-", 1)[-1]
    if pid.isdigit():
        matches = [c for c in clients if c.get("class", "").lower() == "kitty" and c.get("pid") == int(pid)]
        if len(matches) == 1:
            return matches[0].get("workspace", {}).get("id")
    return None


def launch_preview(url, browser):
    clients = hypr_json("clients")
    workspace = terminal_workspace(clients) if isinstance(clients, list) else None
    before = {c.get("address") for c in clients} if isinstance(clients, list) else set()
    subprocess.Popen([*browser, url], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, start_new_session=True)
    if not isinstance(workspace, int) or workspace <= 0:
        return
    # Hyprland may assign the browser to another workspace after launching it.
    # Move ONLY the new window whose title is the Study Cards preview.
    until = time.monotonic() + 12
    while time.monotonic() < until:
        new = [c for c in (hypr_json("clients") or [])
               if c.get("address") not in before
               and c.get("title", "").startswith("Предпросмотр карточки")]
        if len(new) == 1:
            address = new[0].get("address", "")
            if not isinstance(address, str) or not re.fullmatch(r"0x[0-9a-fA-F]+", address):
                break
            if new[0].get("workspace", {}).get("id") != workspace:
                result = run(["hyprctl", "dispatch", f'hl.dsp.window.move({{ workspace = "{workspace}", window = "address:{address}" }})'])
                if not result or result.returncode:
                    raise DesktopError("Не удалось переместить окно предпросмотра на рабочий стол терминала.")
                # Refocus only the preview on the original workspace, not all browser windows.
                run(["hyprctl", "dispatch", f'hl.dsp.focus({{ window = "address:{address}" }})'])
            return
        if len(new) > 1:
            raise DesktopError("Открыто несколько новых окон предпросмотра; не перемещаю чужие окна.")
        time.sleep(.15)
    raise DesktopError("Не удалось определить новое окно предпросмотра в Hyprland.")
