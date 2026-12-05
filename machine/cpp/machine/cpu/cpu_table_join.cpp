#include "machine/cpu/cpu.h"
#include "machine/cpu/join_buffer.h"
#include "machine/cpu/string_library.h"
#include "common/number_format.h"

namespace bmsx {
void CPU::runBuiltinTableJoin(BuiltinArgsView args, BuiltinResults& out) {
	const Value source = args[0];
	if (!valueIsTable(source) && !(valueIsString(source) && !isNil(m_heap.stringIndexTable)))
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const auto sep = isNil(args[1]) ? std::string_view{} : m_stringPool.bytes(libraryString(args[1], m_stringPool));
	i32 i = isNil(args[2]) ? 1 : libraryInteger(args[2], m_stringPool);
	const i32 last = libraryInteger(args[3], m_stringPool);
	const Value prefix = args[4];
	if (!isNil(prefix) && valueTag(prefix) != ValueTag::Buffer) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const u32 box = isNil(prefix) ? 0u : valuePayload(prefix);
	auto& bytes = m_concatBuffer; bytes.clear();
	// This view is used only while no guest code or guest allocation runs.
	const bool table = valueIsTable(source);
	const TableRecord list(m_heap, valuePayload(source));
	const u32 capacity = table ? list.arrayCapacity() : 0u;
	const auto array = capacity ? list.values(capacity) : ValueSpan{};
	bool returned = args.size() > 5;
	if (i <= last) for (;;) {
		Value v;
		if (returned) { v = args[5]; returned = false; }
		else {
			const u32 slot = static_cast<u32>(i) - 1u;
			v = slot < capacity ? array.get(slot) : table ? list.getHash(valueInteger(i)) : valueNil();
			if (isNil(v)) {
				TableLookupResult lookup;
				TableRecord::finishIndex(m_heap, source, valueInteger(i), lookup);
				if (lookup.status == TableLookupStatus::Invoke) {
					const Value receiver = valueTable(lookup.receiver);
					const u32 saved = JoinBuffer::append(m_heap, box, bytes, lookup.value, receiver);
					out.push_back(saved ? valueFromTag(ValueTag::Buffer, saved) : valueNil());
					out.push_back(lookup.value); out.push_back(receiver); out.push_back(valueInteger(i));
					return;
				}
				if (lookup.status == TableLookupStatus::ChainExhausted) throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
				if (lookup.status != TableLookupStatus::Resolved) throw LuaExecutionError(LUA_FAULT_REASON_INDEX_NON_TABLE);
				v = lookup.value;
			}
		}
		const auto append = [&](std::string_view part) {
			if (bytes.size() + part.size() + (i == last ? 0u : sep.size()) >= MAIN_RAM_SIZE) throw LuaOutOfMemorySignal{};
			bytes.append(part);
		};
		if (valueIsString(v)) append(m_stringPool.bytes(asStringId(v)));
		else if (valueIsInteger(v)) append(formatInteger(asInteger(v)));
		else if (valueIsFloat(v)) append(formatFloat(asFloat(v)));
		else throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		if (i == last) break;
		bytes.append(sep); ++i;
	}
	out.push_back(valueString(box ? JoinBuffer::finish(m_heap, m_stringPool, box, bytes) : m_stringPool.intern(bytes)));
}
} // namespace bmsx
