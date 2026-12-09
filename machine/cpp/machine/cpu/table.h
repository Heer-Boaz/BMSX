#pragma once

#include "common/compiler.h"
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
#include "machine/cpu/table_layout.h"
#include "machine/cpu/table_lookup.h"
#include "machine/memory/memory.h"

namespace bmsx {


struct TableStringProbe {
	i32 node;
	Value value = valueNil();
};

class TableRecord {
public:
	TableRecord(GcHeap& heap, u32 address) : m_heap(&heap), m_memory(&heap.memory), m_address(address) {}
	static constexpr u32 HEADER_BYTES = 32;
	static constexpr u32 hashStorageBytes(size_t count) { return static_cast<u32>(count * HASH_NODE_BYTES); }
	static u32 storageBytes(size_t arraySize, size_t hashSize);
	void initialize(size_t arrayCapacity, size_t hashCapacity);
	TableRecord copyOwn() const;
	void freeRecord();
	u32 address() const { return m_address; }
	u32 hashAddress() const { return readHeader(TableHeader::HashStorage); }
	u32 arrayAddress() const { return readHeader(TableHeader::ArrayStorage); }
	u32 arrayCapacity() const { return readHeader(TableHeader::Array); }
	u32 hashSlots() const { return readHeader(TableHeader::Hash); }
	i32 hashFree() const { return static_cast<i32>(readHeader(TableHeader::Free)); }
	static size_t hashCapacity(int hashSize);

