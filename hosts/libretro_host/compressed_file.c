#include "compressed_file.h"

#include <limits.h>
#include <stdio.h>
#include <zlib.h>

int read_compressed(const char* path, void* data, size_t size) {
	gzFile file = gzopen(path, "rb");
	if (!file) return -1;
	const int read_bytes = gzread(file, data, (unsigned)size);
	return gzclose(file) == Z_OK ? read_bytes : -1;
}

bool write_compressed(const char* path, const void* data, size_t size) {
	char temporary[PATH_MAX];
	if (snprintf(temporary, sizeof(temporary), "%s.tmp", path) >= (int)sizeof(temporary)) return false;
	gzFile file = gzopen(temporary, "wb1");
	if (!file) return false;
	const int written = gzwrite(file, data, (unsigned)size);
	const int close_result = gzclose(file);
	if (written == (int)size && close_result == Z_OK && rename(temporary, path) == 0) return true;
	remove(temporary);
	return false;
}
