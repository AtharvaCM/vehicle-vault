#!/usr/bin/env bash
# Runs the app on an emulator against a throwaway local backend. Local only,
# never CI.
#
#   pnpm --filter @vehicle-vault/mobile maestro             # every flow
#   pnpm --filter @vehicle-vault/mobile maestro sign-in     # one flow
#   pnpm --filter @vehicle-vault/mobile maestro --keep      # no flows: leave it
#                                                             running to use by hand
#
# Starts a Postgres container, applies the migrations, runs the built API and
# Metro, seeds one account with two vehicles, a policy, a reminder and a service,
# and installs the debug build. All of it stops when the script does; the database goes with it.
#
# Needs Docker, adb, maestro, JDK 17 or 21, and a booted emulator with a "Google
# APIs" image. With more than one running, say which: ANDROID_SERIAL=emulator-5580.
set -euo pipefail

cd "$(dirname "$0")/.."
app_dir=$PWD
api_dir=$app_dir/../api
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
export PATH="$ANDROID_HOME/platform-tools:$PATH"

DB_PORT=${VV_DB_PORT:-5597}
API_PORT=${VV_API_PORT:-3597}
METRO_PORT=${VV_METRO_PORT:-8097}
CONTAINER=vv-mobile-local-db
APP_ID=app.vehiclevault.mobile
export SEED_EMAIL=asha@example.test SEED_PASSWORD=local-only-password
work_dir=$(mktemp -d)

for port in "$DB_PORT" "$API_PORT" "$METRO_PORT"; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then
    echo "Port $port is in use. Set VV_DB_PORT, VV_API_PORT or VV_METRO_PORT to a free one." >&2
    exit 1
  fi
done
adb get-state >/dev/null # Fails here, with adb's own message, if there is no one device.

pids=()
cleanup() {
  adb shell cmd connectivity airplane-mode disable >/dev/null 2>&1 || true
  for pid in ${pids[@]+"${pids[@]}"}; do kill "$pid" 2>/dev/null || true; done
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  echo "Logs: $work_dir"
}
trap cleanup EXIT

wait_for() { # url, seconds, log
  for _ in $(seq "$2"); do
    if curl -fsS -o /dev/null "$1" 2>/dev/null; then return; fi
    sleep 1
  done
  echo "$1 did not answer. The end of $3:" >&2
  tail -20 "$3" >&2
  exit 1
}

# --- Backend ------------------------------------------------------------------
# @prisma/client loads apps/api/.env by itself, wherever it is run from, and that
# file may point at hosted services. A variable that is already set wins, so blank
# every name in it, then set the few this needs.
if [[ -f $api_dir/.env ]]; then
  while read -r name; do export "$name="; done \
    < <(sed -nE 's/^(export +)?([A-Za-z_][A-Za-z0-9_]*)=.*/\2/p' "$api_dir/.env")
fi
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:$DB_PORT/vehicle_vault?schema=public"
export DIRECT_URL=$DATABASE_URL NODE_ENV=test PORT=$API_PORT JWT_EXPIRES_IN=15m
export FRONTEND_ORIGIN=http://localhost:5173 JWT_SECRET=local-only-secret-local-only-secret
export ATTACHMENT_STORAGE_BACKEND=local ATTACHMENT_LOCAL_STORAGE_PATH=$work_dir/uploads
export GEMINI_API_KEY=local-fake # Its answers come from fake-gemini.mjs.

docker run -d --name "$CONTAINER" -p "127.0.0.1:$DB_PORT:5432" \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=vehicle_vault postgres:16-alpine >/dev/null
# Over TCP: while it sets itself up, Postgres answers only on its socket.
until docker exec "$CONTAINER" pg_isready -q -h 127.0.0.1 -U postgres; do sleep 1; done

(cd "$api_dir" && pnpm build && pnpm exec prisma migrate deploy --schema prisma/schema.prisma) \
  >"$work_dir/build.log" 2>&1 || { tail -30 "$work_dir/build.log" >&2; exit 1; }
(cd "$work_dir" && exec node --import "$app_dir/maestro/fake-gemini.mjs" "$api_dir/dist/src/main.js") >"$work_dir/api.log" 2>&1 &
pids+=($!)
wait_for "http://127.0.0.1:$API_PORT/api/health" 60 "$work_dir/api.log"
API_URL=http://127.0.0.1:$API_PORT/api node maestro/seed.mjs

# --- App ----------------------------------------------------------------------
apk=android/app/build/outputs/apk/debug/app-debug.apk
if [[ ! -f $apk ]]; then
  [[ -d android ]] || pnpm exec expo prebuild --platform android --no-install
  (cd android && ./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a)
fi
adb uninstall "$APP_ID" >/dev/null 2>&1 || true
adb install -r "$apk" >/dev/null
# A picture for the gallery. Maestro's own addMedia takes none from outside its folder.
adb push assets/icon.png /sdcard/Pictures/vv-flow.png >/dev/null
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE \
  -d file:///sdcard/Pictures/vv-flow.png >/dev/null

# CI mode turns off reloading on edits, which --keep is there for.
[[ ${1:-} == --keep ]] || export CI=1
EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:$API_PORT/api \
  node node_modules/expo/bin/cli start --port "$METRO_PORT" >"$work_dir/metro.log" 2>&1 &
pids+=($!)
wait_for "http://127.0.0.1:$METRO_PORT/status" 60 "$work_dir/metro.log"
# Metro is reached through adb rather than the emulator's network, so that the
# app can still load in airplane mode, where the API really is out of reach. The
# property needs root, which a "Google APIs" image gives and a "Google Play" one
# does not.
adb root >/dev/null
adb wait-for-device
adb shell setprop metro.host localhost
adb reverse tcp:8081 "tcp:$METRO_PORT" >/dev/null
# The first bundle takes longer than a flow is willing to wait.
curl -fsS -o /dev/null "http://127.0.0.1:$METRO_PORT/.expo/.virtual-metro-entry.bundle?platform=android&dev=true"

if [[ ${1:-} == --keep ]]; then
  adb shell am start -n "$APP_ID/.MainActivity" >/dev/null
  echo "Running. Sign in as $SEED_EMAIL with $SEED_PASSWORD. Ctrl-C stops everything."
  wait
fi

flows=()
for flow in "$@"; do flows+=("maestro/flows/$flow.yaml"); done
maestro ${ANDROID_SERIAL:+--device "$ANDROID_SERIAL"} test \
  -e EMAIL="$SEED_EMAIL" -e PASSWORD="$SEED_PASSWORD" "${flows[@]:-maestro/flows}"
