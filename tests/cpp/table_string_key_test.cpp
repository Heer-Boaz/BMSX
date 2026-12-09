#include "support/value_bank.h"
#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "machine/execution_address_space.h"
#include "machine/memory/memory.h"
#include "machine/runtime/history/ram_history.h"
#include "spec/bmsx/model.h"

#include <array>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

std::vector<std::pair<Value, Value>> storedEntries(const TableRecord& table) {
	std::vector<std::pair<Value, Value>> entries;
	for (size_t slot = 0; slot < table.storedSlotCount(); ++slot) {
		Value key, value;
		if (table.loadStoredEntry(slot, key, value)) entries.emplace_back(key, value);
	}
	return entries;
}

std::vector<std::pair<Value, Value>> mappings(const TableRecord& table) {
	auto entries = storedEntries(table);
	std::ranges::sort(entries);
	return entries;
}

void alignedStringHomesDisplaceOnlyCollisions(CPU& cpu) {
	auto table = cpu.createTable(0, 8);
	std::array<std::array<StringId, 2>, 8> keys{};
	for (int i = 10; i < 90; ++i) {
		const auto key = cpu.stringPool().intern("table-home-key-" + std::to_string(i));
		const auto home = (key >> BLUA32_STRING_RECORD_ALIGNMENT_SHIFT) & 7u;
		require(table.beginStringProbe(key).node == static_cast<int>(home),
			"an aligned String record supplies its identity bits, not zero byte-offset bits");
		if (!keys[home][0]) keys[home][0] = key;
		else if (!keys[home][1]) keys[home][1] = key;
	}
	for (const auto& group : keys) require(group[0] && group[1], "the interned records exercise all eight homes");
	const auto resident = keys[0][0], collided = keys[0][1];
	require(table.setStringKey(resident, valueInteger(11)) == 0, "the original home is used");
	const int slot = table.setStringKey(collided, valueInteger(22));
	require(slot > 0 && slot < 8, "a genuine same-home collision uses a free node");
	const auto incoming = keys[slot][0];
	require(table.setStringKey(incoming, valueInteger(33)) == slot && table.hashSlots() == 8,
		"an incoming home displaces the chain member without growing the body");
	require(table.getStringKey(collided) == valueInteger(22),
		"a displaced own field is read from the live collision chain");
	TableLookupResult assignment;
	table.resolveStringAssignment(incoming, assignment);
	require(assignment.status == TableLookupStatus::Store && table.setStringKey(incoming, valueBool(false), assignment.slot) == slot
		&& table.getStringKey(collided) == valueInteger(22),
		"a displaced write does not overwrite a different key");
	require(valueTag(table.getStringKey(incoming)) == ValueTag::False,
		"false is an own value");
	const auto absent = keys[1][1];
	TableLookupResult absentResult;
	TableRecord::resolveIndex(cpu.gcHeap(), valueTable(table.address()), valueString(absent), absentResult);
	require(isNil(absentResult.value),
		"plain absence resolves to nil");
	table.setMetatableAddress(cpu.createTable().address());
	TableRecord::resolveIndex(cpu.gcHeap(), valueTable(table.address()), valueString(absent), absentResult);
	require(isNil(absentResult.value),
		"absence with a metatable uses the shared miss resolution");
	require(table.getStringKey(collided) == valueInteger(22),
		"a cold own field on a metatable-backed receiver resolves without traversing __index");
	require(table.getStringKey(resident) == valueInteger(11) && valueTag(table.getStringKey(incoming)) == ValueTag::False,
		"displacement preserves each full String identity");
	table.setStringKey(collided, valueNil());
	for (const auto key : {collided, absent}) {
		auto cursor = table.beginStringProbe(key);
		while (cursor.node >= 0) table.advanceStringProbe(key, cursor, 1);
		require(isNil(cursor.value), "a sliced lookup returns nil for a deletion and for absence");
		TableLookupResult miss;
		TableRecord::resolveIndex(cpu.gcHeap(), valueTable(table.address()), valueString(key), miss);
		require(isNil(miss.value) && isNil(table.getStringKey(key)),
			"both a deleted mapping and an absent key read as nil");
	}
}

