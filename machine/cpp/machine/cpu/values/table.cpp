#include "machine/cpu/values/table.h"

#include <algorithm>
#include <array>
#include <bit>
#include <cstring>

#include "machine/cpu/errors.h"
#include "machine/cpu/heap/gc_heap.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

// lj_tab.c newtab: one small vector can follow the table in the
// same chunk. With no array, use that same byte budget for nodes.
u32 TableRecord::reserve(GcHeap& heap, u32 array, u32 hash, Value source) {
	const u32 bytes = array * sizeof(Value), nodes = hashStorageBytes(hash);
	const bool inlineArray = array && bytes <= MAX_COLO_BYTES;
	const bool inlineHash = !array && hash && nodes <= MAX_COLO_BYTES;
	const u32 tail = inlineArray ? bytes : inlineHash ? nodes : 0u;
	const u32 address = heap.budget.allocateRecord(HEADER_BYTES + tail, true,
		inlineArray ? 0u : bytes, inlineArray ? 0u : static_cast<u32>(TableHeader::ArrayStorage),
		source, valueNil(),
		inlineHash ? 0u : nodes, inlineHash ? 0u : static_cast<u32>(TableHeader::HashStorage));
	if (tail) {
		const auto field = inlineArray ? TableHeader::ArrayStorage : TableHeader::HashStorage;
		heap.memory.writeRamRecordWord(address + static_cast<u32>(field), address + HEADER_BYTES);
	}
	return address;
}

// lj_tab_new / lj_tab_dup.
u32 TableRecord::create(GcHeap& heap, u32 array, u32 hash) {
	const u32 capacity = tableHashCapacity(hash);
	const u32 address = reserve(heap, array, capacity);
	TableRecord(heap, address).initialize(array, capacity);
	heap.publishObject(address);
	return address;
}

u32 TableRecord::duplicate(GcHeap& heap, const TableTemplate& source) {
	const u32 address = reserve(heap, source.arraySize, source.hashSize);
	TableRecord(heap, address).initializeFromTemplate(source);
	heap.publishObject(address);
	return address;
}

void TableRecord::initialize(size_t array, size_t hash) {
	const u32 kind = static_cast<u32>(ValueTag::Table) | (static_cast<u32>(m_heap->white()) << 8u)
		| (0xffu << (8u * TABLE_NOMM_OFFSET));
	m_memory->writeRamRecordPair(m_address + static_cast<u32>(TableHeader::Kind), kind, 0u);
	writeHeader(TableHeader::Metatable, 0u);
	writeSizes(array, hash);
	writeHeader(TableHeader::Free, static_cast<u32>(hash) - 1u);
	initializeArray(arrayAddress(), array, 0);
	initializeHash(hashAddress(), hash);
}

TableRecord TableRecord::copyOwn() const {
	const u32 array = arrayCapacity(), hash = hashSlots();
	const u32 target = reserve(*m_heap, array, hash, valueTable(m_address));
	TableRecord copy(*m_heap, target);
	const u8* ram = m_memory->ramData();
	copy.copyIntoStorage(copy.arrayAddress(), ram + (arrayAddress() & RAM_RECORD_WORD_MASK), sizeof(Value) * array);
	copy.copyIntoStorage(copy.hashAddress(), ram + (hashAddress() & RAM_RECORD_WORD_MASK), hashStorageBytes(hash));
	const u32 kind = static_cast<u32>(ValueTag::Table) | (u32{m_heap->white()} << 8u);
	m_memory->writeRamRecordPair(target + static_cast<u32>(TableHeader::Kind), kind, 0u);
	copy.writeHeader(TableHeader::Metatable, 0u);
	copy.writeSizes(array, hash);
	copy.writeHeader(TableHeader::Free, readHeader(TableHeader::Free));
	m_heap->publishObject(target);
	return copy;
}

void TableRecord::copyIntoStorage(u32 address, const void* source, u32 bytes) {
	if (!bytes) return;
	const u32 target = address & RAM_RECORD_WORD_MASK;
	std::memcpy(m_memory->ramData() + target, source, bytes);
	m_memory->invalidateRamWrite(target, bytes);
}

// The parts are image constants and the table is white: no barrier.
void TableRecord::initializeFromTemplate(const TableTemplate& source) {
	const u32 kind = static_cast<u32>(ValueTag::Table) | (static_cast<u32>(m_heap->white()) << 8u);
	m_memory->writeRamRecordPair(m_address + static_cast<u32>(TableHeader::Kind), kind, 0u);
	writeHeader(TableHeader::Metatable, 0u);
	writeSizes(source.arraySize, source.hashSize);
	writeHeader(TableHeader::Free, static_cast<u32>(source.free));
	copyIntoStorage(arrayAddress(), source.array, sizeof(Value) * source.arraySize);
	copyIntoStorage(hashAddress(), source.nodes, hashStorageBytes(source.hashSize));
}

