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
#include "machine/cpu/values/value_slots.h"
#include "machine/cpu/heap/gc_heap.h"
#include "machine/cpu/values/table_layout.h"
#include "machine/cpu/values/table_lookup.h"
#include "machine/memory/memory.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {


struct TableStringProbe {
	i32 node;
	Value value = valueNil();
};

class TableRecord {
public:
	TableRecord(GcHeap& heap, u32 address) : m_heap(&heap), m_memory(&heap.memory), m_address(address) {}
	static constexpr u32 HEADER_BYTES = 32;
	static constexpr u32 MAX_COLO_BYTES = 16 * sizeof(Value);
	static u32 create(GcHeap& heap, u32 array, u32 hash);
	static u32 duplicate(GcHeap& heap, const TableTemplate& source);
	static constexpr u32 hashStorageBytes(size_t count) { return static_cast<u32>(count * HASH_NODE_BYTES); }
	static u32 storageBytes(size_t arraySize, size_t hashSize);
	void initializeFromTemplate(const TableTemplate& source);
	TableRecord copyOwn() const;
	void freeRecord();
	u32 address() const { return m_address; }
	u32 hashAddress() const { return readHeader(TableHeader::HashStorage); }
	u32 arrayAddress() const { return readHeader(TableHeader::ArrayStorage); }
	u32 arrayCapacity() const { return readHeader(TableHeader::Array); }
	// lj_obj.h GCtab: the header holds hmask and a node pointer that is always
	// valid. A table without a hash part has mask zero and the shared nil node.
	u32 hashMask() const { return readHeader(TableHeader::Hash); }
	u32 hashSlots() const { const u32 mask = hashMask(); return mask ? mask + 1u : 0u; }
	u32 nilNode() const { return RAM_BASE + m_heap->arena.managementOffset() + HEAP_NIL_NODE_OFFSET; }
	i32 hashFree() const { return static_cast<i32>(readHeader(TableHeader::Free)); }

	Value get(const Value& key) const;
	void set(const Value& key, const Value& value, i32 slot = TABLE_HASH_UNPROBED);
	Value getHash(const Value& canonicalKey) const;
	// lj_tab_newkey. The caller proved absence, resolved __newindex and will
	// store into the returned slot without an intervening guest call or GC step.
	static Value* newKey(GcHeap* heap, u32 address, Value key);
	int findNodeIndex(const Value& key) const;
	static u32 fastMetatable(const u8* ram, u32 record, u8 bit) {
		const u32 meta = metatableAddress(ram, record);
		return meta && (ram[(meta & RAM_RECORD_WORD_MASK) + TABLE_NOMM_OFFSET] & bit) ? 0u : meta;
	}
	u32 fastMetatable(u8 bit) const { return fastMetatable(m_memory->ramData(), m_address, bit); }
	bool setIntegerArrayKey(int key, const Value& value) {
		const u32 slot = arraySlot(key);
		if (slot >= arrayCapacity()) {
			return false;
		}
		setArraySlot(slot, value);
		return true;
	}
	// lj_tab_dup: copy both parts with no cached metamethods.
	Value getInteger(int index) const;
	std::span<Value> values(u32 capacity) const {
		return {reinterpret_cast<Value*>(m_memory->ramData() + (arrayAddress() & RAM_RECORD_WORD_MASK)), capacity};
	}
	static Value* writableArray(GcHeap& heap, u32 address, u32 first, u32 count);
	void setInteger(int index, const Value& value);
	// Like BC_TGETS/BC_TSETS in vm_arm.dasc, keep the complete string probe
	// in the handler. Inlining just the probe moves the call to getStringKey
	// or to the hash and overwrite operations on ARM GCC.
	BMSX_ALWAYS_INLINE const u8* stringNode(StringId key) const {
		const auto body = hashBody(0);
		const int i = body.findNode(valueString(key), hashCanonicalTableKey(valueString(key)) & hashMask());
		return i < 0 ? nullptr : reinterpret_cast<const u8*>(&body.nodes[i]);
	}
	// lj_tab_set: only a missing mapping needs __newindex. Keep the
	// physical node across a runtime handoff, never across a guest call.
	BMSX_ALWAYS_INLINE bool tryAssign(Value rawKey, Value value, i32& slot) {
		const Value key = canonicalTableKey(rawKey);
		if (isNil(key) || valueIsNaN(key)) return false;
		const u32 index = arraySlot(key);
		if (index < arrayCapacity()) {
			if (isNil(values()[index]) && fastMetatable(MM_NEW_INDEX)) return false;
			setArraySlot(index, value);
			return true;
		}
		const auto body = hashBody(0);
		slot = body.findNode(key, hashCanonicalTableKey(key) & hashMask());
		if (slot < 0) return isNil(value) && !fastMetatable(MM_NEW_INDEX);
		u8* node = reinterpret_cast<u8*>(&body.nodes[slot]);
		if (node[u32(HashNodeField::ValueTag)] != u8(ValueTag::Nil)) {
			overwriteNode(node, value);
		} else {
			if (fastMetatable(MM_NEW_INDEX)) return false;
			if (!isNil(value)) reviveNode(node, key, value);
		}
		return true;
	}
	static Value nodeValue(const u8* node) {
		return valueFromTag(static_cast<ValueTag>(node[u32(HashNodeField::ValueTag)]), readLE32(node + u32(HashNodeField::ValueWord)));
	}
	BMSX_ALWAYS_INLINE Value getStringKey(StringId key) const {
		const auto* node = stringNode(key);
		return node ? nodeValue(node) : valueNil();
	}
	TableStringProbe beginStringProbe(StringId key) const;
	size_t advanceStringProbe(StringId key, TableStringProbe& probe, size_t limit) const;
	int setStringKey(StringId key, const Value& value, int slot = TABLE_HASH_UNPROBED);
	Value metatableField(StringId key, u8 bit = 0) const;
	BMSX_ALWAYS_INLINE static void resolveIndex(GcHeap& heap, Value receiver, Value key, TableLookupResult& result) {
		if (valueIsTable(receiver)) {
			const TableRecord table(heap, valuePayload(receiver));
			const Value own = valueIsString(key) ? table.getStringKey(asStringId(key)) : table.get(key);
			if (!isNil(own) || !table.fastMetatable(MM_INDEX)) {
				result = {own, -1, TableLookupStatus::Resolved, table.address()};
				return;
			}
		}
		finishIndex(heap, receiver, key, result);
	}
	static void finishIndex(GcHeap& heap, const Value& initial, const Value& key, TableLookupResult& result) noexcept;
	void resolveAssignment(Value key, TableLookupResult& result, i32 ownSlot = TABLE_HASH_UNPROBED) const;
	// Find a sequence border on read (lj_tab_len); stores do not maintain a length.
	static i32 length(GcHeap& heap, u32 address) noexcept;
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
	static u32 reserve(GcHeap& heap, u32 array, u32 hash, Value source = valueNil());
	void initialize(size_t arrayCapacity, size_t hashCapacity);
	static constexpr u32 NO_ARRAY_SLOT = UINT32_MAX;
	static constexpr u32 arraySlot(i32 key) { return key > 0 ? static_cast<u32>(key) - 1u : NO_ARRAY_SLOT; }
	static constexpr u32 arraySlot(Value key) { return valueIsInteger(key) ? arraySlot(asInteger(key)) : NO_ARRAY_SLOT; }

