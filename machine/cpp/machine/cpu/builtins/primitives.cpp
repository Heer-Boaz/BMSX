#include "machine/cpu/cpu.h"

#include "common/number_format.h"
#include "machine/common/numeric.h"
#include "machine/cpu/builtins/lua_random.h"
#include "machine/cpu/builtins/string_library.h"
#include "machine/cpu/values/value_arithmetic.h"
#include "machine/cpu/values/value_comparison.h"
#include "machine/cpu/values/value_length.h"
#include "spec/blua32/builtin.h"
#include "spec/blua32/machine_strings.h"

#include <algorithm>
#include <charconv>

namespace bmsx {

// Synchronous library primitives. The call site owns charging, transfers to
// other activations and placement of results into the caller's window.
void CPU::callBuiltinFunction(BuiltinFunctionId id, BuiltinArgsView args, BuiltinResults& out, int resultLimit) {
	switch (id) {
		case BuiltinFunctionId::Next:
			runBuiltinNextValue(args[0], args[1], out);
			break;
		case BuiltinFunctionId::Type:
			out.push_back(valueString(machineString(luaTypeName(valueTag(args[0])))));
			break;
		case BuiltinFunctionId::Abs: out.push_back(valueUnaryMath<OpCode::ABS>(args[0], m_stringPool)); break;
		case BuiltinFunctionId::Floor: out.push_back(valueUnaryMath<OpCode::FLOOR>(args[0], m_stringPool)); break;
		case BuiltinFunctionId::Ceil: out.push_back(valueUnaryMath<OpCode::CEIL>(args[0], m_stringPool)); break;
		case BuiltinFunctionId::Round: out.push_back(valueUnaryMath<OpCode::ROUND>(args[0], m_stringPool)); break;
		case BuiltinFunctionId::NumberType:
			if (args.size() == 0) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(valueIsNumber(args[0])
				? valueString(machineString(valueIsInteger(args[0]) ? MachineString::TypeInteger : MachineString::TypeFloat))
				: valueNil());
			break;
		case BuiltinFunctionId::Metafield: {
			const Value key = args[0], target = args[1];
			if (args.size() < 2 || !valueIsString(key)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(valueIsTable(target) ? TableRecord(m_heap, valuePayload(target)).metatableField(asStringId(key)) : valueNil());
			break;
		}
		case BuiltinFunctionId::SetMetatable: {
			const Value target = args[0], metatable = args[1];
			if (valueTag(target) == ValueTag::RomTable) throw LuaExecutionError(LUA_FAULT_REASON_READ_ONLY_TABLE);
			if (args.size() < 2 || !valueIsTable(target) || (!valueIsTable(metatable) && !isNil(metatable)))
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			TableRecord table(m_heap, valuePayload(target));
			if (!isNil(table.metatableField(METATABLE_KEY))) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			table.setMetatableAddress(valueIsTable(metatable) ? valuePayload(metatable) : 0u);
			out.push_back(target);
			break;
		}
		case BuiltinFunctionId::ToInteger: {
			if (args.empty()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			i32 integer;
			out.push_back(libraryToInteger(args[0], m_stringPool, integer) ? valueInteger(integer) : valueNil());
			break;
		}
		case BuiltinFunctionId::GetMetatable: {
			if (args.empty()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const Value target = args[0];
			const u32 mt = valueIsTable(target) ? TableRecord(m_heap, valuePayload(target)).metatableAddress() : 0;
			if (!mt) { out.push_back(valueNil()); break; }
			const Value protection = TableRecord(m_heap, mt).getStringKey(METATABLE_KEY);
			out.push_back(isNil(protection) ? valueTable(mt) : protection);
			break;
		}
		case BuiltinFunctionId::RawGet: {
			if (args.size() < 2) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const Value target = args[0];
			if (valueTag(target) == ValueTag::RomTable) {
				const Value key = canonicalTableKey(args[1]);
				out.push_back(isNil(key) || valueIsNaN(key) ? valueNil() : m_heap.romTables.get(valuePayload(target), key));
				break;
			}
			if (!valueIsTable(target)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(TableRecord(m_heap, valuePayload(target)).get(args[1]));
			break;
		}
		case BuiltinFunctionId::RawSet:
			runBuiltinRawSet(args, out);
			break;
		case BuiltinFunctionId::TableJoin:
			runBuiltinTableJoin(args, out); break;
		case BuiltinFunctionId::TablePack: {
			const auto n = static_cast<u32>(args.size());
			auto table = createTable(n, 1);
			if (n) {
				// Fresh, current-white and sized for the complete argument list.
				auto array = table.values(n);
				for (u32 i = 0; i < n; ++i) array[i] = args[i];
			}
			table.setStringKey(PACK_COUNT_KEY, valueInteger(n));
			out.push_back(valueTable(table.address()));
			break;
		}
		case BuiltinFunctionId::TableCreate: {
			// Lua 5.5 table.create(nseq [, nrec]); LuaJIT table.new (lib_table.c
			// lj_tab_new). Presizes both parts so filling the table never rehashes.
			// A size no RAM could hold is refused before the byte count can wrap.
			i32 nseq, nrec = 0;
			if (args.size() < 1 || !valueToInteger(args[0], nseq) || nseq < 0
				|| (args.size() > 1 && !isNil(args[1]) && (!valueToInteger(args[1], nrec) || nrec < 0)))
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			if (static_cast<u32>(nseq) > MAIN_RAM_SIZE / sizeof(Value) || static_cast<u32>(nrec) > MAIN_RAM_SIZE / HASH_NODE_BYTES)
				throw LuaOutOfMemorySignal{};
			out.push_back(valueTable(createTable(nseq, nrec).address()));
			break;
		}
		case BuiltinFunctionId::TableCopy: {
			const Value source = args[0];
			if (valueTag(source) == ValueTag::RomTable) {
				out.push_back(valueTable(allocateTemplateTable(m_heap.romTables.tableTemplate(valuePayload(source)))));
				break;
			}
			if (!valueIsTable(source)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(valueTable(asTable(source, m_heap).copyOwn().address()));
			break;
		}
		case BuiltinFunctionId::GetGlobal:
			if (!valueIsString(args[0])) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(getGlobalByKey(asStringId(args[0])));
			break;
		case BuiltinFunctionId::SetGlobal: {
			if (!valueIsString(args[0])) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const auto slot = m_globalBank.find(asStringId(args[0]));
			if (!slot) setGlobalByKey(asStringId(args[0]), args[1]);
			else {
				if (isConstGlobalSlot(*slot)) throw LuaExecutionError(LUA_FAULT_REASON_ASSIGN_CONST);
				m_globalBank.writeSlot(*slot, args[1]);
			}
			break;
		}
		case BuiltinFunctionId::Select:
			runBuiltinSelect(args, out, resultLimit);
			break;
		case BuiltinFunctionId::FrameCount:
		case BuiltinFunctionId::FrameHeader:
		case BuiltinFunctionId::GetFrameRegister:
		case BuiltinFunctionId::SetFrameRegister:
		case BuiltinFunctionId::GetFrameUpvalue:
		case BuiltinFunctionId::SetFrameUpvalue:
			ThreadRecord::invokeDiagnostic(m_heap, {this, [](const void* cpu, u32 thread, u32 index) {
				return static_cast<const CPU*>(cpu)->readThreadFramePc(thread, index);
			}}, id, args, out);
			break;
		case BuiltinFunctionId::StringChar:
			runBuiltinStringChar(args, out);
			break;
		case BuiltinFunctionId::ScalarLiteral: {
			const auto v = args[0];
			if (valueTag(v) >= ValueTag::String) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const std::string text = valueIsFloat(v) ? formatFloatLiteral(valuePayload(v))
				: valueIsInteger(v) && valuePayload(v) == 0x80000000u ? "0x80000000" : valueToString(v, m_stringPool);
			out.push_back(valueString(m_stringPool.intern(text)));
			break;
		}
		case BuiltinFunctionId::Presentation: {
			if (args.size() == 0) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const auto v = args[0];
			if (valueIsString(v)) { out.push_back(v); break; }
			if (valueTag(v) < ValueTag::String) {
				if (valueIsNumber(v)) {
					char text[MAX_NUMBER_TEXT_BYTES];
					out.push_back(valueString(m_stringPool.intern(writeNumberText(text, v))));
				} else out.push_back(valueString(m_stringPool.intern(valueToString(v, m_stringPool))));
				break;
			}
			Value name = valueNil();
			if (valueIsTable(v)) {
				const auto meta = TableRecord(m_heap, valuePayload(v)).metatableAddress();
				if (meta) {
					const TableRecord mt(m_heap, meta);
					const Value method = mt.getStringKey(TO_STRING_KEY);
					if (!isNil(method)) { out.push_back(valueNil()); out.push_back(method); break; }
					name = mt.getStringKey(NAME_KEY);
				}
			}
			// A user-supplied __name is unbounded. Firmware joins it with the
			// bounded identity suffix using resumable string concatenation.
			char text[32]; char* cursor = text;
			if (!valueIsString(name)) {
				cursor = std::ranges::copy(std::string_view(valueTypeNameForLua(v)), cursor).out;
				*cursor++ = ':'; *cursor++ = ' ';
			}
			*cursor++ = '0'; *cursor++ = 'x';
			const auto end = std::to_chars(cursor, text + sizeof(text), valuePayload(v), 16).ptr;
			out.push_back(valueString(m_stringPool.intern(std::string_view(text, end - text))));
			if (valueIsString(name)) out.push_back(name);
			break;
		}
		case BuiltinFunctionId::ParseNumber:
			out.push_back(valueIsString(args[0]) ? scanNumeral(m_stringPool.bytes(asStringId(args[0]))) : valueNil());
			break;
		case BuiltinFunctionId::RawEqual:
			if (args.size() < 2) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(valueBool(valuesEqual(args[0], args[1])));
			break;
		case BuiltinFunctionId::RawLen: {
			const auto length = args.size() == 0 ? std::nullopt : measureValueLength(args[0], m_stringPool, &m_heap);
			if (!length) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(valueInteger(*length));
			break;
		}
		case BuiltinFunctionId::AsString: {
			const auto v = args[0];
			out.push_back(valueIsString(v) ? v : valueNil());
			break;
		}
		case BuiltinFunctionId::RandomSeed:
		case BuiltinFunctionId::RandomDraw: {
			const auto address = static_cast<u32>(integerOperand(args[0]));
			if ((address & 3u) || !m_memory.isRamRange(address, LuaRandom::stateBytes))
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const u32 offset = address - RAM_BASE;
			u8* p = m_memory.ramData() + offset;
			if (id == BuiltinFunctionId::RandomSeed) {
				LuaRandom::seed(p, integerOperand(args[1]), integerOperand(args[2]));
			} else {
				const u64 bits = LuaRandom::draw(p);
				out.push_back(isTruthy(args[1]) ? valueFloat(static_cast<float>(bits >> 40) * 0x1p-24f)
					: valueInteger(static_cast<i32>(bits)));
			}
			m_memory.invalidateRamWrite(offset, LuaRandom::stateBytes);
			break;
		}
		case BuiltinFunctionId::StringReplacement: {
			const Value repl = args[0];
			if (valueIsTable(repl) || valueTag(repl) == ValueTag::RomTable) {
				out.push_back(valueNil());
				out.push_back(repl);
			} else if (!valueTagIsFunction(valueTag(repl))) {
				out.push_back(valueString(libraryString(repl, m_stringPool)));
			}
			break;
		}
		case BuiltinFunctionId::CheckString:
			out.push_back(valueString(libraryString(args[0], m_stringPool)));
			break;
		case BuiltinFunctionId::StringFromBytes: {
			i32 address, count;
			if (args.size() < 2 || !valueToInteger(args[0], address) || !valueToInteger(args[1], count) ||
				count < 0)
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			Span<const u8> span;
			if (count != 0 && !m_memory.bindMappedReadView(static_cast<u32>(address), static_cast<u32>(count), span))
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const auto bytes = span.empty() ? std::string_view{} : std::string_view{reinterpret_cast<const char*>(span.data()), span.size()};
			out.push_back(valueString(m_stringPool.intern(bytes)));
			break;
		}
		case BuiltinFunctionId::StringSub: {
			const auto slice = StringRange::select(m_stringPool, args, false);
			out.push_back(valueString(slice.count == slice.length ? slice.id : m_stringPool.internSlice(slice.id, slice.first, slice.count)));
			break;
		}
		case BuiltinFunctionId::CoroutineCreate: {
			if (args.empty() || !valueTagIsLuaFunction(valueTag(args[0]))) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(valueThread(createThread(args[0])));
			break;
		}
		case BuiltinFunctionId::CoroutineRunning:
			out.push_back(valueThread(m_activeThread->address));
			out.push_back(valueBool(m_activeThread == &m_rootView));
			break;
		case BuiltinFunctionId::CoroutineStatus:
		case BuiltinFunctionId::CoroutineIsYieldable: {
			const u32 address = args.empty() && id == BuiltinFunctionId::CoroutineIsYieldable ? m_activeThread->address
				: !args.empty() && valueIsThread(args[0]) ? asThread(args[0], m_heap) : 0u;
			if (address == 0u) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			if (id == BuiltinFunctionId::CoroutineIsYieldable) out.push_back(valueBool(coroutineYieldable(address)));
			else out.push_back(valueInteger(ThreadRecord::read(m_memory, address, ThreadField::Status)));
			break;
		}
		case BuiltinFunctionId::CoroutineClose:
		case BuiltinFunctionId::CoroutineResume:
		case BuiltinFunctionId::CoroutineYield:
			throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		case BuiltinFunctionId::Error:
			throw LuaThrownValueError(args[0]);
		case BuiltinFunctionId::StringByte:
		case BuiltinFunctionId::PCall:
		case BuiltinFunctionId::XPCall:
			BMSX_UNREACHABLE(); // Direct result placement at the call site.
	}
}

void CPU::runBuiltinNextValue(Value target, Value key, BuiltinResults& out) {
	Value nextKey;
	Value nextValue;
	if (valueTag(target) == ValueTag::RomTable) m_heap.romTables.nextEntry(valuePayload(target), key, nextKey, nextValue);
	else if (valueIsTable(target)) TableRecord(m_heap, valuePayload(target)).nextEntry(key, nextKey, nextValue);
	else throw LuaExecutionError(LUA_FAULT_REASON_ITERATE_NON_TABLE);
	out.push_back(nextKey);
	if (!isNil(nextKey)) out.push_back(nextValue);
}

void CPU::runBuiltinRawSet(BuiltinArgsView args, BuiltinResults& out) {
	const Value target = args[0];
	if (valueTag(target) == ValueTag::RomTable) throw LuaExecutionError(LUA_FAULT_REASON_READ_ONLY_TABLE);
	if (!valueIsTable(target) || args.size() < 3) {
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	}
	TableRecord(m_heap, valuePayload(target)).set(args[1], args[2]);
	out.push_back(target);
}

void CPU::runBuiltinSelect(BuiltinArgsView args, BuiltinResults& out, int resultLimit) {
	const int count = static_cast<int>(args.size()) - 1;
	Value selector = args[0];
	if (valueIsString(selector)) {
		const auto text = m_stringPool.bytes(asStringId(selector));
		if (text == "#") {
			out.push_back(valueInteger(count));
			return;
		}
		selector = scanNumeral(text);
	}
	int start;
	if (!valueToInteger(selector, start)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (start < 0) start += count + 1;
	if (start < 1) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const int available = std::max(count + 1 - start, 0);
	const int produced = resultLimit < 0 ? available : std::min(available, resultLimit);
	for (int index = 0; index < produced; ++index) out.push_back(args[start + index]);
}

void CPU::runBuiltinStringChar(BuiltinArgsView args, BuiltinResults& out) {
	m_concatBuffer.resize(args.size());
	for (size_t i = 0; i < args.size(); ++i) {
		const auto byte = static_cast<u32>(libraryInteger(args[i], m_stringPool));
		if (byte > 0xffu) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		m_concatBuffer[i] = static_cast<char>(byte);
	}
	out.push_back(valueString(m_stringPool.intern(m_concatBuffer)));
}

} // namespace bmsx