void TableRecord::setMetatableAddress(u32 address) {
	m_heap->writeBarrier(m_address, GC_RECORD_LINK);
	writeHeader(TableHeader::Metatable, address);
}

// lj_tab_reasize for BC_TSETM. The array is private storage: arm the
// complete rewind range once, before the VM writes any of the results.
Value* TableRecord::writableArray(GcHeap& heap, u32 address, u32 first, u32 count) {
	TableRecord table(heap, address);
	const u32 capacity = table.arrayCapacity(), end = first + count;
	if (end > capacity) {
		const u32 hash = table.hashSlots(), previous = storageBytes(capacity, hash), requested = storageBytes(end, hash);
		const Value owner = valueTable(address);
		auto recovery = heap.budget.admit(requested - previous, requested, owner);
		while (table.resize(end, hash, hash == 0, valueNil(), previous, requested) == RESIZE_FAILED)
			recovery = heap.recoverAllocation(recovery, owner);
	}
	heap.writeBarrier(address, GC_RECORD_LINK);
	const u32 offset = (table.arrayAddress() & RAM_RECORD_WORD_MASK) + first * sizeof(Value);
	heap.memory.invalidateRamWrite(offset, count * sizeof(Value));
	return reinterpret_cast<Value*>(heap.memory.ramData() + offset);
}

void TableRecord::setArraySlot(size_t slot, const Value& value) {
	m_heap->writeTableValue(m_address, value);
	auto& element = values()[slot];
	element = value;
	m_memory->recordPrivateValueWrite(&element);
}

u32 TableRecord::storageBytes(size_t arraySize, size_t hashSize) {
	return static_cast<u32>(sizeof(Value) * arraySize + hashStorageBytes(hashSize));
}

int TableRecord::findNodeIndex(const Value& key) const {
	const u32 count = hashSlots();
	return count == 0u ? -1
		: hashBody(count).findNode(key, hashCanonicalTableKey(key) & (count - 1u));
}

template<bool BulkWrite>
int TableRecord::HashStorage<BulkWrite>::findFreeIndex(int first) const {
	for (int i = first; i >= 0; --i) {
		const u32 keySlot = static_cast<u32>(i);
		if (isNil(nodes[keySlot].key)) {
			return i;
		}
	}
	return -1;
}

// LuaJIT rehashtab (lj_tab.c): count the population in power-of-two bands
// only when insertion runs out of nodes, then pick the array size with
// bestasize. This is a direct port; BLua32's first array slot is key 1, so a
// slot here is key - 1 and LuaJIT's unused slot 0 has no counterpart.
//
// Bands (countint/countarray): keys 1 and 2 share band 0, and band b > 0
// holds keys (2^b, 2^(b+1)], i.e. slots [2^b, 2^(b+1)). Band b's array size
// is 2 << b keys (LuaJIT sz = (2u<<b)+1 including slot 0). So the smallest
// array part holds two elements and an append-built list grows 0 -> 2 -> 4,
// never 0 -> 1 -> 2: `t[#t+1] = x` rehashes once less per list.
//
// Density (bestasize): band b is taken when 2*sum > 2^b, more than a quarter
// of its 2^(b+1) slots, not PUC Lua's half. An array slot is one Value
// (8 bytes) and a hash node three (24 bytes, TableNode), the same 1:3 ratio
// as LuaJIT's TValue/Node, so the sparser array is also the smaller table.
//
// Do not reintroduce a band for key 1 alone or the half-density test: both
// were measured to add a resize to most appended lists (Pietious boot burst,
// plans/frame-spike-measurement-20261207.md).
TableRecord::ResizePlan TableRecord::planRehash(Value key) const {
	const u32 array = arrayCapacity(), hash = hashSlots(), added = valueIsInteger(key) ? arraySlot(asInteger(key)) : NO_ARRAY_SLOT;
	// An empty table: the census below would count only the new key. Keys 1
	// and 2 (band 0, 2*1 > 2^0) give a two-element array; any other key
	// fails the density test of its band and takes one hash entry.
	if (!array && !hash)
		return added < 2u ? ResizePlan{2u, 0u, true} : ResizePlan{0u, 1u, false};

	const auto band = [](u32 slot) { return slot < 2u ? 0u : static_cast<u32>(std::bit_width(slot)) - 1u; };
	std::array<u32, 32> bins{};
	u32 integers = 0;
	const auto elements = values(array);
	// countarray: band 0 is slots [0, 2), band b is [2^b, 2^(b+1)).
	for (u32 start = 0, bin = 0; start < array; ++bin) {
		const u32 end = std::min(array, 2u << bin);
		for (u32 i = start; i < end; ++i) bins[bin] += !isNil(elements[i]);
		integers += bins[bin];
		start = end;
	}
	const u32 arrayLive = integers;
	u32 total = arrayLive + 1u;
	const auto nodes = hashBody(hash).nodes;
	// counthash: integer keys in the hash count toward their array band.
	for (u32 i = 0; i < hash; ++i) {
		if (valueTag(nodes[i].value) == ValueTag::Nil) continue;
		++total;
		if (valueTag(nodes[i].key) != ValueTag::Integer) continue;
		const u32 slot = arraySlot(static_cast<i32>(valuePayload(nodes[i].key)));
		if (slot == NO_ARRAY_SLOT) continue;
		++bins[band(slot)]; ++integers;
	}
	if (added != NO_ARRAY_SLOT) { ++bins[band(added)]; ++integers; }
	// bestasize.
	u32 size = 0, kept = 0;
	for (u32 bin = 0, sum = 0; 2u * integers > (1u << bin) && sum != integers; ++bin) {
		if (bins[bin] > 0u && 2u * (sum += bins[bin]) > (1u << bin)) { size = 2u << bin; kept = sum; }
	}
	// A pure array growth can retain its hash under guest RAM pressure.
	return {size, total - kept, size > array && added < size && kept == arrayLive + 1u};
}

