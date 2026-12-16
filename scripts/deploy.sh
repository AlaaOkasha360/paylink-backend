#!/usr/bin/env bash
# Local deployment of the full PayLink stack (app, PostgreSQL, RabbitMQ, mock billers).
# Run by the CI "deploy" job on the self-hosted runner, or by hand.
#
# 1. Keep the currently running app image as paylink-app:previous.
# 2. Build and start the new stack, waiting until every container is healthy.
# 3. Call GET /health from the host.
# 4. If anything fails: put paylink-app:previous back and exit non-zero.
set -euo pipefail

cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-paylink}"
HEALTH_URL="${HEALTH_URL:-http://localhost:${APP_PORT:-3000}/health}"
VERSION="${GITHUB_SHA:-$(git rev-parse HEAD)}"
VERSION="${VERSION:0:7}"

if [ ! -f .env ]; then
  echo "No .env found: creating it from .env.example (demo credentials)."
  cp .env.example .env
fi

has_previous=false
if docker image inspect paylink-app:latest >/dev/null 2>&1; then
  docker tag paylink-app:latest paylink-app:previous
  has_previous=true
  echo "Saved current app image as paylink-app:previous."
fi

echo "Building images for version ${VERSION}..."
docker compose build

echo "Starting the stack (waiting up to 120 s for healthy containers)..."
if docker compose up -d --remove-orphans --wait --wait-timeout 120 \
  && curl -fsS --retry 10 --retry-delay 3 --retry-all-errors "$HEALTH_URL"; then
  echo
  docker tag paylink-app:latest "paylink-app:${VERSION}"
  echo "Deployed ${VERSION}: health check passed (${HEALTH_URL})."
  exit 0
fi

echo
echo "Health check FAILED for ${VERSION}. Recent app logs:"
docker compose logs --tail 50 app || true

if [ "$has_previous" = true ]; then
  echo "Rolling back the app to paylink-app:previous..."
  docker tag paylink-app:previous paylink-app:latest
  docker compose up -d --no-build --wait --wait-timeout 120 app \
    && echo "Rollback done: previous version is running." \
    || echo "Rollback also failed: see docs/deployment/rollback.md."
else
  echo "No previous image to roll back to (first deployment)."
fi
exit 1
