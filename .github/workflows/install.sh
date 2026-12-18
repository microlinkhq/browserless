#!/usr/bin/env sh
set -eu

CANVAS_BUILD_DEPS="build-essential pkg-config libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev libpixman-1-dev"

if ! pnpm install; then
  echo "::warning::pnpm install failed; installing the canvas build dependencies and retrying"
  sudo apt-get update
  sudo apt-get install -y --no-install-recommends $CANVAS_BUILD_DEPS
  pnpm install
fi