int TableRecord::growForNewKey(Value key) {
	const u32 array = arrayCapacity(), hash = hashSlots();
	const u32 previous = storageBytes(array, hash);
	const auto plan = planRehash(key);
	const u32 capacity = tableHashCapacity(plan.hashEntries), requested = storageBytes(plan.array, capacity);
	if (requested > previous && m_heap->budget.usedBytes() + requested - previous > m_heap->budget.capacity()) return RESIZE_FAILED;
	return resize(plan.array, capacity, plan.pureArrayGrowth && capacity == hash, key, previous, requested);
}

int TableRecord::resize(u32 newArraySize, u32 newHashSize, bool keepHash, Value key, u32 previous, u32 requested) {
	const u32 oldArraySize = arrayCapacity(), oldHashSize = hashSlots(), oldStorage = hashAddress();
	const u32 storage = keepHash ? oldStorage : newHashSize ? m_heap->arena.allocate(hashStorageBytes(newHashSize), true) : 0u;
	if (newHashSize && !storage) return RESIZE_FAILED;
	const u32 oldBase = arrayAddress();
	const bool colocated = oldBase == m_address + HEADER_BYTES;
	u32 base = oldBase;
	if (newArraySize > oldArraySize) {
		base = oldBase && !colocated ? m_heap->arena.resizeBacking(base, newArraySize * sizeof(Value)) : m_heap->arena.allocate(newArraySize * sizeof(Value), true);
		if (!base) {
			if (storage && !keepHash) m_heap->arena.free(storage);
			return RESIZE_FAILED;
		}
		if (colocated) {
			copyIntoStorage(base, m_memory->ramData() + (oldBase & RAM_RECORD_WORD_MASK), oldArraySize * sizeof(Value));
			m_heap->arena.shrinkInPlace(m_address - GC_OBJECT_PREFIX, GC_OBJECT_PREFIX + HEADER_BYTES);
		}
	}
	// Both extents are admitted. No allocation, guest call or grant boundary
	// can intervene while the old live entries move into their new positions.
	m_heap->tableEntriesMoved(m_address);
	const auto oldValues = hashBodyAt(oldStorage, oldHashSize).nodes;
	const auto body = hashBodyAt<true>(storage, newHashSize);
	writeHeader(TableHeader::Array, newArraySize);
	writeHeader(TableHeader::ArrayStorage, base);
	if (!keepHash) { bindHash(newHashSize, storage); initializeHash(storage, newHashSize); }
	const int firstFree = static_cast<int>(newHashSize) - 1;
	int nextFree = firstFree;
	auto array = values(newArraySize);
	if (oldArraySize != newArraySize) {
		const auto oldArray = values(oldArraySize);
		for (size_t i = newArraySize; i < oldArraySize; ++i) {
			if (!isNil(oldArray[i])) reinsertMapping(array, body, nextFree, valueInteger(static_cast<i32>(i + 1)), oldArray[i]);
		}
		if (newArraySize > oldArraySize) initializeArray(base, newArraySize, oldArraySize);
		else {
			if (colocated) m_heap->arena.shrinkInPlace(m_address - GC_OBJECT_PREFIX, GC_OBJECT_PREFIX + HEADER_BYTES + newArraySize * sizeof(Value));
			else if (newArraySize) m_heap->arena.shrinkInPlace(base, newArraySize * sizeof(Value));
			else m_heap->arena.free(base);
			if (!newArraySize) writeHeader(TableHeader::ArrayStorage, 0u);
		}
	}
	for (size_t i = 0, n = keepHash ? 0 : oldHashSize; i < n; ++i) {
		if (!isNil(oldValues[i].value)) reinsertMapping(array, body, nextFree, oldValues[i].key, oldValues[i].value);
	}
	const int slot = isNil(key) ? -1 : reinsertMapping(array, body, nextFree, key, valueNil());
	if (nextFree != firstFree) writeHeader(TableHeader::Free, static_cast<u32>(nextFree));
	if (!keepHash && oldHashSize) {
		if (oldStorage == m_address + HEADER_BYTES) m_heap->arena.shrinkInPlace(m_address - GC_OBJECT_PREFIX, GC_OBJECT_PREFIX + HEADER_BYTES);
		else m_heap->arena.free(oldStorage);
	}
	m_heap->budget.resizeRecordCharge(previous, requested);
	return slot;
}

