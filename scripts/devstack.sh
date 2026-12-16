#!/bin/bash
# Starts a released forge with its Postgres and Kafka, for `pnpm dev` and the integration tests.
#
#   pnpm devstack                      # forge on http://localhost:4500
#   pnpm devstack --app-image <image>  # and that UI image on http://localhost:8090
#   pnpm devstack down                 # stop it all and delete its data
#
# Overrides: FORGE_VERSION (a release of Grey-Mother/forge), FORGE_PORT, UI_PORT.
set -euo pipefail

cd "$(dirname "$0")/.."
CACHE_DIR="$PWD/.devstack"

export FORGE_VERSION="${FORGE_VERSION:-1.2.0}"
export PIPELINE_FILE="$CACHE_DIR/pipeline-$FORGE_VERSION.yaml"
KEY_FILE="$CACHE_DIR/github-app.pem"

profile=()
case "${1:-}" in
  '') ;;
  down) action=down ;;
  --app-image)
    export UI_IMAGE="${2:?--app-image needs an image}"
    profile=(--profile ui)
    ;;
  *)
    echo "Usage: $0 [--app-image <image> | down]" >&2
    exit 1
    ;;
esac

mkdir -p "$CACHE_DIR"
# Forge's image holds no pipeline file, so take the one of the same release.
if [ ! -s "$PIPELINE_FILE" ]; then
  curl -fsSL --retry 3 -o "$PIPELINE_FILE.tmp" \
    "https://raw.githubusercontent.com/Grey-Mother/forge/v$FORGE_VERSION/chart/forge/pipeline.yaml"
  mv "$PIPELINE_FILE.tmp" "$PIPELINE_FILE"
fi
# A throwaway key: forge wants a valid one at startup, and only a fake GitHub address ever sees it.
[ -s "$KEY_FILE" ] || openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$KEY_FILE" 2>/dev/null
GITHUB_APP_PRIVATE_KEY="$(base64 < "$KEY_FILE" | tr -d '\n')"
export GITHUB_APP_PRIVATE_KEY

compose() { docker compose -f scripts/dependencies/docker-compose.yaml "$@"; }

if [ "${action:-up}" = down ]; then
  compose --profile ui down --volumes
  exit
fi

# "${profile[@]+...}": macOS's bash 3.2 calls an empty array unbound.
compose "${profile[@]+"${profile[@]}"}" up -d --wait

echo
echo "forge $FORGE_VERSION  http://localhost:${FORGE_PORT:-4500}"
[ -z "${UI_IMAGE:-}" ] || echo "forge-ui       http://localhost:${UI_PORT:-8090}"
