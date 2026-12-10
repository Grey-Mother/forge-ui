#!/bin/sh
# Runs at container start (nginx image entrypoint): writes the runtime config from the environment.
set -eu
node_escape() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
cat > /usr/share/nginx/html/config.js <<CONFIG
window.__FORGE_CONFIG__ = { apiBaseUrl: "$(node_escape "${FORGE_API_BASE_URL:-}")" };
CONFIG