void TableRecord::bindHash(size_t hashSize, u32 address) {
	writeHeader(TableHeader::HashStorage, hashSize ? address : nilNode());
	writeHeader(TableHeader::Hash, hashSize ? static_cast<u32>(hashSize) - 1u : 0u);
	writeHeader(TableHeader::Free, static_cast<u32>(hashSize) - 1u);
}

// The array size and hmask of a record whose storage reserve() placed.
void TableRecord::writeSizes(u32 array, u32 hash) {
	m_memory->writeRamRecordPair(m_address + static_cast<u32>(TableHeader::Array), array, hash ? hash - 1u : 0u);
	if (!hash) writeHeader(TableHeader::HashStorage, nilNode());
}

void TableRecord::initializeArray(u32 address, u32 capacity, u32 retained) {
	if (capacity == retained) return;
	const u32 start = (address & RAM_RECORD_WORD_MASK) + retained * sizeof(Value);
	const u32 bytes = (capacity - retained) * sizeof(Value);
	std::memset(m_memory->ramData() + start, 0, bytes);
	m_memory->invalidateRamWrite(start, bytes);
}

void TableRecord::initializeHash(u32 address, u32 count) {
	if (!count) return;
	auto* nodes = hashBodyAt<true>(address, count).nodes;
	for (u32 i = 0; i < count; ++i) nodes[i] = {valueNil(), valueNil(), TABLE_NODE_CHAIN_END};
	m_memory->invalidateRamWrite(address & RAM_RECORD_WORD_MASK, hashStorageBytes(count));
}

bool TableRecord::freeSeparateStorage() {
	const u32 hash = hashAddress(), array = arrayAddress(), tail = m_address + HEADER_BYTES;
	if (hashMask() && hash != tail) m_heap->arena.free(hash);
	if (array && array != tail) m_heap->arena.free(array);
	return hash == tail || array == tail;
}

void TableRecord::freeRecord() {
	const u32 storage = storageBytes(arrayCapacity(), hashSlots());
	freeSeparateStorage();
	m_heap->budget.releaseObject(m_address, HEADER_BYTES + storage);
}

namespace {
// Ordinary insertion and rebuild share the chained hash mutation algorithm.
// Fresh fixed-key records can place all homes before their collision nodes.
template <typename Body, typename TakeFree, typename Move>
int insertAbsentHashKey(const Body& body, u32 mainSlot, const Value& key,
	TakeFree takeFree, Move move) noexcept {
	auto* nodes = body.nodes;
	const u32 count = body.count;
	const int mainIndex = static_cast<int>(mainSlot);
	auto& head = nodes[mainSlot];
	if (isNil(head.value)) {
		body.write(head.key, key);
		return mainIndex;
	}
	const int freeIndex = takeFree();
	if (freeIndex < 0) return -1;
	const Value mainKey = head.key;
	const u32 freeSlot = static_cast<u32>(freeIndex), freeKey = freeSlot;
	const int mainIndexOfOccupied = static_cast<int>(hashCanonicalTableKey(mainKey) & (count - 1u));
	if (mainIndexOfOccupied != mainIndex) {
		move();
		body.write(nodes[freeKey].key, mainKey);
		body.write(nodes[freeKey].value, head.value);
		body.setNext(freeSlot, body.next(mainSlot));
		int prev = mainIndexOfOccupied;
		while (body.next(static_cast<u32>(prev)) != mainIndex) prev = body.next(static_cast<u32>(prev));
		body.setNext(static_cast<u32>(prev), freeIndex);
		body.setNext(mainSlot, TABLE_NODE_CHAIN_END);
		body.write(head.value, valueNil());
		// lj_tab_newkey: a reused dead main slot can be the anchor for
		// other live keys. Moving its occupant must retain their chains.
		u32 anchor = freeSlot;
		for (int next; (next = body.next(anchor)) >= 0; anchor = static_cast<u32>(next)) {
			const u32 n = static_cast<u32>(next);
			if (isNil(nodes[n].value) || (hashCanonicalTableKey(nodes[n].key) & (count - 1u)) != mainSlot)
				continue;
			body.setNext(anchor, body.next(n));
			body.setNext(n, body.next(mainSlot));
			body.setNext(mainSlot, next);
			while ((next = body.next(anchor)) >= 0) {
				const u32 tail = static_cast<u32>(next);
				if (!isNil(nodes[tail].value)) {
					const u32 home = hashCanonicalTableKey(nodes[tail].key) & (count - 1u);
					if (home != anchor && home != tail) {
						body.setNext(anchor, body.next(tail));
						body.setNext(tail, body.next(home));
						body.setNext(home, next);
						continue;
					}
				}
				anchor = tail;
			}
			break;
		}
		body.write(head.key, key);
		return mainIndex;
	}
	body.write(nodes[freeKey].key, key);
	body.setNext(freeSlot, body.next(mainSlot));
	body.setNext(mainSlot, freeIndex);
	return freeIndex;
}

} // namespace

