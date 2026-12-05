#include "machine/cpu/table.h"

#include <algorithm>
#include <array>
#include <bit>
#include <cstring>

#include "common/count_nonzero.h"
#include "machine/common/numeric.h"
#include "machine/cpu/errors.h"
#include "machine/cpu/gc_heap.h"

namespace bmsx {

namespace {
constexpr int32_t kTableHashNextEnd = -1;
// A reserved hash slot charges two language Values, not its collision link.
constexpr u32 kHashSlotBudgetBytes = 10u;
} // namespace

void TableRecord::initialize(size_t array, size_t hash) {
	const u32 kind = static_cast<u32>(ValueTag::Table) | (static_cast<u32>(m_heap->white()) << 8u)
		| (1u << (8u * TABLE_NEW_INDEX_ABSENT_BYTE));
	m_memory->writeRamRecordPair(m_address + static_cast<u32>(TableHeader::Kind), kind, 0u);
	writeHeader(TableHeader::Metatable, 0u);
	m_memory->writeRamRecordPair(m_address + static_cast<u32>(TableHeader::Array), array, hash);
	m_memory->writeRamRecordPair(m_address + static_cast<u32>(TableHeader::Length), 0u, static_cast<u32>(hash) - 1u);
	initializeArray(arrayAddress(), array, 0);
	initializeHash(hashAddress(), hash);
}

TableRecord TableRecord::copyOwn() const {
	const u32 array = arrayCapacity(), hash = hashSlots();
	const u32 target = m_heap->budget.allocateRecord(HEADER_BYTES, true, 5u * array,
		static_cast<u32>(TableHeader::ArrayStorage), valueTable(m_address), valueNil(), valueNil(), HEADER_CHARGE + allocationCharge(array, hash),
		LuaAllocationMode::Direct, hashStorageBytes(hash), static_cast<u32>(TableHeader::HashStorage));
	TableRecord copy(*m_heap, target);
	const auto copyStorage = [&](u32 target, u32 source, u32 bytes) {
		if (!bytes) return;
		const u32 dst = target & RAM_RECORD_WORD_MASK, src = source & RAM_RECORD_WORD_MASK;
		std::memcpy(m_memory->ramData() + dst, m_memory->ramData() + src, bytes);
		m_memory->invalidateRamWrite(dst, bytes);
	};
	copyStorage(copy.arrayAddress(), arrayAddress(), 5u * array);
	copyStorage(copy.hashAddress(), hashAddress(), hashStorageBytes(hash));
	const u32 absent = m_memory->readRamRecordByte(m_address + TABLE_NEW_INDEX_ABSENT_BYTE);
	const u32 kind = static_cast<u32>(ValueTag::Table) | (u32{m_heap->white()} << 8u)
		| (absent << (8u * TABLE_NEW_INDEX_ABSENT_BYTE));
	m_memory->writeRamRecordPair(target + static_cast<u32>(TableHeader::Kind), kind, 0u);
	copy.writeHeader(TableHeader::Metatable, 0u);
	m_memory->writeRamRecordPair(target + static_cast<u32>(TableHeader::Array), array, hash);
	m_memory->writeRamRecordPair(target + static_cast<u32>(TableHeader::Length), lengthHint(), readHeader(TableHeader::Free));
	m_heap->publishObject(target);
	return copy;
}

void TableRecord::setMetatableAddress(u32 address) {
	m_heap->writeBarrier(m_address, GC_RECORD_LINK);
	writeHeader(TableHeader::Metatable, address);
}

ValueSpan TableRecord::writableArray(u32 end) {
	const u32 capacity = arrayCapacity();
	if (end > capacity) {
		const u32 hash = hashSlots(), previous = allocationCharge(capacity, hash), requested = allocationCharge(end, hash);
		const Value owner = valueTable(m_address);
		auto recovery = m_heap->budget.admit(requested - previous, owner);
		if (GcHeap::pacedPhase(m_heap->phase())) m_heap->assistBeforeReservation(storageBytes(end, hash), owner);
		while (resize(end, hash, hash == 0, valueNil(), valueNil(), previous, requested) == HASH_STORE_DECLINED)
			recovery = m_heap->recoverAllocation(recovery, owner);
	}
	m_heap->writeBarrier(m_address, GC_RECORD_LINK);
	return values(std::max(end, capacity));
}

void TableRecord::setArraySlot(size_t slot, const Value& value) {
	m_heap->writeTableValue(m_address, value);
	values().set(slot, value);
	updateLengthHint(slot, !isNil(value));
}

u32 TableRecord::storageBytes(size_t arraySize, size_t hashSize) {
	return static_cast<u32>(5u * arraySize + hashStorageBytes(hashSize));
}

u32 TableRecord::allocationCharge(size_t arraySize, size_t hashSize) {
	return static_cast<u32>(5u * arraySize + kHashSlotBudgetBytes * hashSize);
}

size_t TableRecord::hashCapacity(int hashSize) {
	return hashSize > 0
		? nextPowerOfTwo(static_cast<size_t>(hashSize))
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
int TableRecord::HashStorage<BulkWrite>::findNode(const Value& key, u32 home) const {
	const auto tag = valueTag(key);
	const u32 payload = valuePayload(key);
	int index = static_cast<int>(home);
	while (index >= 0) {
		const u32 slot = static_cast<u32>(index);
		if (slots.tag(slot) == tag && slots.word(slot) == payload) return index;
		index = next(slot);
	}
	return -1;
}

template<bool BulkWrite>
inline int TableRecord::HashStorage<BulkWrite>::scanStringNodes(StringId key, i32& node, u32& available) const {
	while (node >= 0 && available != 0u) {
		const i32 slot = node;
		--available;
		if (matchesString(slot, key)) {
			node = -1;
			return slot;
		}
		node = next(slot);
	}
	return -1;
}

template<bool BulkWrite>
inline int TableRecord::HashStorage<BulkWrite>::findString(StringId key, u32 home) const {
	i32 node = static_cast<i32>(home);
	u32 remaining = count;
	const int slot = scanStringNodes(key, node, remaining);

	return slot;
}

template<bool BulkWrite>
int TableRecord::HashStorage<BulkWrite>::findFreeIndex(int first) const {
	for (int i = first; i >= 0; --i) {
		const u32 keySlot = static_cast<u32>(i);
		if (slots.tag(keySlot) == ValueTag::Nil) {
			return i;
		}
	}
	return -1;
}

// LuaJIT rehashtab: count the population in power-of-two bands only when
// insertion runs out of nodes. BLua32's first array slot is key 1, not 0.
TableRecord::ResizePlan TableRecord::planRehash(Value key) const {
	const u32 array = arrayCapacity(), hash = hashSlots(), added = valueIsInteger(key) ? arraySlot(asInteger(key)) : NO_ARRAY_SLOT;
	if (!array && !hash)
		return {added == 0 ? 1u : 0u, added != 0 ? 1u : 0u, added == 0};

	std::array<u32, 32> bins{};
	u32 integers = 0;
	const u8* tags = values(array).tags();
	for (u32 start = 0, bin = 0; start < array; ++bin) {
		const u32 end = std::min(array, 1u << bin);
		bins[bin] = countNonzeroBytes(tags + start, end - start);
		integers += bins[bin];
		start = end;
	}
	const u32 arrayLive = integers;
	u32 total = arrayLive + 1u;
	const auto nodes = hashBody(hash).slots;
	for (u32 i = 0; i < hash; ++i) {
		if (nodes.tag(hash + i) == ValueTag::Nil) continue;
		++total;
		if (nodes.tag(i) != ValueTag::Integer) continue;
		const u32 slot = arraySlot(static_cast<i32>(nodes.word(i)));
		if (slot == NO_ARRAY_SLOT) continue;
		++bins[std::bit_width(slot)]; ++integers;
	}
	if (added != NO_ARRAY_SLOT) { ++bins[std::bit_width(added)]; ++integers; }
	u32 size = 0, kept = 0;
	for (u32 bin = 0, sum = 0; sum < integers && integers > (1u << bin) / 2u; ++bin) {
		sum += bins[bin];
		if (sum > (1u << bin) / 2u) { size = 1u << bin; kept = sum; }
	}
	// A pure array growth can retain its hash under guest RAM pressure.
	return {size, total - kept, size > array && added < size && kept == arrayLive + 1u};
}

template <LuaAllocationMode Mode>
int TableRecord::insertHashWithAdmission(Value key, Value value, u8 extraHashSlots) {
	auto& budget = m_heap->budget;
	const u32 array = arrayCapacity(), hash = hashSlots();
	const u32 previous = allocationCharge(array, hash);
	const Value owner = valueTable(m_address);
	auto recovery = LuaAllocationRecovery::CurrentOrFresh;
	for (;;) {
		const auto plan = planRehash(key);
		const u32 minimum = hashCapacity(plan.hashEntries);
		u32 capacity = extraHashSlots ? hashCapacity(plan.hashEntries + extraHashSlots) : minimum;
		for (;;) {
			const bool keepHash = plan.pureArrayGrowth && capacity == hash;
			const u32 requested = allocationCharge(plan.array, capacity);
			if (requested <= previous || (Mode == LuaAllocationMode::Retry || recovery != LuaAllocationRecovery::CurrentOrFresh
				? budget.usedBytes() + requested - previous <= budget.capacity()
				: budget.prepareAllocation(requested - previous, owner, key, value))) {
				if constexpr (Mode != LuaAllocationMode::Retry)
					if (GcHeap::pacedPhase(m_heap->phase()))
						m_heap->assistBeforeReservation(storageBytes(plan.array > array ? plan.array : 0u, keepHash ? 0u : capacity), owner, key, value);
				const int slot = resize(plan.array, capacity, keepHash, key, value, previous, requested);
				if (slot != HASH_STORE_DECLINED) return slot;
			}
			if (capacity == minimum) break;
			capacity = minimum;
		}
		extraHashSlots = 0;
		if constexpr (Mode != LuaAllocationMode::Direct) return HASH_STORE_DECLINED;
		recovery = m_heap->recoverAllocation(recovery, owner, key, value);
		if (hash) { // GC can clear the value at this key's home.
			const int slot = insertHashWithoutGrowth(hashBody(hash), hashCanonicalTableKey(key) & (hash - 1u), key, value);
			if (slot >= 0) return slot;
		}
	}
}

int TableRecord::resize(u32 newArraySize, u32 newHashSize, bool keepHash, Value key, Value value, u32 previous, u32 requested) {
	const u32 oldArraySize = arrayCapacity(), oldHashSize = hashSlots(), oldStorage = hashAddress();
	const u32 storage = keepHash ? oldStorage : newHashSize ? m_heap->arena.allocate(hashStorageBytes(newHashSize), true) : 0u;
	if (newHashSize && !storage) return HASH_STORE_DECLINED;
	u32 base = arrayAddress();
	if (newArraySize > oldArraySize) {
		base = base ? m_heap->arena.resizeBacking(base, newArraySize * 5u) : m_heap->arena.allocate(newArraySize * 5u, true);
		if (!base) {
			if (storage && !keepHash) m_heap->arena.free(storage);
			return HASH_STORE_DECLINED;
		}
	}
	// Both extents are admitted. No allocation, guest call or grant boundary
	// can intervene while the old live entries move into their new positions.
	m_heap->tableEntriesMoved(m_address);
	const auto oldValues = hashBodyAt(oldStorage, oldHashSize).slots;
	const auto body = hashBodyAt<true>(storage, newHashSize);
	writeHeader(TableHeader::Array, newArraySize);
	writeHeader(TableHeader::ArrayStorage, base);
	if (!keepHash) { bindHash(newHashSize, storage); initializeHash(storage, newHashSize); }
	const int firstFree = static_cast<int>(newHashSize) - 1;
	int nextFree = firstFree;
	ValueSpan array(*m_memory, base, base + newArraySize * 4u, newArraySize);
	if (oldArraySize != newArraySize) {
		const ConstValueSpan oldArray(*m_memory, base, base + oldArraySize * 4u, oldArraySize);
		for (size_t i = newArraySize; i < oldArraySize; ++i) {
			if (oldArray.tag(i) != ValueTag::Nil) reinsertMapping(array, body, nextFree, valueInteger(static_cast<i32>(i + 1)), oldArray.get(i));
		}
		const u32 keep = std::min(oldArraySize, newArraySize);
		std::memmove(array.tags(), oldArray.tags(), keep);
		if (newArraySize) {
			initializeArray(base, newArraySize, keep);
			if (newArraySize < oldArraySize) m_heap->arena.shrinkBacking(base, newArraySize * 5u);
		} else {
			m_heap->arena.free(base);
			writeHeader(TableHeader::ArrayStorage, 0u);
		}
	}
	for (size_t i = 0, n = keepHash ? 0 : oldHashSize; i < n; ++i) {
		if (oldValues.tag(oldHashSize + i) != ValueTag::Nil) reinsertMapping(array, body, nextFree, oldValues.get(i), oldValues.get(oldHashSize + i));
	}
	const int slot = isNil(key) ? -1 : reinsertMapping(array, body, nextFree, key, value);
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
	if (!capacity) return;
	const u32 tags = (address & RAM_RECORD_WORD_MASK) + capacity * 4u;
	u8* first = m_memory->ramData() + tags;
	std::fill(first + retained, first + capacity, static_cast<u8>(ValueTag::Nil));
	// Retained tags were moved into this plane; nil payloads have no meaning.
	m_memory->invalidateRamWrite(tags, capacity);
}

void TableRecord::initializeHash(u32 address, u32 count) {
	if (!count) return;
	const u32 base = address & RAM_RECORD_WORD_MASK;
	u8* nodes = m_memory->ramData() + base;
	for (u32 i = 0; i < count; ++i, nodes += HASH_NODE_BYTES) {
		writeLE32(nodes + static_cast<u32>(HashNodeField::KeyTag), 0u);
		writeLE32(nodes + static_cast<u32>(HashNodeField::Link), static_cast<u32>(kTableHashNextEnd));
	}
	m_memory->invalidateRamWrite(base, hashStorageBytes(count));
}

void TableRecord::freeStorage() {
	const u32 storage = hashAddress();
	if (storage) m_heap->budget.releaseRecord(storage, allocationCharge(0, hashSlots()));
	if (const u32 base = arrayAddress()) m_heap->budget.releaseRecord(base, 5u * arrayCapacity());
}

void TableRecord::freeRecord() {
	freeStorage();
	m_heap->budget.releaseObject(m_address, HEADER_CHARGE);
}

namespace {
// Ordinary insertion and rebuild share the chained hash mutation algorithm.
// Fresh fixed-key records can place all homes before their collision nodes.
template <typename Body, typename TakeFree, typename Move>
int insertAbsentHashKey(const Body& body, u32 mainSlot, const Value& key, const Value& value,
	TakeFree takeFree, Move move) noexcept {
	const auto& slots = body.slots;
	const u32 count = body.count;
	const int mainIndex = static_cast<int>(mainSlot);
	const u32 keySlot = mainSlot, valueSlot = keySlot + count;
	if (slots.tag(valueSlot) == ValueTag::Nil) {
		slots.set(keySlot, key);
		slots.set(valueSlot, value);
		return mainIndex;
	}
	const int freeIndex = takeFree();
	if (freeIndex < 0) return -1;
	const Value mainKey = slots.get(keySlot);
	const u32 freeSlot = static_cast<u32>(freeIndex), freeKey = freeSlot;
	const int mainIndexOfOccupied = static_cast<int>(hashCanonicalTableKey(mainKey) & (count - 1u));
	if (mainIndexOfOccupied != mainIndex) {
		move();
		slots.set(freeKey, mainKey);
		slots.set(freeKey + count, slots.get(valueSlot));
		body.setNext(freeSlot, body.next(mainSlot));
		int prev = mainIndexOfOccupied;
		for (u32 remaining = count; remaining != 0u; --remaining) {
			const int next = body.next(static_cast<u32>(prev));
			if (next == mainIndex || next < 0) break;
			prev = next;
		}
		body.setNext(static_cast<u32>(prev), freeIndex);
		slots.set(keySlot, key);
		slots.set(valueSlot, value);
		body.setNext(mainSlot, kTableHashNextEnd);
		return mainIndex;
	}
	slots.set(freeKey, key);
	slots.set(freeKey + count, value);
	body.setNext(freeSlot, body.next(mainSlot));
	body.setNext(mainSlot, freeIndex);
	return freeIndex;
}

} // namespace

// The resize owns the destination layout and has already invalidated the
// collector's scan cursor. Only the triggering assignment installs new edges.
int TableRecord::reinsertMapping(ValueSpan& array, const RebuildBody& body, int& nextFree, Value key, Value value) noexcept {
	if (valueIsInteger(key)) {
		const u32 index = arraySlot(asInteger(key));
		if (index < array.size()) {
			array.set(index, value);
			return -1;
		}
	}
	const u32 home = hashCanonicalTableKey(key) & (body.count - 1u);
	return insertAbsentHashKey(body, home, key, value, [&] {
		const int free = body.findFreeIndex(nextFree);
		nextFree = free - (free >= 0);
		return free;
	}, [] {});
}

int TableRecord::insertHashWithoutGrowth(const HashBody& body, u32 home, const Value& key, const Value& value) noexcept {
	return insertAbsentHashKey(body, home, key, value, [&] {
		const int available = body.findFreeIndex(hashFree());
		writeHeader(TableHeader::Free, static_cast<u32>(available < 0 ? -1 : available - 1));
		return available;
	},
		[this] { m_heap->tableEntriesMoved(m_address); });
}

TableConstructorLayout TableRecord::planStringRecord(std::span<const StringId> keys) noexcept {
	const u32 count = static_cast<u32>(hashCapacity(static_cast<int>(keys.size())));
	TableConstructorLayout layout;
	std::array<u8, TABLE_RECORD_FIELDS_MAX> homes;
	for (u32 field = 0; field < keys.size(); ++field) {
		homes[field] = static_cast<u8>(hashCanonicalTableKey(valueString(keys[field])) & (count - 1u));
		layout.homes |= static_cast<u8>(1u << homes[field]);
	}
	u32 available = ((1u << count) - 1u) & ~static_cast<u32>(layout.homes);
	for (u32 field = 0; field < keys.size(); ++field) {
		auto& head = layout.nodes[homes[field]];
		if (head.field < 0) {
			head.field = static_cast<i8>(field);
		} else {
			const u32 slot = std::countr_zero(available);
			available &= available - 1u;
			layout.nodes[slot] = {.field = static_cast<i8>(field), .next = head.next};
			head.next = static_cast<i8>(slot);
		}
	}
	return layout;
}

void TableRecord::fillStringRecord(const TableConstructorLayout& layout, std::span<const StringId> keys,
	std::span<const Value> values) noexcept {
	const auto body = hashBody<true>(hashSlots());
	bool present = false;
	for (u32 homes = layout.homes; homes; homes &= homes - 1u) {
		const u32 home = std::countr_zero(homes);
		i32 previous = -1;
		for (i32 source = static_cast<i32>(home); source >= 0; source = layout.nodes[source].next) {
			const auto field = static_cast<u32>(layout.nodes[source].field);
			if (isNil(values[field])) continue;
			// The first live member owns its hash home. Later members keep
			// their fixed collision slots; skipped nodes remain truly free.
			const u32 slot = previous < 0 ? home : static_cast<u32>(source);
			if (previous >= 0) body.setNext(static_cast<u32>(previous), static_cast<i32>(slot));
			const StringId key = keys[field];
			body.slots.set(slot, valueString(key));
			body.slots.set(slot + body.count, values[field]);
			if (key == m_heap->newIndexKey) m_memory->writeRamRecordByte(m_address + TABLE_NEW_INDEX_ABSENT_BYTE, 0u);
			previous = static_cast<i32>(slot);
			present = true;
		}
	}
	// Keep the initial free cursor: it can discover every omitted node, also
	// above the collision slots used by this particular value combination.
	if (present) {
		m_memory->invalidateRamWrite(body.storage & RAM_RECORD_WORD_MASK, hashStorageBytes(body.count));
		m_heap->writeBarrier(m_address, GC_RECORD_LINK);
	}
}

void TableRecord::removeFromHash(const Value& key, int slot) {
	const int existingIndex = slot == TABLE_HASH_UNPROBED ? findNodeIndex(key) : slot;
	if (existingIndex < 0) return;
	const auto body = hashBody(hashSlots());
	if (body.slots.tag(existingIndex + body.count) != ValueTag::Nil)
		markHashNodeDead(body.storage, existingIndex, key);
}

void TableRecord::markHashNodeDead(u32 storage, u32 index, Value key) {
	// Only the value tag retires the mapping. next can still use the key.
	m_memory->writeRamRecordByte(storage + (index << HASH_NODE_SHIFT) + static_cast<u32>(HashNodeField::ValueTag),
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
	if (index < arrayCapacity()) return values().get(index);
	return getHash(key);
}

Value TableRecord::getHash(const Value& key) const {
	const u32 count = hashSlots();
	if (count == 0u) return valueNil();
	const auto body = hashBody(count);
	const int index = body.findNode(key, hashCanonicalTableKey(key) & (count - 1u));
	return index < 0 ? valueNil() : body.slots.get(count + static_cast<u32>(index));
}

bool TableRecord::tryAssignIdentity(Value key, Value value) {
	const u32 count = hashSlots();
	if (!count) return isNil(value) && newIndexMetatable() == 0u;
	const auto body = hashBody(count);
	const int slot = body.findNode(key, hashCanonicalTableKey(key) & (count - 1u));
	if (slot < 0) return isNil(value) && newIndexMetatable() == 0u;
	const u32 n = body.storage + (u32(slot) << HASH_NODE_SHIFT);
	const bool absent = body.slots.tag(slot + count) == ValueTag::Nil;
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
	setOwn<LuaAllocationMode::Direct>(key, value, TABLE_HASH_UNPROBED, 0);
}

int TableRecord::assignScheduled(Value key, Value value, int slot, u8 extraHashSlots) {
	return setOwn<LuaAllocationMode::Scheduled>(key, value, slot, extraHashSlots);
}

bool TableRecord::resumeAssignment(Value key, Value value, u8 extraHashSlots) {
	return setOwn<LuaAllocationMode::Retry>(key, value, TABLE_HASH_UNPROBED, extraHashSlots) != HASH_STORE_DECLINED;
}

template <LuaAllocationMode Mode>
int TableRecord::setOwn(Value rawKey, Value value, int slot, u8 extraHashSlots) {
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
		slot = assignHash<Mode>(key, value, slot, extraHashSlots);
		if (slot == HASH_STORE_DECLINED) return slot;
	}
	if (index != NO_ARRAY_SLOT) updateLengthHint(index, present);
	return slot;
}

int TableRecord::setHash(Value key, Value value, int slot, u8 extraHashSlots) {
	if (isNil(value)) {
		removeFromHash(key, slot);
		return -1;
	}
	return assignHash<LuaAllocationMode::Direct>(key, value, slot, extraHashSlots);
}

void TableRecord::publishHashInsertion(Value key, Value value) {
	if (key == valueString(m_heap->newIndexKey)) m_memory->writeRamRecordByte(m_address + TABLE_NEW_INDEX_ABSENT_BYTE, 0u);
	m_heap->writeTableEntry(m_address, key, value);
}

template <LuaAllocationMode Mode>
int TableRecord::assignHash(Value key, Value value, int nodeIndex, u8 extraHashSlots) {
	const u32 count = hashSlots();
	const auto body = hashBody(count);
	const u32 home = hashCanonicalTableKey(key) & (count - 1u);
	if (nodeIndex == TABLE_HASH_UNPROBED) {
		nodeIndex = -1;
		if (count != 0u) {
			nodeIndex = valueIsString(key) ? body.findString(asStringId(key), home) : body.findNode(key, home);
		}
	}
	return assignProbedHash<Mode>(body, home, nodeIndex, key, value, extraHashSlots);
}

template <LuaAllocationMode Mode>
int TableRecord::assignProbedHash(const HashBody& body, u32 home, int nodeIndex, Value key, Value value, u8 extraHashSlots) {
	const u32 count = body.count;
	if (nodeIndex >= 0) {
		const u32 valueSlot = static_cast<u32>(nodeIndex) + count;
		const auto prior = body.slots.tag(valueSlot);
		if (prior != ValueTag::Nil) {
			m_heap->writeTableValue(m_address, value);
			body.slots.set(valueSlot, value);
			return nodeIndex;
		}
	}

	if (count != 0u) {
		if (nodeIndex >= 0) {
			const u32 slot = static_cast<u32>(nodeIndex);
			body.slots.set(slot + count, value);
		} else nodeIndex = insertHashWithoutGrowth(body, home, key, value);
		if (nodeIndex >= 0) {
			publishHashInsertion(key, value);
			return nodeIndex;
		}
	}
	nodeIndex = insertHashWithAdmission<Mode>(key, value, extraHashSlots);
	if (nodeIndex == HASH_STORE_DECLINED) return nodeIndex;
	// Relocation invalidates a suspended collector cursor in resize().
	// Already visited edges retain their colors; only the insertion is new.
	publishHashInsertion(key, value);
	return nodeIndex;
}

Value TableRecord::getInteger(int indexValue) const {
	const u32 index = arraySlot(indexValue);
	if (index < arrayCapacity()) return values().get(index);
	return getHash(valueInteger(indexValue));
}

void TableRecord::setInteger(int indexValue, const Value& value) {
	const u32 index = arraySlot(indexValue), array = arrayCapacity();
	if (index < array) {
		setArraySlot(index, value);
		return;
	}
	const bool present = !isNil(value);
	setHash(valueInteger(indexValue), value);
	if (index != NO_ARRAY_SLOT) updateLengthHint(index, present);
}

Value TableRecord::getStringKey(StringId key) const {
	const u32 count = hashSlots();
	if (count == 0u) return valueNil();
	const auto body = hashBody(count);
	const int nodeIndex = body.findString(key, hashCanonicalTableKey(valueString(key)) & (count - 1u));
	return nodeIndex < 0 ? valueNil() : body.slots.get(count + static_cast<u32>(nodeIndex));
}

TableStringProbe TableRecord::beginStringProbe(StringId key) const {
	const u32 count = hashSlots();
	return {count == 0u ? -1 : static_cast<i32>(hashCanonicalTableKey(valueString(key)) & (count - 1u)), count};
}

size_t TableRecord::advanceStringProbe(StringId key, TableStringProbe& probe, size_t limit) const {
	const auto body = hashBody(hashSlots());
	const u32 allowance = static_cast<u32>(std::min<size_t>(probe.remaining, limit));
	u32 left = allowance;
	probe.slot = body.scanStringNodes(key, probe.node, left);
	if (probe.slot >= 0) probe.value = body.slots.get(body.count + static_cast<u32>(probe.slot));
	const u32 inspected = allowance - left;
	probe.remaining -= inspected;
	return inspected;
}

Value TableRecord::findStringField(const HashBody& body, StringId key, int& slot) {
	const int node = body.findString(key, hashCanonicalTableKey(valueString(key)) & (body.count - 1u));
	if (node >= 0) {
		const Value value = body.slots.get(body.count + static_cast<u32>(node));
		if (!isNil(value)) {
			slot = node;
			return value;
		}
	}
	slot = -1;
	return valueNil();
}

Value TableRecord::getStringKeyCached(StringId key, int& predictedSlot) const {
	const u32 count = hashSlots();
	if (count != 0u) {
		const auto body = hashBody(count);
		if (predictedSlot >= 0 && static_cast<u32>(predictedSlot) < count) {
			const Value predicted = body.predictedString(predictedSlot, key);
			if (!isNil(predicted)) return predicted;
		}
		return findStringField(body, key, predictedSlot);
	}
	predictedSlot = -1;
	return valueNil();
}

Value TableRecord::metatableField(StringId key) const {
	const u32 address = metatableAddress();
	return address != 0u ? TableRecord(*m_heap, address).getStringKey(key) : valueNil();
}

u32 TableRecord::newIndexMetatable() const {
	const u32 meta = metatableAddress();
	return meta != 0u && m_memory->readRamRecordByte(meta + TABLE_NEW_INDEX_ABSENT_BYTE) == 1u ? 0u : meta;
}

template <bool Assignment, typename Lookup>
void TableRecord::resolveIndexChain(int slot, TableLookupResult& result, Lookup&& lookup, u32 visitLimit) const {
	TableRecord current = *this;
	u32 anchor = 0, anchorDepth = 0;
	for (u32 depth = 0; depth < visitLimit; ++depth) {
		const u32 receiver = current.address();
		u32 metatable;
		if constexpr (Assignment) {
			metatable = current.newIndexMetatable();
			if (!metatable) {
				result = {valueNil(), TABLE_HASH_UNPROBED, depth, TableLookupStatus::Store, receiver};
				return;
			}
			if (lookup(current, slot)) {
				result = {valueNil(), slot, depth, TableLookupStatus::Store, receiver};
				return;
			}
		} else {
			const Value own = lookup(current, slot);
			if (!isNil(own)) {
				result = {own, slot, depth, TableLookupStatus::Resolved, receiver};
				return;
			}
			metatable = current.metatableAddress();
			if (!metatable) {
				result = {valueNil(), -1, depth, TableLookupStatus::Resolved, receiver};
				return;
			}
		}
		current.m_address = metatable;
		const Value parent = current.getStringKey(Assignment ? m_heap->newIndexKey : m_heap->indexKey);
		if (!valueIsTable(parent)) {
			if (valueIsClosure(parent) || valueIsBuiltinFunction(parent))
				result = {parent, -1, depth, TableLookupStatus::Invoke, receiver};
			else if (!isNil(parent)) result = {parent, -1, depth, TableLookupStatus::Forward};
			else result = {valueNil(), Assignment ? slot : -1, depth, Assignment ? TableLookupStatus::Store : TableLookupStatus::Resolved, receiver};
			return;
		}
		current.m_address = valuePayload(parent);
		const u32 nextDepth = depth + 1u;
		if (anchorDepth && current.m_address == anchor) break;
		if (std::has_single_bit(nextDepth)) { anchor = current.m_address; anchorDepth = nextDepth; }
		slot = -1;
	}
	result = {valueNil(), -1, visitLimit - 1, TableLookupStatus::ChainExhausted};
}

void TableRecord::resolveIndex(const Value& rawKey, TableLookupResult& result, u32 visitLimit) const {
	if (valueIsString(rawKey)) return resolveStringIndexCached(asStringId(rawKey), -1, result, visitLimit);
	const Value key = canonicalTableKey(rawKey);
	const bool miss = isNil(key) || valueIsNaN(key);
	resolveIndexChain(-1, result, [key, miss](const TableRecord& table, int&) {
		return miss ? valueNil() : table.getCanonical(key);
	}, visitLimit);
}

void TableRecord::resolveStringIndex(StringId key, TableLookupResult& result) const {
	resolveStringIndexCached(key, -1, result);
}

void TableRecord::resolveStringIndexCached(StringId key, int predictedSlot, TableLookupResult& result, u32 visitLimit) const {
	resolveIndexChain(predictedSlot, result, [key](const TableRecord& table, int& slot) { return table.getStringKeyCached(key, slot); }, visitLimit);
}

void TableRecord::resolveAssignment(Value rawKey, TableLookupResult& result) const {
	if (valueIsString(rawKey)) { resolveStringAssignment(asStringId(rawKey), result); return; }
	const Value key = canonicalTableKey(rawKey);
	const bool miss = isNil(key) || valueIsNaN(key);
	resolveIndexChain<true>(-1, result, [key, miss](const TableRecord& table, int&) {
		return !miss && !isNil(table.getCanonical(key));
	});
}

void TableRecord::resolveIntegerAssignment(int key, TableLookupResult& result) const {
	resolveAssignment(valueInteger(key), result);
}

void TableRecord::resolveStringAssignment(StringId key, TableLookupResult& result) const {
	resolveIndexChain<true>(-1, result, [key](const TableRecord& table, int& slot) {
		const u32 count = table.hashSlots();
		if (count == 0u) { slot = -1; return false; }
		const auto body = table.hashBody(count);
		slot = body.findString(key, hashCanonicalTableKey(valueString(key)) & (count - 1u));
		return slot >= 0 && body.slots.tag(body.count + static_cast<u32>(slot)) != ValueTag::Nil;
	});
}

int TableRecord::setStringKey(StringId key, const Value& value, int slot, u8 extraHashSlots) {
	return setHash(valueString(key), value, slot, extraHashSlots);
}

i32 TableRecord::length(TableRecord* table) noexcept {
	constexpr u32 maxBoundary = 0x7fffffffu;
	const auto body = table->hashBody(table->hashSlots());
	const auto hasIntegerKey = [&](u32 key) {
		if (key <= table->arrayCapacity()) return table->values().tag(key - 1u) != ValueTag::Nil;
		if (body.count == 0) return false;
		const auto integer = valueInteger(static_cast<i32>(key));
		const int node = body.findNode(integer, hashCanonicalTableKey(integer) & (body.count - 1u));
		return node >= 0 && body.slots.tag(body.count + static_cast<u32>(node)) != ValueTag::Nil;
	};
	u32 low = table->lengthHint(), high;
	if (low == table->arrayCapacity() && body.count == 0u
		&& (low == 0u || table->values().tag(low - 1u) != ValueTag::Nil)) return static_cast<i32>(low);
	if (low != 0 && !hasIntegerKey(low)) {
		high = low;
		low = 0;
	} else if (low == maxBoundary) {
		return static_cast<i32>(low);
	} else {
		if (!hasIntegerKey(low + 1)) {
			return static_cast<i32>(low);
		}
		++low;
		high = std::min(low * 2, maxBoundary);
		while (low != maxBoundary && hasIntegerKey(high)) {
			low = high;
			high = std::min(low * 2, maxBoundary);
		}
	}
	while (high - low > 1) {
		const u32 middle = low + ((high - low) >> 1);
		if (hasIntegerKey(middle)) low = middle;
		else high = middle;
	}
	table->writeHeader(TableHeader::Length, low);
	return static_cast<i32>(low);
}

void TableRecord::clear() {
	m_heap->tableEntriesMoved(m_address);
	writeHeader(TableHeader::Length, 0);
	freeStorage();
	bindHash(0, 0);
	writeHeader(TableHeader::Array, 0);
	writeHeader(TableHeader::ArrayStorage, 0u);
	m_memory->writeRamRecordByte(m_address + TABLE_NEW_INDEX_ABSENT_BYTE, 1u);
}

bool TableRecord::loadHashEntry(const HashBody& body, u32 slot, Value& key, Value& value) {
	const auto valueTag = body.slots.tag(slot + body.count);
	if (valueTag == ValueTag::Nil) return false;
	key = body.slots.get(slot);
	value = valueFromTag(valueTag, body.slots.word(slot + body.count));
	return true;
}

bool TableRecord::loadStoredEntry(size_t slot, Value& key, Value& value) const {
	const auto body = hashBody(hashSlots());
	if (slot >= arrayCapacity()) return loadHashEntry(body, slot - arrayCapacity(), key, value);
	const auto elements = values();
	const auto tag = elements.tag(slot);
	if (tag == ValueTag::Nil) return false;
	key = valueInteger(static_cast<i32>(slot + 1));
	value = valueFromTag(tag, elements.payload(slot));
	return true;
}

void TableRecord::clearWeakEntries(u32 first, u32 end) {
	const u32 array = arrayCapacity(), hash = hashSlots();
	auto slots = values(array);
	for (u32 slot = first; slot < std::min(array, end); ++slot) {
		const Value value = slots.get(slot);
		if (m_heap->mayClear(value)) slots.clear(slot, 1);
	}
	const auto body = hashBody(hash);
	for (u32 slot = std::max(first, array); slot < std::min(array + hash, end); ++slot) {
		const Value value = body.slots.get(slot - array + hash);
		if (isNil(value)) continue;
		const Value key = body.slots.get(slot - array);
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
		const auto tag = elements.tag(position);
		if (tag == ValueTag::Nil) continue;
		key = valueInteger(static_cast<i32>(position + 1u));
		value = valueFromTag(tag, elements.payload(position));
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
