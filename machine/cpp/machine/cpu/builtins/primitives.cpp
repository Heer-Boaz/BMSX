#include "machine/cpu/cpu.h"

#include "common/number_format.h"
#include "machine/common/numeric.h"
#include "machine/cpu/builtins/lua_random.h"
#include "machine/cpu/builtins/string_library.h"
#include "machine/cpu/values/value_arithmetic.h"
#include "machine/cpu/values/value_comparison.h"
#include "machine/cpu/builtins/scalar.h"
#include "spec/blua32/builtin.h"
#include "spec/blua32/machine_strings.h"

#include <algorithm>
#include <charconv>
#include <cmath>

namespace bmsx {

StringRange::Arguments StringRange::checkSub(StringPool& strings, const Value* base, size_t count) {
	const BuiltinArgsView args(base, count);
	const Value i = args[1], j = args[2]; // Fetch both before a collecting number conversion.
	const StringId id = libraryString(args[0], strings);
	return {id, libraryInteger(i, strings), isNil(j) ? -1 : libraryInteger(j, strings)};
}

// Synchronous library primitives. The call site owns charging, transfers to
// other activations and placement of results into the caller's window.
// As in LuaJIT lib_base.c, assert/select return the number of trailing arguments
// already on the stack. Newly computed values go in out instead.
int CPU::callBuiltinFunction(BuiltinFunctionId id, BuiltinArgsView args, BuiltinResults& out) {
	if (auto scalar = SCALAR_BUILTINS[static_cast<size_t>(id)]) {
		out.push(scalar(*this, args));
		return 0;
	}
	switch (id) {
		case BuiltinFunctionId::Assert:
			if (isTruthy(args[0])) return static_cast<int>(args.size());
			if (args.size() > 1) throw LuaThrownValueError(args[1]);
			throw LuaThrownValueError(valueString(m_stringPool.intern(args.empty()
				? "bad argument #1 to 'assert' (value expected)" : "assertion failed!")));
		case BuiltinFunctionId::ToNumber: {
			if (args.empty()) throw LuaThrownValueError(valueString(m_stringPool.intern("bad argument #1 to 'tonumber' (value expected)")));
			const Value v = args[0];
			if (isNil(args[1])) {
				out.push(valueIsNumber(v) ? v : valueIsString(v) ? scanNumeral(m_stringPool.bytes(asStringId(v))) : valueNil());
			} else {
				if (!valueIsString(v)) throw LuaThrownValueError(valueString(m_stringPool.intern("bad argument #1 to tonumber (string expected)")));
				const i32 radix = libraryInteger(args[1], m_stringPool);
				if (radix < 2 || radix > 36) throw LuaThrownValueError(valueString(m_stringPool.intern("bad argument #2 to tonumber (base out of range)")));
				out.push(scanNumeral(m_stringPool.bytes(asStringId(v)), radix));
			}
			break;
		}
		case BuiltinFunctionId::Frexp: {
			int exponent;
			const float fraction = std::frexp(libraryNumber(args[0], m_stringPool), &exponent);
			out.push(valueFloat(fraction));
			// libm leaves the exponent of an infinity or NaN unspecified.
			out.push(valueInteger(std::abs(fraction) < 1.0f ? exponent : 0));
			break;
		}
		case BuiltinFunctionId::Modf: {
			const Value v = args[0];
			if (valueIsInteger(v)) {
				out.push(v);
				out.push(valueFloat(0));
			} else {
				const float n = asFloat(valueIsFloat(v) ? v : checkMathNumber(v, m_stringPool));
				const float ip = std::trunc(n);
				out.push(ip >= -2147483648.0f && ip < 2147483648.0f ? valueInteger(static_cast<i32>(ip)) : valueFloat(ip));
				out.push(valueFloat(n == ip ? 0.0f : n - ip));
			}
			break;
		}
		case BuiltinFunctionId::Min:
		case BuiltinFunctionId::Max: {
			if (args.empty()) return FFH_TAILCALL;
			Value best = args[0];
			const auto order = id == BuiltinFunctionId::Min ? NumericOrder::Less : NumericOrder::Greater;
			for (size_t i = 1; i < args.size(); ++i) {
				const Value other = args[i];
				if (!valuesAreNumbers(best, other)) return FFH_TAILCALL;
				if (compareNumbers(other, best) == order) best = other;
			}
			out.push(best);
			break;
		}
		case BuiltinFunctionId::Pairs:
		case BuiltinFunctionId::IPairs: {
			if (args.empty()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const Value target = args[0];
			const bool pairs = id == BuiltinFunctionId::Pairs;
			if (pairs && valueIsTable(target) && TableRecord(m_heap, valuePayload(target)).metatableAddress())
				return FFH_TAILCALL;
			out.push(valueBuiltinFunction(pairs ? BuiltinFunctionId::Next : BuiltinFunctionId::IPairsAux));
			out.push(target);
			out.push(pairs ? valueNil() : valueInteger(0));
			if (pairs) out.push(valueNil()); // Lua 5.5 closing value
			break;
		}
		case BuiltinFunctionId::IPairsAux: {
			const auto target = args[0];
			const auto index = static_cast<i32>(static_cast<u32>(libraryInteger(args[1], m_stringPool)) + 1u);
			Value item;
			if (valueIsTable(target)) {
				TableRecord table(m_heap, valuePayload(target));
				item = table.getInteger(index);
				if (isNil(item) && table.metatableAddress()) return FFH_TAILCALL;
			} else if (valueTag(target) == ValueTag::RomTable) {
				item = m_heap.romTables.get(valuePayload(target), valueInteger(index));
			} else return FFH_TAILCALL;
			if (!isNil(item)) out.push(valueInteger(index));
			out.push(item);
			break;
		}
		case BuiltinFunctionId::Next:
			runBuiltinNextValue(args[0], args[1], out);
			break;
		case BuiltinFunctionId::RawSet:
			runBuiltinRawSet(args, out);
			break;
		case BuiltinFunctionId::TableJoin:
			runBuiltinTableJoin(args, out); break;
		case BuiltinFunctionId::Closure:
			runBuiltinClosure(args, out); break;
		case BuiltinFunctionId::TablePack: {
			const auto n = static_cast<u32>(args.size());
			auto table = createTable(n, 1);
			if (n) {
				// Fresh, current-white and sized for the complete argument list.
				auto array = table.values(n);
				for (u32 i = 0; i < n; ++i) array[i] = args[i];
			}
			table.setStringKey(PACK_COUNT_KEY, valueInteger(n));
			out.push(valueTable(table.address()));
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
			out.push(valueTable(createTable(nseq, nrec).address()));
			break;
		}
		case BuiltinFunctionId::TableCopy: {
			const Value source = args[0];
			if (valueTag(source) == ValueTag::RomTable) {
				out.push(valueTable(TableRecord::duplicate(m_heap, m_heap.romTables.tableTemplate(valuePayload(source)))));
				break;
			}
			if (!valueIsTable(source)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push(valueTable(asTable(source, m_heap).copyOwn().address()));
			break;
		}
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
		case BuiltinFunctionId::Select: {
			const int n = static_cast<int>(args.size());
			Value selector = args[0];
			if (valueIsString(selector)) {
				const auto text = m_stringPool.bytes(asStringId(selector));
				if (text.starts_with('#')) {
					out.push(valueInteger(n - 1));
					break;
				}
				selector = scanNumeral(text);
			}
			int i;
			if (!valueToInteger(selector, i)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			if (i < 0) i += n;
			else if (i > n) i = n;
			if (i < 1) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			return n - i;
		}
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
			out.push(valueString(m_stringPool.intern(text)));
			break;
		}
		case BuiltinFunctionId::ToString:
		case BuiltinFunctionId::Presentation: {
			if (args.size() == 0) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const auto v = args[0];
			if (valueIsString(v)) { out.push(v); break; }
			if (valueTag(v) < ValueTag::String) {
				out.push(valueString(valueIsNumber(v) ? internNumber(v, m_stringPool)
					: m_stringPool.intern(valueToString(v, m_stringPool))));
				break;
			}
			Value name = valueNil();
			if (valueIsTable(v)) {
				const auto meta = TableRecord(m_heap, valuePayload(v)).metatableAddress();
				if (meta) {
					if (id == BuiltinFunctionId::ToString) return FFH_TAILCALL;
					const TableRecord mt(m_heap, meta);
					const Value method = mt.getStringKey(TO_STRING_KEY);
					if (!isNil(method)) { out.push(valueNil()); out.push(method); break; }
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
			out.push(valueString(m_stringPool.intern(std::string_view(text, end - text))));
			if (valueIsString(name)) out.push(name);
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
				out.push(isTruthy(args[1]) ? valueFloat(static_cast<float>(bits >> 40) * 0x1p-24f)
					: valueInteger(static_cast<i32>(bits)));
			}
			m_memory.invalidateRamWrite(offset, LuaRandom::stateBytes);
			break;
		}
		case BuiltinFunctionId::StringReplacement: {
			const Value repl = args[0];
			if (valueIsTable(repl) || valueTag(repl) == ValueTag::RomTable) {
				out.push(valueNil());
				out.push(repl);
			} else if (!valueTagIsFunction(valueTag(repl))) {
				out.push(valueString(libraryString(repl, m_stringPool)));
			}
			break;
		}
		case BuiltinFunctionId::CheckString:
			out.push(valueString(libraryString(args[0], m_stringPool)));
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
			out.push(valueString(m_stringPool.intern(bytes)));
			break;
		}
		case BuiltinFunctionId::StringReverse:
			out.push(valueString(putString<BuiltinFunctionId::StringReverse>(*this, libraryString(args[0], m_stringPool))));
			break;
		case BuiltinFunctionId::StringLower:
			out.push(valueString(putString<BuiltinFunctionId::StringLower>(*this, libraryString(args[0], m_stringPool))));
			break;
		case BuiltinFunctionId::StringUpper:
			out.push(valueString(putString<BuiltinFunctionId::StringUpper>(*this, libraryString(args[0], m_stringPool))));
			break;
		case BuiltinFunctionId::StringSub: {
			const auto slice = StringRange::select(m_stringPool, StringRange::checkSub(m_stringPool, args.data(), args.size()));
			out.push(valueString(slice.count == slice.length ? slice.id : m_stringPool.internSlice(slice.id, slice.first, slice.count)));
			break;
		}
		case BuiltinFunctionId::CoroutineCreate: {
			if (args.empty() || !valueTagIsFunction(valueTag(args[0]))) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push(valueThread(createThread(args[0])));
			break;
		}
		case BuiltinFunctionId::CoroutineRunning:
			out.push(valueThread(m_activeThread->address));
			out.push(valueBool(m_activeThread == &m_rootView));
			break;
		case BuiltinFunctionId::CoroutineStatus:
		case BuiltinFunctionId::CoroutineIsYieldable: {
			const u32 address = args.empty() && id == BuiltinFunctionId::CoroutineIsYieldable ? m_activeThread->address
				: !args.empty() && valueIsThread(args[0]) ? asThread(args[0], m_heap) : 0u;
			if (address == 0u) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			if (id == BuiltinFunctionId::CoroutineIsYieldable) out.push(valueBool(coroutineYieldable(address)));
			else out.push(valueInteger(ThreadRecord::read(m_memory, address, ThreadField::Status)));
			break;
		}
		case BuiltinFunctionId::Error:
			throw LuaThrownValueError(args[0]);
		case BuiltinFunctionId::CoroutineClose:
		case BuiltinFunctionId::CoroutineResume:
		case BuiltinFunctionId::CoroutineWrapAux:
		case BuiltinFunctionId::CoroutineYield:
		case BuiltinFunctionId::StringByte:
		case BuiltinFunctionId::PCall:
		case BuiltinFunctionId::XPCall:
		default:
			BMSX_UNREACHABLE(); // Direct result placement at the call site.
	}
	return 0;
}

void CPU::runBuiltinNextValue(Value target, Value key, BuiltinResults& out) {
	Value nextKey;
	Value nextValue;
	if (valueTag(target) == ValueTag::RomTable) m_heap.romTables.nextEntry(valuePayload(target), key, nextKey, nextValue);
	else if (valueIsTable(target)) TableRecord(m_heap, valuePayload(target)).nextEntry(key, nextKey, nextValue);
	else throw LuaExecutionError(LUA_FAULT_REASON_ITERATE_NON_TABLE);
	out.push(nextKey);
	if (!isNil(nextKey)) out.push(nextValue);
}

void CPU::runBuiltinRawSet(BuiltinArgsView args, BuiltinResults& out) {
	const Value target = args[0];
	if (valueTag(target) == ValueTag::RomTable) throw LuaExecutionError(LUA_FAULT_REASON_READ_ONLY_TABLE);
	if (!valueIsTable(target) || args.size() < 3) {
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	}
	TableRecord(m_heap, valuePayload(target)).set(args[1], args[2]);
	out.push(target);
}

// LuaJIT lj_buf.c: lj_buf_putstr_reverse/lower/upper + lj_buf_tostr.
// Only bytes live here; the same buffer is reused by CAT and table.concat.
template<BuiltinFunctionId op>
StringId CPU::putString(CPU& cpu, StringId id) {
	const auto source = cpu.m_stringPool.bytes(id);
	const size_t len = source.size();
	if (len >= MAIN_RAM_SIZE) throw LuaOutOfMemorySignal{};
	auto& buffer = cpu.m_concatBuffer;
	buffer.resize(len);
	if constexpr (op == BuiltinFunctionId::StringReverse) {
		std::reverse_copy(source.begin(), source.end(), buffer.begin());
	} else {
		for (size_t i = 0; i < len; ++i) {
			u32 c = static_cast<u8>(source[i]);
			if constexpr (op == BuiltinFunctionId::StringLower) {
				if (c >= 'A' && c <= 'Z') c += 0x20;
			} else {
				if (c >= 'a' && c <= 'z') c -= 0x20;
			}
			buffer[i] = static_cast<char>(c);
		}
	}
	return cpu.m_stringPool.intern(buffer);
}

template StringId CPU::putString<BuiltinFunctionId::StringReverse>(CPU&, StringId);
template StringId CPU::putString<BuiltinFunctionId::StringLower>(CPU&, StringId);
template StringId CPU::putString<BuiltinFunctionId::StringUpper>(CPU&, StringId);

void CPU::runBuiltinStringChar(BuiltinArgsView args, BuiltinResults& out) {
	m_concatBuffer.resize(args.size());
	for (size_t i = 0; i < args.size(); ++i) {
		const auto byte = static_cast<u32>(libraryInteger(args[i], m_stringPool));
		if (byte > 0xffu) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		m_concatBuffer[i] = static_cast<char>(byte);
	}
	out.push(valueString(m_stringPool.intern(m_concatBuffer)));
}

} // namespace bmsx