// The resize owns the destination layout and has already invalidated the
// collector's scan cursor. Only the triggering assignment installs new edges.
int TableRecord::reinsertMapping(std::span<Value> array, const RebuildBody& body, int& nextFree, Value key, Value value) noexcept {
	if (valueIsInteger(key)) {
		const u32 index = arraySlot(asInteger(key));
		if (index < array.size()) {
			array[index] = value;
			return -1;
		}
	}
	const u32 home = hashCanonicalTableKey(key) & (body.count - 1u);
	const int slot = insertAbsentHashKey(body, home, key, [&] {
		const int free = body.findFreeIndex(nextFree);
		nextFree = free - (free >= 0);
		return free;
	}, [] {});
	if (!isNil(value)) body.nodes[slot].value = value;
	return slot;
}

int TableRecord::insertHashWithoutGrowth(const HashBody& body, u32 home, const Value& key) noexcept {
	return insertAbsentHashKey(body, home, key, [&] {
		const int available = body.findFreeIndex(hashFree());
		writeHeader(TableHeader::Free, static_cast<u32>(available < 0 ? -1 : available - 1));
		return available;
	},
		[this] { m_heap->tableEntriesMoved(m_address); });
}

void TableRecord::removeFromHash(const Value& key, int slot) {
	const int existingIndex = slot == TABLE_HASH_UNPROBED ? findNodeIndex(key) : slot;
	if (existingIndex < 0) return;
	const auto body = hashBody(hashSlots());
	if (valueTag(body.nodes[existingIndex].value) != ValueTag::Nil)
		markHashNodeDead(body.storage, existingIndex);
}

void TableRecord::markHashNodeDead(u32 storage, u32 index) {
	// A nil value retires the mapping. next can still use the key.
	m_memory->writeRamRecordPair(storage + index * HASH_NODE_BYTES, 0u, 0u);
}

Value TableRecord::get(const Value& rawKey) const {
	if (isNil(rawKey) || valueIsNaN(rawKey)) return valueNil();
	const Value key = canonicalTableKey(rawKey);
	return getCanonical(key);
}

Value TableRecord::getCanonical(const Value& key) const {
	const u32 index = arraySlot(key);
	if (index < arrayCapacity()) return values()[index];
	return getHash(key);
}

Value TableRecord::getHash(const Value& key) const {
	const u32 count = hashSlots();
	if (count == 0u) return valueNil();
	const auto body = hashBody(count);
	const int index = body.findNode(key, hashCanonicalTableKey(key) & (count - 1u));
	return index < 0 ? valueNil() : body.nodes[index].value;
}

void TableRecord::set(const Value& rawKey, const Value& value, i32 slot) {
	if (isNil(rawKey)) throw LuaExecutionError(LUA_FAULT_REASON_INDEX_NIL);
	if (valueIsNaN(rawKey)) throw LuaExecutionError(LUA_FAULT_REASON_INDEX_NAN);
	const Value key = canonicalTableKey(rawKey);
	const u32 index = arraySlot(key);
	if (index < arrayCapacity()) {
		setArraySlot(index, value);
		return;
	}
	setHash(key, value, slot);
}

int TableRecord::setHash(Value key, Value value, int slot) {
	if (isNil(value)) {
		removeFromHash(key, slot);
		return -1;
	}
	return assignHash(key, value, slot);
}

Value* TableRecord::newKey(GcHeap* heap, u32 address, Value key) {
	TableRecord table(*heap, address);
	const u32 count = table.hashSlots();
	return table.newKeyAtHome(table.hashBody(count), hashCanonicalTableKey(key) & (count - 1u), key, valueNil());
}

