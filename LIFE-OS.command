#!/usr/bin/env bash
# macOS / Linux: double-click (macOS) or run ./LIFE-OS.command
cd "$(dirname "$0")"
exec python3 scripts/launcher.py "$@"
