#include "machine/cpu/table.h"

#include <algorithm>
#include <array>
#include <bit>
#include <cstring>

#include "machine/common/numeric.h"
#include "machine/cpu/errors.h"
#include "machine/cpu/gc_heap.h"

namespace bmsx {

void TableRecord::initialize(size_t array, size_t hash) {
	const u32 kind = static_cast<u32>(ValueTag::Table) | (static_cast<u32>(m_heap->white()) << 8u)
		| (1u << (8u * TABLE_NEW_INDEX_ABSENT_BYTE));
	m_memory->writeRamRecordPair(m_address + static_cast<u32>(TableHeader::Kind), kind, 0u);
	writeHeader(TableHeader::Metatable, 0u);
	m_memory->writeRamRecordPair(m_address + static_cast<u32>(TableHeader::Array), array, hash);
	writeHeader(TableHeader::Free, static_cast<u32>(hash) - 1u);
	initializeArray(arrayAddress(), array, 0);
	initializeHash(hashAddress(), hash);
}

TableRecord TableRecord::copyOwn() const {
	const u32 array = arrayCapacity(), hash = hashSlots();
	const u32 target = m_heap->budget.allocateRecord(HEADER_BYTES, true, sizeof(Value) * array,
		static_cast<u32>(TableHeader::ArrayStorage), valueTable(m_address), valueNil(), valueNil(), HEADER_BYTES + storageBytes(array, hash),
		LuaAllocationMode::Direct, hashStorageBytes(hash), static_cast<u32>(TableHeader::HashStorage));
	TableRecord copy(*m_heap, target);
	const u8* ram = m_memory->ramData();
	copy.copyIntoStorage(copy.arrayAddress(), ram + (arrayAddress() & RAM_RECORD_WORD_MASK), sizeof(Value) * array);
	copy.copyIntoStorage(copy.hashAddress(), ram + (hashAddress() & RAM_RECORD_WORD_MASK), hashStorageBytes(hash));
	const u32 absent = m_memory->readRamRecordByte(m_address + TABLE_NEW_INDEX_ABSENT_BYTE);
	const u32 kind = static_cast<u32>(ValueTag::Table) | (u32{m_heap->white()} << 8u)
		| (absent << (8u * TABLE_NEW_INDEX_ABSENT_BYTE));
	m_memory->writeRamRecordPair(target + static_cast<u32>(TableHeader::Kind), kind, 0u);
	copy.writeHeader(TableHeader::Metatable, 0u);
	m_memory->writeRamRecordPair(target + static_cast<u32>(TableHeader::Array), array, hash);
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
	const u32 kind = static_cast<u32>(ValueTag::Table) | (static_cast<u32>(m_heap->white()) << 8u)
		| (static_cast<u32>(source.newIndexAbsent) << (8u * TABLE_NEW_INDEX_ABSENT_BYTE));
	m_memory->writeRamRecordPair(m_address + static_cast<u32>(TableHeader::Kind), kind, 0u);
	writeHeader(TableHeader::Metatable, 0u);
	m_memory->writeRamRecordPair(m_address + static_cast<u32>(TableHeader::Array), source.arraySize, source.hashSize);
	writeHeader(TableHeader::Free, static_cast<u32>(source.free));
	copyIntoStorage(arrayAddress(), source.array, sizeof(Value) * source.arraySize);
	copyIntoStorage(hashAddress(), source.nodes, hashStorageBytes(source.hashSize));
}

namespace {
// No constant is a table: the marker cannot be a template value.
constexpr Value TEMPLATE_NIL_MARKER = valueFromTag(ValueTag::Table, 0u);
} // namespace

// A string key with a nil value keeps its node (lj_parse.c expr_table marks
// it with the template itself): the marker holds the main slot that a nil
// value would free for the next insertion (insertAbsentHashKey) until
// finishTemplate. Other keys with a nil value are dead nodes, as in LuaJIT.
void TableRecord::setTemplateEntry(std::span<Value> array, std::span<TableNode> nodes, i32& free, Value key, Value value) noexcept {
	const u32 slot = arraySlot(key);
	if (slot < array.size()) {
		array[slot] = value;
		return;
	}
	if (isNil(value) && valueIsString(key)) value = TEMPLATE_NIL_MARKER;
	const RebuildBody body{nullptr, nodes.data(), static_cast<u32>(nodes.size()), 0u};
	const int found = body.findNode(key, hashCanonicalTableKey(key) & (body.count - 1u));
	if (found >= 0) nodes[static_cast<size_t>(found)].value = value;
	else reinsertMapping(array, body, free, key, value);
}

// BMSX nodes keep their key with a nil value (markHashNodeDead), so the nil
// is stored once here instead of replacing a marker on every copy (lj_tab_dup).
u8 TableRecord::finishTemplate(std::span<TableNode> nodes, StringId newIndexKey) noexcept {
	u8 absent = 1u;
	for (TableNode& node : nodes) {
		if (node.value == TEMPLATE_NIL_MARKER) node.value = valueNil();
		else if (!isNil(node.value) && node.key == valueString(newIndexKey)) absent = 0u;
	}
	return absent;
}

i32 TableRecord::templateStringNode(const TableTemplate& source, StringId key) noexcept {
	if (!source.hashSize) return -1;
	const RebuildBody body{nullptr, const_cast<TableNode*>(source.nodes), source.hashSize, 0u};
	return body.findNode(valueString(key), hashCanonicalTableKey(valueString(key)) & (source.hashSize - 1u));
}

void TableRecord::setMetatableAddress(u32 address) {
	m_heap->writeBarrier(m_address, GC_RECORD_LINK);
	writeHeader(TableHeader::Metatable, address);
}

std::span<Value> TableRecord::writableArray(u32 end) {
	const u32 capacity = arrayCapacity();
	if (end > capacity) {
		const u32 hash = hashSlots(), previous = storageBytes(capacity, hash), requested = storageBytes(end, hash);
		const Value owner = valueTable(m_address);
		auto recovery = m_heap->budget.admit(requested - previous, owner);
		if (GcHeap::pacedPhase(m_heap->phase())) m_heap->assistBeforeReservation(storageBytes(end, hash), owner);
		while (resize(end, hash, hash == 0, valueNil(), previous, requested) == HASH_STORE_DECLINED)
			recovery = m_heap->recoverAllocation(recovery, owner);
	}
	m_heap->writeBarrier(m_address, GC_RECORD_LINK);
	return values(std::max(end, capacity));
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


// Node count for a requested number of hash entries: lj_tab.h hsize2hbits.
// LuaJIT never creates a one-node hash part: hsize2hbits(1) is one bit, two
// nodes. That holds for every producer, the parser's TNEW hint as well as
// rehashtab's growth (lj_tab.c), so `{}` followed by `t.a = ...; t.b = ...`
// grows 0 -> 2 -> 4 -> 8 and the second field never rehashes. A one-node
// minimum would add a full resize (allocate, rebuild, free) to every table
// that gets a second hash key, which is what a constructor-then-fill object
// does (measured: one resize per created table in the Pietious boot burst).
// NEWT hints, rehash growth, JIT allocations and fixed-key records all take
// their size from here; keep it the only place that rounds a hash size.
size_t TableRecord::hashCapacity(int hashSize) {
	return hashSize > 0
		? std::max<size_t>(2u, nextPowerOfTwo(static_cast<size_t>(hashSize)))
		: 0;
}

u32 TableRecord::arraySlot(const Value& key) {
	i32 integer;
	return valueToInteger(key, integer) ? arraySlot(integer) : NO_ARRAY_SLOT;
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
	const u32 capacity = hashCapacity(plan.hashEntries), requested = storageBytes(plan.array, capacity);
	if (requested > previous && m_heap->budget.usedBytes() + requested - previous > m_heap->budget.capacity()) return HASH_STORE_DECLINED;
	return resize(plan.array, capacity, plan.pureArrayGrowth && capacity == hash, key, previous, requested);
}

int TableRecord::resize(u32 newArraySize, u32 newHashSize, bool keepHash, Value key, u32 previous, u32 requested) {
	const u32 oldArraySize = arrayCapacity(), oldHashSize = hashSlots(), oldStorage = hashAddress();
	const u32 storage = keepHash ? oldStorage : newHashSize ? m_heap->arena.allocate(hashStorageBytes(newHashSize), true) : 0u;
	if (newHashSize && !storage) return HASH_STORE_DECLINED;
	u32 base = arrayAddress();
	if (newArraySize > oldArraySize) {
		base = base ? m_heap->arena.resizeBacking(base, newArraySize * sizeof(Value)) : m_heap->arena.allocate(newArraySize * sizeof(Value), true);
		if (!base) {
			if (storage && !keepHash) m_heap->arena.free(storage);
			return HASH_STORE_DECLINED;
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
		else if (newArraySize) m_heap->arena.shrinkBacking(base, newArraySize * sizeof(Value));
		else {
			m_heap->arena.free(base);
			writeHeader(TableHeader::ArrayStorage, 0u);
		}
	}
	for (size_t i = 0, n = keepHash ? 0 : oldHashSize; i < n; ++i) {
		if (!isNil(oldValues[i].value)) reinsertMapping(array, body, nextFree, oldValues[i].key, oldValues[i].value);
	}
	const int slot = isNil(key) ? -1 : reinsertMapping(array, body, nextFree, key, valueNil());
	if (nextFree != firstFree) writeHeader(TableHeader::Free, static_cast<u32>(nextFree));
	m_heap->budget.replaceRecord(keepHash ? 0 : oldStorage, previous, requested);
	return slot;
}

void TableRecord::bindHash(size_t hashSize, u32 address) {
	writeHeader(TableHeader::HashStorage, address);
	writeHeader(TableHeader::Hash, static_cast<u32>(hashSize));
	writeHeader(TableHeader::Free, static_cast<u32>(hashSize) - 1u);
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

void TableRecord::freeStorage() {
	const u32 storage = hashAddress();
	if (storage) m_heap->budget.releaseRecord(storage, storageBytes(0, hashSlots()));
	if (const u32 base = arrayAddress()) m_heap->budget.releaseRecord(base, sizeof(Value) * arrayCapacity());
}

void TableRecord::freeRecord() {
	freeStorage();
	m_heap->budget.releaseObject(m_address, HEADER_BYTES);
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
		markHashNodeDead(body.storage, existingIndex, key);
}

void TableRecord::markHashNodeDead(u32 storage, u32 index, Value key) {
	// Only the value tag retires the mapping. next can still use the key.
	m_memory->writeRamRecordByte(storage + (index * HASH_NODE_BYTES) + static_cast<u32>(HashNodeField::ValueTag),
		static_cast<u8>(ValueTag::Nil));
	if (key == valueString(m_heap->newIndexKey)) m_memory->writeRamRecordByte(m_address + TABLE_NEW_INDEX_ABSENT_BYTE, 1u);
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

bool TableRecord::tryAssignIdentity(Value key, Value value) {
	const u32 count = hashSlots();
	if (!count) return isNil(value) && newIndexMetatable() == 0u;
	const auto body = hashBody(count);
	const int slot = body.findNode(key, hashCanonicalTableKey(key) & (count - 1u));
	if (slot < 0) return isNil(value) && newIndexMetatable() == 0u;
	const u32 n = body.storage + (u32(slot) * HASH_NODE_BYTES);
	const bool absent = valueTag(body.nodes[slot].value) == ValueTag::Nil;
	if (absent && newIndexMetatable()) return false;
	if (!isNil(value)) {
		if (absent) m_heap->writeTableEntry(m_address, key, value);
		else m_heap->writeTableValue(m_address, value);
		m_memory->writeRamRecordWord(n + u32(HashNodeField::ValueWord), valuePayload(value));
	}
	m_memory->writeRamRecordByte(n + u32(HashNodeField::ValueTag), static_cast<u8>(valueTag(value)));
	return true;
}

void TableRecord::set(const Value& key, const Value& value) {
	setOwn<LuaAllocationMode::Direct>(key, value, TABLE_HASH_UNPROBED);
}

int TableRecord::assignScheduled(Value key, Value value, int slot) {
	return setOwn<LuaAllocationMode::Scheduled>(key, value, slot);
}

bool TableRecord::resumeAssignment(Value key, Value value) {
	return setOwn<LuaAllocationMode::Retry>(key, value, TABLE_HASH_UNPROBED) != HASH_STORE_DECLINED;
}

template <LuaAllocationMode Mode>
int TableRecord::setOwn(Value rawKey, Value value, int slot) {
	if (isNil(rawKey)) throw LuaExecutionError(LUA_FAULT_REASON_INDEX_NIL);
	if (valueIsNaN(rawKey)) throw LuaExecutionError(LUA_FAULT_REASON_INDEX_NAN);
	const Value key = canonicalTableKey(rawKey);
	const u32 index = arraySlot(key);
	const u32 array = arrayCapacity();
	if (index < array) {
		setArraySlot(index, value);
		return -1;
	}
	const bool present = !isNil(value);
	if (!present) {
		removeFromHash(key, slot);
		slot = -1;
	} else {
		slot = assignHash<Mode>(key, value, slot);
		if (slot == HASH_STORE_DECLINED) return slot;
	}
	return slot;
}

int TableRecord::setHash(Value key, Value value, int slot) {
	if (isNil(value)) {
		removeFromHash(key, slot);
		return -1;
	}
	return assignHash<LuaAllocationMode::Direct>(key, value, slot);
}

Value* TableRecord::newKey(GcHeap* heap, u32 address, const Value* key) {
	TableRecord table(*heap, address);
	const u32 count = table.hashSlots();
	return table.newKey(table.hashBody(count), hashCanonicalTableKey(*key) & (count - 1u), *key);
}

Value* TableRecord::newKey(const HashBody& body, u32 home, Value key) {
	int node = body.count ? insertHashWithoutGrowth(body, home, key) : -1;
	if (node < 0) {
		node = growForNewKey(key);
		if (node == HASH_STORE_DECLINED) return nullptr;
	}
	if (key == valueString(m_heap->newIndexKey)) m_memory->writeRamRecordByte(m_address + TABLE_NEW_INDEX_ABSENT_BYTE, 0u);
	// lj_gc_anybarriert. No collection occurs between NEWREF and HSTORE.
	m_heap->writeBarrier(m_address, GC_RECORD_LINK);
	return node < 0 ? values(arrayCapacity()).data() + arraySlot(asInteger(key))
		: &hashBody(hashSlots()).nodes[node].value;
}

template <LuaAllocationMode Mode>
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
	return assignProbedHash<Mode>(body, home, nodeIndex, key, value);
}

template <LuaAllocationMode Mode>
int TableRecord::assignProbedHash(const HashBody& body, u32 home, int nodeIndex, Value key, Value value) {
	if (nodeIndex >= 0) {
		u8* node = reinterpret_cast<u8*>(&body.nodes[nodeIndex]);
		if (node[u32(HashNodeField::ValueTag)] == u8(ValueTag::Nil)) {
			if (key == valueString(m_heap->newIndexKey)) m_memory->writeRamRecordByte(m_address + TABLE_NEW_INDEX_ABSENT_BYTE, 0u);
			m_heap->writeBarrier(m_address, GC_RECORD_LINK);
		}
		overwriteNode(node, value);
		return nodeIndex;
	}
	Value* slot = newKey(body, home, key);
	if (!slot) {
		if constexpr (Mode != LuaAllocationMode::Direct) return HASH_STORE_DECLINED;
		auto recovery = LuaAllocationRecovery::CurrentOrFresh;
		do {
			recovery = m_heap->recoverAllocation(recovery, valueTable(m_address), key, value);
			slot = newKey(m_heap, m_address, &key);
		} while (!slot);
	}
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

Value TableRecord::metatableField(StringId key) const {
	const u32 address = metatableAddress();
	return address != 0u ? TableRecord(*m_heap, address).getStringKey(key) : valueNil();
}

u32 TableRecord::newIndexMetatable() const {
	const u32 meta = metatableAddress();
	return meta != 0u && m_memory->readRamRecordByte(meta + TABLE_NEW_INDEX_ABSENT_BYTE) == 1u ? 0u : meta;
}

// Limit metamethod dispatches, not hash probes. The last forwarded table
// can still supply an own value (Lua 5.5 luaV_finishget/luaV_finishset).
static constexpr unsigned maxTagLoop = 2000;

void TableRecord::resolveIndex(GcHeap& heap, Value receiver, Value key, TableLookupResult& result) {
	if (valueIsTable(receiver)) {
		const TableRecord table(heap, valuePayload(receiver));
		const Value own = valueIsString(key) ? table.getStringKey(asStringId(key)) : table.get(key);
		if (!isNil(own) || !table.metatableAddress()) {
			result = {own, -1, TableLookupStatus::Resolved, table.address()};
			return;
		}
	}
	finishIndex(heap, receiver, key, result);
}

// The issuing read has already probed its receiver. Only forwarded tables
// require another raw lookup. A Lua call receives the receiver it was found on.
void TableRecord::finishIndex(GcHeap& heap, Value receiver, Value key, TableLookupResult& result) {
	const bool string = valueIsString(key);
	const Value canonical = canonicalTableKey(key);
	const bool valid = !isNil(canonical) && !valueIsNaN(canonical);
	for (unsigned depth = 0; depth < maxTagLoop; ++depth) {
		const u32 address = valuePayload(receiver);
		Value method;
		if (valueIsTable(receiver)) {
			method = TableRecord(heap, address).metatableField(heap.indexKey);
			if (isNil(method)) {
				result = {valueNil(), -1, TableLookupStatus::Resolved, address};
				return;
			}
		} else if (valueIsString(receiver) && !isNil(heap.stringIndexTable)) method = heap.stringIndexTable;
		else { result = {receiver, -1, TableLookupStatus::NonTable}; return; }
		if (valueIsClosure(method) || valueIsBuiltinFunction(method)) {
			result = {method, -1, TableLookupStatus::Invoke, address};
			return;
		}
		receiver = method;
		if (valueIsTable(receiver)) {
			const TableRecord table(heap, valuePayload(receiver));
			const Value own = string ? table.getStringKey(asStringId(key)) : valid ? table.getCanonical(canonical) : valueNil();
			if (!isNil(own)) { result = {own, -1, TableLookupStatus::Resolved, table.address()}; return; }
		}
	}
	result = {valueNil(), -1, TableLookupStatus::ChainExhausted};
}

template <typename Lookup>
void TableRecord::resolveAssignmentChain(GcHeap& heap, Value receiver, TableLookupResult& result, i32 slot, Lookup&& lookup) {
	for (unsigned depth = 0;; ++depth) {
		if (!valueIsTable(receiver)) {
			if (depth == maxTagLoop) break;
			result = {receiver, -1, TableLookupStatus::NonTable}; return;
		}
		const u32 address = valuePayload(receiver);
		const TableRecord table(heap, address);
		const u32 meta = table.newIndexMetatable();
		if ((!meta && depth < maxTagLoop) || lookup(table, slot)) {
			result = {valueNil(), slot, TableLookupStatus::Store, address}; return;
		}
		if (depth == maxTagLoop) break;
		const Value method = TableRecord(heap, meta).getStringKey(heap.newIndexKey);
		if (isNil(method)) { result = {valueNil(), slot, TableLookupStatus::Store, address}; return; }
		if (valueIsClosure(method) || valueIsBuiltinFunction(method)) {
			result = {method, -1, TableLookupStatus::Invoke, address}; return;
		}
		receiver = method;
		slot = TABLE_HASH_UNPROBED;
	}
	result = {valueNil(), -1, TableLookupStatus::ChainExhausted};
}

void TableRecord::resolveAssignment(Value rawKey, TableLookupResult& result) const {
	if (valueIsString(rawKey)) { resolveStringAssignment(asStringId(rawKey), result); return; }
	const Value key = canonicalTableKey(rawKey);
	const bool miss = isNil(key) || valueIsNaN(key);
	resolveAssignmentChain(*m_heap, valueTable(m_address), result, TABLE_HASH_UNPROBED, [key, miss](const TableRecord& table, int&) {
		return !miss && !isNil(table.getCanonical(key));
	});
}

void TableRecord::resolveStringAssignment(StringId key, TableLookupResult& result, i32 ownSlot) const {
	resolveAssignmentChain(*m_heap, valueTable(m_address), result, ownSlot, [key](const TableRecord& table, int& slot) {
		const u32 count = table.hashSlots();
		if (count == 0u) { slot = -1; return false; }
		const auto body = table.hashBody(count);
		if (slot == TABLE_HASH_UNPROBED) slot = body.findNode(valueString(key), hashCanonicalTableKey(valueString(key)) & (count - 1u));
		return slot >= 0 && valueTag(body.nodes[slot].value) != ValueTag::Nil;
	});
}

int TableRecord::setStringKey(StringId key, const Value& value, int slot) {
	return setHash(valueString(key), value, slot);
}

i32 TableRecord::length(const TableRecord* table) noexcept {
	// lj_tab_len / tab_len_slow: array keys here start at 1, so the last
	// array key is its capacity (not LuaJIT's asize-1).
	const auto array = table->values();
	u32 high = array.size(), low = 0;
	if (high && isNil(array.back())) {
		while (high - low > 1) {
			const u32 mid = low + ((high - low) >> 1);
			if (isNil(array[mid - 1])) high = mid; else low = mid;
		}
		return low;
	}
	if (!table->hashSlots()) return high;
	low = high++;
	while (!isNil(table->getInteger(high))) {
		low = high;
		if (high > (INT32_MAX - 2u) / 2u) {
			for (u32 k = 1; k < INT32_MAX; ++k)
				if (isNil(table->getInteger(k))) return k - 1;
			return isNil(table->getInteger(INT32_MAX)) ? INT32_MAX - 1 : INT32_MAX;
		}
		high += high;
	}
	while (high - low > 1) {
		const u32 mid = low + ((high - low) >> 1);
		if (isNil(table->getInteger(mid))) high = mid; else low = mid;
	}
	return low;
}

void TableRecord::clear() {
	m_heap->tableEntriesMoved(m_address);
	freeStorage();
	bindHash(0, 0);
	writeHeader(TableHeader::Array, 0);
	writeHeader(TableHeader::ArrayStorage, 0u);
	m_memory->writeRamRecordByte(m_address + TABLE_NEW_INDEX_ABSENT_BYTE, 1u);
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
		if (m_heap->mayClear(key) || m_heap->mayClear(value)) markHashNodeDead(body.storage, slot - array, key);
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
	const u32 storage = hashAddress();
	return m_heap->arena.allocationBytes(m_address - GC_OBJECT_PREFIX)
		+ (arrayAddress() ? m_heap->arena.allocationBytes(arrayAddress()) : 0u)
		+ (storage != 0u ? m_heap->arena.allocationBytes(storage) : 0u);
}

} // namespace bmsx