Value* TableRecord::newKeyAtHome(const HashBody& body, u32 home, Value key, Value root) {
	int node = body.count ? insertHashWithoutGrowth(body, home, key) : -1;
	if (node < 0) {
		auto recovery = LuaAllocationRecovery::CurrentOrFresh;
		while ((node = growForNewKey(key)) == RESIZE_FAILED)
			recovery = m_heap->recoverAllocation(recovery, valueTable(m_address), key, root);
	}
	invalidateMetamethod(key);
	// lj_gc_anybarriert. No collection occurs between NEWREF and HSTORE.
	m_heap->writeBarrier(m_address, GC_RECORD_LINK);
	return node < 0 ? values(arrayCapacity()).data() + arraySlot(asInteger(key))
		: &hashBody(hashSlots()).nodes[node].value;
}

int TableRecord::assignHash(Value key, Value value, int nodeIndex) {
	const u32 count = hashSlots();
	const auto body = hashBody(count);
	const u32 home = hashCanonicalTableKey(key) & (count - 1u);
	if (nodeIndex == TABLE_HASH_UNPROBED) {
		nodeIndex = -1;
		if (count != 0u) {
			nodeIndex = body.findNode(key, home);
		}
	}
	return assignProbedHash(body, home, nodeIndex, key, value);
}

int TableRecord::assignProbedHash(const HashBody& body, u32 home, int nodeIndex, Value key, Value value) {
	if (nodeIndex >= 0) {
		u8* node = reinterpret_cast<u8*>(&body.nodes[nodeIndex]);
		if (node[u32(HashNodeField::ValueTag)] == u8(ValueTag::Nil)) {
			invalidateMetamethod(key);
			m_heap->writeBarrier(m_address, GC_RECORD_LINK);
		}
		overwriteNode(node, value);
		return nodeIndex;
	}
	Value* slot = newKeyAtHome(body, home, key, value);
	*slot = value;
	m_memory->recordPrivateValueWrite(slot);
	if (valueIsInteger(key) && valuePayload(key) - 1u < arrayCapacity()) return -1;
	return static_cast<int>(reinterpret_cast<TableNode*>(slot) - hashBody(hashSlots()).nodes);
}

Value TableRecord::getInteger(int indexValue) const {
	const u32 index = arraySlot(indexValue);
	if (index < arrayCapacity()) return values()[index];
	return getHash(valueInteger(indexValue));
}

void TableRecord::setInteger(int indexValue, const Value& value) {
	const u32 index = arraySlot(indexValue), array = arrayCapacity();
	if (index < array) {
		setArraySlot(index, value);
		return;
	}
	setHash(valueInteger(indexValue), value);
}

TableStringProbe TableRecord::beginStringProbe(StringId key) const {
	const u32 count = hashSlots();
	return {count == 0u ? -1 : static_cast<i32>(hashCanonicalTableKey(valueString(key)) & (count - 1u))};
}

size_t TableRecord::advanceStringProbe(StringId key, TableStringProbe& probe, size_t limit) const {
	const auto body = hashBody(hashSlots());
	size_t inspected = 0;
	while (probe.node >= 0 && inspected < limit) {
		const u32 slot = static_cast<u32>(probe.node);
		++inspected;
		const u8* node = reinterpret_cast<const u8*>(&body.nodes[slot]);
		if (node[u32(HashNodeField::KeyTag)] == u8(ValueTag::String) && readLE32(node + u32(HashNodeField::KeyWord)) == key) {
			probe.value = nodeValue(node);
			probe.node = -1;
			break;
		}
		probe.node = body.next(slot);
	}
	return inspected;
}

Value TableRecord::metatableField(StringId key, u8 bit) const {
	const u32 meta = bit ? fastMetatable(bit) : metatableAddress();
	if (!meta) return valueNil();
	const TableRecord table(*m_heap, meta);
	return bit ? table.cacheMetamethod(key, bit) : table.getStringKey(key);
}

// lj_meta_cache: a miss is shared by all users of this metatable.
Value TableRecord::cacheMetamethod(StringId key, u8 bit) const {
	const Value method = getStringKey(key);
	if (isNil(method)) {
		const u32 flags = m_address + TABLE_NOMM_OFFSET;
		m_memory->writeRamRecordByte(flags, m_memory->readRamRecordByte(flags) | bit);
	}
	return method;
}

// Limit metamethod dispatches, not hash probes. The last forwarded table
// can still supply an own value (Lua 5.5 luaV_finishget/luaV_finishset).
static constexpr unsigned maxTagLoop = 2000;

