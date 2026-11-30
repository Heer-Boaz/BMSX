#pragma once

#include <cstring>
#include "machine/memory/memory.h"

namespace bmsx {

// A COP0-selected register window always occupies consecutive RAM words.
class RegisterWords {
public:
	RegisterWords() = default;
	RegisterWords(Memory& ram, u32 offset, size_t size)
		: m_words(ram.ramData() + offset), m_ram(&ram), m_size(size) {}
	static constexpr size_t wordsOffset() { return offsetof(RegisterWords, m_words); }
	size_t size() const { return m_size; }
	bool containsRange(size_t first, size_t count) const { return first + count <= m_size; }
	u32 payload(size_t slot) const { return readLE32(m_words + slot * 4); }
	void writeWord(size_t slot, u32 word) const {
		m_ram->writeRamRecordWord(offset() + static_cast<u32>(slot * 4), word);
	}
	void writeWordPair(size_t slot, u32 first, u32 second) const {
		writeWord(slot, first);
		writeWord(slot + 1, second);
	}
	RegisterWords subspan(size_t first, size_t count) const {
		return RegisterWords(*m_ram, offset() + static_cast<u32>(first * 4), count);
	}
	void clear(size_t first, size_t count) const {
		std::memset(m_words + first * 4, 0, count * 4);
		m_ram->invalidateRamWrite(offset() + first * 4, count * 4);
	}
private:
	u32 offset() const { return static_cast<u32>(m_words - m_ram->ramData()); }
	u8* m_words = nullptr;
	Memory* m_ram = nullptr;
	size_t m_size = 0;
};

} // namespace bmsx
