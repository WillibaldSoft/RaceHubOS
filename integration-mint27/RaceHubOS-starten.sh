#!/bin/bash
set -euo pipefail
BASE="$(cd -- "$(dirname -- "$0")" && pwd)"
OPEN_BROWSER=false
case "${1:-}" in
  '') ;;
  --open-browser) OPEN_BROWSER=true ;;
  *) echo "Aufruf: $0 [--open-browser]" >&2; exit 2 ;;
esac
export PATH="$BASE/installation/mint27-runtime:$BASE/installation/node-v22.23.3-linux-x64/bin:$PATH"
export npm_config_cache="$BASE/installation/npm-cache"
cd "$BASE/RaceHubOS-1.37"
EXPECTED_VERSION="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' package.json)"
URL=http://localhost:3001
health_matches() {
  local health
  health=$(curl -fsS --connect-timeout 1 --max-time 2 "$URL/health" 2>/dev/null) || return 1
  if ! python3 -c 'import json,sys; assert json.load(sys.stdin).get("version")==sys.argv[1]' "$EXPECTED_VERSION" <<< "$health" 2>/dev/null; then
    echo "Port 3001 antwortet mit einer anderen/ungültigen Version. Bitte die laufende Instanz prüfen." >&2
    return 2
  fi
}
focus_existing() {
  command -v wmctrl >/dev/null 2>&1 || return 1
  local window
  window=$(wmctrl -l 2>/dev/null | awk '$0 ~ / RaceHubOS( —| -|$)/ { print $1; exit }') || return 1
  [[ -n "$window" ]] || return 1
  wmctrl -ia "$window" >/dev/null 2>&1
}
open_or_focus() {
  if ! focus_existing; then
    xdg-open "$URL" >/dev/null 2>&1 || echo "Bitte $URL im Browser öffnen." >&2
  fi
}
if health_matches; then
  if "$OPEN_BROWSER"; then
    open_or_focus
  else
    focus_existing || true
    echo "RaceHubOS läuft bereits: $URL (kein zusätzlicher Tab)."
    echo "Browser bei Bedarf öffnen: $0 --open-browser"
  fi
  exit 0
else
  health_status=$?
  [[ $health_status -ne 2 ]] || exit 1
fi
# Only one launcher may rebuild, start the backend and open the browser.
mkdir -p "$BASE/installation/launcher-state"
exec 9>"$BASE/installation/launcher-state/start.lock"
if ! flock -n 9; then
  echo "RaceHubOS wird bereits gestartet. Bitte kurz warten."
  exit 0
fi
# Another launcher may have completed startup since our first health check.
if health_matches; then
  focus_existing || true
  exit 0
else
  health_status=$?
  [[ $health_status -ne 2 ]] || exit 1
fi
# Erst beim Kaltstart prüfen. Ein laufendes Rennen behält seinen Build.
check_update() {
  node "$BASE/addons/carrera-local-1.37/tools/check-update.mjs" "$PWD" "$1"
}
ensure_approved() {
  local result
  if result=$(check_update --verify 2>&1); then
    printf '%s\n' "$result"
    return 0
  fi
  printf '%s\n' "$result" > "$log"
  echo "Die Prüffreigabe fehlt oder ist veraltet. RaceHubOS prüft die Installation automatisch mit Testdaten."
  echo "Das dauert etwa eine bis zwei Minuten. Bitte das Terminal geöffnet lassen."
  echo "Nach erfolgreicher Prüfung öffnet sich die Webseite automatisch."
  { check_update --test && check_update --verify; } 2>&1 | tee -a "$log"
}
log="$BASE/installation/launcher-state/update-check.log"
ensure_approved || {
  status=$?
  echo "RaceHubOS konnte die Prüfung nicht abschließen. Protokoll: $log" >&2
  if [[ -t 0 ]]; then
    read -r -p "Zum Schließen Enter drücken." || true
  fi
  exit "$status"
}
(
  exec 9>&-
  for ((i=0; i<60; i++)); do
    if health_matches; then
      open_or_focus
      exit 0
    else
      health_status=$?
      [[ $health_status -ne 2 ]] || exit 1
    fi
    sleep 1
  done
  echo "RaceHubOS ist noch nicht erreichbar. Bitte die Startmeldungen prüfen ($URL)." >&2
) &
BROWSER_WATCHER=$!
cleanup() {
  kill "$BROWSER_WATCHER" 2>/dev/null || true
  wait "$BROWSER_WATCHER" 2>/dev/null || true
}
trap cleanup EXIT
# Children must not keep the startup lock after this launcher exits.
npm start 9>&-
