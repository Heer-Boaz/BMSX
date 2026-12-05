#pragma once

#include <algorithm>
#include <bit>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <memory>
#include <new>
#include <optional>
#include <span>

#include "common/primitives.h"
#include "machine/cpu/value_slots.h"
#include "machine/cpu/gc_heap.h"
#include "machine/cpu/table_lookup.h"
#include "machine/cpu/table_constructor_layout.h"
#include "machine/memory/memory.h"

namespace bmsx {


enum class TableHeader : u32 {
	Kind = 0, Gray = 4, Metatable = 8, HashStorage = 12, Array = 16, Hash = 20, Length = 24, Free = 28, ArrayStorage = 32,
};
// One 16-byte hash node holds a whole mapping: both payload words, both tags
// and the signed collision link. Node n starts at storage + (n << 4).
enum class HashNodeField : u32 { KeyWord = 0, ValueWord = 4, KeyTag = 8, ValueTag = 9, Link = 12 };
inline constexpr u32 HASH_NODE_SHIFT = 4, HASH_NODE_BYTES = 1u << HASH_NODE_SHIFT;
// Method absence belongs to the table holding the own mapping. Byte +1
// is the GC color, and byte +3 belongs to the collector visit list.
inline constexpr u32 TABLE_NEW_INDEX_ABSENT_BYTE = 2u;

struct TableStringProbe {
	i32 node;
	Value value = valueNil();
};

class TableRecord {
public:
	TableRecord(GcHeap& heap, u32 address) : m_heap(&heap), m_memory(&heap.memory), m_address(address) {}
	static constexpr u32 HEADER_BYTES = 36, HEADER_CHARGE = 32;
	static constexpr u32 hashStorageBytes(size_t count) { return static_cast<u32>(count << HASH_NODE_SHIFT); }
	static u32 storageBytes(size_t arraySize, size_t hashSize);
	static u32 allocationCharge(size_t arraySize, size_t hashSize);
	void initialize(size_t arrayCapacity, size_t hashCapacity);
	TableRecord copyOwn() const;
	void freeRecord();
	u32 address() const { return m_address; }
	u32 hashAddress() const { return readHeader(TableHeader::HashStorage); }
	u32 arrayAddress() const { return readHeader(TableHeader::ArrayStorage); }
	u32 arrayCapacity() const { return readHeader(TableHeader::Array); }
	u32 hashSlots() const { return readHeader(TableHeader::Hash); }
	u32 lengthHint() const { return readHeader(TableHeader::Length); }
	i32 hashFree() const { return static_cast<i32>(readHeader(TableHeader::Free)); }
	static size_t hashCapacity(int hashSize);
	// Fixed distinct string keys. The constructor owns the new empty table
	// and its complete field set; nil values do not occupy hash nodes.
	static TableConstructorLayout planStringRecord(std::span<const StringId> keys) noexcept;
	void fillStringRecord(const TableConstructorLayout& layout, std::span<const StringId> keys,
		std::span<const Value> values) noexcept;

