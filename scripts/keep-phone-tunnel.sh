#!/bin/bash
# Keeps `adb reverse tcp:4000 tcp:4000` on every connected phone and emulator, so the test apps
# (built with EXPO_PUBLIC_API_URL=http://localhost:4000/v1) always reach the API on this laptop.
# The tunnel is lost whenever the cable is replugged, the phone reboots or adb restarts; this puts it back.
#
#   scripts/keep-phone-tunnel.sh            # check every 3 s until stopped
#   scripts/keep-phone-tunnel.sh --detach   # same, in the background (one copy at a time)
set -u
ADB="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb"
PORT=4000
PIDFILE="${TMPDIR:-/tmp}/mealmate-phone-tunnel.pid"
LOG="$HOME/Library/Logs/mealmate-phone-tunnel.log"

if [ "${1:-}" = "--detach" ]; then
  if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    echo "Phone tunnel already running (pid $(cat "$PIDFILE"))."
    exit 0
  fi
  nohup "$0" >>"$LOG" 2>&1 &
  echo $! >"$PIDFILE"
  echo "Phone tunnel running in the background (pid $!). Log: $LOG"
  exit 0
fi

while true; do
  for device in $("$ADB" devices 2>/dev/null | awk 'NR>1 && $2=="device" {print $1}'); do
    if ! "$ADB" -s "$device" reverse --list 2>/dev/null | grep -q "tcp:$PORT tcp:$PORT"; then
      "$ADB" -s "$device" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null 2>&1 &&
        echo "$(date '+%F %T') tunnel on $device"
    fi
  done
  sleep 3
done
