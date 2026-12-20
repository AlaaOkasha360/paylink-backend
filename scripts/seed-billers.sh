#!/usr/bin/env bash
# Idempotently seeds the three default PayLink billers (ElectroCo, AquaCo, TopUpNet)
# and their services via POST /admin/billers.
#   BASE_URL=http://localhost:3000 ./scripts/seed-billers.sh
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"

seed_biller() {
  local name="$1"
  local payload="$2"
  local status
  status="$(curl -sS -o /tmp/paylink-seed-resp.json -w '%{http_code}' \
    -X POST "${BASE_URL}/admin/billers" \
    -H 'Content-Type: application/json' \
    -d "${payload}")"
  if [[ "${status}" == "201" ]]; then
    echo "[created] ${name}"
  elif [[ "${status}" == "409" ]]; then
    echo "[exists]  ${name}"
  else
    echo "[error]   ${name} -> HTTP ${status}"
    cat /tmp/paylink-seed-resp.json
    echo
    exit 1
  fi
}

seed_biller "ElectroCo (electroco)" '{
  "name": "ElectroCo",
  "code": "electroco",
  "protocol": "REST_JSON",
  "timeoutSeconds": 10,
  "services": [
    {
      "serviceName": "Residential Electricity Bill",
      "serviceType": "ELECTRICITY",
      "minAmount": "5.00",
      "maxAmount": "10000.00",
      "requiredFields": ["meterNumber"]
    }
  ],
  "actorId": "admin-seed",
  "reason": "Seed default ElectroCo electricity biller"
}'

seed_biller "AquaCo (aquaco)" '{
  "name": "AquaCo",
  "code": "aquaco",
  "protocol": "SOAP_XML",
  "timeoutSeconds": 10,
  "services": [
    {
      "serviceName": "Water Utility Bill",
      "serviceType": "WATER",
      "minAmount": "5.00",
      "maxAmount": "10000.00",
      "requiredFields": ["subscriberNumber"]
    }
  ],
  "actorId": "admin-seed",
  "reason": "Seed default AquaCo water biller"
}'

seed_biller "TopUpNet (topupnet)" '{
  "name": "TopUpNet",
  "code": "topupnet",
  "protocol": "ASYNC_REST",
  "timeoutSeconds": 10,
  "services": [
    {
      "serviceName": "Mobile Prepaid Top-Up",
      "serviceType": "MOBILE",
      "minAmount": "5.00",
      "maxAmount": "10000.00",
      "requiredFields": ["phoneNumber"]
    }
  ],
  "actorId": "admin-seed",
  "reason": "Seed default TopUpNet mobile top-up biller"
}'

seed_biller "NetCo (netco)" '{
  "name": "NetCo",
  "code": "netco",
  "protocol": "BATCH_CSV",
  "timeoutSeconds": 10,
  "services": [
    {
      "serviceName": "Home Internet Subscription",
      "serviceType": "INTERNET",
      "minAmount": "5.00",
      "maxAmount": "10000.00",
      "requiredFields": ["subscriberId"]
    }
  ],
  "actorId": "admin-seed",
  "reason": "Seed default NetCo internet batch biller"
}'

rm -f /tmp/paylink-seed-resp.json
echo "Done. Active billers: ${BASE_URL}/billers"