	Value get(const Value& key) const;
	void set(const Value& key, const Value& value);
	Value getHash(const Value& canonicalKey) const;
	bool tryAssignIdentity(Value key, Value value);
	// A resolved opcode write may suspend only if the logical quota or physical allocator refuses growth.
	int assignScheduled(Value key, Value value, int slot = TABLE_HASH_UNPROBED, u8 extraHashSlots = 0);
	bool resumeAssignment(Value key, Value value, u8 extraHashSlots);
	static constexpr i32 HASH_STORE_DECLINED = -2;
	// The admitted extent is also the tag-plane displacement. Zero means
	// the own-array path did not resolve this key.
	u32 getIntegerArrayKey(int key, Value& value) const {
		const u32 slot = arraySlot(key), capacity = arrayCapacity();
		if (slot >= capacity) return 0;
		const Value own = values(capacity).get(slot);
		if (isNil(own) && readHeader(TableHeader::Metatable) != 0) return 0;
		value = own;
		return capacity;
	}
	bool setIntegerArrayKey(int key, const Value& value) {
		const u32 slot = arraySlot(key);
		if (slot >= arrayCapacity()) {
			return false;
		}
		setArraySlot(slot, value);
		return true;
	}
	bool tryAssignIntegerArrayKey(int key, const Value& value) {
		const u32 slot = arraySlot(key);
		if (slot >= arrayCapacity() || (values().tag(slot) == ValueTag::Nil && newIndexMetatable() != 0u)) return false;
		setArraySlot(slot, value);
		return true;
	}
	Value getInteger(int index) const;
	ValueSpan values(u32 capacity) const {
		const u32 address = arrayAddress();
		return ValueSpan(*m_memory, address, address + capacity * 4u, capacity);
	}
	ValueSpan writableArray(u32 end);
	void setInteger(int index, const Value& value);
	const u8* stringNode(StringId key) const {
		const u32 count = hashSlots();
		if (!count) return nullptr;
		const auto body = hashBody(count);
		const int i = body.findNode(valueString(key), hashCanonicalTableKey(valueString(key)) & (count - 1));
		return i < 0 ? nullptr : body.slots.nodes + (u32(i) << HASH_NODE_SHIFT);
	}
	// The scalar store owns a synchronous probe. On a miss its exact current
	// slot (including a tombstone) goes to this assignment, not to the bytecode.
	bool tryOverwriteString(StringId key, Value value, i32& slot) {
		const u32 count = hashSlots();
		if (!count) { slot = -1; return false; }
		const auto body = hashBody(count);
		slot = body.findNode(valueString(key), hashCanonicalTableKey(valueString(key)) & (count - 1));
		if (slot < 0 || isNil(value)) return false;
		u8* node = body.slots.nodes + (u32(slot) << HASH_NODE_SHIFT);
		if (node[u32(HashNodeField::ValueTag)] == u8(ValueTag::Nil)) return false;
		overwriteNode(node, value);
		return true;
	}
	static Value nodeValue(const u8* node) {
		return valueFromTag(static_cast<ValueTag>(node[u32(HashNodeField::ValueTag)]), readLE32(node + u32(HashNodeField::ValueWord)));
	}
	Value getStringKey(StringId key) const {
		const auto* node = stringNode(key);
		return node ? nodeValue(node) : valueNil();
	}
	TableStringProbe beginStringProbe(StringId key) const;
	size_t advanceStringProbe(StringId key, TableStringProbe& probe, size_t limit) const;
	int setStringKey(StringId key, const Value& value, int slot = TABLE_HASH_UNPROBED, u8 extraHashSlots = 0);
	Value metatableField(StringId key) const;
	static void resolveIndex(GcHeap& heap, Value receiver, Value key, TableLookupResult& result);
	static void finishIndex(GcHeap& heap, Value receiver, Value key, TableLookupResult& result);
	void resolveAssignment(Value key, TableLookupResult& result) const;
	void resolveStringAssignment(StringId key, TableLookupResult& result, i32 ownSlot = TABLE_HASH_UNPROBED) const;
	// Find a boundary and remember it after a search.
	static i32 length(TableRecord* table) noexcept;
	void clear();
	// Physical array positions followed by hash nodes, including vacant/dead slots.
	size_t storedSlotCount() const { return arrayCapacity() + hashSlots(); }
	// Constant-work inspection. Slot is in [0, storedSlotCount()); mutation invalidates
	// positions. False leaves key/value untouched. Does not invoke guest code.
	bool loadStoredEntry(size_t slot, Value& key, Value& value) const;
	size_t scanSlots() const { return arrayCapacity() + 2u * hashSlots(); }
	template <typename Fn>
	void forEachEntry(Fn&& fn, u32 first = 0u, u32 end = UINT32_MAX) const {
		const u32 array = arrayCapacity(), hash = hashSlots();
		const auto arrayValues = values(array);
		const auto slots = hashBody(hash).slots;
		for (u32 i = first; i < std::min(array, end); ++i) {
			const Value value = arrayValues.get(i);
			if (!isNil(value)) fn(valueInteger(static_cast<i32>(i + 1)), value);
		}
		for (u32 i = std::max(first, array); i < std::min(array + hash, end); ++i) {
			const Value value = slots.get(i - array + hash);
			if (!isNil(value)) fn(slots.get(i - array), value);
		}
	}
	void clearWeakEntries(u32 first, u32 end);
	// A nil output key denotes exhaustion.
	void nextEntry(const Value& after, Value& key, Value& value) const;
	[[nodiscard]] u32 nextStoredEntry(u32 position, Value& key, Value& value) const;
	size_t trackedHeapBytes() const;
	static u32 metatableAddress(const u8* ram, u32 record) {
		return readLE32(ram + (record & RAM_RECORD_WORD_MASK) + static_cast<u32>(TableHeader::Metatable));
	}
	u32 metatableAddress() const { return metatableAddress(m_memory->ramData(), m_address); }
	void setMetatableAddress(u32 address);

private:
	static constexpr u32 NO_ARRAY_SLOT = UINT32_MAX;
	static constexpr u32 arraySlot(i32 key) { return key > 0 ? static_cast<u32>(key) - 1u : NO_ARRAY_SLOT; }
	static u32 arraySlot(const Value& key);

