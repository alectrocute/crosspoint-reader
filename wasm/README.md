# CrossPoint in the browser (WASM demo)

A single EPUB, baked into the build, booting straight into the reader in a
normal browser tab. No server-side anything: `index.html` + `cp-interface.js` +
`crosspoint.js` + `crosspoint.wasm` + `crosspoint.data` (the book) on any
static host.

## Build and run

Needs Emscripten (`brew install emscripten`, or [emsdk](https://emscripten.org/docs/getting_started/downloads.html))
and a `crosspoint-simulator` checkout next to this repo — the build reuses
its HAL/display/input/storage shims exactly like `env:simulator` does:

```sh
git clone https://github.com/crosspoint-reader/crosspoint-simulator ../crosspoint-simulator
./wasm/build.sh                                # uses wasm/book.epub or fs_/books/*.epub
./wasm/build.sh /path/to/book.epub             # or pass the book explicitly
```

Then open <http://localhost:8931/>. Manual equivalent:

```sh
emcmake cmake -S wasm -B wasm/build -DCMAKE_BUILD_TYPE=Release \
    -DCROSSPOINT_WASM_EPUB=/path/to/book.epub
cmake --build wasm/build -j"$(sysctl -n hw.ncpu 2>/dev/null || nproc 2>/dev/null || echo 4)"
python3 -m http.server 8931 --directory wasm/build/site
```

Controls: `→`/`↓`/`Space` or right third of the screen = next page;
`←`/`↑` or left third = previous; `Enter` or middle = confirm/menu;
`Esc` = back; `P` = power/sleep. The buttons under the screen do the same.

## Deploy

The build emits the deployable site as `wasm/build/site`: `index.html`,
`cp-interface.js`, `crosspoint.js`, `crosspoint.wasm` and `crosspoint.data`,
and nothing else. Keep all five in one directory: Emscripten resolves
`crosspoint.data` against the page URL and `crosspoint.wasm` against the
script, so moving `index.html` elsewhere breaks loading. Any static host
works — upload the contents of `wasm/build/site` as the site folder; no
special headers are needed because the build is single-threaded.

Cloudflare uses the `wrangler.toml` in this directory (a Workers static-assets
deploy of `wasm/build/site`; the first deploy creates the Worker, served at
`https://crosspoint-wasm-demo.<account-subdomain>.workers.dev`):

```sh
cd wasm && npx wrangler deploy   # after building
```

## How it works

- `CMakeLists.txt` mirrors `env:simulator` in `platformio.local.ini`: same
  firmware sources (minus OTA/flasher and S31 files), same defines, same
  codegen scripts (`gen_i18n.py` restricted to English, `build_html.py`,
  `share_builtin_tables.py`). No PlatformIO/WebAssembly platform exists, so
  this is a plain CMake+Emscripten build.
- `wasm_main.cpp` replaces the simulator's blocking `main()` loop with
  `emscripten_set_main_loop`: each frame clears input edges once, runs one
  firmware `loop()`, then presents. For input, `demo.html` captures DOM
  keyboard/pointer events (stopping propagation for mapped keys so SDL does
  not double-deliver them) and forwards them through `cp-interface.js` (the
  `CP` wrapper, see `CP_INTERFACE.md`) to the JS bridge below; unmapped keys
  still reach SDL on the canvas. Power correctly wakes: the
  vendored `startDeepSleep()` parks until any button press, then
  `enterDeepSleep()` restores the pre-sleep screen in-process.
- Rendering is synchronous: `CROSSPOINT_WASM` builds skip the render task
  (`src/activities/ActivityManager.cpp` — `renderOnce()` runs on the main
  loop). A browser main thread cannot block on task notifications, and this
  keeps the build single-threaded — no Web Workers, no COOP/COEP headers
  needed. The simulator's `delay()`/`sleep_for()` still works because the
  build uses `-sASYNCIFY=1`: sleeps unwind the wasm stack and yield to the
  JS event loop, so SDL keyboard state stays current while waiting.
- `wasm/shims/` holds a vendored copy of the simulator's `HalGPIO.cpp`
  (its header is used as-is; the copy is byte-identical to upstream apart
  from the marked WASM additions, so re-syncing is a three-way merge).
  The additions are a JS bridge (`cp_wasm_button` / `cp_wasm_tap` events,
  drained in `HalGPIO::update()`) that `demo.html` uses for its
  keyboard/mouse/button handlers, plus the wake-in-place `startDeepSleep()`.
  The same directory carries small SHA-1/SHA-256/MD5 implementations behind
  `openssl/*.h` stand-ins: Emscripten has no OpenSSL port, and the
  simulator's crypto shims need those entry points (they are verified
  against hashlib test vectors in development, incl. boundary lengths).
- The simulator checkout is a moving dependency: the build logs its short
  revision, and if its `HalDisplay.h` lacks the firmware's `UI_SCALE` macros
  (true of a pristine clone today), CMake applies
  `wasm/patches/simulator-haldisplay.patch` to that checkout. Delete that
  step once the patch lands upstream in crosspoint-simulator. The build
  definition itself mirrors the simulator's sample `platformio.local.ini`
  by hand — if that sample changes, update `wasm/CMakeLists.txt` to match.
- The book is preloaded to `/fs_/books/book.epub`, and a seeded
  `/fs_/.crosspoint/state.json` (`openEpubPath` + `lastSleepFromReader`)
  makes `setup()` route boot straight into the reader. Cache, progress and
  settings are written to the in-memory filesystem and reset on reload;
  persisting them (IDBFS) is future work. The network screens are compiled
  in, but their web-server backend cannot bind a listening socket in a
  browser (`CROSSPOINT_SIMULATOR_PROJECT_WEBSERVER` only disables the
  simulator's legacy substitute server), so those screens are untested
  here — future work.

## Known limits

- Cold-opening a chapter parses and lays it out synchronously; the tab
  freezes for that long (cached pages after the first open are fast).
- Emulated heap still reports the simulator's fake 1 MB, so the firmware
  takes its low-memory paths. Harmless here, just not tuned for it.
- Progress does not survive a reload (see above).
- Sleep is emulated in-tab: the sleep screen parks the loop until any key,
  click or button press wakes back into the pre-sleep screen.
