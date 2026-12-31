// Stubs for host APIs the simulator gets from the OS but Emscripten lacks.
#include <sys/time.h>

#include <cerrno>

// TrustedTime calls this to set the clock from NTP; a browser tab cannot
// (and must not) reset the system clock. Same failure the simulator shim
// returns on Windows.
extern "C" int settimeofday(const timeval*, const struct timezone*) {
  errno = EPERM;
  return -1;
}
