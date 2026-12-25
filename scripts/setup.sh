#!/usr/bin/env bash
# Prepare a fresh environment for development.
#
# Idempotent and safe to call from a Claude Code on-the-web env init script
# (or by a human after cloning):
#
#   bash scripts/setup.sh
#
# Containers are ephemeral, so this runs every fresh session. The headless
# scripts in dev/ use the Playwright the container already has.
set -euo pipefail

cd "$(dirname "$0")/.."

echo "==> node $(node --version), npm $(npm --version)"

# Reproducible install from the committed lockfile; fall back if it's missing.
if [ -f package-lock.json ]; then
  echo "==> npm ci"
  npm ci
else
  echo "==> npm install (no lockfile)"
  npm install
fi

# Fast fail-early smoke so a broken tree surfaces during setup, not mid-task.
echo "==> typecheck"
npm run typecheck

echo "==> setup complete"
