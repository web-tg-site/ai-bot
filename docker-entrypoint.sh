#!/bin/sh
set -e

mkdir -p /app/storage/voice-previews
chown -R node:node /app/storage

generation_results_dir="${GENERATION_RESULTS_DIR:-}"
if [ -z "$generation_results_dir" ] && [ -n "${RAILWAY_VOLUME_MOUNT_PATH:-}" ]; then
    generation_results_dir="$RAILWAY_VOLUME_MOUNT_PATH/generation-results"
fi
if [ -n "$generation_results_dir" ]; then
    mkdir -p -m 700 -- "$generation_results_dir"
    chown node:node -- "$generation_results_dir"
fi

exec su node -s /bin/sh -c "cd /app && npx prisma migrate deploy && node dist/src/main.js"