	void updateLengthHint(size_t slot, bool present) {
		const u32 hint = lengthHint();
		if (present ? slot == hint : slot + 1 == hint)
			writeHeader(TableHeader::Length, present ? hint + 1 : hint - 1);
	}
	void setArraySlot(size_t slot, const Value& value);


	size_t hashValueSlot(size_t index) const { return hashSlots() + index; }
	int findNodeIndex(const Value& key) const;
	struct ResizePlan { u32 array, hashEntries; bool pureArrayGrowth; };
	ResizePlan planRehash(Value key) const;
	template <LuaAllocationMode Mode>
	int insertHashWithAdmission(Value key, Value value, u8 extraHashSlots);
	template <LuaAllocationMode Mode>
	int setOwn(Value key, Value value, int slot = TABLE_HASH_UNPROBED, u8 extraHashSlots = 0);
	int resize(u32 newArraySize, u32 newHashSize, bool keepHash, Value key, Value value, u32 previous, u32 requested);
	void bindHash(size_t hashSize, u32 address);
	void initializeArray(u32 address, u32 capacity, u32 retained);
	void initializeHash(u32 address, u32 count);
	void freeStorage();
	u32 readHeader(TableHeader field) const { return m_memory->readRamRecordWord(m_address + static_cast<u32>(field)); }
	void writeHeader(TableHeader field, u32 word) { m_memory->writeRamRecordWord(m_address + static_cast<u32>(field), word); }
	// Logical hash slots: keys are [0, count), their values [count, 2 * count).
	template<bool BulkWrite> struct HashSlots {
		Memory* memory;
		u8* nodes;
		u32 count;
		u8* payload(u32 index) const {
			return index < count ? nodes + (index << HASH_NODE_SHIFT) + static_cast<u32>(HashNodeField::KeyWord)
				: nodes + ((index - count) << HASH_NODE_SHIFT) + static_cast<u32>(HashNodeField::ValueWord);
		}
		u8* tagByte(u32 index) const {
			return index < count ? nodes + (index << HASH_NODE_SHIFT) + static_cast<u32>(HashNodeField::KeyTag)
				: nodes + ((index - count) << HASH_NODE_SHIFT) + static_cast<u32>(HashNodeField::ValueTag);
		}
		ValueTag tag(u32 index) const { return static_cast<ValueTag>(*tagByte(index)); }
		u32 word(u32 index) const { return readLE32(payload(index)); }
		Value get(size_t index) const { return valueFromTag(tag(static_cast<u32>(index)), word(static_cast<u32>(index))); }
		void set(size_t index, Value value) const {
			u8* word = payload(static_cast<u32>(index));
			u8* tag = tagByte(static_cast<u32>(index));
			writeLE32(word, valuePayload(value));
			*tag = static_cast<u8>(valueTag(value));
			if constexpr (!BulkWrite) memory->recordPrivateValueWrite(word, tag);
		}
	};
	template<bool BulkWrite> struct HashStorage {
		HashSlots<BulkWrite> slots;
		u32 count, storage;
		int findFreeIndex(int first) const;
		i32 next(u32 index) const {
			return static_cast<i32>(readLE32(slots.nodes + (index << HASH_NODE_SHIFT) + static_cast<u32>(HashNodeField::Link)));
		}
		void setNext(u32 index, i32 next) const {
			if constexpr (BulkWrite) writeLE32(slots.nodes + (index << HASH_NODE_SHIFT) + static_cast<u32>(HashNodeField::Link), static_cast<u32>(next));
			else slots.memory->writeRamRecordWord(storage + (index << HASH_NODE_SHIFT) + static_cast<u32>(HashNodeField::Link), static_cast<u32>(next));
		}
		int findNode(Value key, u32 home) const {
			i32 i = static_cast<i32>(home);
			do {
				const u8* node = slots.nodes + (u32(i) << HASH_NODE_SHIFT);
				if (node[u32(HashNodeField::KeyTag)] == u8(valueTag(key))
					&& readLE32(node + u32(HashNodeField::KeyWord)) == valuePayload(key)) return i;
				i = static_cast<i32>(readLE32(node + u32(HashNodeField::Link)));
			} while (i >= 0);
			return -1;
		}
	};
	using HashBody = HashStorage<false>;
	using RebuildBody = HashStorage<true>;
	template<bool BulkWrite = false>
	HashStorage<BulkWrite> hashBody(u32 count) const {
		return hashBodyAt<BulkWrite>(hashAddress(), count);
	}
	template<bool BulkWrite = false>
	HashStorage<BulkWrite> hashBodyAt(u32 storage, u32 count) const {
		u8* nodes = m_memory->ramData() + (storage & RAM_RECORD_WORD_MASK);
		return {{m_memory, nodes, count}, count, storage};
	}
	static bool loadHashEntry(const HashBody& body, u32 slot, Value& key, Value& value);
	u32 nextStoredEntry(const HashBody& body, u32 position, Value& key, Value& value) const;
	static int reinsertMapping(ValueSpan& array, const RebuildBody& body, int& nextFree, Value key, Value value) noexcept;
	int insertHashWithoutGrowth(const HashBody& body, u32 home, const Value& key, const Value& value) noexcept;
	int setHash(Value key, Value value, int slot = TABLE_HASH_UNPROBED, u8 extraHashSlots = 0);
	template <LuaAllocationMode Mode>
	int assignHash(Value key, Value value, int slot = TABLE_HASH_UNPROBED, u8 extraHashSlots = 0);
	template <LuaAllocationMode Mode>
	int assignProbedHash(const HashBody& body, u32 home, int nodeIndex, Value key, Value value, u8 extraHashSlots);
	void publishHashInsertion(Value key, Value value);
	u32 newIndexMetatable() const;
	void removeFromHash(const Value& key, int slot);
	void markHashNodeDead(u32 storage, u32 index, Value key);
	Value getCanonical(const Value& key) const;
	template <typename Lookup>
	static void resolveAssignmentChain(GcHeap& heap, Value receiver, TableLookupResult& result, i32 slot, Lookup&& lookup);
	void overwriteNode(u8* node, Value value) {
		m_heap->writeTableValue(m_address, value);
		writeLE32(node + u32(HashNodeField::ValueWord), valuePayload(value));
		node[u32(HashNodeField::ValueTag)] = u8(valueTag(value));
		auto& watches = m_memory->ramWriteWatches();
		if (watches.historyEpoch() & 1u) watches.consumeHistoryWrites(node - m_memory->ramData() + u32(HashNodeField::ValueWord),
			u32(HashNodeField::ValueTag) - u32(HashNodeField::ValueWord) + 1);
	}

	ValueSpan values() const { return values(arrayCapacity()); }

	GcHeap* m_heap;
	Memory* m_memory;
	u32 m_address;
};

inline TableRecord asTable(Value value, GcHeap& heap) { return TableRecord(heap, valuePayload(value)); }

} // namespace bmsx