// The issuing read has already probed its receiver. Only forwarded tables
// require another raw lookup. A Lua call receives the receiver it was found on.
void TableRecord::finishIndex(GcHeap& heap, const Value& initial, const Value& key, TableLookupResult& result) noexcept {
	Value receiver = initial;
	const bool string = valueIsString(key);
	const Value canonical = canonicalTableKey(key);
	const bool valid = !isNil(canonical) && !valueIsNaN(canonical);
	for (unsigned depth = 0; depth < maxTagLoop; ++depth) {
		const u32 address = valuePayload(receiver);
		Value method;
		if (valueIsTable(receiver)) {
			method = TableRecord(heap, address).metatableField(INDEX_KEY, MM_INDEX);
			if (isNil(method)) {
				result = {valueNil(), -1, TableLookupStatus::Resolved, address};
				return;
			}
		} else if (valueTag(receiver) == ValueTag::RomTable) {
			// No metatable: its own entry or nil.
			const RomTables& rom = heap.romTables;
			result = {string ? rom.getString(address, asStringId(key)) : valid ? rom.get(address, canonical) : valueNil(), -1,
				TableLookupStatus::Resolved, address};
			return;
		} else if (valueIsString(receiver) && heap.romTables.stringIndex != 0u) {
			// The string index is a static table: its own entry or nil.
			const RomTables& rom = heap.romTables;
			const u32 index = rom.stringIndex;
			result = {string ? rom.getString(index, asStringId(key)) : valid ? rom.get(index, canonical) : valueNil(), -1,
				TableLookupStatus::Resolved, index};
			return;
		} else { result = {receiver, -1, TableLookupStatus::NonTable}; return; }
		if (valueTagIsFunction(valueTag(method))) {
			result = {method, -1, TableLookupStatus::Invoke, address};
			return;
		}
		receiver = method;
		if (valueIsTable(receiver)) {
			const TableRecord table(heap, valuePayload(receiver));
			const Value own = string ? table.getStringKey(asStringId(key)) : valid ? table.getCanonical(canonical) : valueNil();
			if (!isNil(own)) { result = {own, -1, TableLookupStatus::Resolved, table.address()}; return; }
		}
		// A RomTable __index resolves on the next turn, with its own entry or nil.
	}
	result = {valueNil(), -1, TableLookupStatus::ChainExhausted};
}

void TableRecord::resolveAssignment(Value rawKey, TableLookupResult& result, i32 slot) const {
	Value receiver = valueTable(m_address);
	const Value key = canonicalTableKey(rawKey);
	const bool valid = !isNil(key) && !valueIsNaN(key);
	const u32 index = arraySlot(key);
	for (unsigned depth = 0;; ++depth) {
		if (!valueIsTable(receiver)) {
			if (valueTag(receiver) == ValueTag::RomTable) throw LuaExecutionError(LUA_FAULT_REASON_READ_ONLY_TABLE);
			if (depth == maxTagLoop) break;
			result = {receiver, -1, TableLookupStatus::NonTable}; return;
		}
		const u32 address = valuePayload(receiver);
		const TableRecord table(*m_heap, address);
		const u32 meta = table.fastMetatable(MM_NEW_INDEX);
		if (!meta && depth < maxTagLoop) {
			result = {valueNil(), slot, TableLookupStatus::Store, address}; return;
		}
		if (valid) {
			bool present;
			if (index < table.arrayCapacity()) present = !isNil(table.values()[index]);
			else {
				if (slot == TABLE_HASH_UNPROBED) slot = table.findNodeIndex(key);
				present = slot >= 0 && !isNil(table.hashBody(table.hashSlots()).nodes[slot].value);
			}
			if (present) { result = {valueNil(), slot, TableLookupStatus::Store, address}; return; }
		}
		if (depth == maxTagLoop) break;
		const Value method = TableRecord(*m_heap, meta).cacheMetamethod(NEW_INDEX_KEY, MM_NEW_INDEX);
		if (isNil(method)) { result = {valueNil(), slot, TableLookupStatus::Store, address}; return; }
		if (valueTagIsFunction(valueTag(method))) {
			result = {method, -1, TableLookupStatus::Invoke, address}; return;
		}
		receiver = method;
		slot = TABLE_HASH_UNPROBED;
	}
	result = {valueNil(), -1, TableLookupStatus::ChainExhausted};
}

int TableRecord::setStringKey(StringId key, const Value& value, int slot) {
	return setHash(valueString(key), value, slot);
}

i32 TableRecord::length(GcHeap& heap, u32 address) noexcept {
	const TableRecord table(heap, address);
	// lj_tab_len / tab_len_slow: array keys here start at 1, so the last
	// array key is its capacity (not LuaJIT's asize-1).
	const auto array = table.values();
	u32 high = array.size(), low = 0;
	if (high && isNil(array.back())) {
		while (high - low > 1) {
			const u32 mid = low + ((high - low) >> 1);
			if (isNil(array[mid - 1])) high = mid; else low = mid;
		}
		return low;
	}
	if (!table.hashSlots()) return high;
	low = high++;
	while (!isNil(table.getInteger(high))) {
		low = high;
		if (high > (INT32_MAX - 2u) / 2u) {
			for (u32 k = 1; k < INT32_MAX; ++k)
				if (isNil(table.getInteger(k))) return k - 1;
			return isNil(table.getInteger(INT32_MAX)) ? INT32_MAX - 1 : INT32_MAX;
		}
		high += high;
	}
	while (high - low > 1) {
		const u32 mid = low + ((high - low) >> 1);
		if (isNil(table.getInteger(mid))) high = mid; else low = mid;
	}
	return low;
}

