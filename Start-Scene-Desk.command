#!/bin/zsh
set -eu
cd "$(dirname "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=22?0:1)'; then
  echo "Please install Node.js 22 or newer to run Scene Desk."
  exit 1
fi
if [[ ! -d node_modules ]]; then
  echo "Installing the pinned runtime dependencies for this checkout."
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund
fi
if [[ -f desk.local.json ]]; then
  exec node server.js --open desk.local.json
fi
exec node server.js --open
