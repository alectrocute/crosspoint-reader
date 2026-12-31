#pragma once
// Minimal stand-in for <openssl/md5.h> (see ../sha.h): the simulator's
// MD5Builder.h MD5_* calls. Implemented in ../wasm_md5.cpp.
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif
typedef struct {
  uint32_t h[4];
  uint64_t totalLen;
  uint8_t block[64];
  size_t blockLen;
} MD5_CTX;
int MD5_Init(MD5_CTX* ctx);
int MD5_Update(MD5_CTX* ctx, const void* data, size_t len);
int MD5_Final(unsigned char* out, MD5_CTX* ctx);
#ifdef __cplusplus
}
#endif