void collisionAndMutationParity(CPU& cpu) {
	std::array<StringId, 16> keys{};
	size_t count = 0;
	for (size_t n = 0; count < keys.size(); ++n) {
		const auto key = cpu.stringPool().intern("collision_" + std::to_string(n));
		if ((hashCanonicalTableKey(valueString(key)) & 31u) == 0u) keys[count++] = key;
	}
	auto generic = cpu.createTable(0, 4);
	auto strings = cpu.createTable(0, 4);
	auto object = cpu.createTable();

	const std::array<Value, 8> values {
		valueBool(false), valueFloatBits(0x80000000u), valueFloat(5.25f),
		valueFloatBits(0xffc01234u),
		valueFloatBits(0x7f800000u),
		valueTable(object.address()), valueString(keys[0]), valueNil()
	};
	auto compare = [&]() {
		const auto bytes = strings.trackedHeapBytes();
		for (const auto key : keys) {
			const Value expected = generic.get(valueString(key));
			require(test::samePublishedValue(strings.getStringKey(key), expected), "known string search matches general value search");
		}
		require(strings.trackedHeapBytes() == bytes, "lookups allocate no guest storage");
		// next/pairs enumerate mappings; physical order and empty slots are
		// private to each table's current representation.
		require(mappings(strings) == mappings(generic), "mutations preserve the complete mapping and raw values");
	};
	compare();
	for (const auto key : {valueInteger(0), valueBool(false), valueTable(object.address())}) {
		generic.set(key, valueInteger(19));
		strings.set(key, valueInteger(19));
	}
	for (size_t n = 0; n < 256; ++n) {
		const auto key = keys[(n * 7u) & 15u];
		const Value value = values[(n >> 4u) & 7u];
		generic.set(valueString(key), value);
		strings.setStringKey(key, value);
		if ((n & 15u) == 0u) {
			generic.setInteger(static_cast<int>(n / 16u) + 1, valueInteger(n));
			strings.setInteger(static_cast<int>(n / 16u) + 1, valueInteger(n));
		}
		compare();
	}
	// A dead collectable key shares the string chain's zero hash bucket.
	generic.set(valueTable(object.address()), valueNil());
	strings.set(valueTable(object.address()), valueNil());
	compare();
	generic.clear();
	strings.clear();
	compare();

	// All three names have the same home. The deleted head is reusable,
	// but the live tail must still be found before inserting into the head.
	auto chain = cpu.createTable(0, 2);
	const int head = chain.setStringKey(keys[0], valueInteger(11));
	const int tail = chain.setStringKey(keys[1], valueInteger(22));
	chain.setStringKey(keys[0], valueNil());
	require(head != tail && chain.setStringKey(keys[1], valueInteger(33)) == tail,
		"a tombstoned home must not hide a live colliding key");
	require(chain.setStringKey(keys[2], valueInteger(44)) == head && chain.hashSlots() == 2u
		&& chain.getStringKey(keys[1]) == valueInteger(33) && isNil(chain.getStringKey(keys[0])),
		"a real miss can reuse the home without breaking its live link");

	const auto newIndex = cpu.stringPool().intern("__newindex");
	auto source = cpu.createTable(0, 2), holder = cpu.createTable(1, 2);
	auto sourceMeta = cpu.createTable(0, 1), holderMeta = cpu.createTable(0, 2);
	const int sourceSlot = source.setStringKey(keys[0], valueInteger(11));
	source.setStringKey(keys[0], valueNil());
	holder.setInteger(1, valueInteger(53));
	holder.setStringKey(keys[1], valueInteger(22));
	sourceMeta.setStringKey(newIndex, valueTable(holder.address()));
	holderMeta.setStringKey(keys[3], valueBool(true));
	source.setMetatableAddress(sourceMeta.address());
	holder.setMetatableAddress(holderMeta.address());

	TableLookupResult assignment;
	source.resolveStringAssignment(keys[0], assignment);
	require(assignment.status == TableLookupStatus::Store && assignment.receiver == holder.address(),
		"a terminal with no method reports the probed own absence");
	const int holderSlot = holder.setStringKey(keys[0], valueBool(false), assignment.slot);
	require(holderSlot >= 0 && holderSlot != sourceSlot && holder.hashSlots() == 2
		&& holder.getStringKey(keys[1]) == valueInteger(22) && isNil(source.getStringKey(keys[0])),
		"the absent proof inserts at the actual terminal collision slot");

	holderMeta.setStringKey(newIndex, valueTable(source.address()));
	source.resolveStringAssignment(keys[0], assignment);
	require(assignment.status == TableLookupStatus::Store && assignment.receiver == holder.address()
		&& assignment.slot == holderSlot,
		"the live false terminal slot wins before its own forwarding method");
	require(holder.setStringKey(keys[0], valueFloatBits(0x80000000u), assignment.slot) == holderSlot
		&& holder.getStringKey(keys[0]) == valueFloatBits(0x80000000u),
		"a resolved own slot accepts an exact tagged overwrite");
	holder.setStringKey(keys[0], valueNil(), holderSlot);
	holder.resolveStringAssignment(keys[0], assignment);
	require(assignment.status == TableLookupStatus::ChainExhausted && isNil(holder.getStringKey(keys[0])),
		"deletion makes a matching key defer to the live cyclic __newindex chain");
	holderMeta.setStringKey(newIndex, valueNil());
	source.resolveStringAssignment(keys[0], assignment);
	require(assignment.status == TableLookupStatus::Store && assignment.receiver == holder.address()
		&& isNil(holder.getStringKey(keys[0])),
		"the removed method exposes the retained own tombstone for reactivation");
	require(holder.setStringKey(keys[0], valueInteger(47), assignment.slot) == holderSlot
		&& holder.getStringKey(keys[0]) == valueInteger(47) && holder.getInteger(1) == valueInteger(53),
		"a terminal tombstone can be reactivated without displacing a colliding key or array value");

	holder.setMetatableAddress(0);
	source.resolveStringAssignment(keys[0], assignment);
	require(assignment.status == TableLookupStatus::Store && assignment.receiver == holder.address()
		&& holder.getStringKey(keys[0]) == valueInteger(47),
		"a metatable-free terminal preserves the live field until its store");
}

