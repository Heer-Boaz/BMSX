#pragma once

#include <cstring>

#include "machine/cpu/cpu.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx::test {

inline bool sameLanguageRam(CPU& left, CPU& right) {
	const u32 floor = left.memory().ramBusEnd();
	if (floor != right.memory().ramBusEnd()) return false;
	const size_t offset = floor - RAM_BASE;
	return std::memcmp(left.memory().ramData() + offset, right.memory().ramData() + offset,
		left.memory().ramByteCount() - offset) == 0;
}

} // namespace bmsx::test
