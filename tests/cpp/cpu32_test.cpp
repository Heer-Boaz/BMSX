#include "machine/cpu/cpu.h"
#include "machine/cpu/values/value_arithmetic.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/number32_cpu_fixture.h"
#include "support/bytecode_writer.h"
#include <iostream>
#include <iterator>
#include <stdexcept>
#include <tuple>

namespace {
using namespace bmsx;
void require(bool condition, const char* text) {
	if (!condition)
		throw std::runtime_error(text);
}
using test::Number32Machine;
Bc moveBc(ValueMoveKind kind) {
	return kind == ValueMoveKind::Copy ? Bc::MOV : kind == ValueMoveKind::FloatBits ? Bc::MOVFI : Bc::MOVIF;
}
// The function's first word: R2 = op(R0, R<selector>), or the selected MOV/LOADK/memory format.
u32 operationWord(OpCode op, u32 selector) {
	switch (op) {
	case OpCode::MOV: return instructionAD(u32(moveBc(static_cast<ValueMoveKind>(selector))), 2, 0);
	case OpCode::LOADK: return instructionAD(u32(Bc::LOADK), 2, selector);
	case OpCode::UNM: return instructionAD(u32(Bc::UNM), 2, 0);
	case OpCode::NOT: return instructionAD(u32(Bc::NOT), 2, 0);
	case OpCode::LEN: return instructionAD(u32(Bc::LEN), 2, 0);
	case OpCode::BNOT: return instructionAD(u32(Bc::BNOT), 2, 0);
	case OpCode::LOAD_MEM_D: return instructionABC(u32(loadBc(static_cast<u8>(selector))), 2, 0, 0);
	case OpCode::STORE_MEM_D: return instructionABC(u32(storeBc(static_cast<u8>(selector))), 2, 0, 0);
	default: return instructionABC(u32(arithmeticBc(BC_ARITH_FIRST_VV, op)), 2, 0, selector);
	}
}
test::Blua32TestImage operation(OpCode op, u32 selector = 1) {
	test::Blua32TestImage image;
	if (op == OpCode::EQ || op == OpCode::LT || op == OpCode::LE) {
		image.text.resize(8 * INSTRUCTION_BYTES);
		writeABC(image.text, 0, comparisonBc(BC_COMPARE_FIRST_VV, op, true), 0, 0, 1);
		writeAJ(image.text, 1, Bc::JMP, 0, 2);
		writeAD(image.text, 2, Bc::KBOOL, 2, 0);
		writeAJ(image.text, 3, Bc::JMP, 0, 1);
		writeAD(image.text, 4, Bc::KBOOL, 2, 1);
		writeAD(image.text, 5, Bc::RET, 2, 2);
		writeAD(image.text, 6, Bc::HALT, 0, 0);
		writeAJ(image.text, 7, Bc::JMP, 0, -2);
		image.functions = {{.firstWord = 0, .wordCount = 6, .numParams = 3, .maxStack = 8},
			{.firstWord = 6, .wordCount = 2, .maxStack = 8}};
		image.exceptionFunctionIndex = 1;
		return image;
	}
	image.text.resize(4 * INSTRUCTION_BYTES);
	writeInstructionWord(image.text, 0, operationWord(op, selector));
	writeAD(image.text, 1, Bc::RET, 2, 2);
	writeAD(image.text, 2, Bc::HALT, 0, 0);
	writeAJ(image.text, 3, Bc::JMP, 0, -2);
	image.functions = {{.firstWord = 0, .wordCount = 2, .numParams = 3, .maxStack = 8},
		{.firstWord = 2, .wordCount = 2, .maxStack = 8}};
	image.exceptionFunctionIndex = 1;
	return image;
}
Value calculate(OpCode op, Value a, Value b) {
	switch (op) {
	case OpCode::ADD:
		return valueAdd(a, b);
	case OpCode::SUB:
		return valueSubtract(a, b);
	case OpCode::MUL:
		return valueMultiply(a, b);
	case OpCode::DIV:
		return valueDivide(a, b);
	case OpCode::MOD:
		return valueModulo(a, b);
	case OpCode::FLOORDIV:
		return valueFloorDivide(a, b);
	case OpCode::POW:
		return valuePower(a, b);
	case OpCode::BAND:
		return valueInteger(integerOperand(a) & integerOperand(b));
	case OpCode::BOR:
		return valueInteger(integerOperand(a) | integerOperand(b));
	case OpCode::BXOR:
		return valueInteger(integerOperand(a) ^ integerOperand(b));
	case OpCode::SHL:
		return valueInteger(luaShiftLeft(integerOperand(a), integerOperand(b)));
	case OpCode::SHR:
		return valueInteger(luaShiftRight(integerOperand(a), integerOperand(b)));
	default:
		throw std::runtime_error("test operation");
	}
}
void scalarNumbers() {
	const Value values[] = {valueInteger(0), valueInteger(1), valueInteger(-1), valueInteger(INT32_MIN),
		valueInteger(INT32_MAX), valueInteger(16777217), valueFloat(16777216.0f), valueFloat(-2.5f), valueFloatBits(1),
		valueFloatBits(0x80000000), valueFloatBits(0x7f800000), valueFloatBits(0xff800000), valueFloatBits(0x7fa12345)};
	for (OpCode op : {OpCode::ADD, OpCode::SUB, OpCode::MUL, OpCode::DIV, OpCode::MOD, OpCode::FLOORDIV, OpCode::POW,
			 OpCode::BAND, OpCode::BOR, OpCode::BXOR, OpCode::SHL, OpCode::SHR}) {
		Number32Machine m(operation(op));
		const Value closure = m.cpu.activeThread()->currentFrame->function();
		bool first = true;
		for (Value a : values)
			for (Value b : values) {
				Value expected;
				try {
					expected = calculate(op, a, b);
				} catch (const LuaExecutionError&) {
					continue;
				}
				if (!first)
					m.cpu.beginCompletionCall(closure);
				first = false;
				auto registers = m.cpu.activeThread()->currentFrame->registers;
				registers.set(0, a);
				registers.set(1, b);
				registers.set(2, valueInteger(917));
				require(m.cpu.run(1000) == RunResult::Halted, "numeric function returns");
				const auto result = m.cpu.readCompletionValues();
				require(result.size() == 1 && result.get(0) == expected,
					"CPU opcode retains the numeric subtype and exact word");
			}
	}
	for (auto tag : {ValueTag::Nil, ValueTag::True, ValueTag::String}) {
		Number32Machine m(operation(OpCode::ADD));
		auto registers = m.cpu.activeThread()->currentFrame->registers;
		registers.set(0, tag == ValueTag::String ? valueString(m.cpu.stringPool().intern("not a number"))
			: tag == ValueTag::True ? valueBool(true) : valueNil());
		registers.set(1, valueInteger(1));
		registers.set(2, valueInteger(917));
		m.cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::ADD)]);
		require(m.cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_INVALID_ARGUMENT,
			"non-Numbers take the guest operand fault");
		require(m.cpu.readFrameRegister(0, 2) == valueInteger(917), "failed arithmetic leaves destination intact");
	}
}
void unaryAndCompare() {
	// One number crosses the boundary between integer rounding results
	// and binary32 results without a call to a library function.
	{
		test::Blua32TestImage image;
		image.text.resize(5 * INSTRUCTION_BYTES);
		writeAD(image.text, 0, Bc::FLOOR, 1, 0);
		writeAD(image.text, 1, Bc::CEIL, 2, 0);
		writeAD(image.text, 2, Bc::ROUND, 3, 0);
		writeAD(image.text, 3, Bc::ABS, 4, 0);
		writeAD(image.text, 4, Bc::RET, 1, 5);
		image.functions = {{.firstWord = 0, .wordCount = 5, .numParams = 1, .maxStack = 5}};
		Number32Machine m(image);
		m.cpu.activeThread()->currentFrame->registers.set(0, valueFloat(-2.5f));
		require(m.cpu.run(100) == RunResult::Halted, "numeric transforms return");
		const auto result = m.cpu.readCompletionValues();
		require(result.size() == 4 && result.get(0) == valueInteger(-3) && result.get(1) == valueInteger(-2)
			&& result.get(2) == valueInteger(-3) && result.get(3) == valueFloat(2.5f),
			"negative ties round away from zero and ABS preserves Float");
	}
	for (auto op : {OpCode::UNM, OpCode::BNOT})
		for (Value value : {valueInteger(INT32_MIN), valueInteger(1), valueFloatBits(0x7fa12345),
				 valueFloatBits(0xffc00000), valueFloatBits(0x80000000)}) {
			if (op == OpCode::BNOT && !valueIsInteger(value))
				continue;
			Number32Machine m(operation(op));
			m.cpu.activeThread()->currentFrame->registers.set(0, value);
			m.cpu.run(100);
			const auto expected = op == OpCode::UNM ? valueNegate(value) : valueInteger(~asInteger(value));
			require(m.cpu.readCompletionValues().get(0) == expected,
				"unary operations preserve subtype and raw negated NaN payloads");
		}
	// Independent outcomes; do not use compareNumbers as its own oracle or
	// run the next comparison inside a previous case's guest exception handler.
	const Value nan = valueFloatBits(0x7fa12345), minusZero = valueFloatBits(0x80000000);
	const Value above = valueInteger(16777217), rounded = valueFloat(16777216.0f);
	struct Case { Value a, b; bool eq, lt, le; bool orderable = true; };
	const Case cases[] = {
		{above, rounded, false, false, false}, {rounded, above, false, true, true},
		{valueInteger(INT32_MAX), valueFloatBits(0x4f000000), false, true, true},
		{minusZero, valueInteger(0), true, false, true},
		{nan, nan, false, false, false}, {valueInteger(0), nan, false, false, false},
		{valueBool(true), valueBool(true), true, false, false, false},
		{valueNil(), valueInteger(0), false, false, false, false},
	};
	for (auto op : {OpCode::EQ, OpCode::LT, OpCode::LE}) {
		const auto image = operation(op);
		for (const auto& c : cases) {
			Number32Machine m(image);
			auto regs = m.cpu.activeThread()->currentFrame->registers;
			regs.set(0, c.a); regs.set(1, c.b);
			m.cpu.run(100);
			if (op != OpCode::EQ && !c.orderable) {
				require(m.cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_INVALID_ARGUMENT
					&& m.cpu.readEpcWord() == m.rom.textAddress, "invalid ordering faults at the compare");
			} else {
				const bool expected = op == OpCode::EQ ? c.eq : op == OpCode::LT ? c.lt : c.le;
				const auto result = m.cpu.readCompletionValues();
				require(m.cpu.readLuaFaultReasonWord() == 0 && result.size() == 1 && result.get(0) == valueBool(expected),
					"the numeric or equality branch returns its Lua result");
			}
		}
	}
}
void wordMoves() {
	for (auto kind : {ValueMoveKind::Copy, ValueMoveKind::FloatBits, ValueMoveKind::FloatFromBits}) {
		for (u32 word : {0u, 0x80000000u, 0x7fa12345u, 0xffa12345u, 0xffffffffu}) {
			for (int target : {0, 2}) {
				auto image = operation(OpCode::MOV);
				writeAD(image.text, 0, moveBc(kind), target, 0);
				writeAD(image.text, 1, Bc::RET, target, 2);
				Number32Machine m(image);
				const Value source = kind == ValueMoveKind::FloatBits ? valueFloatBits(word) : valueInteger(word);
				m.cpu.activeThread()->currentFrame->registers.set(0, source);
				const int charge = BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + BASE_CYCLES[static_cast<u8>(OpCode::RET)];
				require(m.cpu.run(charge) == RunResult::Halted, "word move returns its completed result");
				const Value expected = kind == ValueMoveKind::FloatFromBits ? valueFloatBits(word)
									   : kind == ValueMoveKind::FloatBits	? valueInteger(word)
																			: source;
				require(m.cpu.readCompletionValues().get(0) == expected,
					"MOV changes only the selected tag, including aliased operands and signaling NaNs");
				require(m.cpu.instructionBudgetRemaining == 0, "all MOV kinds cost two cycles in addition to RET");
			}
		}
	}
	for (auto kind : {ValueMoveKind::FloatBits, ValueMoveKind::FloatFromBits}) {
		for (Value bad : {valueNil(), valueBool(true), valueString(0),
				 kind == ValueMoveKind::FloatBits ? valueInteger(1) : valueFloat(1)}) {
			auto image = operation(OpCode::MOV);
			writeAD(image.text, 0, moveBc(kind), 2, 0);
			Number32Machine m(image);
			auto regs = m.cpu.activeThread()->currentFrame->registers;
			regs.set(0, bad);
			regs.set(2, valueInteger(917));
			m.cpu.run(1);
			require(m.cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_INVALID_ARGUMENT,
				"word reinterpretation requires its exact numeric subtype");
			require(
				m.cpu.readFrameRegister(0, 2) == valueInteger(917), "failed word move leaves the destination intact");
			require(m.cpu.instructionBudgetRemaining < 1, "failed word move retains its started charge");
		}
	}
}

