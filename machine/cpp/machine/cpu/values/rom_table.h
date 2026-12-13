#pragma once

#include "common/endian.h"
#include "common/primitives.h"
#include "machine/cpu/errors.h"
#include "machine/cpu/values/table_layout.h"
#include "machine/cpu/values/value.h"
#include "spec/blua32/cop0.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/machine_strings.h"
#include "spec/blua32/static_table.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx {

// A RomTable reads its static table record (image_format) in place, in the ROM
// of the image that holds it: the system ROM below CART_ROM_BASE, the cart ROM
// above. The validator admitted every record a RomTable can name, so a read
// checks nothing. (TS: RomTables in rom_table.ts, owned by TableRecords; C++
// has no table collection object, so the heap owns it.)
class RomTables {
public:
	// The ROM of a published image, from its base on.
	void bind(bool cart, const u8* rom) { (cart ? m_cart : m_system) = rom; }
	// The published system image's string index record (the methods of every string), or 0.
	u32 stringIndex = 0;

	// The value of a canonical, non-nil key.
	Value get(u32 record, Value key) const {
		const Parts p = parts(record);
		return staticTableGet(p.array, p.arraySize, p.nodes, p.hashSize, key);
	}
	Value getString(u32 record, StringId key) const { return get(record, valueString(key)); }
	// `#t`: the border the linker stored.
	u32 length(u32 record) const { return readLE32(header(record) + BLUA32_TABLE_TEMPLATE_BORDER_OFFSET); }

	// A nil output key denotes exhaustion.
	void nextEntry(u32 record, Value rawAfter, Value& key, Value& value) const {
		const Value after = canonicalTableKey(rawAfter);
		const Parts p = parts(record);
		u32 position = 0;
		if (!isNil(after)) {
			if (valueTag(after) == ValueTag::Integer && valuePayload(after) - 1u < p.arraySize) position = valuePayload(after);
			else {
				const i32 node = staticTableNode(p.nodes, p.hashSize, after);
				if (node < 0) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_NEXT_KEY);
				position = p.arraySize + static_cast<u32>(node) + 1u;
			}
		}
		(void)nextStoredEntry(p, position, key, value);
	}
	[[nodiscard]] u32 nextStoredEntry(u32 record, u32 position, Value& key, Value& value) const {
		return nextStoredEntry(parts(record), position, key, value);
	}

	// Every live entry, array part first: the debugger's view of a table.
	template <typename Fn>
	void forEachEntry(u32 record, Fn&& fn) const {
		const Parts p = parts(record);
		for (u32 slot = 0; slot < p.arraySize; ++slot)
			if (!isNil(p.array[slot])) fn(valueInteger(static_cast<i32>(slot + 1u)), p.array[slot]);
		for (u32 node = 0; node < p.hashSize; ++node)
			if (!isNil(p.nodes[node].value)) fn(p.nodes[node].key, p.nodes[node].value);
	}

	// The record as a TDUP template, for a copy (table.copy): views, no copy.
	TableTemplate tableTemplate(u32 record) const {
		const Parts p = parts(record);
		u8 newIndexAbsent = 1;
		for (u32 node = 0; node < p.hashSize; ++node) {
			if (!isNil(p.nodes[node].value) && p.nodes[node].key == valueString(NEW_INDEX_KEY)) { newIndexAbsent = 0; break; }
		}
		return {p.array, p.nodes, p.arraySize, p.hashSize,
			static_cast<i32>(readLE32(header(record) + BLUA32_TABLE_TEMPLATE_FREE_OFFSET)), newIndexAbsent};
	}

private:
	struct Parts { const Value* array; const TableNode* nodes; u32 arraySize, hashSize; };
	const u8* header(u32 record) const {
		return record >= CART_ROM_BASE ? m_cart + (record - CART_ROM_BASE) : m_system + (record - SYSTEM_ROM_BASE);
	}
	Parts parts(u32 record) const {
		const u8* h = header(record);
		const u32 arraySize = readLE32(h + BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET);
		const auto* array = reinterpret_cast<const Value*>(h + BLUA32_TABLE_TEMPLATE_HEADER_SIZE);
		return {array, reinterpret_cast<const TableNode*>(array + arraySize), arraySize, readLE32(h + BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET)};
	}
	static u32 nextStoredEntry(const Parts& p, u32 position, Value& key, Value& value) {
		for (; position < p.arraySize; ++position) {
			if (isNil(p.array[position])) continue;
			key = valueInteger(static_cast<i32>(position + 1u));
			value = p.array[position];
			return position + 1u;
		}
		for (; position < p.arraySize + p.hashSize; ++position) {
			const TableNode& node = p.nodes[position - p.arraySize];
			if (isNil(node.value)) continue;
			key = node.key;
			value = node.value;
			return position + 1u;
		}
		key = valueNil();
		return 0;
	}

	const u8* m_system = nullptr;
	const u8* m_cart = nullptr;
};

} // namespace bmsx
