#!/usr/bin/env bash
# Deploy dua app terpisah ke Fly.io: portal warga (Singapura) dan portal
# petugas (Sydney). Tiap app punya volume + database SQLite sendiri dan
# tersinkron lewat /internal/sync.
#
# Pakai:
#   export FLY_API_TOKEN="..."      # dari https://fly.io/user/personal_access_tokens
#   bash deploy/fly.sh
#
# Nama app bisa diganti:
#   WARGA_APP=... PETUGAS_APP=... bash deploy/fly.sh
set -euo pipefail

: "${FLY_API_TOKEN:?Set FLY_API_TOKEN dulu. Buat di https://fly.io/user/personal_access_tokens}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

WARGA_APP="${WARGA_APP:-laporlingkungan-warga}"
PETUGAS_APP="${PETUGAS_APP:-laporlingkungan-petugas}"
WARGA_REGION="${WARGA_REGION:-sin}"
PETUGAS_REGION="${PETUGAS_REGION:-syd}"
SYNC_TOKEN="${SYNC_TOKEN:-$(openssl rand -hex 24)}"

FLY="${FLYCTL:-$HOME/.fly/bin/flyctl}"
export FLY_API_TOKEN

warga_url="https://${WARGA_APP}.fly.dev"
petugas_url="https://${PETUGAS_APP}.fly.dev"

ensure_app() {
  local app="$1"
  if ! "$FLY" apps list | awk '{print $1}' | grep -qx "$app"; then
    "$FLY" apps create "$app"
  fi
}

ensure_volume() {
  local app="$1" name="$2" region="$3"
  if ! "$FLY" volumes list -a "$app" | grep -q "$name"; then
    "$FLY" volumes create "$name" --region "$region" --size 1 -a "$app" --yes
  fi
}

echo "== App warga ($WARGA_APP, $WARGA_REGION) =="
ensure_app "$WARGA_APP"
ensure_volume "$WARGA_APP" warga_data "$WARGA_REGION"
"$FLY" secrets set -a "$WARGA_APP" --stage \
  SYNC_TOKEN="$SYNC_TOKEN" \
  PEER_API_URL="$petugas_url"
"$FLY" deploy --config fly.warga.toml --remote-only -a "$WARGA_APP"

echo "== App petugas ($PETUGAS_APP, $PETUGAS_REGION) =="
ensure_app "$PETUGAS_APP"
ensure_volume "$PETUGAS_APP" petugas_data "$PETUGAS_REGION"
"$FLY" secrets set -a "$PETUGAS_APP" --stage \
  SYNC_TOKEN="$SYNC_TOKEN" \
  PEER_API_URL="$warga_url"
"$FLY" deploy --config fly.petugas.toml --remote-only -a "$PETUGAS_APP"

echo
echo "Selesai:"
echo "  Warga   : $warga_url"
echo "  Petugas : $petugas_url"
echo
echo "Cek kesehatan:"
echo "  curl $warga_url/api/health"
echo "  curl $petugas_url/api/health"