// A TDUP template of string keys (lj_parse.c expr_table). A nil value keeps
// the key's node, as for a field the constructor stores after the copy.
struct StringTemplate {
	std::vector<TableNode> nodes;
	TableTemplate source;
	StringTemplate(std::span<const StringId> keys, std::span<const Value> values, StringId newIndexKey)
		: nodes(TableRecord::hashCapacity(static_cast<int>(keys.size()))) {
		for (TableNode& node : nodes) node.next = TABLE_NODE_CHAIN_END;
		i32 free = static_cast<i32>(nodes.size()) - 1;
		for (size_t i = 0; i < keys.size(); ++i) TableRecord::setTemplateEntry({}, nodes, free, valueString(keys[i]), values[i]);
		source = {nullptr, nodes.data(), 0u, static_cast<u32>(nodes.size()), free, TableRecord::finishTemplate(nodes, newIndexKey)};
	}
};

// TDUP into storage of the template's size (lj_tab_dup).
TableRecord copyTemplate(CPU& cpu, const StringTemplate& copied) {
	auto table = cpu.createTable(0, static_cast<int>(copied.nodes.size()));
	table.initializeFromTemplate(copied.source);
	return table;
}

void templateCopiesPreserveMappingsAcrossNilPatterns(CPU& cpu) {
	// These opaque ROM addresses hash to five home-0 keys followed by
	// a home-4 key. In the full template, the latter displaces a chain node.
	constexpr auto step = BLUA32_STRING_RECORD_ALIGNMENT;
	constexpr std::array<StringId, 6> keys{CART_ROM_BASE, CART_ROM_BASE + 8 * step, CART_ROM_BASE + 16 * step,
		CART_ROM_BASE + 24 * step, CART_ROM_BASE + 32 * step, CART_ROM_BASE + 4 * step};
	const auto newIndex = cpu.stringPool().intern("__newindex");
	// Every field stored after the copy: the template holds six nil nodes.
	const StringTemplate stored(keys, std::array<Value, keys.size()>{}, newIndex);
	for (u32 mask = 0; mask < (1u << keys.size()); ++mask) {
		auto scalar = cpu.createTable(0, keys.size());
		std::array<Value, keys.size()> values{};
		for (u32 i = 0; i < keys.size(); ++i) {
			values[i] = (mask & (1u << i)) != 0u ? valueInteger(i) : valueNil();
			scalar.setStringKey(keys[i], values[i]);
		}
		// The same constructor with constant fields, and with every field stored after TDUP.
		auto constant = copyTemplate(cpu, StringTemplate(keys, values, newIndex));
		auto copied = copyTemplate(cpu, stored);
		const auto copiedBytes = copied.trackedHeapBytes();
		for (u32 i = 0; i < keys.size(); ++i) copied.setStringKey(keys[i], values[i]);
		require(copied.trackedHeapBytes() == copiedBytes, "stores into the copied nodes do not grow the table");
		const auto compare = [&] {
			for (const auto key : keys)
				require(constant.getStringKey(key) == scalar.getStringKey(key) && copied.getStringKey(key) == scalar.getStringKey(key),
					"a template copy retains every live mapping");
			require(mappings(constant) == mappings(scalar) && mappings(copied) == mappings(scalar),
				"every nil combination enumerates exactly the live mappings");
		};
		compare();
		const auto constantBytes = constant.trackedHeapBytes();
		for (u32 field = 0; field < keys.size(); ++field) {
			for (auto table : {constant, copied, scalar}) table.setStringKey(keys[field], valueInteger(100 + field));
			compare();
		}
		for (u32 field = 6; field < 8; ++field) {
			const auto key = CART_ROM_BASE + (40u + field) * step;
			for (auto table : {constant, copied, scalar}) table.setStringKey(key, valueInteger(100 + field));
			compare();
		}
		require(constant.trackedHeapBytes() == constantBytes && copied.trackedHeapBytes() == copiedBytes,
			"nil fields leave all template nodes available to later assignments");
		for (auto table : {constant, copied, scalar}) table.setStringKey(CART_ROM_BASE + 49u * step, valueInteger(149));
		require(constant.trackedHeapBytes() > constantBytes && copied.trackedHeapBytes() > copiedBytes,
			"a ninth live mapping exercises growth after the copy");
		compare();
		for (auto table : {constant, copied, scalar}) {
			table.setStringKey(keys[0], valueNil());
			table.setStringKey(keys[3], valueBool(false));
		}
		compare();
	}
}