void typedOperands() {
	const std::array<std::array<Value, 2>, 10> pairs{
		{{valueInteger(-1), valueInteger(-1)}, {valueInteger(INT32_MIN), valueInteger(-32)},
			{valueInteger(INT32_MAX), valueInteger(33)}, {valueInteger(16777217), valueInteger(1)},
			{valueFloat(1.0f), valueFloatBits(0x33800000)}, {valueInteger(16777217), valueFloat(16777216.0f)},
			{valueFloatBits(0x7fa12345), valueFloat(2.0f)}, {valueFloatBits(0xffc00000), valueInteger(0)},
			{valueFloatBits(0x80000000), valueInteger(-1)}, {valueFloatBits(1), valueFloatBits(0x7f800000)}}};
	for (OpCode op : {OpCode::ADD, OpCode::SUB, OpCode::MUL, OpCode::DIV, OpCode::MOD, OpCode::FLOORDIV, OpCode::POW,
			 OpCode::BAND, OpCode::BOR, OpCode::BXOR, OpCode::SHL, OpCode::SHR, OpCode::UNM, OpCode::BNOT}) {
		for (const auto& pair : pairs)
			// Operand forms: VV, KV and VK. LuaJIT has no constant-constant form.
			for (int form = 0; form < 3; ++form) {
				const bool unary = op == OpCode::UNM || op == OpCode::BNOT;
				if (unary && form != 0)
					continue;
				Value expected;
				try {
					expected = op == OpCode::UNM	? valueNegate(pair[0])
							   : op == OpCode::BNOT ? valueInteger(~integerOperand(pair[0]))
													: calculate(op, pair[0], pair[1]);
				} catch (const LuaExecutionError&) {
					continue;
				}
				auto image = operation(op);
				image.text.resize(6 * INSTRUCTION_BYTES);
				image.functions = {
					{.firstWord = 0, .wordCount = 4, .maxStack = 8}, {.firstWord = 4, .wordCount = 2, .maxStack = 8}};
				for (Value value : pair) {
					if (valueIsInteger(value))
						image.constants.emplace_back(asInteger(value));
					else
						image.constants.emplace_back(Blua32FloatConstant{valuePayload(value)});
				}
				writeAD(image.text, 0, Bc::LOADK, 0, 0);
				writeAD(image.text, 1, Bc::LOADK, 1, 1);
				const u8 first = form == 1 ? BC_ARITH_FIRST_KV : form == 2 ? BC_ARITH_FIRST_VK : BC_ARITH_FIRST_VV;
				if (unary) writeAD(image.text, 2, op == OpCode::UNM ? Bc::UNM : Bc::BNOT, 2, 0);
				else writeABC(image.text, 2, arithmeticBc(first, op), 2, 0, 1);
				writeAD(image.text, 3, Bc::RET, 2, 2);
				writeAD(image.text, 4, Bc::HALT, 0, 0);
				writeAJ(image.text, 5, Bc::JMP, 0, -2);
				Number32Machine m(image);
				require(m.cpu.run(1000) == RunResult::Halted, "typed operand function returns");
				const auto results = m.cpu.readCompletionValues();
				if (results.size() != 1 || results.get(0) != expected) {
					std::cerr << "typed op " << static_cast<int>(op) << " form " << form << " inputs " << std::hex
							  << pair[0] << ',' << pair[1] << std::dec << '\n';
					throw std::runtime_error("register/constant operands match Integer/Float semantics");
				}
			}
	}
}

