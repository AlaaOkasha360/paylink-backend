#!/usr/bin/env bash
# Manual rollback of the app container.
#   scripts/rollback.sh            -> back to paylink-app:previous
#   scripts/rollback.sh 1a2b3c4    -> back to the image of an earlier deployed commit
set -euo pipefail

cd "$(dirname "$0")/.."
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-paylink}"
TARGET="paylink-app:${1:-previous}"

if ! docker image inspect "$TARGET" >/dev/null 2>&1; then
  echo "Image $TARGET not found. Deployed versions:"
  docker images paylink-app --format '  {{.Tag}}  ({{.CreatedSince}})'
  exit 1
fi

docker tag "$TARGET" paylink-app:latest
docker compose up -d --no-build --wait --wait-timeout 120 app
curl -fsS "http://localhost:${APP_PORT:-3000}/health" && echo
echo "Rolled back the app to $TARGET."
