#!/bin/sh
# Build the WASM demo and serve it locally.
#   ./wasm/build.sh [/path/to/book.epub]
# Needs: Emscripten on PATH (or $EMSDK set) and the simulator checkout next
# to this repo (override with $CROSSPOINT_SIMULATOR_DIR).
set -eu
cd "$(dirname "$0")/.."

if [ "${1-}" != "" ]; then
  EPUB="$1"
elif [ -f wasm/book.epub ]; then
  EPUB="$PWD/wasm/book.epub"
else
  EPUB="$(ls fs_/books/*.epub 2>/dev/null | head -n 1 || true)"
  [ -n "$EPUB" ] && EPUB="$PWD/$EPUB"
fi
if [ -z "${EPUB-}" ] || [ ! -f "$EPUB" ]; then
  echo "error: no EPUB found; pass a path or put one at wasm/book.epub" >&2
  exit 1
fi

if [ -n "${EMSDK-}" ] && [ -f "$EMSDK/emsdk_env.sh" ]; then
  . "$EMSDK/emsdk_env.sh" >/dev/null 2>&1 || true
fi

CMAKE=cmake
if command -v emcmake >/dev/null 2>&1; then
  CMAKE="emcmake cmake"
fi

# shellcheck disable=SC2086
$CMAKE -S wasm -B wasm/build -DCMAKE_BUILD_TYPE=Release \
  -DCROSSPOINT_WASM_EPUB="$EPUB" \
  ${CROSSPOINT_SIMULATOR_DIR:+-DCROSSPOINT_SIMULATOR_DIR=$CROSSPOINT_SIMULATOR_DIR}
cmake --build wasm/build -j"$(sysctl -n hw.ncpu 2>/dev/null || echo 4)"

echo
echo "Built: wasm/build/site (index.html, cp-interface.js, crosspoint.{js,wasm,data})"
echo "Serving http://localhost:8931/ — Ctrl-C to stop."
exec python3 -m http.server 8931 --directory wasm/build/site