void typedComparisons() {
	const Value values[] = {valueInteger(INT32_MIN), valueInteger(INT32_MAX), valueInteger(16777217),
		valueFloat(16777216.0f), valueFloatBits(0x4f000000), valueFloatBits(0x7fa12345), valueFloatBits(0xffc00000),
		valueFloatBits(0x80000000), valueFloatBits(1), valueInteger(0)};
	for (auto op : {OpCode::EQ, OpCode::LT, OpCode::LE})
		for (Value left : values)
			for (Value right : values) {
				for (int form = 0; form < 3; ++form) {
					auto image = operation(op);
					const auto old = image.text;
					image.text.resize(old.size() + 2 * INSTRUCTION_BYTES);
					std::copy(old.begin(), old.end(), image.text.begin() + 2 * INSTRUCTION_BYTES);
					image.functions[0].wordCount += 2;
					image.functions[1].firstWord += 2;
					for (Value value : {left, right}) {
						if (valueIsInteger(value))
							image.constants.emplace_back(asInteger(value));
						else
							image.constants.emplace_back(Blua32FloatConstant{valuePayload(value)});
					}
					writeAD(image.text, 0, Bc::LOADK, 0, 0);
					writeAD(image.text, 1, Bc::LOADK, 1, 1);
					const u8 first = form == 1 ? BC_COMPARE_FIRST_KV : form == 2 ? BC_COMPARE_FIRST_VK : BC_COMPARE_FIRST_VV;
					writeABC(image.text, 2, comparisonBc(first, op, true), 0, 0, 1);
					Number32Machine m(image);
					m.cpu.run(100);
					const auto order = compareNumbers(left, right);
					const bool expected = op == OpCode::EQ	 ? order == NumericOrder::Equal
										  : op == OpCode::LT ? order == NumericOrder::Less
															 : static_cast<int>(order) <= 0;
					require(m.cpu.readCompletionValues().get(0) == valueBool(expected),
						"typed compare/RK operands preserve exact mixed ordering, NaNs and fused jumps");
					const int cycles =
						2 * BASE_CYCLES[static_cast<u8>(OpCode::LOADK)] + BASE_CYCLES[static_cast<u8>(op)] +
						2 * BASE_CYCLES[static_cast<u8>(OpCode::JMP)] + BASE_CYCLES[static_cast<u8>(OpCode::RET)];
					if (m.cpu.instructionBudgetRemaining != 100 - cycles)
						std::cerr << "compare budget " << m.cpu.instructionBudgetRemaining << " expected "
								  << 100 - cycles << " op " << static_cast<int>(op) << " form " << form << " truth "
								  << expected << "\n";
					require(m.cpu.instructionBudgetRemaining == 100 - cycles,
						"both fused compare/jump outcomes retain the exact cycle charge");
				}
			}
}

