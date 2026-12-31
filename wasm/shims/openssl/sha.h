#pragma once
// Minimal stand-in for <openssl/sha.h>: the simulator's WolfsslCrypto.h
// calls the one-shot SHA1()/SHA256() on non-Apple hosts, which Emscripten
// has no port for. Implemented in ../wasm_sha.cpp.
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif
unsigned char* SHA1(const unsigned char* data, size_t len, unsigned char* out);
unsigned char* SHA256(const unsigned char* data, size_t len, unsigned char* out);
#ifdef __cplusplus
}
#endif
