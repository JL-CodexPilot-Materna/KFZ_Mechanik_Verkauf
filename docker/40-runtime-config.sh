#!/bin/sh
set -eu

case "${SUPABASE_ANON_KEY:-}" in
  ''|*[!A-Za-z0-9_.-]*) echo 'Ungültiger öffentlicher Schlüssel für die lokale Anwendung.' >&2; exit 1 ;;
esac
printf 'window.kfzRuntime = { supabaseAnonKey: "%s" };\n' "$SUPABASE_ANON_KEY" \
  > /usr/share/nginx/html/runtime-config.js