void operandFaultPrefix() {
	auto image = operation(OpCode::MOV);
	image.text.resize(5 * INSTRUCTION_BYTES);
	image.constants = {i32{17}};
	image.functions = {
		{.firstWord = 0, .wordCount = 3, .maxStack = 8}, {.firstWord = 3, .wordCount = 2, .maxStack = 8}};
	writeAD(image.text, 0, Bc::LOADK, 0, 0);
	writeAD(image.text, 1, Bc::MOVFI, 2, 0);
	writeAD(image.text, 2, Bc::RET, 2, 2);
	writeAD(image.text, 3, Bc::HALT, 0, 0);
	writeAJ(image.text, 4, Bc::JMP, 0, -2);
	Number32Machine m(image);
	m.cpu.activeThread()->currentFrame->registers.set(2, valueInteger(917));
	m.cpu.run(5);
	require(m.cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_INVALID_ARGUMENT,
		"bad operand takes the exact guest fault");
	require(m.cpu.readFrameRegister(0, 0) == valueInteger(17) && m.cpu.readFrameRegister(0, 2) == valueInteger(917),
		"fault publishes only the completed prefix");
}

void memoryWords() {
	for (auto kind :
		{MemoryAccessKind::Word, MemoryAccessKind::U32LE, MemoryAccessKind::F32LE, MemoryAccessKind::F64LE}) {
		auto image = operation(OpCode::LOAD_MEM_D, static_cast<u32>(kind));
		Number32Machine m(image, true, MAPPED_PAGE_BYTE_SIZE);
		const u32 address = RAM_BASE + 0x200;
		m.memory.writeMappedU32LE(address, kind == MemoryAccessKind::F32LE ? 0xffa12345u : 0xffffffffu);
		if (kind == MemoryAccessKind::F64LE)
			m.memory.writeMappedF64LE(address, 16777217.0);
		m.cpu.activeThread()->currentFrame->registers.set(0, valueInteger(address));
		const int loadCharge = BASE_CYCLES[static_cast<u8>(OpCode::LOAD_MEM_D)] + (kind == MemoryAccessKind::F64LE ? 2 : 0);
		const int totalCharge = loadCharge + BASE_CYCLES[static_cast<u8>(OpCode::RET)];
		require(m.cpu.run(totalCharge) == RunResult::Halted, "a numeric memory load returns its completed result");
		const Value expected = kind == MemoryAccessKind::F32LE	 ? valueFloatBits(0xffa12345u)
							   : kind == MemoryAccessKind::F64LE ? valueFloat(16777216.0f)
																 : valueInteger(-1);
		require(m.cpu.readCompletionValues().get(0) == expected,
			"scalar load produces a signed word or raw/rounded Float as specified");
		require(m.cpu.instructionBudgetRemaining == 0,
			"F64 second-word transfer is charged exactly once");
	}
	for (auto kind : {MemoryAccessKind::Word, MemoryAccessKind::F32LE, MemoryAccessKind::F64LE}) {
		auto image = operation(OpCode::STORE_MEM_D, static_cast<u32>(kind));
		Number32Machine m(image, true, MAPPED_PAGE_BYTE_SIZE);
		const u32 address = RAM_BASE + 0x300;
		auto regs = m.cpu.activeThread()->currentFrame->registers;
		regs.set(0, valueInteger(address));
		regs.set(2, kind == MemoryAccessKind::F32LE ? valueFloatBits(0xffa12345) : valueInteger(-1));
		m.cpu.run(1);
		if (kind == MemoryAccessKind::F64LE)
			require(m.memory.readMappedF64LE(address) == -1.0, "external binary64 encoding widens Integer exactly");
		else
			require(m.memory.readMappedU32LE(address) == (kind == MemoryAccessKind::F32LE ? 0xffa12345u : 0xffffffffu),
				"word/F32 store preserves all bits");
	}
	for (auto op : {OpCode::LOAD_MEM_D, OpCode::STORE_MEM_D}) {
		auto image = operation(op, static_cast<u32>(MemoryAccessKind::F64LE));
		Number32Machine m(image, true, MAPPED_PAGE_BYTE_SIZE);
		m.cpu.activeThread()->currentFrame->registers.set(0, valueInteger(RAM_BASE + 1));
		m.cpu.run(1);
		require(m.cpu.instructionBudgetRemaining == 1 - (BASE_CYCLES[static_cast<size_t>(op)] + 2), "even alignment faults retain the started F64 format charge");
	}
	for (auto op : {OpCode::LOAD_MEM_D, OpCode::STORE_MEM_D})
		for (Value address : {valueNil(), valueBool(true), valueFloatBits(0x7fc00000), valueFloatBits(0x7f800000)}) {
			Number32Machine m(operation(op, static_cast<u32>(MemoryAccessKind::F64LE)));
			auto regs = m.cpu.activeThread()->currentFrame->registers;
			regs.set(0, address);
			regs.set(2, valueInteger(917));
			m.cpu.run(1);
			require(m.cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_INVALID_ARGUMENT,
				"F64 address conversion reports the operand fault");
			require(m.cpu.instructionBudgetRemaining == 1 - (BASE_CYCLES[static_cast<size_t>(op)] + 2),
				"F64 charges its second transfer before even address conversion can fail");
			require(m.cpu.readFrameRegister(0, 2) == valueInteger(917),
				"address conversion faults do not touch the value slot");
		}
}

