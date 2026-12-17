#!/bin/bash
# Starts the latest released forge with its Postgres and Kafka, for `pnpm dev` and the integration tests.
#
#   pnpm devstack                      # forge on http://localhost:4500
#   pnpm devstack --app-image <image>  # and that UI image on http://localhost:8090
#   pnpm devstack down                 # stop it all and delete its data
#
# Overrides: FORGE_VERSION (a release of Grey-Mother/forge, such as 1.4.0), FORGE_PORT, UI_PORT.
set -euo pipefail

cd "$(dirname "$0")/.."
CACHE_DIR="$PWD/.devstack"
KEY_FILE="$CACHE_DIR/github-app.pem"

compose() { docker compose -f scripts/dependencies/docker-compose.yaml "$@"; }

profile=()
case "${1:-}" in
  '') ;;
  down)
    # The compose file wants these set, but stopping uses none of them.
    FORGE_VERSION=- PIPELINE_FILE=/dev/null GITHUB_APP_PRIVATE_KEY=- compose --profile ui down --volumes
    exit
    ;;
  --app-image)
    export UI_IMAGE="${2:?--app-image needs an image}"
    profile=(--profile ui)
    ;;
  *)
    echo "Usage: $0 [--app-image <image> | down]" >&2
    exit 1
    ;;
esac

if [ -z "${FORGE_VERSION:-}" ]; then
  # GitHub redirects this to the latest release's page, .../releases/tag/v<version>.
  latest="$(curl -fsSL --retry 3 -o /dev/null -w '%{url_effective}' \
    https://github.com/Grey-Mother/forge/releases/latest)" || {
    echo "Could not look up forge's latest release. Set FORGE_VERSION to pick one." >&2
    exit 1
  }
  FORGE_VERSION="${latest##*/v}"
fi
export FORGE_VERSION
export PIPELINE_FILE="$CACHE_DIR/pipeline-$FORGE_VERSION.yaml"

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

# "${profile[@]+...}": macOS's bash 3.2 calls an empty array unbound.
compose "${profile[@]+"${profile[@]}"}" up -d --wait

echo
echo "forge $FORGE_VERSION  http://localhost:${FORGE_PORT:-4500}"
[ -z "${UI_IMAGE:-}" ] || echo "forge-ui       http://localhost:${UI_PORT:-8090}"
