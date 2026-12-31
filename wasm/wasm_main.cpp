// Browser entry point: replaces crosspoint-simulator's simulator_main.cpp.
//
// The firmware's setup() runs once, then each animation frame runs one
// loop() pass and presents whatever the synchronous renderer painted.
// Input edges are cleared once per frame, mirroring simulator_main.cpp.
#include <emscripten/emscripten.h>

#include "HalDisplay.h"
#include "HalGPIO.h"

extern void setup();
extern void loop();

namespace {
void frame() {
  gpio.beginFrame();
  loop();
  display.presentIfNeeded();
}
}  // namespace

int main() {
  setup();
  emscripten_set_main_loop(frame, 0, 1);
  return 0;  // EXIT_RUNTIME defaults to 0: the frame callback stays alive.
}