test::Blua32TestImage constantImage() {
	auto image = operation(OpCode::LOADK);
	writeAD(image.text, 0, Bc::LOADK, 2, 1);
	image.constants = {i32{2}, Blua32FloatConstant{0xffa12345}};
	image.globalNames = {"saved", "graph"};
	image.systemGlobalNames = {"system"};
	return image;
}
test::Blua32TestImage regionImage(const std::string& name) {
	const auto abc = [](Bc bc, u32 a, u32 b, u32 c) { return instructionABC(u32(bc), a, b, c); };
	const auto ad = [](Bc bc, u32 a, u32 d) { return instructionAD(u32(bc), a, d); };
	std::vector<u32> program;
	if (name == "chain")
		program = {ad(Bc::MOV, 8, 0), abc(Bc::ADDVV, 2, 0, 1), abc(Bc::SHLVV, 3, 2, 4), abc(Bc::BXORVV, 2, 3, 5),
			ad(Bc::UNM, 3, 2), abc(Bc::MULVV, 2, 3, 1), abc(Bc::DIVVV, 3, 2, 1), ad(Bc::UNM, 3, 3),
			ad(Bc::SETGL, 3, 0), ad(Bc::GETGL, 4, 0), ad(Bc::RET, 2, 4)};
	else if (name == "table")
		program = {ad(Bc::MOV, 8, 0), abc(Bc::SETI, 8, 1, 1), abc(Bc::GETI, 2, 8, 1),
			abc(Bc::SETFIELD, 8, 0, 2), abc(Bc::GETFIELD, 3, 8, 0), abc(Bc::SELF, 4, 8, 0), abc(Bc::GETT, 6, 8, 7),
			ad(Bc::LEN, 9, 8), ad(Bc::RET, 2, 9)};
	else if (name == "words")
		program = {ad(Bc::MOV, 8, 0), abc(Bc::STWORDS, 1, 8, 3), ad(Bc::RET, 1, 4)};
	else if (name == "control")
		program = {ad(Bc::MTC0, 0, COP0_EPC), ad(Bc::MFC0, 2, COP0_EPC), ad(Bc::LOADKR, 3, 1), ad(Bc::RET, 2, 3)};
	else if (name == "loop")
		program = {ad(Bc::MOV, 8, 0), abc(Bc::ADDVV, 2, 2, 1), abc(Bc::SUBVV, 0, 0, 1), abc(Bc::NLEVV, 0, 0, 3),
			instructionAJ(u32(Bc::JMP), 0, -4), ad(Bc::RET, 2, 2)};
	else if (name == "typed-loop")
		program = {ad(Bc::LOADK, 0, 0), ad(Bc::KSMI, 1, 1), ad(Bc::KSMI, 2, 0), ad(Bc::LOADK, 3, 1),
			ad(Bc::LOADK, 4, 2), ad(Bc::KSMI, 5, 0), abc(Bc::ADDVV, 2, 2, 1), abc(Bc::ADDVV, 3, 3, 4),
			abc(Bc::SUBVV, 0, 0, 1), abc(Bc::NLEVV, 0, 0, 5), instructionAJ(u32(Bc::JMP), 0, -5), ad(Bc::RET, 2, 3)};
	else if (name == "memory")
		program = {abc(Bc::LDF64, 2, 0, 0), ad(Bc::MOV, 6, 2), abc(Bc::STF64, 2, 1, 0), abc(Bc::LDF32, 3, 1, 0),
			ad(Bc::RET, 2, 6)};
	else
		throw std::runtime_error("unknown CPU32 region fixture");
	test::Blua32TestImage image;
	image.text.resize((program.size() + 2) * INSTRUCTION_BYTES);
	for (u32 i = 0; i < program.size(); ++i) writeInstructionWord(image.text, i, program[i]);
	writeAD(image.text, static_cast<u32>(program.size()), Bc::HALT, 0, 0);
	writeAJ(image.text, static_cast<u32>(program.size()) + 1, Bc::JMP, 0, -2);
	image.functions = {{.firstWord = 0, .wordCount = static_cast<u32>(program.size()), .numParams = 8, .maxStack = 24},
		{.firstWord = static_cast<u32>(program.size()), .wordCount = 2, .maxStack = 8}};
	image.exceptionFunctionIndex = 1;
	image.constants = {std::string("field")};
	if (name == "typed-loop")
		image.constants = {i32{3}, Blua32FloatConstant{0x3f800000}, Blua32FloatConstant{0x3e800000}};
	image.globalNames = {"saved"};
	return image;
}
void scalarRegions() {
	for (const char* name : {"chain", "memory", "table", "words", "control", "loop"}) {
		Number32Machine m(regionImage(name), true, MAPPED_PAGE_BYTE_SIZE);
		auto r = m.cpu.activeThread()->currentFrame->registers;
		r.set(0, valueInteger(3));
		r.set(1, valueInteger(2));
		r.set(2, valueInteger(0));
		r.set(3, valueInteger(0));
		r.set(4, valueInteger(1));
		r.set(5, valueInteger(7));
		if (std::string(name) == "memory") {
			r.set(0, valueInteger(RAM_BASE + 0x100));
			r.set(1, valueInteger(RAM_BASE + 0x200));
			m.memory.writeMappedF64LE(RAM_BASE + 0x100, 16777217.0);
		} else if (std::string(name) == "table") {
			auto table = m.cpu.createTable(1, 1);
			r.set(0, valueTable(table.address()));
			r.set(7, valueFloat(1));
		} else if (std::string(name) == "words")
			r.set(0, valueInteger(RAM_BASE + 0x200));
		else if (std::string(name) == "control") {
			r.set(0, valueInteger(INT32_MIN));
			r.set(1, valueFloat(0));
		} else if (std::string(name) == "loop")
			r.set(1, valueInteger(1));
		m.cpu.run(1000);
		auto results = m.cpu.readCompletionValues();
		if (std::string(name) == "chain")
			require(results.size() == 3 && results.get(0) == valueInteger(-26) && results.get(1) == valueFloat(13) &&
						results.get(2) == valueFloat(13),
				"typed arithmetic/globals chain");
		if (std::string(name) == "table")
			require(results.size() == 8 && results.get(0) == valueInteger(2) && results.get(1) == valueInteger(2) &&
						results.get(7) == valueInteger(1),
				"Table opcode chain");
		if (std::string(name) == "memory")
			require(results.get(0) == valueFloat(16777216) &&
						m.memory.readMappedF64LE(RAM_BASE + 0x200) == 16777216.0,
				"external F64 transfer chain");
		if (std::string(name) == "words")
			require(m.memory.readMappedU32LE(RAM_BASE + 0x200) == 2, "counted word stores");
		if (std::string(name) == "control")
			require(results.get(0) == valueInteger(INT32_MIN) && valueIsString(results.get(1)),
				"control words and indirect constant index");
		if (std::string(name) == "loop")
			require(results.get(0) == valueInteger(3), "word-addressed backward jump");
	}
}

