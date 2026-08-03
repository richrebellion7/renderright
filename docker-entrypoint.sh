#!/bin/sh
# Starts the Playground demo app (the thing RenderRight analyzes in Local Development
# mode against this container's own bundled copy) in the background, then runs the web
# app in the foreground as PID 1 so the container's lifecycle follows it correctly.
set -e

npm run dev --workspace=playground -- --host 0.0.0.0 --port 5173 &
PLAYGROUND_PID=$!

cleanup() {
  kill "$PLAYGROUND_PID" 2>/dev/null || true
}
trap cleanup TERM INT

npm run start --workspace=web &
WEB_PID=$!

wait "$WEB_PID"
