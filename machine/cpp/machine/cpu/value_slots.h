#pragma once

#include <type_traits>
#include <string_view>
#include <bit>
#include <cstring>
#include "machine/memory/memory.h"
#include "machine/cpu/value.h"
#include "machine/cpu/value_storage.h"

namespace bmsx {
// Admitted stores go through these one-member types. Do not "simplify" them
// into writeLE32/memcpy or a plain u8 store.
//
// Why: memcpy and u8 stores are character-typed accesses, which C++ allows to
// alias ANY object. After such a store GCC must assume that every other
// object may have changed, so the interpreter reloaded its grant
// (CPU::instructionBudgetRemaining) and this span's m_words/m_tags pointers
// after every register write (measured on the Cortex-A7: two extra loads per
// MOV, plus lost register allocation). An access whose base type is
// AdmittedWord/AdmittedTag can only alias objects of those types or of their
// member types (type-based alias analysis on the base type). A CPU or
// CallFrame field is neither, so GCC keeps those values in registers across
// the store, while ordinary u32/u8 reads of the same slot still observe it,
// because the wrapper contains exactly that member type.
//
// The planes are guest RAM laid out little-endian; on a big-endian host the
// payload store falls back to writeLE32 (see setAdmitted).
struct AdmittedWord { u32 value; };
struct AdmittedTag { u8 value; };

// A borrowed logical register window. It is not a contiguous Value* and never
// creates proxy references; reads/writes explicitly transport the two planes.
template<bool Constant> class BasicValueSpan {
	using Word = std::conditional_t<Constant, const uint32_t, uint32_t>;
	using Tag = std::conditional_t<Constant, const uint8_t, uint8_t>;
public:
	BasicValueSpan() = default;
	BasicValueSpan(Word* words, Tag* tags, size_t size) : m_words(words), m_tags(tags), m_size(size) {}
	// The allocator owns both complete planes. Only their base addresses
	// are translated from RAM addresses to offsets.
	BasicValueSpan(Memory& ram, u32 wordStart, u32 tagStart, size_t size)
		: m_words(reinterpret_cast<Word*>(ram.ramData() + (wordStart & RAM_RECORD_WORD_MASK))),
		  m_tags(ram.ramData() + (tagStart & (MAIN_RAM_SIZE - 1u))), m_size(size), m_ram(&ram) {}
	static constexpr size_t wordsOffset() { return offsetof(BasicValueSpan, m_words); }
	static constexpr size_t tagsOffset() { return offsetof(BasicValueSpan, m_tags); }
	static constexpr size_t sizeOffset() { return offsetof(BasicValueSpan, m_size); }
	static constexpr size_t ramOffset() { return offsetof(BasicValueSpan, m_ram); }
	template<bool Other> BasicValueSpan(const BasicValueSpan<Other>& other) requires (Constant && !Other) : m_words(other.words()), m_tags(other.tags()), m_size(other.size()), m_ram(other.ram()) {}
	Memory* ram() const { return m_ram; }
	u32 wordAddress() const { return static_cast<u32>(reinterpret_cast<const u8*>(m_words) - m_ram->ramData()); }
	u32 tagAddress() const { return static_cast<u32>(m_tags - m_ram->ramData()); }
	size_t size() const { return m_size; }
	bool containsRange(size_t first, size_t count) const { return count == 0 || first + count <= m_size; }
	Word* words() const { return m_words; }
	Tag* tags() const { return m_tags; }
	Value get(size_t index) const {
		return valueFromTag(static_cast<ValueTag>(m_tags[index]), linearPayload(index));
	}
	void set(size_t index, Value value) requires (!Constant) {
		setEncoded(index, valueTag(value), valuePayload(value));
	}
	void setEncoded(size_t index, ValueTag tag, u32 payload) requires (!Constant) {
		auto* const word = m_words + index;
		auto* const byte = m_tags + index;
		if constexpr (std::endian::native == std::endian::big) {
			if (m_ram) writeLE32(reinterpret_cast<u8*>(word), payload);
			else *word = payload;
		} else *word = payload;
		*byte = static_cast<u8>(tag);
		if (m_ram) m_ram->recordPrivateValueWrite(word, byte);
	}
	ValueTag tag(size_t index) const {
		return static_cast<ValueTag>(m_tags[index]);
	}
	void setPrimitive(size_t index, ValueTag tag) requires (!Constant) {
		m_tags[index] = static_cast<u8>(tag);
		if (m_ram && m_ram->ramWriteWatches().historyWritesArmed())
			m_ram->ramWriteWatches().consumeHistoryWrites(tagAddress() + index, 1);
	}
	uint32_t payload(size_t index) const {
		return linearPayload(index);
	}
	void clear(size_t first, size_t count) requires (!Constant) {
		if (count == 0) return;
		clearLinear(first, count);
		if (m_ram && m_ram->ramWriteWatches().historyWritesArmed())
			m_ram->ramWriteWatches().consumeHistoryWrites(tagAddress() + first, count);
	}
	void copyFrom(BasicValueSpan<true> source, size_t destination, size_t first, size_t count, size_t padded = 0) requires (!Constant) {
		const size_t extent = count + padded;
		if (count == 0) {
			clear(destination, padded);
			return;
		}
		if constexpr (std::endian::native == std::endian::big) {
			if ((m_ram == nullptr) != (source.ram() == nullptr)) {
				for (size_t i = 0; i < count; ++i) set(destination + i, source.get(first + i));
				clear(destination + count, padded);
				return;
			}
		}
		copyLinearFrom(destination, source, first, count);
		if (padded) clearLinear(destination + count, padded);
		if (extent == 1) {
			if (m_ram) m_ram->recordPrivateValueWrite(m_words + destination, m_tags + destination);
			return;
		}
		reportWrite(destination, count, extent);
	}
	void placeByteIntegers(size_t destination, std::string_view bytes, size_t padded) requires (!Constant) {
		const size_t copied = bytes.size();
		for (size_t i = 0; i < copied; ++i) {
			const u32 byte = static_cast<u8>(bytes[i]);
			if constexpr (std::endian::native == std::endian::big) {
				if (m_ram) { writeLE32(reinterpret_cast<u8*>(m_words + destination + i), byte); continue; }
			}
			m_words[destination + i] = byte;
		}
		std::fill_n(m_tags + destination, copied, static_cast<u8>(ValueTag::Integer));
		if (padded) clearLinear(destination + copied, padded);
		reportWrite(destination, copied, copied + padded);
	}
	BasicValueSpan subspan(size_t first, size_t count) const {
		BasicValueSpan result(first ? m_words + first : m_words, first ? m_tags + first : m_tags, count);
		result.m_ram = m_ram;
		return result;
	}
	// Writes inside the executing thread's register window: the "admitted"
	// stores of the scalar interpreter and the native tier.
	// Precondition: the owning thread recorded its window for the current
	// rewind-history epoch (Thread::recordWindowWrites) and has not moved its
	// stack since. Then these stores need neither the per-store
	// historyWritesArmed() test of set()/setPrimitive() nor any bus call.
	// Violating the precondition loses rewind history for the written page;
	// it does not affect execution. Use set() everywhere else.
	u32 admittedPayload(size_t index) const {
		return readLE32(reinterpret_cast<const u8*>(m_words + index));
	}
	void setAdmitted(size_t index, Value value) requires (!Constant) {
		if constexpr (std::endian::native == std::endian::little)
			reinterpret_cast<AdmittedWord*>(m_words)[index].value = valuePayload(value);
		else writeLE32(reinterpret_cast<u8*>(m_words + index), valuePayload(value));
		setPrimitiveAdmitted(index, valueTag(value));
	}
	void setPrimitiveAdmitted(size_t index, ValueTag tag) requires (!Constant) {
		reinterpret_cast<AdmittedTag*>(m_tags)[index].value = static_cast<u8>(tag);
	}
	void clearAdmitted(size_t first, size_t count) requires (!Constant) {
		if (count != 0) clearLinear(first, count);
	}
	void placeAdmitted(size_t destination, BasicValueSpan<true> source, size_t first, size_t copied,
		size_t padded) requires (!Constant) {
		if (copied != 0) copyLinearFrom(destination, source, first, copied);
		if (padded != 0) clearLinear(destination + copied, padded);
	}

private:
	void copyLinearFrom(size_t destination, BasicValueSpan<true> source, size_t first, size_t count) requires (!Constant) {
		if (count == 1) {
			m_words[destination] = source.words()[first];
			m_tags[destination] = source.tags()[first];
		} else {
			std::memmove(m_words + destination, source.words() + first, count * sizeof(uint32_t));
			std::memmove(m_tags + destination, source.tags() + first, count);
		}
	}
	void clearLinear(size_t first, size_t count) requires (!Constant) {
		std::fill_n(m_tags + first, count, static_cast<u8>(ValueTag::Nil));
	}

	u32 linearPayload(size_t index) const {
		if constexpr (std::endian::native == std::endian::big)
			if (m_ram) return readLE32(reinterpret_cast<const u8*>(m_words + index));
		return m_words[index];
	}
	void reportWrite(size_t first, size_t copied, size_t extent) {
		if (!m_ram || !m_ram->ramWriteWatches().historyWritesArmed()) return;
		const auto word = wordAddress() + first * sizeof(u32), byte = tagAddress() + first;
		m_ram->ramWriteWatches().consumeHistoryWrites(word, copied * sizeof(u32));
		m_ram->ramWriteWatches().consumeHistoryWrites(byte, extent);
	}
	Word* m_words = nullptr;
	Tag* m_tags = nullptr;
	size_t m_size = 0;
	Memory* m_ram = nullptr;
};
using ValueSpan = BasicValueSpan<false>;
using ConstValueSpan = BasicValueSpan<true>;
class ValueSlots {
public:
	explicit ValueSlots(size_t capacity = 0) : m_storage(capacity) {}
	size_t capacity() const { return m_storage.capacity(); }
	size_t byteLength() const { return m_storage.byteLength(); }
	uint32_t* words() { return m_storage.words(); }
	uint8_t* tags() { return m_storage.tags(); }
	const uint32_t* words() const { return m_storage.words(); }
	const uint8_t* tags() const { return m_storage.tags(); }
	void reserveCapacity(size_t capacity) { if (capacity > m_storage.capacity()) m_storage.resize(std::max({capacity, m_storage.capacity() * 2, size_t{8}})); }
	void resize(size_t capacity) { m_storage.resize(capacity); }
	Value get(size_t index) const { return valueFromTag(static_cast<ValueTag>(m_storage.tags()[index]), m_storage.words()[index]); }
	void set(size_t index, Value value) {
		m_storage.words()[index] = valuePayload(value);
		m_storage.tags()[index] = static_cast<u8>(valueTag(value));
	}
	ConstValueSpan view() const { return {m_storage.words(), m_storage.tags(), m_storage.capacity()}; }
	ValueSpan view() { return {m_storage.words(), m_storage.tags(), m_storage.capacity()}; }
	void clear(size_t first, size_t count) { m_storage.clear(first, count); }
private:
	ValueStorage m_storage;
};
} // namespace bmsx