void templateCopiesRestoreTheirOwnStorage(CPU& cpu, Memory& memory) {
	const std::array keys{cpu.stringPool().intern("prepared_rewind_head"), cpu.stringPool().intern("prepared_rewind_nil"),
		cpu.stringPool().intern("prepared_rewind_reference"), cpu.stringPool().intern("prepared_rewind_zero")};
	auto child = cpu.createTable();
	child.setInteger(1, valueInteger(73));
	// {head = false, nil = nil, reference = child, zero = -0.0}: the reference is stored after TDUP.
	const std::array constants{valueBool(false), valueNil(), valueNil(), valueFloatBits(0x80000000u)};
	const StringTemplate copied(keys, constants, cpu.stringPool().intern("__newindex"));
	auto table = cpu.createTable(0, keys.size());
	RamHistory archive;
	RamHistory::PageMap before, filled, changed;
	archive.capture(memory, nullptr, before);
	table.initializeFromTemplate(copied.source);
	table.setStringKey(keys[2], valueTable(child.address()));
	const auto entries = storedEntries(table);
	std::vector<u8> bytes(TableRecord::hashStorageBytes(table.hashSlots()));
	for (u32 at = 0; at < bytes.size(); ++at) bytes[at] = memory.readRamRecordByte(table.hashAddress() + at);
	archive.capture(memory, &before, filled);
	table.setStringKey(keys[0], valueInteger(91));
	table.setStringKey(keys[1], valueInteger(92));
	archive.capture(memory, &filled, changed);
	archive.restore(memory, changed, filled);
	require(storedEntries(table) == entries, "rewind restores a constructed table's values and visible order");
	for (u32 at = 0; at < bytes.size(); ++at)
		require(memory.readRamRecordByte(table.hashAddress() + at) == bytes[at], "restore retains this snapshot's exact private backing");
	archive.restore(memory, filled, before);
	require(storedEntries(table).empty(), "rewind crosses construction back to the original empty table");
	archive.restore(memory, before, filled);
	require(storedEntries(table) == entries, "forward restore recovers all constructor writes");
	memory.ramWriteWatches().disarmHistoryWrites();
	cpu.gcHeap().collect(valueTable(table.address()));
	require(asTable(table.getStringKey(keys[2]), cpu.gcHeap()).getInteger(1) == valueInteger(73),
		"constructed references keep their target reachable after restoration");
}