void typedLoopBoundaries() {
	for (int variant = 0; variant < 3; ++variant)
		for (int grant = 1; grant <= 100; ++grant) {
			Number32Machine scalar(regionImage("typed-loop"), false), normal(regionImage("typed-loop"));
			for (auto* machine : {&normal, &scalar}) {
				auto& m = *machine;
				auto* frame = m.cpu.activeThread()->currentFrame;
				for (int i = 0; i < 24; ++i)
					frame->registers.set(i, valueInteger(900 + i));
				if (variant != 0) {
					frame->setPc(frame->pc() + 6 * INSTRUCTION_BYTES);
					frame->registers.set(0, variant == 1 ? valueInteger(3) : valueFloat(3));
					frame->registers.set(1, variant == 1 ? valueInteger(1) : valueFloat(1));
					frame->registers.set(2, variant == 1 ? valueInteger(0) : valueFloat(0));
					frame->registers.set(3, valueFloatBits(0x3f800000));
					frame->registers.set(4, valueFloatBits(0x3e800000));
					frame->registers.set(5, valueInteger(0));
				}
			}
			const auto completed = [&](Number32Machine& m) {
				int consumed = 0;
				RunResult result = RunResult::Yielded;
				// The input schedule belongs to this fixture. Both CPUs independently
				// finish the function; no progress is chosen from the other's debit.
				for (const int offer : {grant, 1000}) {
					result = m.cpu.run(offer);
					consumed += offer - m.cpu.instructionBudgetRemaining;
					if (result == RunResult::Halted) break;
					require(result == RunResult::Yielded, "typed loop schedule remains runnable until return");
				}
				const auto* frame = m.cpu.activeThread()->currentFrame;
				const bool active = frame != nullptr;
				require(result == RunResult::Halted && !active, "the declared typed-loop schedule reaches completion");
				std::array<Value, 24> registers{};
				if (active)
					for (int i = 0; i < 24; ++i)
						registers[i] = frame->registers.get(i);
				std::vector<Value> values;
				const auto results = m.cpu.readCompletionValues();
				for (size_t i = 0; i < results.size(); ++i)
					values.push_back(results.get(i));
				return std::tuple{result, consumed, active ? frame->pc() : 0,
					active ? static_cast<bmsx::i32>(frame->top()) : 0, registers, values, m.cpu.readCauseWord(), m.cpu.readLuaFaultReasonWord(),
					m.cpu.lastPc};
			};
			const auto expected = completed(scalar), actual = completed(normal);
			if (actual != expected) {
				std::cerr << "typed loop variant " << variant << " grant " << grant << '\n';
				throw std::runtime_error("normal integer/F32 loop results and total charges match after independent completion");
			}
		}
}

