#!/bin/sh
set -eu
umask 077
mkdir -p "${UPLOADS_PATH:-/data/uploads}"

if [ "${BOOTSTRAP_ADMIN:-0}" = "1" ]; then
  node dist/server/cli/create-admin.js
fi

exec node dist/server/index.js