void newIndexAbsenceFollowsTheOwnMapping(CPU& cpu) {
	const auto newIndex = cpu.stringPool().intern("__newindex");
	const auto field = cpu.stringPool().intern("unwritten");
	auto target = cpu.createTable(1, 0);
	auto meta = cpu.createTable(0, 1);
	target.setMetatableAddress(meta.address());
	require(target.tryAssignIntegerArrayKey(1, valueInteger(37)) && target.getInteger(1) == valueInteger(37),
		"an empty array slot stays a direct store when the metatable has no __newindex");
	target.setInteger(1, valueNil());
	TableLookupResult assignment;
	target.resolveStringAssignment(field, assignment);
	require(assignment.status == TableLookupStatus::Store && assignment.receiver == target.address(),
		"an empty metatable leaves the write on the receiver");
	const std::array keys{newIndex};
	const std::array values{valueBool(false)};
	meta.initializeFromTemplate(StringTemplate(keys, values, newIndex).source);
	require(!target.tryAssignIntegerArrayKey(1, valueInteger(38)) && isNil(target.getInteger(1)),
		"a live non-nil __newindex declines an empty array slot before mutation");
	target.resolveStringAssignment(field, assignment);
	require(assignment.status == TableLookupStatus::NonTable && valueTag(assignment.value) == ValueTag::False,
		"bulk construction must not hide a non-nil false method");
	auto copy = meta.copyOwn();
	target.setMetatableAddress(copy.address());
	meta.clear();
	target.resolveStringAssignment(field, assignment);
	require(assignment.status == TableLookupStatus::NonTable && valueTag(assignment.value) == ValueTag::False,
		"the copy owns its copied method after the original is cleared");
	target.setMetatableAddress(meta.address());
	target.resolveStringAssignment(field, assignment);
	require(assignment.status == TableLookupStatus::Store && assignment.receiver == target.address(),
		"clearing the metatable removes the method");
	target.setMetatableAddress(copy.address());
	copy.setStringKey(newIndex, valueNil());
	target.resolveAssignment(valueInteger(1), assignment);
	require(assignment.status == TableLookupStatus::Store && assignment.receiver == target.address(),
		"raw nil deletion removes the method for integer assignments as well");

	auto weakMode = cpu.createTable(0, 1);
	weakMode.setStringKey(cpu.stringPool().intern("__mode"), valueString(cpu.stringPool().intern("v")));
	copy.setMetatableAddress(weakMode.address());
	auto forwarding = cpu.createTable();
	copy.set(valueString(newIndex), valueTable(forwarding.address()));
	target.resolveAssignment(valueString(field), assignment);
	require(assignment.status == TableLookupStatus::Store && assignment.receiver == forwarding.address(), "reactivation forwards through the inserted weak value");
	cpu.gcHeap().collect(valueTable(target.address()));
	target.resolveAssignment(valueString(field), assignment);
	require(isNil(copy.getStringKey(newIndex)) && assignment.status == TableLookupStatus::Store
		&& assignment.receiver == target.address(),
		"collector deletion clears the forwarding method without changing the receiver's metatable");
	require(target.tryAssignIntegerArrayKey(1, valueInteger(39)) && target.getInteger(1) == valueInteger(39),
		"collector deletion restores direct array admission without a spurious field miss");
}

