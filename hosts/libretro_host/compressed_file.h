#pragma once

#include <stdbool.h>
#include <stddef.h>

// Reads at most size bytes from the start of a compressed file, and returns how many, or -1.
int read_compressed(const char* path, void* data, size_t size);
// The file is there whole or not at all.
bool write_compressed(const char* path, const void* data, size_t size);
