#!/usr/bin/env bash
# Runs the NFR-2 load test (test/load/payments.k6.js) with the k6 Docker image
# against a running stack. Results: test/load/results/summary.json
#   BASE_URL=http://localhost:3000 RATE=100 DURATION=60s scripts/load-test.sh
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p test/load/results

docker run --rm --network host \
  --user "$(id -u):$(id -g)" \
  -v "$PWD/test/load:/scripts:ro" \
  -v "$PWD/test/load/results:/results" \
  -e BASE_URL="${BASE_URL:-http://localhost:3000}" \
  -e RATE="${RATE:-100}" \
  -e DURATION="${DURATION:-60s}" \
  -e WALLETS="${WALLETS:-}" \
  -e BILLER_CODE="${BILLER_CODE:-electroco}" \
  -e SERVICE_TYPE="${SERVICE_TYPE:-ELECTRICITY}" \
  -e BILL_IDENTIFIER="${BILL_IDENTIFIER:-123456}" \
  -e BILL_AMOUNT="${BILL_AMOUNT:-350.00}" \
  -e TOP_UP_AMOUNT="${TOP_UP_AMOUNT:-10000.00}" \
  grafana/k6:2.4.0 run /scripts/payments.k6.js