void rebuildFullCollisionChain(CPU& cpu) {
	for (const int capacity : {128, 256}) {
		auto table = cpu.createTable(4, capacity);
		table.setInteger(1, valueBool(false));
		std::vector<int> keys;
		for (int i = -1; keys.size() < static_cast<size_t>(capacity + 2); --i) {
			if ((hashCanonicalTableKey(valueInteger(i)) & (capacity * 2 - 1)) == 0) keys.push_back(i);
		}
		for (int i = 0; i < capacity; ++i) table.setInteger(keys[i], valueInteger(i));
		table.setInteger(keys[1], valueNil());
		table.setInteger(keys[capacity], valueInteger(capacity));
		require(table.hashSlots() == static_cast<u32>(capacity), "reclaim the dead collision without growing");
		table.setInteger(keys.back(), valueInteger(capacity + 1));
		require(table.hashSlots() == static_cast<u32>(2 * capacity), "grow a full chain");
		for (int i = 0; i <= capacity + 1; ++i)
			require(test::samePublishedValue(table.getInteger(keys[i]), i == 1 ? valueNil() : valueInteger(i)), "retain every live collision");
		require(valueTag(table.getInteger(1)) == ValueTag::False, "preserve the independent array");
	}
}

void collectWeakValues(CPU& cpu, TableRecord& table) {
	auto meta = cpu.createTable(0, 1);
	meta.setStringKey(cpu.stringPool().intern("__mode"), valueString(cpu.stringPool().intern("v")));
	table.setMetatableAddress(meta.address());
	cpu.collectHeap(valueTable(table.address()));
}

void compactCopiedWeakHash(CPU& cpu) {
	auto source = cpu.createTable(0, 128);
	const auto weak = valueTable(cpu.createTable().address());
	std::array<int, 129> keys;
	for (int k = -1, i = 0; i < 129; --k) if ((hashCanonicalTableKey(valueInteger(k)) & 127u) == 0) keys[i++] = k;
	for (int i = 0; i < 128; ++i) source.setInteger(keys[i], i < 31 ? valueInteger(i) : weak);
	source.setInteger(keys[1], valueNil());
	source.setInteger(keys[1], valueNil());
	source.setInteger(keys[1], valueBool(false));
	source.setInteger(keys[1], valueBool(true));
	collectWeakValues(cpu, source);
	auto copy = source.copyOwn();
	copy.setInteger(keys[128], valueBool(false));
	require(valueTag(copy.getInteger(keys[1])) == ValueTag::True && isNil(copy.getInteger(keys[31]))
		&& valueTag(copy.getInteger(keys[128])) == ValueTag::False, "retain the restored key, not the weakly removed entry");
}

void copiedIntegerPartition(CPU& cpu) {
	auto table = cpu.createTable(0, 1024);
	const auto weak = valueTable(cpu.createTable().address());
	for (int k = 1; k <= 1024; ++k) table.setInteger(k <= 512 ? k : -k, k == 512 ? weak : valueInteger(k));
	collectWeakValues(cpu, table);
	auto copy = table.copyOwn();
	copy.setInteger(512, valueBool(false)); copy.setInteger(512, valueBool(true));
	table.setInteger(513, valueInteger(71)); copy.setInteger(513, valueInteger(71));
	require(isNil(table.getInteger(512)) && valueTag(copy.getInteger(512)) == ValueTag::True
		&& table.getInteger(513) == valueInteger(71) && copy.getInteger(513) == valueInteger(71),
		"the new integer can land in different backings without changing its value");
}

void fullHashGrowsAndRetainsMappings(CPU& cpu) {
	auto table = cpu.createTable(0, 1);
	const auto present = cpu.stringPool().intern("full"), missing = cpu.stringPool().intern("new");
	table.setStringKey(present, valueInteger(73));
	auto reuse = cpu.createTable(0, 1);
	// String ids are heap addresses: pick a key that shares the deleted key's
	// main position, independent of where the strings were allocated.
	const u32 mask = reuse.hashSlots() - 1u;
	const u32 home = hashCanonicalTableKey(valueString(present)) & mask;
	StringId sharing = missing;
	for (int i = 0; (hashCanonicalTableKey(valueString(sharing)) & mask) != home; ++i)
		sharing = cpu.stringPool().intern("new" + std::to_string(i));
	reuse.setStringKey(present, valueInteger(73));
	reuse.setStringKey(present, valueNil());
	require(reuse.setStringKey(sharing, valueInteger(19)) == static_cast<int>(home) && isNil(reuse.getStringKey(present))
		&& reuse.getStringKey(sharing) == valueInteger(19), "a deleted key's node is reusable by another key");
	table.setStringKey(missing, valueInteger(19));
	require(table.getStringKey(present) == valueInteger(73) && table.getStringKey(missing) == valueInteger(19),
		"insertion preserves both raw mappings");
	TableLookupResult assignment;
	table.resolveStringAssignment(missing, assignment);
	require(assignment.status == TableLookupStatus::Store && table.getStringKey(missing) == valueInteger(19),
		"the live own field accepts an overwrite");
	table.setStringKey(missing, valueInteger(97), assignment.slot);
	require(table.getStringKey(missing) == valueInteger(97) && table.getStringKey(present) == valueInteger(73),
		"an existing mapping is replaced in place");
}

