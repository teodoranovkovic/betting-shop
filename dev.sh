#!/usr/bin/env bash

# If someone runs: `sh dev.sh`, re-run under bash before using bash-only features.
if [ -z "${BASH_VERSION:-}" ]; then
  exec bash "$0" "$@"
fi

set -euo pipefail

# Run from anywhere; resolve repo root as the directory of this script
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

usage() {
  cat <<'EOF'
Usage:
  ./dev.sh [--install] [--code]

What it does:
  - (optional) installs dependencies (root + retail-angular + electron)
  - starts Angular dev server and then Electron (via root `npm start`)

Options:
  --install   Run npm install steps first (recommended on first run)
  --code      Open VS Code in the repo root (requires `code` on PATH)
EOF
}

DO_INSTALL=false
OPEN_CODE=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --install) DO_INSTALL=true; shift ;;
    --code) OPEN_CODE=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown arg: $1"; echo; usage; exit 2 ;;
  esac
done

cd "$REPO_ROOT"

echo "Repo: $REPO_ROOT"

if [[ "$OPEN_CODE" == "true" ]]; then
  if command -v code >/dev/null 2>&1; then
    code "$REPO_ROOT" >/dev/null 2>&1 || true
  else
    echo "Note: VS Code CLI 'code' not found on PATH; skipping open."
  fi
fi

if [[ "$DO_INSTALL" == "true" ]]; then
  echo "Installing dependencies (this may take a bit)..."

  # Root deps (concurrently, wait-on, electron, etc.)
  if [[ ! -d "$REPO_ROOT/node_modules" ]]; then
    npm install
  else
    npm install --silent
  fi

  # Angular deps
  if [[ -f "$REPO_ROOT/retail-angular/package.json" ]]; then
    if [[ ! -d "$REPO_ROOT/retail-angular/node_modules" ]]; then
      (cd "$REPO_ROOT/retail-angular" && npm install)
    else
      (cd "$REPO_ROOT/retail-angular" && npm install --silent)
    fi
  fi

  # Electron subproject deps (optional; root start uses root electron dep,
  # but keeping this installed helps if you run electron/ scripts directly)
  if [[ -f "$REPO_ROOT/electron/package.json" ]]; then
    if [[ ! -d "$REPO_ROOT/electron/node_modules" ]]; then
      (cd "$REPO_ROOT/electron" && npm install)
    else
      (cd "$REPO_ROOT/electron" && npm install --silent)
    fi
  fi
fi

echo "Starting Angular + Electron..."
exec npm start