	Value get(const Value& key) const;
	void set(const Value& key, const Value& value);
	Value getHash(const Value& canonicalKey) const;
	bool tryAssignIdentity(Value key, Value value);
	// lj_tab_newkey. The caller proved absence, resolved __newindex and will
	// store into the returned slot without an intervening guest call or GC step.
	static Value* newKey(GcHeap* heap, u32 address, const Value* key);
	int findNodeIndex(const Value& key) const;
	u32 newIndexMetatable() const;
	// A resolved opcode write may suspend only if the logical quota or physical allocator refuses growth.
	int assignScheduled(Value key, Value value, int slot = TABLE_HASH_UNPROBED);
	bool resumeAssignment(Value key, Value value);
	static constexpr i32 HASH_STORE_DECLINED = -2;
	// Return whether the raw array read completed without looking up __index.
	bool getIntegerArrayKey(int key, Value& value) const {
		const u32 slot = arraySlot(key), capacity = arrayCapacity();
		if (slot >= capacity) return false;
		const Value own = values(capacity)[slot];
		if (isNil(own) && readHeader(TableHeader::Metatable) != 0) return false;
		value = own;
		return true;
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
		if (slot >= arrayCapacity() || (valueTag(values()[slot]) == ValueTag::Nil && newIndexMetatable() != 0u)) return false;
		setArraySlot(slot, value);
		return true;
	}
	// lj_tab_dup: the new table takes a template's parts and absence byte.
	void initializeFromTemplate(const TableTemplate& source);
	// lj_bcread.c bcread_ktab: lj_tab_set into a template's presized parts. The
	// keyed fields sized the hash part, so no mapping grows it.
	static void setTemplateEntry(std::span<Value> array, std::span<TableNode> nodes, i32& free, Value key, Value value) noexcept;
	// Turn the nil markers into nil values; returns the __newindex absence byte.
	static u8 finishTemplate(std::span<TableNode> nodes, StringId newIndexKey) noexcept;
	// The node of a string key in the template, which a copy keeps until a
	// new key is inserted; -1 if the template lacks the key.
	static i32 templateStringNode(const TableTemplate& source, StringId key) noexcept;
	Value getInteger(int index) const;
	std::span<Value> values(u32 capacity) const {
		return {reinterpret_cast<Value*>(m_memory->ramData() + (arrayAddress() & RAM_RECORD_WORD_MASK)), capacity};
	}
	std::span<Value> writableArray(u32 end);
	void setInteger(int index, const Value& value);
	// Out of line on purpose: inlined into the interpreter loop the probe
	// spills about twenty values per GETFIELD (ARM count: field_loop
	// 643 k -> 686 k). LuaJIT's BC_TGETS probes inline with a handful of live
	// registers; revisit once the handler state is small (plan step 5).
	BMSX_NOINLINE const u8* stringNode(StringId key) const {
		const u32 count = hashSlots();
		if (!count) return nullptr;
		const auto body = hashBody(count);
		const int i = body.findNode(valueString(key), hashCanonicalTableKey(valueString(key)) & (count - 1));
		return i < 0 ? nullptr : reinterpret_cast<const u8*>(&body.nodes[i]);
	}
	// The scalar store owns a synchronous probe (vm_arm.dasc BC_TSETS). A found
	// key takes the value; one whose value is nil (a removed or template key)
	// does so unless a metatable can supply __newindex (BC_TSETS label 4). On a
	// miss its exact current slot goes to this assignment, not to the bytecode.
	// Removing a key (a nil value) stays on the full path.
	bool tryOverwriteString(StringId key, Value value, i32& slot) {
		const u32 count = hashSlots();
		if (!count) { slot = -1; return false; }
		const auto body = hashBody(count);
		slot = body.findNode(valueString(key), hashCanonicalTableKey(valueString(key)) & (count - 1));
		if (slot < 0 || isNil(value)) return false;
		u8* node = reinterpret_cast<u8*>(&body.nodes[slot]);
		if (node[u32(HashNodeField::ValueTag)] != u8(ValueTag::Nil)) overwriteNode(node, value);
		else if (newIndexMetatable()) return false;
		else reviveNode(node, key, value);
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
	int setStringKey(StringId key, const Value& value, int slot = TABLE_HASH_UNPROBED);
	Value metatableField(StringId key) const;
	static void resolveIndex(GcHeap& heap, Value receiver, Value key, TableLookupResult& result);
	static void finishIndex(GcHeap& heap, Value receiver, Value key, TableLookupResult& result);
	void resolveAssignment(Value key, TableLookupResult& result) const;
	void resolveStringAssignment(StringId key, TableLookupResult& result, i32 ownSlot = TABLE_HASH_UNPROBED) const;
	// Find a sequence border on read (lj_tab_len); stores do not maintain a length.
	static i32 length(const TableRecord* table) noexcept;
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
		const auto nodes = hashBody(hash).nodes;
		for (u32 i = first; i < std::min(array, end); ++i) {
			const Value value = arrayValues[i];
			if (!isNil(value)) fn(valueInteger(static_cast<i32>(i + 1)), value);
		}
		for (u32 i = std::max(first, array); i < std::min(array + hash, end); ++i) {
			const Value value = nodes[i - array].value;
			if (!isNil(value)) fn(nodes[i - array].key, value);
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

	void setArraySlot(size_t slot, const Value& value);


	struct ResizePlan { u32 array, hashEntries; bool pureArrayGrowth; };
	ResizePlan planRehash(Value key) const;
	int growForNewKey(Value key);
	template <LuaAllocationMode Mode>
	int setOwn(Value key, Value value, int slot = TABLE_HASH_UNPROBED);
	int resize(u32 newArraySize, u32 newHashSize, bool keepHash, Value key, u32 previous, u32 requested);
	void bindHash(size_t hashSize, u32 address);
	void initializeArray(u32 address, u32 capacity, u32 retained);
	void initializeHash(u32 address, u32 count);
	void freeStorage();
	u32 readHeader(TableHeader field) const { return m_memory->readRamRecordWord(m_address + static_cast<u32>(field)); }
	void writeHeader(TableHeader field, u32 word) { m_memory->writeRamRecordWord(m_address + static_cast<u32>(field), word); }
	template<bool BulkWrite> struct HashStorage {
		Memory* memory;
		TableNode* nodes;
		u32 count, storage;
		int findFreeIndex(int first) const;
		i32 next(u32 slot) const { return nodes[slot].next; }
		void setNext(u32 slot, i32 next) const {
			nodes[slot].next = next;
			if constexpr (!BulkWrite)
				memory->recordPrivateValueWrite(&nodes[slot].next);
		}
		void write(Value& slot, Value v) const {
			slot = v;
			if constexpr (!BulkWrite)
				memory->recordPrivateValueWrite(&slot);
		}
		int findNode(Value key, u32 home) const {
			i32 i = static_cast<i32>(home);
			do {
				if (nodes[i].key == key) return i;
				i = nodes[i].next;
			} while (i >= 0);
			return -1;
		}
	};
	using HashBody = HashStorage<false>;
	using RebuildBody = HashStorage<true>;
	template<bool BulkWrite = false>
	HashStorage<BulkWrite> hashBody(u32 count) const { return hashBodyAt<BulkWrite>(hashAddress(), count); }
	template<bool BulkWrite = false>
	HashStorage<BulkWrite> hashBodyAt(u32 storage, u32 count) const {
		return {m_memory, reinterpret_cast<TableNode*>(m_memory->ramData() + (storage & RAM_RECORD_WORD_MASK)), count, storage};
	}
	static bool loadHashEntry(const HashBody& body, u32 slot, Value& key, Value& value);
	u32 nextStoredEntry(const HashBody& body, u32 position, Value& key, Value& value) const;
	static int reinsertMapping(std::span<Value> array, const RebuildBody& body, int& nextFree, Value key, Value value) noexcept;
	int insertHashWithoutGrowth(const HashBody& body, u32 home, const Value& key) noexcept;
	int setHash(Value key, Value value, int slot = TABLE_HASH_UNPROBED);
	template <LuaAllocationMode Mode>
	int assignHash(Value key, Value value, int slot = TABLE_HASH_UNPROBED);
	template <LuaAllocationMode Mode>
	int assignProbedHash(const HashBody& body, u32 home, int nodeIndex, Value key, Value value);
	Value* newKey(const HashBody& body, u32 home, Value key);
	void removeFromHash(const Value& key, int slot);
	void markHashNodeDead(u32 storage, u32 index, Value key);
	Value getCanonical(const Value& key) const;
	template <typename Lookup>
	static void resolveAssignmentChain(GcHeap& heap, Value receiver, TableLookupResult& result, i32 slot, Lookup&& lookup);
	void overwriteNode(u8* node, Value value) {
		m_heap->writeTableValue(m_address, value);
		*reinterpret_cast<Value*>(node) = value;
		m_memory->recordPrivateValueWrite(node);
	}
	// The key becomes a live edge again: barrier both, as tryAssignIdentity does.
	void reviveNode(u8* node, StringId key, Value value) {
		m_heap->writeTableEntry(m_address, valueString(key), value);
		*reinterpret_cast<Value*>(node) = value;
		m_memory->recordPrivateValueWrite(node);
		if (key == m_heap->newIndexKey) m_memory->writeRamRecordByte(m_address + TABLE_NEW_INDEX_ABSENT_BYTE, 0u);
	}
	void copyIntoStorage(u32 address, const void* source, u32 bytes);

	std::span<Value> values() const { return values(arrayCapacity()); }

	GcHeap* m_heap;
	Memory* m_memory;
	u32 m_address;
};

inline TableRecord asTable(Value value, GcHeap& heap) { return TableRecord(heap, valuePayload(value)); }

} // namespace bmsx