void constantsGlobalsAndRestore() {
	auto image = constantImage();
	image.text.resize(5 * INSTRUCTION_BYTES);
	writeAJ(image.text, 1, Bc::JMP, 0, 0);
	writeAD(image.text, 2, Bc::RET, 2, 2);
	writeAD(image.text, 3, Bc::HALT, 0, 0);
	writeAJ(image.text, 4, Bc::JMP, 0, -2);
	image.functions[0].wordCount = 3;
	image.functions[1].firstWord = 3;
	Number32Machine m(image);
	m.cpu.setGlobalByKey(*m.cpu.stringPool().find("saved"), valueFloatBits(0xffa54321));
	m.cpu.setSystemGlobalByKey(*m.cpu.stringPool().find("system"), valueInteger(INT32_MIN));
	auto graph = m.cpu.createTable(), child = m.cpu.createTable();
	const auto self = m.cpu.stringPool().intern("self"), childKey = m.cpu.stringPool().intern("child");
	graph.setStringKey(self, valueTable(graph.address()));
	graph.setStringKey(childKey, valueTable(child.address()));
	child.setMetatableAddress(graph.address());
	m.cpu.setGlobalByKey(*m.cpu.stringPool().find("graph"), valueTable(graph.address()));
	const auto graphHash = graph.address(), childHash = child.address();
	const int prefixCharge = BASE_CYCLES[static_cast<u8>(OpCode::LOADK)] + BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	require(m.cpu.run(prefixCharge) == RunResult::Yielded && m.cpu.getFrameDepth() == 1,
		"the completed source group publishes the real active register graph before RET");
	require(m.cpu.readFrameRegister(0, 2) == valueFloatBits(0xffa12345), "Float constant preserves signaling NaN bits");
	const auto state = m.cpu.captureRuntimeState();
	const auto ram = m.memory.captureSaveState();
	m.cpu.activeThread()->currentFrame->registers.set(2, valueInteger(8));
	m.cpu.setGlobalByKey(*m.cpu.stringPool().find("saved"), valueInteger(7));
	for (int i = 0; i < 10; ++i)
		m.cpu.createTable();
	m.memory.restoreSaveState(ram);
	m.cpu.restoreRuntimeState(state);
	require(m.cpu.readFrameRegister(0, 2) == valueFloatBits(0xffa12345), "frame restore preserves raw Float word");
	require(m.cpu.getGlobalByKey(*m.cpu.stringPool().find("saved")) == valueFloatBits(0xffa54321),
		"compact global restore preserves raw Float word");
	require(m.cpu.getSystemGlobalByKey(*m.cpu.stringPool().find("system")) == valueInteger(INT32_MIN),
		"system globals retain signed Integer identity");
	auto restored = asTable(m.cpu.getGlobalByKey(*m.cpu.stringPool().find("graph")), m.cpu.gcHeap());
	auto restoredChild = asTable(restored.getStringKey(childKey), m.cpu.gcHeap());
	require(restored.address() == graphHash && restoredChild.address() == childHash,
		"heap restore preserves hash identities independently of payload ids");
	require(valuePayload(restored.getStringKey(self)) == restored.address() && restoredChild.metatableAddress() == restored.address(),
		"restore remaps cyclic Table and metatable edges");
	m.cpu.run(100);
	require(m.cpu.readCompletionValues().get(0) == valueFloatBits(0xffa12345), "restored function returns exact words");
}
// A halting system image with Integer constants and one name in each global
// namespace.
test::Blua32TestImage bankImage(u32 constantCount) {
	test::Blua32TestImage image;
	image.text.resize(2 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::HALT, 0, 0);
	writeAJ(image.text, 1, Bc::JMP, 0, -2);
	image.functions = {{.firstWord = 0, .wordCount = 2}};
	for (u32 index = 0; index < constantCount; ++index) image.constants.emplace_back(std::in_place_type<i32>, 1000 + index);
	image.globalNames = {"global"};
	image.systemGlobalNames = {"system"};
	return image;
}
// Constants are ROM Values: publishing an image charges the language heap nothing.
void constantsChargeNoHeap() {
	Number32Machine m(bankImage(64)), bare(bankImage(0));
	const size_t booted = m.cpu.luaHeap().usedBytes();
	require(booted == bare.cpu.luaHeap().usedBytes(), "constants charge no language heap");
	m.cpu.reset();
	require(m.cpu.luaHeap().usedBytes() == booted, "reset publishes the image again at the same cost");
}
void imageTablesLieInTheirRom() {
	for (const bool constants : {false, true}) {
		auto rom = test::encodeBlua32TestRom(RomImageDomain::System, bankImage(1));
		Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory);
		ExecutionAddressSpace addresses(memory);
		CPU cpu(memory, irq, addresses);
		u8* header = rom.bytes.data() + (addresses.resolveSystemDomain().imageAddress - SYSTEM_ROM_BASE);
		writeLE32(header + (constants ? BLUA32_IMAGE_CONSTANT_COUNT_OFFSET : BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET),
			SYSTEM_ROM_SIZE / 4u);
		std::string error;
		try { cpu.reset(); } catch (const std::runtime_error& e) { error = e.what(); }
		require(error == "BLua32 image tables are not backed by its ROM.", "reset bounds each image table by its ROM");
	}
}
void tableHeap() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	auto table = cpu.createTable(), child = cpu.createTable();
	const Value root = valueTable(table.address()), key = valueTable(child.address());
	table.set(key, valueFloatBits(0xffa12345));
	table.set(valueFloat(2.0f), valueInteger(9));
	for (i32 i = 1; i <= 512; ++i)
		table.setStringKey(cpu.stringPool().intern("field" + std::to_string(i)), valueInteger(i));
	cpu.collectHeap(root);
	require(table.get(key) == valueFloatBits(0xffa12345), "compact Table traces raw heap references");
	require(table.getInteger(2) == valueInteger(9), "integral Float key normalizes into array");
	for (i32 i = 1; i <= 512; ++i)
		require(table.getStringKey(*cpu.stringPool().find("field" + std::to_string(i))) == valueInteger(i),
			"compact hash growth retains entries");
}
} // namespace
int main(int argc, char** argv) {
	if (argc >= 2 && std::string_view(argv[1]) == "--execute-rom") {
		const bool collectAtHalt = argc == 4 && std::string_view(argv[3]) == "--collect-at-halt";
		if (argc > 3 && !collectAtHalt) return 2;
		const std::vector<u8> bytes(std::istreambuf_iterator<char>(std::cin), {});
		Memory memory(MemoryInit{bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory);
		ExecutionAddressSpace addresses(memory);
		CPU cpu(memory, irq, addresses);
		cpu.reset();
		cpu.run(argc >= 3 ? std::stoi(argv[2]) : 100000);
		while (collectAtHalt && cpu.isHaltedUntilIrq()) {
			cpu.collectHeap();
			cpu.clearHaltUntilIrq();
			cpu.run(cpu.instructionBudgetRemaining);
		}
		auto results = cpu.readCompletionValues();
		std::cout << "budget " << cpu.instructionBudgetRemaining << " fault " << cpu.readLuaFaultReasonWord() << "\n";
		for (size_t i = 0; i < results.size(); ++i) {
			const auto value = results.get(i);
			if (valueIsString(value))
				std::cout << "S " << cpu.stringPool().toString(asStringId(value)) << "\n";
			else
				std::cout << std::hex << static_cast<unsigned>(valueTag(value)) << ' ' << (valueTag(value) <= ValueTag::True ? 0u : valuePayload(value)) << "\n";
		}
		return 0;
	}
	if ((argc == 3 || argc == 4) && std::string(argv[1]) == "--rom") {
		auto image = operation(static_cast<OpCode>(std::stoul(argv[2])), argc == 4 ? std::stoul(argv[3]) : 1);
		const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image, MAPPED_PAGE_BYTE_SIZE);
		std::cout.write(reinterpret_cast<const char*>(rom.bytes.data()), rom.bytes.size());
		return 0;
	}
	if (argc == 3 && std::string(argv[1]) == "--rom-region") {
		const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, regionImage(argv[2]), MAPPED_PAGE_BYTE_SIZE);
		std::cout.write(reinterpret_cast<const char*>(rom.bytes.data()), rom.bytes.size());
		return 0;
	}
	if (argc == 2 && std::string(argv[1]) == "--rom-constants") {
		const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, constantImage());
		std::cout.write(reinterpret_cast<const char*>(rom.bytes.data()), rom.bytes.size());
		return 0;
	}
	try {
		scalarNumbers();
		unaryAndCompare();
		wordMoves();
		typedOperands();
		typedComparisons();
		operandFaultPrefix();
		memoryWords();
		scalarRegions();
		typedLoopBoundaries();
		constantsGlobalsAndRestore();
		constantsChargeNoHeap();
		imageTablesLieInTheirRom();
		tableHeap();
		std::cout << "CPU32 typed execution, compact roots, snapshots and Table tests passed\n";
		return 0;
	} catch (const std::exception& e) {
		std::cerr << e.what() << '\n';
		return 1;
	}
}
