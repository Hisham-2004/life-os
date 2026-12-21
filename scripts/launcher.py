"""LIFE OS one-click launcher (Windows / macOS / Linux). Standard library only.

First run: creates the Python environment, installs packages, creates backend/.env with a secret key,
sets up the database and builds the app. Every run: applies updates (migrations, rebuild when the
code changed), starts the server + background worker, enables phone access on your Wi-Fi, opens
your browser. Close the window (or press Ctrl+C) to stop LIFE OS.
"""
import os
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKEND, FRONTEND = ROOT / "backend", ROOT / "frontend"
WIN = os.name == "nt"
VENV = BACKEND / ".venv"
PY = VENV / ("Scripts/python.exe" if WIN else "bin/python")
NPM = "npm.cmd" if WIN else "npm"
PORT = int(os.getenv("LIFEOS_PORT", "8000"))


def say(msg, kind="•"):
    print(f"  {kind} {msg}", flush=True)


def fail(msg, url=None):
    print("\n  ✗ " + msg)
    if url:
        print(f"    Download: {url}")
        try:
            webbrowser.open(url)
        except Exception:
            pass
    input("\n  Press Enter to close…")
    sys.exit(1)


def run(cmd, cwd=None, quiet=True):
    r = subprocess.run(cmd, cwd=cwd, stdout=subprocess.PIPE if quiet else None, stderr=subprocess.STDOUT if quiet else None, text=True)
    if r.returncode != 0:
        if quiet and r.stdout:
            print(r.stdout[-3000:])
        fail(f"Command failed: {' '.join(map(str, cmd))}")


def newest_mtime(*paths):
    m = 0.0
    for p in paths:
        p = Path(p)
        if p.is_file():
            m = max(m, p.stat().st_mtime)
        elif p.is_dir():
            for f in p.rglob("*"):
                if f.is_file():
                    m = max(m, f.stat().st_mtime)
    return m


def check_tools():
    if sys.version_info < (3, 12):
        fail(f"Python 3.12 or newer is required (you have {sys.version.split()[0]}). Install it and tick 'Add python.exe to PATH'.",
             "https://www.python.org/downloads/")
    if not shutil.which(NPM):
        fail("Node.js is required to build the app (install the LTS version, then run LIFE OS again).", "https://nodejs.org/")


def setup():
    if not PY.exists():
        say("First run: creating Python environment…")
        run([sys.executable, "-m", "venv", str(VENV)])
    req, stamp = BACKEND / "requirements.txt", VENV / ".requirements-installed"
    if not stamp.exists() or stamp.stat().st_mtime < req.stat().st_mtime:
        say("Installing Python packages (first time takes a few minutes)…")
        run([str(PY), "-m", "pip", "install", "--disable-pip-version-check", "-q", "-r", str(req)])
        stamp.touch()

    env = BACKEND / ".env"
    if not env.exists():
        text = (BACKEND / ".env.example").read_text(encoding="utf-8")
        text = text.replace("DJANGO_SECRET_KEY=change-me", f"DJANGO_SECRET_KEY={secrets.token_urlsafe(50)}")
        text = text.replace("CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173",
                            f"CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,http://localhost:{PORT},http://127.0.0.1:{PORT}")
        text = text.replace("FRONTEND_URL=http://localhost:5173", f"FRONTEND_URL=http://localhost:{PORT}")
        env.write_text(text, encoding="utf-8")
        say("Created backend/.env  (add your ANTHROPIC_API_KEY there to enable Raichu)", "✓")

    say("Preparing database…")
    run([str(PY), "manage.py", "migrate", "--noinput"], cwd=BACKEND)

    nm_stamp = FRONTEND / "node_modules" / ".package-lock.json"
    if not nm_stamp.exists() or nm_stamp.stat().st_mtime < (FRONTEND / "package-lock.json").stat().st_mtime:
        say("Installing app packages (npm)…")
        run([NPM, "install", "--no-audit", "--no-fund"], cwd=FRONTEND)

    dist = BACKEND / "frontend_dist"
    built = (dist / "index.html").stat().st_mtime if (dist / "index.html").exists() else 0
    if "--rebuild" in sys.argv or built < newest_mtime(FRONTEND / "src", FRONTEND / "public", FRONTEND / "index.html", FRONTEND / "package.json"):
        say("Building the app…")
        run([NPM, "run", "build"], cwd=FRONTEND)
        shutil.rmtree(dist, ignore_errors=True)
        shutil.copytree(FRONTEND / "dist", dist)


def lan_ips():
    ips = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    return sorted(i for i in ips if not i.startswith("127."))


def wait_ready(timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/health/", timeout=2) as r:
                if r.status == 200:
                    return True
        except Exception:
            time.sleep(0.7)
    return False


def main():
    os.system("")  # enable ANSI on Windows terminals
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    print("\n  ┌──────────────────────────────┐\n  │   LIFE OS · Personal HQ      │\n  └──────────────────────────────┘\n")
    check_tools()
    setup()

    env = {**os.environ, "ALLOW_LAN": "true", "PYTHONUNBUFFERED": "1"}
    flags = subprocess.CREATE_NEW_PROCESS_GROUP if WIN else 0
    log = open(BACKEND / "lifeos.log", "a", encoding="utf-8")
    procs = [
        subprocess.Popen([str(PY), "manage.py", "runserver", f"0.0.0.0:{PORT}", "--noreload"], cwd=BACKEND, env=env, stdout=log, stderr=log, creationflags=flags),
        subprocess.Popen([str(PY), "manage.py", "run_worker"], cwd=BACKEND, env=env, stdout=log, stderr=log, creationflags=flags),
    ]

    def stop(*_):
        for p in procs:
            if p.poll() is None:
                p.terminate()
        for p in procs:
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()
        print("\n  LIFE OS stopped. See you tomorrow 👋\n")
        sys.exit(0)

    signal.signal(signal.SIGINT, stop)
    if hasattr(signal, "SIGBREAK"):
        signal.signal(signal.SIGBREAK, stop)
    signal.signal(signal.SIGTERM, stop)

    say("Starting LIFE OS…")
    if not wait_ready():
        say("The server didn't start. Last log lines:", "✗")
        print((BACKEND / "lifeos.log").read_text(encoding="utf-8", errors="replace")[-2500:])
        stop()
    local = f"http://localhost:{PORT}"
    print(f"\n  ✓ LIFE OS is running\n\n    On this PC:     {local}")
    for ip in lan_ips():
        print(f"    On your phone:  http://{ip}:{PORT}   (same Wi-Fi)")
    print("\n    Phone QR code & app install: Settings → Connect your phone")
    print("    Keep this window open while you use LIFE OS. Close it (or Ctrl+C) to stop.\n")
    if "--no-browser" not in sys.argv:
        webbrowser.open(local)
    try:
        while all(p.poll() is None for p in procs):
            time.sleep(1)
        say("A LIFE OS process exited unexpectedly — see backend/lifeos.log", "✗")
    finally:
        stop()


if __name__ == "__main__":
    main()
