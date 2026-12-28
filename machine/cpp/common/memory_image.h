#pragma once

#include "common/memory_bytes.h"
#include <cstddef>
#include <cstdint>
#include <vector>

namespace bmsx {

// CPU renderers share the history bank; GPU renderers index their own
// resident images by slot and leave the byte span empty.
struct VideoMemoryImage {
	std::size_t slot;
	std::vector<std::uint8_t> bytes;
};

template<class T>
void captureMemoryImage(std::vector<T>& image, const T* source, std::size_t count) {
	if (image.empty()) image.assign(source, source + count);
	else copyMemoryImage(image.data(), source, count * sizeof(T));
}

} // namespace bmsx