	void setArraySlot(size_t slot, const Value& value);


	struct ResizePlan { u32 array, hashEntries; bool pureArrayGrowth; };
	ResizePlan planRehash(Value key) const;
	static constexpr int RESIZE_FAILED = -2;
	int growForNewKey(Value key);
	int resize(u32 newArraySize, u32 newHashSize, bool keepHash, Value key, u32 previous, u32 requested);
	void bindHash(size_t hashSize, u32 address);
	void initializeArray(u32 address, u32 capacity, u32 retained);
	void initializeHash(u32 address, u32 count);
	void writeSizes(u32 array, u32 hash);
	bool freeSeparateStorage();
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
		BMSX_ALWAYS_INLINE int findNode(Value key, u32 home) const {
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
	int assignHash(Value key, Value value, int slot = TABLE_HASH_UNPROBED);
	int assignProbedHash(const HashBody& body, u32 home, int nodeIndex, Value key, Value value);
	Value* newKeyAtHome(const HashBody& body, u32 home, Value key, Value root);
	void removeFromHash(const Value& key, int slot);
	void markHashNodeDead(u32 storage, u32 index);
	Value cacheMetamethod(StringId key, u8 bit) const;
	// Like BC_TSETS, invalidate on a string store. A live overwrite
	// cannot add a method, so only insertion and revival come here.
	void invalidateMetamethod(Value key) {
		const u32 flags = m_address + TABLE_NOMM_OFFSET;
		if (valueIsString(key) && m_memory->readRamRecordByte(flags))
			m_memory->writeRamRecordByte(flags, 0u);
	}
	Value getCanonical(const Value& key) const;
	BMSX_ALWAYS_INLINE void overwriteNode(u8* node, Value value) {
		m_heap->writeTableValue(m_address, value);
		*reinterpret_cast<Value*>(node) = value;
		m_memory->recordPrivateValueWrite(node);
	}
	// A revived key becomes a live edge again, even for a scalar value.
	void reviveNode(u8* node, Value key, Value value) {
		m_heap->writeTableEntry(m_address, key, value);
		*reinterpret_cast<Value*>(node) = value;
		m_memory->recordPrivateValueWrite(node);
		invalidateMetamethod(key);
	}
	void copyIntoStorage(u32 address, const void* source, u32 bytes);

	std::span<Value> values() const { return values(arrayCapacity()); }

	GcHeap* m_heap;
	Memory* m_memory;
	u32 m_address;
};

inline TableRecord asTable(Value value, GcHeap& heap) { return TableRecord(heap, valuePayload(value)); }

} // namespace bmsx