void inheritedAndDistinctKeys(CPU& cpu) {
	const auto key = cpu.stringPool().intern("field");
	const auto indexKey = cpu.stringPool().intern("__index");
	auto parent = cpu.createTable(0, 2);
	parent.setStringKey(key, valueBool(false));
	auto metatable = cpu.createTable(0, 1);
	metatable.setStringKey(indexKey, valueTable(parent.address()));
	auto child = cpu.createTable();
	child.setMetatableAddress(metatable.address());
	TableLookupResult result;
	TableRecord::resolveIndex(cpu.gcHeap(), valueTable(child.address()), valueString(key), result);
	require(valueTag(result.value) == ValueTag::False, "inherited false is present");
	parent.setStringKey(key, valueNil());
	TableRecord::resolveIndex(cpu.gcHeap(), valueTable(child.address()), valueString(key), result);
	require(isNil(result.value), "deletion removes the inherited mapping");
	parent.setStringKey(key, valueFloatBits(0x80000000u));
	TableRecord::resolveIndex(cpu.gcHeap(), valueTable(child.address()), valueString(key), result);
	require(result.value == valueFloatBits(0x80000000u), "reinsertion preserves negative zero");
	child.setStringKey(key, valueBool(false));
	TableRecord::resolveIndex(cpu.gcHeap(), valueTable(child.address()), valueString(key), result);
	require(valueTag(result.value) == ValueTag::False, "own false shadows an inherited field");

	auto raw = cpu.createTable(0, 8);
	const Value integerKey = valueInteger(BLUA32_FLOAT_NAN);
	raw.set(integerKey, valueInteger(14));
	require(isNil(raw.get(valueFloatBits(0x7fa12345u))) && isNil(raw.get(valueNil())) && raw.get(integerKey) == valueInteger(14),
		"raw nil and NaN reads miss without confusing a legal Integer of the same payload");
	for (const bool nan : {false, true}) {
		bool rejected = false;
		try { raw.set(nan ? valueFloatBits(0xffc01234u) : valueNil(), valueNil()); }
		catch (const LuaExecutionError& error) { rejected = error.reason == (nan ? LUA_FAULT_REASON_INDEX_NAN : LUA_FAULT_REASON_INDEX_NIL); }
		require(rejected, "raw mutation rejects invalid insertion keys even for a nil source");
	}
	const auto other = cpu.stringPool().intern(std::string_view{"field\0", 6});
	raw.setStringKey(other, valueInteger(21)); raw.setStringKey(key, valueInteger(42));
	require(raw.getStringKey(other) == valueInteger(21)
		&& raw.getStringKey(key) == valueInteger(42),
		"different byte strings name different entries");
}
}

int main() {
	try {
		Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory);
		ExecutionAddressSpace addresses(memory);
		CPU cpu(memory, irq, addresses);
		newIndexAbsenceFollowsTheOwnMapping(cpu);
		alignedStringHomesDisplaceOnlyCollisions(cpu);
		collisionAndMutationParity(cpu);
		templateCopiesPreserveMappingsAcrossNilPatterns(cpu);
		templateCopiesRestoreTheirOwnStorage(cpu, memory);
		inheritedAndDistinctKeys(cpu);
		fullHashGrowsAndRetainsMappings(cpu);
		rebuildFullCollisionChain(cpu);
		compactCopiedWeakHash(cpu);
		copiedIntegerPartition(cpu);
		std::cout << "String-key table tests passed\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