void TableRecord::clear() {
	m_heap->tableEntriesMoved(m_address);
	const u32 storage = storageBytes(arrayCapacity(), hashSlots());
	if (freeSeparateStorage()) m_heap->arena.shrinkInPlace(m_address - GC_OBJECT_PREFIX, GC_OBJECT_PREFIX + HEADER_BYTES);
	m_heap->budget.resizeRecordCharge(storage, 0u);
	bindHash(0, 0);
	writeHeader(TableHeader::Array, 0);
	writeHeader(TableHeader::ArrayStorage, 0u);
	m_memory->writeRamRecordByte(m_address + TABLE_NOMM_OFFSET, 0xffu);
}

bool TableRecord::loadHashEntry(const HashBody& body, u32 slot, Value& key, Value& value) {
	if (isNil(body.nodes[slot].value)) return false;
	key = body.nodes[slot].key;
	value = body.nodes[slot].value;
	return true;
}

bool TableRecord::loadStoredEntry(size_t slot, Value& key, Value& value) const {
	const auto body = hashBody(hashSlots());
	if (slot >= arrayCapacity()) return loadHashEntry(body, slot - arrayCapacity(), key, value);
	const auto elements = values();
	const auto tag = valueTag(elements[slot]);
	if (tag == ValueTag::Nil) return false;
	key = valueInteger(static_cast<i32>(slot + 1));
	value = valueFromTag(tag, valuePayload(elements[slot]));
	return true;
}

void TableRecord::clearWeakEntries(u32 first, u32 end) {
	const u32 array = arrayCapacity(), hash = hashSlots();
	auto slots = values(array);
	for (u32 slot = first; slot < std::min(array, end); ++slot) {
		const Value value = slots[slot];
		if (m_heap->mayClear(value)) { slots[slot] = valueNil(); m_memory->recordPrivateValueWrite(&slots[slot]); }
	}
	const auto body = hashBody(hash);
	for (u32 slot = std::max(first, array); slot < std::min(array + hash, end); ++slot) {
		const Value value = body.nodes[slot - array].value;
		if (isNil(value)) continue;
		const Value key = body.nodes[slot - array].key;
		if (m_heap->mayClear(key) || m_heap->mayClear(value)) markHashNodeDead(body.storage, slot - array);
	}
}

void TableRecord::nextEntry(const Value& rawAfter, Value& key, Value& value) const {
	if (valueIsNaN(rawAfter)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_NEXT_KEY);
	const Value after = canonicalTableKey(rawAfter);
	const auto body = hashBody(hashSlots());
	u32 position = 0;
	if (!isNil(after)) {
		const u32 index = arraySlot(after);
		if (index < arrayCapacity()) {
			position = index + 1u;
		} else {
			const int nodeIndex = body.count ? body.findNode(after, hashCanonicalTableKey(after) & (body.count - 1u)) : -1;
			if (nodeIndex < 0) {
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_NEXT_KEY);
			}
			position = arrayCapacity() + static_cast<u32>(nodeIndex) + 1u;
		}
	}
	(void)nextStoredEntry(body, position, key, value);
}

u32 TableRecord::nextStoredEntry(u32 position, Value& key, Value& value) const {
	return nextStoredEntry(hashBody(hashSlots()), position, key, value);
}

u32 TableRecord::nextStoredEntry(const HashBody& body, u32 position, Value& key, Value& value) const {
	const u32 array = arrayCapacity();
	const auto elements = values(array);
	for (; position < array; ++position) {
		const auto tag = valueTag(elements[position]);
		if (tag == ValueTag::Nil) continue;
		key = valueInteger(static_cast<i32>(position + 1u));
		value = valueFromTag(tag, valuePayload(elements[position]));
		return position + 1u;
	}
	for (; position < array + body.count; ++position)
		if (loadHashEntry(body, position - array, key, value)) return position + 1u;
	key = valueNil();
	return 0;
}

size_t TableRecord::trackedHeapBytes() const {
	const u32 storage = hashAddress(), array = arrayAddress();
	return m_heap->arena.allocationBytes(m_address - GC_OBJECT_PREFIX)
		+ (array && array != m_address + HEADER_BYTES ? m_heap->arena.allocationBytes(array) : 0u)
		+ (hashMask() && storage != m_address + HEADER_BYTES ? m_heap->arena.allocationBytes(storage) : 0u);
}

} // namespace bmsx
