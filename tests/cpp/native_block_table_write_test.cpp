#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/upvalue.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "machine/runtime/history/ram_history.h"
#include "spec/bmsx/model.h"
#include "support/native_region_fixture.h"

#include <algorithm>
#include <array>
#include <iostream>
#include <limits>
#include <numeric>
#include <span>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

int instructionCharge(std::span<const DecodedInstruction> instructions) {
	return std::accumulate(instructions.begin(), instructions.end(), 0,
		[](int cycles, const DecodedInstruction& inst) { return cycles + inst.baseCycles; });
}

void retainedFieldAddressesKeepIndependentLifetimes(CPU& cpu, Memory& memory) {
	const std::array keys{cpu.stringPool().intern("left"), cpu.stringPool().intern("right"), cpu.stringPool().intern("last")};
	std::array values{valueInteger(19), valueInteger(43), valueInteger(91)};
	ValueSlots constants(keys.size());
	auto table = cpu.createTable(0, 4);
	for (size_t i = 0; i < keys.size(); ++i) {
		constants.set(i, valueString(keys[i]));
		table.setStringKey(keys[i], values[i]);
	}
	std::array<int, keys.size()> predictions;
	predictions.fill(-1);
	for (size_t i = 0; i < keys.size(); ++i)
		require(table.getStringKeyCached(keys[i], predictions[i]) == values[i], "each own key has a live prediction");

	constexpr std::array selectors{0u, 1u, 0u, 1u, 2u, 2u};
	std::array<DecodedInstruction, selectors.size() + 1u> decoded{};
	std::array<NativeBlockInstruction, decoded.size()> source;
	for (size_t row = 0; row < selectors.size(); ++row) {
		const u32 key = selectors[row];
		decoded[row] = {.payload = DecodedInstruction::Payload::tableSlot(predictions[key]),
			.a = static_cast<u16>(row + 1u), .c = static_cast<i16>(key), .op = static_cast<u8>(OpCode::GETFIELD)};
	}
	decoded.back().op = static_cast<u8>(OpCode::JMP);
	decoded.back().setBx(0x2000u);
	for (size_t row = 0; row < decoded.size(); ++row) {
		decoded[row].width = 1;
		decoded[row].baseCycles = BASE_CYCLES[decoded[row].op];
		source[row] = {&decoded[row], 0x1000u + static_cast<u32>(row) * INSTRUCTION_BYTES};
	}
	auto block = test::compileNative(source, memory, cpu.stringPool());
	require(block->terminal.nextPc == 0x2000u && block->sideExits.size() == selectors.size(),
		"the two overlapping and one subsequent address lifetimes share a complete generated segment");
	ValueSlots registers(decoded.size());
	registers.set(0, valueTable(table.address()));
	NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap(),
		.globalValues = {}, .systemGlobalValues = {}};
	const auto check = [&] {
		state.remainingCycles = instructionCharge(decoded);
		const auto* exit = block->run(registers.view(), state);
		require(exit == &block->terminal && state.remainingCycles == 0, "all reads and the jump consume the exact grant");
		for (size_t row = 0; row < selectors.size(); ++row)
			require(registers.get(row + 1u) == values[selectors[row]], "each retained address supplies its current value lanes");
	};
	check();
	values[1] = valueBool(false);
	table.setStringKey(keys[1], values[1]);
	check();
}

void forwardedValuesRespectHeapAliasesAndExitPrefixes(CPU& cpu, Memory& memory) {
	const auto x = cpu.stringPool().intern("x"), y = cpu.stringPool().intern("y");
	for (bool sameKey : {false, true}) {
		auto a = cpu.createTable(0, 4), b = cpu.createTable(0, 4);
		const auto nodeX = a.setStringKey(x, valueInteger(11));
		const auto nodeY = a.setStringKey(y, valueInteger(12));
		const auto bx = b.setStringKey(x, valueInteger(21)), by = b.setStringKey(y, valueInteger(22));
		ValueSlots bank(4);
		bank.set(0, valueString(x)); bank.set(1, valueString(sameKey ? x : y)); bank.set(2, valueString(x));
		bank.set(3, valueString(cpu.stringPool().intern("missing")));
		std::array<NativeImageConstant, 4> keys;
		for (u32 i = 0; i < keys.size(); ++i) keys[i] = {i, bank.get(i)};
		for (bool sameTable : {true, false}) {
			std::array rows{
				DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(nodeX), .a = 0, .b = 0, .c = 2, .op = u8(OpCode::SETFIELD)},
				DecodedInstruction{.a = 2, .op = u8(OpCode::K0)},
				DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(sameTable ? (sameKey ? nodeX : nodeY) : (sameKey ? bx : by)),
					.a = 1, .b = 1, .c = 3, .op = u8(OpCode::SETFIELD)},
				DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(-1), .a = 4, .b = 0, .c = 2, .op = u8(OpCode::GETFIELD)},
				DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(-1), .a = 5, .b = 0, .c = 3, .op = u8(OpCode::GETFIELD)},
			};
			std::array<NativeBlockInstruction, rows.size()> instructions;
			for (u32 i = 0; i < rows.size(); ++i) {
				rows[i].baseCycles = BASE_CYCLES[rows[i].op]; rows[i].width = 1;
				instructions[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES};
			}
			const std::array sources{NativeBlockSource{instructions}};
			auto blocks = NativeCompiler{}.compile(sources, NativeCodeBindings(memory, cpu.stringPool()), {}, {.imageConstants = keys});
			ValueSlots regs(6);
			const auto first = valueFloatBits(0xffa12345), second = valueFromTag(ValueTag::True, 91);
			regs.set(0, valueTable(a.address())); regs.set(1, valueTable(sameTable ? a.address() : b.address()));
			regs.set(2, first); regs.set(3, second); regs.set(5, valueInteger(-1));
			NativeBlockRunState state{.constants = bank.view(), .heap = &cpu.gcHeap(), .remainingCycles = 1};
			const auto* exit = blocks.front()->run(regs.view(), state);
			require(exit->exit == NativeBlockExit::ReadField && exit->currentPc == instructions.back().pc
				&& state.remainingCycles == 1 - instructionCharge(rows) && regs.get(5) == valueInteger(-1),
				"the later missing key publishes the paid prefix without completing its own destination");
			const Value expected = sameKey && sameTable ? second : first;
			require(regs.get(2) == valueInteger(0) && regs.get(4) == expected && a.getStringKey(x) == expected,
				"forward exact stored bits across a disjoint key; do not forward across a possible receiver alias");
		}
	}
}

void fieldJoinSelectsTheExecutedStore(CPU& cpu, Memory& memory) {
	const auto x = cpu.stringPool().intern("join.x");
	auto table = cpu.createTable(0, 4), other = cpu.createTable(0, 4), absent = cpu.createTable(0, 4);
	const auto original = valueInteger(31), external = valueFromTag(ValueTag::False, 99);
	const auto slot = table.setStringKey(x, original);
	other.setStringKey(x, external);
	ValueSlots bank(2), regs(7);
	bank.set(0, valueString(x)); bank.set(1, valueInteger(-81));
	const std::array keys{NativeImageConstant{0, bank.get(0)}, NativeImageConstant{1, bank.get(1)}};
	// R6.x is guarded in the dominator. Neither the per-arm stores nor
	// the read at the join have a usable site prediction of their own.
	std::array rows{
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(slot), .a = 0, .b = 6, .op = u8(OpCode::GETFIELD)},
		DecodedInstruction{.a = 3, .op = u8(OpCode::JMPIF)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(-1), .a = 6, .c = 1, .op = u8(OpCode::SETFIELD)},
		DecodedInstruction{.op = u8(OpCode::JMP)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(-1), .a = 6, .c = 2, .op = u8(OpCode::SETFIELD)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(-1), .a = 4, .b = 6, .op = u8(OpCode::GETFIELD)},
	};
	std::array<NativeBlockInstruction, rows.size()> code;
	for (u32 i = 0; i < rows.size(); ++i) {
		rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
		code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES};
	}
	rows[1].setBx(code[4].pc); rows[3].setBx(code[5].pc);
	const auto all = std::span(code);
	// As with returns from a cloned callee, both incoming edges can target
	// an already emitted body. Its chosen locations cannot depend on either arm.
	constexpr unsigned join = 1;
	const std::array sources{NativeBlockSource{all.first<2>()}, NativeBlockSource{all.last<1>()},
		NativeBlockSource{all.subspan<2, 2>()}, NativeBlockSource{all.subspan<4, 1>()}};
	auto blocks = NativeCompiler{}.compile(sources, NativeCodeBindings(memory, cpu.stringPool()), {}, {.imageConstants = keys});
	const auto prefix = instructionCharge(std::span(rows).first<2>());
	const auto left = valueFloatBits(0xffa12345), right = valueFromTag(ValueTag::True, 91);
	regs.set(1, left); regs.set(2, right); regs.set(6, valueTable(table.address()));
	NativeBlockRunState state{.constants = bank.view(), .heap = &cpu.gcHeap()};
	for (const bool taken : {true, false}) {
		regs.set(3, valueBool(taken));
		const Value expected = taken ? right : left;
		const int arm = taken ? rows[4].baseCycles : rows[2].baseCycles + rows[3].baseCycles;
		for (const int grant : {1, prefix + 1, prefix + arm + 1}) {
			table.setStringKey(x, original);
			regs.set(4, valueNil());
			state.remainingCycles = grant;
			const auto* exit = blocks[0]->run(regs.view(), state);
			require(regs.get(0) == original && exit->exit == NativeBlockExit::Continue, "each arm observes the original lookup");
			if (grant == 1) {
				require(exit->nextPc == code[taken ? 4 : 2].pc && state.remainingCycles == grant - prefix
					&& table.getStringKey(x) == original && regs.get(4) == valueNil(), "a branch exit precedes the chosen store");
			} else if (grant == prefix + 1) {
				require(exit->nextPc == code[5].pc && state.remainingCycles == grant - prefix - arm
					&& table.getStringKey(x) == expected && regs.get(4) == valueNil(), "an exit after the store sees the new heap but not the join");
			} else {
				require(exit == &blocks[join]->terminal && state.remainingCycles == grant - prefix - arm - rows[5].baseCycles
					&& regs.get(4) == expected && table.getStringKey(x) == expected, "the join carries the exact selected word and tag");
			}
		}
	}
	table.setStringKey(x, original);
	regs.set(3, valueBool(true)); regs.set(2, valueNil()); regs.set(4, valueNil());
	state.remainingCycles = 100;
	const auto* miss = blocks[0]->run(regs.view(), state);
	require(miss->exit == NativeBlockExit::WriteField && miss->currentPc == code[4].pc
		&& state.remainingCycles == 100 - prefix - rows[4].baseCycles && table.getStringKey(x) == original && regs.get(4) == valueNil(),
		"deleting a proven field takes the semantic store exit before changing its node or publishing the join");

	regs.set(6, valueTable(other.address()));
	state.remainingCycles = 1;
	require(blocks[join]->run(regs.view(), state) == &blocks[join]->terminal && regs.get(4) == external
		&& state.remainingCycles == 1 - rows[5].baseCycles, "independent reentry imports the actual receiver, including its raw tag");
	ValueSlots shortWindow(5);
	shortWindow.set(4, original);
	for (const auto receiver : {valueNil(), valueTable(absent.address())}) {
		regs.set(6, receiver);
		state.remainingCycles = 1;
		const auto* exit = blocks[join]->run(regs.view(), state);
		require(exit->exit == NativeBlockExit::ScalarBoundary && exit->nextPc == code[5].pc && !exit->operands.replay.hasCompletedInstruction
			&& state.remainingCycles == 1 && regs.get(4) == external, "a missing incoming node leaves before any guest effect");
	}
	state.remainingCycles = 1;
	const auto* exit = blocks[join]->run(shortWindow.view(), state);
	require(exit->exit == NativeBlockExit::ScalarBoundary && state.remainingCycles == 1 && shortWindow.get(4) == original,
		"an imported receiver above the result belongs to public slot admission");

	// Both stores now supply known integers. Public entry must not treat
	// that private edge proof as a property of all objects with the same key.
	rows[2].c = rows[4].c = -2; // K1
	auto typed = NativeCompiler{}.compile(sources, NativeCodeBindings(memory, cpu.stringPool()), {}, {.imageConstants = keys});
	regs.set(6, valueTable(other.address()));
	for (const Value actual : {valueInteger(9), valueFloatBits(0x80000000)}) {
		other.setStringKey(x, actual);
		state.remainingCycles = 1;
		regs.set(4, original);
		const auto* joined = typed[join]->run(regs.view(), state);
		if (valueTag(actual) == ValueTag::Integer) {
			require(joined == &typed[join]->terminal && regs.get(4) == actual, "a public type guard imports the current word, not the incoming constant");
		} else {
			require(joined->exit == NativeBlockExit::ScalarBoundary && joined->nextPc == code[5].pc
				&& state.remainingCycles == 1 && regs.get(4) == original, "a public type miss replays without retagging the field");
		}
	}
	state.remainingCycles = 100;
	require(typed[0]->run(regs.view(), state) == &typed[join]->terminal && regs.get(4) == bank.get(1) && other.getStringKey(x) == bank.get(1),
		"the internal store establishes the new tag even when the previous tag did not satisfy the join");
}

void fieldEdgesInvalidateAliasesAndReboundReceivers(CPU& cpu, Memory& memory) {
	const auto x = cpu.stringPool().intern("edge.x");
	const auto av = valueInteger(7), bv = valueBool(false), newValue = valueFloatBits(0xff812345);
	auto a = cpu.createTable(0, 4), b = cpu.createTable(0, 4);
	const auto ax = a.setStringKey(x, av), bx = b.setStringKey(x, bv);
	ValueSlots bank(1), regs(6);
	bank.set(0, valueString(x)); regs.set(2, newValue); regs.set(5, bank.get(0));
	const std::array keys{NativeImageConstant{0, bank.get(0)}};
	for (const auto op : {OpCode::SETFIELD, OpCode::SETT, OpCode::MOV}) for (const bool alias : {false, true}) {
		const bool rebind = op == OpCode::MOV;
		a.setStringKey(x, av); b.setStringKey(x, bv);
		regs.set(0, valueTable(a.address())); regs.set(1, valueTable(alias ? a.address() : b.address()));
		std::array rows{
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(ax), .a = 3, .op = u8(OpCode::GETFIELD)},
			rebind ? DecodedInstruction{.b = 1, .op = u8(OpCode::MOV)}
				: DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(alias ? ax : bx), .a = 1,
					.b = static_cast<i16>(op == OpCode::SETT ? 5 : 0), .c = 2, .op = u8(op)},
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(rebind && !alias ? bx : ax), .a = 4, .op = u8(OpCode::GETFIELD)},
		};
		std::array<NativeBlockInstruction, rows.size()> code;
		for (u32 i = 0; i < rows.size(); ++i) {
			rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
			code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES};
		}
		const auto all = std::span(code);
		const std::array sources{NativeBlockSource{all.first<1>()}, NativeBlockSource{all.subspan<1, 1>()}, NativeBlockSource{all.last<1>()}};
		auto blocks = NativeCompiler{}.compile(sources, NativeCodeBindings(memory, cpu.stringPool()), {}, {.imageConstants = keys});
		NativeBlockRunState state{.constants = bank.view(), .heap = &cpu.gcHeap(), .remainingCycles = 100};
		const auto* exit = blocks[0]->run(regs.view(), state);
		const Value expected = rebind ? (alias ? av : bv) : (alias ? newValue : av);
		require(exit == &blocks[2]->terminal && state.remainingCycles == 100 - instructionCharge(rows)
			&& regs.get(3) == av && regs.get(4) == expected, "a may-alias store kills the value; rebinding the receiver also kills its location");
	}
}

void loopFieldGuardsPrecedeGuestEffects(CPU& cpu, Memory& memory) {
	constexpr u32 pc = 0x3000u;
	auto& heap = cpu.gcHeap();
	std::array<u32, 1> cells{};
	const u32 closure = heap.budget.allocateClosureRecord(1, false, cells);
	ClosureRecord::initialize(memory, closure, {}, heap.white(), 1, false, false);
	ClosureRecord::setCaptureAddress(memory, closure, 0, cells[0]);
	auto t = cpu.createTable(0, 4);
	const auto x = cpu.stringPool().intern("loopX"), y = cpu.stringPool().intern("loopY");
	const auto xSlot = t.setStringKey(x, valueInteger(11)), ySlot = t.setStringKey(y, valueInteger(12));
	ValueSlots bank(2), regs(5);
	regs.set(1, valueTable(t.address())); // distinct SSA parameter, same runtime object as capture
	for (bool alias : {false, true}) {
		bank.set(0, valueString(x)); bank.set(1, valueString(alias ? x : y));
		const std::array keys{NativeImageConstant{0, bank.get(0)}, NativeImageConstant{1, bank.get(1)}};
		std::array rows{
			DecodedInstruction{.op = u8(OpCode::GETUP)},
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(xSlot), .a = 2, .op = u8(OpCode::GETFIELD)},
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(alias ? xSlot : ySlot), .a = 1, .b = 1, .c = 3, .op = u8(OpCode::SETFIELD)},
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(xSlot), .a = 4, .op = u8(OpCode::GETFIELD)},
			DecodedInstruction{.op = u8(OpCode::JMP)},
		};
		rows.back().setBx(pc);
		std::array<NativeBlockInstruction, rows.size()> instructions;
		for (u32 i = 0; i < rows.size(); ++i) {
			rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
			instructions[i] = {&rows[i], pc + i * INSTRUCTION_BYTES};
		}
		const std::array sources{NativeBlockSource{instructions}};
		auto blocks = NativeCompiler{}.compile(sources, NativeCodeBindings(memory, cpu.stringPool()), {}, {.imageConstants = keys});
		Upvalue::store(heap, cells[0], valueTable(t.address()));
		for (Value v : {valueFloatBits(0xffa12345), valueFromTag(ValueTag::True, 39)}) {
			const auto old = t.getStringKey(x);
			regs.set(3, v);
			NativeBlockRunState state{.constants = bank.view(), .heap = &heap, .remainingCycles = 1, .closure = closure};
			const auto* exit = blocks[0]->run(regs.view(), state);
			require(exit == &blocks[0]->terminal && state.remainingCycles == 1 - instructionCharge(rows)
				&& regs.get(2) == old && regs.get(4) == (alias ? v : old) && t.getStringKey(alias ? x : y) == v,
				"an aliased write changes the loop field's bits without invalidating its node; a disjoint write preserves both");
		}
		auto empty = cpu.createTable();
		Upvalue::store(heap, cells[0], valueTable(empty.address()));
		regs.set(0, valueInteger(71)); regs.set(3, valueInteger(-1));
		const auto old = t.getStringKey(alias ? x : y);
		NativeBlockRunState miss{.constants = bank.view(), .heap = &heap, .remainingCycles = 20, .closure = closure};
		const auto* exit = blocks[0]->run(regs.view(), miss);
		require(exit->exit == NativeBlockExit::ScalarBoundary && exit->nextPc == pc && miss.remainingCycles == 20
			&& regs.get(0) == valueInteger(71) && t.getStringKey(alias ? x : y) == old,
			"a new grant checks the new receiver and replays before the first effect when its layout differs");
	}
}

void recordedFieldRecurrencesRespectAliasesAndPartialLaps(CPU& cpu, Memory& memory) {
	constexpr u32 pc = 0x3800;
	auto& heap = cpu.gcHeap();
	std::array<u32, 1> cells{};
	const u32 closure = heap.budget.allocateClosureRecord(1, false, cells);
	ClosureRecord::initialize(memory, closure, {}, heap.white(), 1, false, false);
	ClosureRecord::setCaptureAddress(memory, closure, 0, cells[0]);
	const auto x = cpu.stringPool().intern("carriedX"), y = cpu.stringPool().intern("disjointY");
	ValueSlots constants(2);
	for (bool sameKey : {false, true}) for (bool sameTable : {false, true}) {
		auto p = cpu.createTable(0, 4), other = cpu.createTable(0, 4);
		auto q = sameTable ? p : other;
		const auto key = sameKey ? x : y;
		constants.set(0, valueString(x)); constants.set(1, valueString(key));
		const std::array keys{NativeImageConstant{0, constants.get(0)}, NativeImageConstant{1, constants.get(1)}};
		const int node = p.setStringKey(x, valueInteger(7));
		const int second = q.setStringKey(key, valueInteger(40));
		Upvalue::store(heap, cells[0], valueTable(p.address()));
		std::array rows{
			DecodedInstruction{.op = u8(OpCode::GETUP)},
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(node), .a = 2, .op = u8(OpCode::GETFIELD)},
			DecodedInstruction{.a = 3, .b = 2, .c = 4, .op = u8(OpCode::ADD)},
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(node), .c = 3, .op = u8(OpCode::SETFIELD)},
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(node), .a = 5, .op = u8(OpCode::GETFIELD)},
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(second), .a = 1, .b = 1, .c = 6, .op = u8(OpCode::SETFIELD)},
			DecodedInstruction{.a = 6, .b = 7, .op = u8(OpCode::MOV)},
			DecodedInstruction{.op = u8(OpCode::JMP)},
		};
		rows.back().setBx(pc);
		for (unsigned i = 0; i < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++i)
			rows[2].observeNativeNumericTypes(valueInteger(7), valueInteger(1));
		std::array<NativeBlockInstruction, rows.size()> instructions;
		for (u32 i = 0; i < rows.size(); ++i) {
			rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
			instructions[i] = {&rows[i], pc + i * INSTRUCTION_BYTES};
		}
		const std::array source{NativeBlockSource{instructions}};
		auto code = NativeCompiler{}.compile(source, NativeCodeBindings(memory, cpu.stringPool()), {},
			{.imageConstants = keys, .link = NativeTraceLink::Loop});
		const bool alias = sameTable && sameKey;
		for (bool miss : {false, true}) {
			q.setStringKey(key, valueInteger(40)); p.setStringKey(x, valueInteger(7));
			ValueSlots regs(8);
			regs.set(1, valueTable(q.address())); regs.set(4, valueInteger(1));
			regs.set(6, valueInteger(40)); regs.set(7, miss ? valueNil() : valueInteger(40));
			const int lap = instructionCharge(rows);
			NativeBlockRunState state{.constants = constants.view(), .heap = &heap, .remainingCycles = 3 * lap, .closure = closure};
			const auto* exit = code.front()->run(regs.view(), state);
			const int result = alias ? 41 : miss ? 9 : 10;
			require(regs.get(2) == valueInteger(result - 1) && regs.get(5) == valueInteger(result)
				&& p.getStringKey(x) == valueInteger(alias && !miss ? 40 : result),
				"the next iteration reads the latest must- or may-alias store, not the pre-roll value");
			if (miss) {
				require(exit->exit == NativeBlockExit::WriteField && exit->currentPc == instructions[5].pc
					&& regs.get(6) == valueNil() && state.remainingCycles == 2 * lap - instructionCharge(std::span(rows).first(6)),
					"a nil-store exit on the second lap observes the completed first heap write and pays only its prefix");
			} else require(exit->nextPc == pc && state.remainingCycles == 0 && q.getStringKey(key) == valueInteger(40),
				"the paid backedge has completed both stores");
		}
	}
}

void liveValuesSurviveFieldReadsAndColdExits(CPU& cpu, Memory& memory) {
	const auto key = cpu.stringPool().intern("field under register pressure");
	auto table = cpu.createTable(0, 4);
	const int prediction = table.setStringKey(key, valueInteger(41));
	ValueSlots constants(1); constants.set(0, valueString(key));
	for (const auto firstRead : {OpCode::GETFIELD, OpCode::SELF}) {
		// Six live typed words span the saved bank and the remaining inline
		// word registers. Both cold frontiers must publish their exact prefix.
		std::array<DecodedInstruction, 16> decoded{};
		for (size_t i = 0; i != 6; ++i) {
			decoded[i].op = static_cast<u8>(OpCode::KSMI);
			decoded[i].a = static_cast<u16>(i + 1);
			decoded[i].setSbx(static_cast<i32>((i + 1) * 11));
		}
		decoded[6].op = static_cast<u8>(firstRead); decoded[6].a = 7;
		decoded[7].op = static_cast<u8>(OpCode::GETFIELD); decoded[7].a = 9;
		for (size_t i : {6u, 7u}) decoded[i].tableCacheSlot() = prediction;
		for (size_t i = 8; i != 15; ++i) {
			decoded[i].op = static_cast<u8>(OpCode::ADD); decoded[i].a = 10;
			decoded[i].b = i == 8 ? 1 : 10;
			decoded[i].c = static_cast<i16>(i < 13 ? i - 6 : i == 13 ? 7 : 9);
		}
		decoded.back().op = static_cast<u8>(OpCode::JMP); decoded.back().setBx(0x2000u);
		std::array<NativeBlockInstruction, decoded.size()> source;
		for (size_t i = 0; i != decoded.size(); ++i) {
			decoded[i].width = 1; decoded[i].baseCycles = BASE_CYCLES[decoded[i].op];
			source[i] = {&decoded[i], 0x1000u + static_cast<u32>(i) * INSTRUCTION_BYTES};
		}
		auto block = test::compileNative(source, memory, cpu.stringPool());
		for (const int miss : {-1, 0, 1}) {
			for (int i = 0; i != 2; ++i)
				block->sideExits[i].tableRead.standalone = i == miss ? -1 : prediction;
			ValueSlots registers(11);
			for (size_t i = 0; i != registers.capacity(); ++i) registers.set(i, valueInteger(-77));
			registers.set(0, valueTable(table.address()));
			NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap(),
				.remainingCycles = instructionCharge(decoded)};
			const auto* exit = block->run(registers.view(), state);
			for (size_t i = 1; i <= 6; ++i)
				require(registers.get(i) == valueInteger(static_cast<i32>(i * 11)),
					"live typed values survive field scratch, result allocation and cold publication");
			if (firstRead == OpCode::SELF)
				require(registers.get(8) == valueTable(table.address()), "SELF retains its receiver under register pressure");
			// A GETFIELD definition feeds the second read even when the
			// latter predicts a different slot. SELF only places its receiver.
			const bool completes = miss < 0 || (miss == 1 && firstRead == OpCode::GETFIELD);
			require(registers.get(7) == valueInteger(miss == 0 ? -77 : 41)
				&& registers.get(9) == valueInteger(completes ? 41 : -77)
				&& registers.get(10) == valueInteger(completes ? 313 : -77),
				"fresh and retained field reads publish only completed destinations and their suffix");
			if (completes) {
				require(exit == &block->terminal && state.remainingCycles == 0,
					"field reads and arithmetic finish within one exact native grant");
			} else {
				require(exit->exit == NativeBlockExit::ReadField && exit->currentPc == source[6 + miss].pc
					&& state.remainingCycles == instructionCharge(std::span(decoded).subspan(7 + miss)),
					"a cold field preserves live values and charges precisely through the started read");
			}
		}
	}
}

void numericFieldArithmeticKeepsNativeFrame(CPU& cpu, Memory& memory) {
	const auto x = cpu.stringPool().intern("x");
	auto particle = cpu.createTable(0, 1);
	ValueSlots constants(1); constants.set(0, valueString(x));
	std::array<DecodedInstruction, 5> ops{};
	std::array<NativeBlockInstruction, 5> instructions{};
	// The star update's register assignments; K1 makes the fallback publish
	// a nonempty prefix inside the segment before rerunning SUB.
	const std::array codes{OpCode::GETFIELD, OpCode::K1, OpCode::SUB, OpCode::SETFIELD, OpCode::JMP};
	for (size_t i = 0; i < ops.size(); ++i) {
		ops[i].op = static_cast<u8>(codes[i]); ops[i].width = 1; ops[i].baseCycles = BASE_CYCLES[ops[i].op];
		instructions[i] = {&ops[i], 0x1000u + static_cast<u32>(i) * INSTRUCTION_BYTES};
	}
	ops[0].a = 9; ops[0].b = 6; ops[0].tableCacheSlot() = 0;
	ops[1].a = 10;
	ops[2].a = 8; ops[2].b = 9; ops[2].c = 1;
	const auto unseenSubtract = ops[2];
	for (unsigned sample = 0; sample < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++sample)
		ops[2].observeNativeNumericTypes(valueInteger(12), valueInteger(1));
	ops[3].a = 6; ops[3].c = 8; ops[3].tableCacheSlot() = 0;
	ops[4].setBx(0x2000u);
	auto block = test::compileNative(instructions, memory, cpu.stringPool());
	ValueSlots registers(11);
	registers.set(6, valueTable(particle.address()));
	registers.set(1, valueInteger(1));
	particle.setStringKey(x, valueInteger(std::numeric_limits<i32>::min()));
	NativeBlockRunState run{.constants = constants.view(), .heap = &cpu.gcHeap(), .remainingCycles = 100};
	const auto* wrapped = block->run(registers.view(), run);
	require(wrapped->exit == NativeBlockExit::Continue && wrapped->nextPc == ops[4].bx()
		&& particle.getStringKey(x) == valueInteger(std::numeric_limits<i32>::max()),
		"the guarded Integer subtract wraps and reaches the field store within one native grant");
	for (const Value right : {valueFloat(0.5f), valueBool(false)}) {
		const auto before = valueInteger(73);
		particle.setStringKey(x, before);
		registers.set(1, right); registers.set(8, valueInteger(59)); registers.set(10, valueNil());
		run.remainingCycles = 100; run.registerTop = 0;
		const auto* exit = block->run(registers.view(), run);
		require(exit->exit == NativeBlockExit::ScalarBoundary && exit->nextPc == instructions[2].pc
			&& run.remainingCycles == 100 - ops[0].baseCycles - ops[1].baseCycles && run.registerTop == 11
			&& registers.get(9) == before && registers.get(10) == valueInteger(1)
			&& registers.get(8) == valueInteger(59) && particle.getStringKey(x) == before,
			"a guard miss publishes only the executed prefix and leaves SUB and the store to the VM");
	}

	particle.setStringKey(x, valueFloat(3.25f));
	registers.set(9, valueInteger(42));
	run.remainingCycles = 100;
	const auto* typeMiss = block->run(registers.view(), run);
	require(typeMiss->exit == NativeBlockExit::ReadField && run.remainingCycles == 100 - ops[0].baseCycles
		&& registers.get(9) == valueInteger(42),
		"the tag guard does not execute or publish a speculative field read");

	ops[2] = unseenSubtract;
	for (unsigned sample = 0; sample < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++sample)
		ops[2].observeNativeNumericTypes(valueFloat(12.5f), valueFloat(0.25f));
	auto floats = test::compileNative(instructions, memory, cpu.stringPool());
	particle.setStringKey(x, valueFloat(12.5f));
	registers.set(1, valueFloat(0.25f)); run.remainingCycles = 100;
	const auto* floatHit = floats->run(registers.view(), run);
	require(floatHit->exit == NativeBlockExit::Continue && floatHit->nextPc == ops[4].bx()
		&& particle.getStringKey(x) == valueFloat(12.25f),
		"an observed Float update does not detour through the scalar VM");
}

void inheritedReadFollowsLiveOwners(CPU& cpu, Memory& memory) {
	const StringId indexKey = cpu.stringPool().intern("__index");
	const StringId key = cpu.stringPool().intern("inherited method");
	auto root = cpu.createTable(3, 4), middle = cpu.createTable(0, 1), holder = cpu.createTable(2, 4);
	root.setInteger(1, valueInteger(123));
	auto firstMeta = cpu.createTable(0, 1), secondMeta = cpu.createTable(0, 1);
	firstMeta.setStringKey(indexKey, valueTable(middle.address()));
	secondMeta.setStringKey(indexKey, valueTable(holder.address()));
	root.setMetatableAddress(firstMeta.address());
	middle.setMetatableAddress(secondMeta.address());
	holder.setStringKey(key, valueInteger(41));

	DecodedInstruction decoded{};
	decoded.op = static_cast<u8>(OpCode::GETFIELD); decoded.width = 1; decoded.b = 1;
	decoded.baseCycles = BASE_CYCLES[decoded.op]; decoded.tableCacheSlot() = -1;
	const std::array instructions{NativeBlockInstruction{&decoded, 0x1000u}};
	ValueSlots constants(1), registers(2);
	const Value receiver = valueTable(root.address());
	constants.set(0, valueString(key));
	registers.set(1, receiver);
	auto block = test::compileNative(instructions, memory, cpu.stringPool());
	auto& hint = block->sideExits[0].tableRead;
	NativeBlockRunState grant{.constants = constants.view(), .heap = &cpu.gcHeap(), .tableIndexKey = indexKey};
	const auto read = [&](Value want, int hops, TableLookupStatus status = TableLookupStatus::Resolved) {
		grant.remainingCycles = 100;
		registers.set(0, valueInteger(73));
		TableLookupResult owner;
		const u32 missCycles = root.resolveStringIndexCached(key, hint.standalone, owner, TABLE_INDEX_CHAIN_LIMIT);
		const bool hit = status == TableLookupStatus::Resolved && hops == 0 && !isNil(want)
			&& owner.slot == hint.standalone;
		const auto* exit = block->run(registers.view(), grant);
		require(grant.remainingCycles == 100 - decoded.baseCycles,
			"the native hit or semantic exit charges only the base opcode cost");
		if (hit) {
			require(exit->exit == NativeBlockExit::Continue && registers.get(0) == want,
				"a trained own field reads the live raw value without the resolver");
		} else {
			require(exit->exit == NativeBlockExit::ReadField && exit->currentPc == instructions[0].pc
				&& exit->nextPc == instructions[0].pc + INSTRUCTION_BYTES && registers.get(0) == valueInteger(73),
				"an untrained, stale or inherited field exits before doing semantic lookup");
		}
		require(owner.status == status && owner.value == want && owner.extraVisits == static_cast<u32>(hops)
			&& missCycles == (status == TableLookupStatus::Resolved && hops == 0 && !isNil(want) ? 0u : TABLE_FIELD_MISS_CYCLES),
			"the sole semantic resolver follows live owners and charges one fixed miss");
		if (status == TableLookupStatus::Resolved && hops == 0 && owner.slot >= 0)
			hint.standalone = owner.slot;
	};
	// Resolve an inherited field on a holder with an array prefix.
	firstMeta.setStringKey(indexKey, valueTable(holder.address()));
	read(valueInteger(41), 1);
	read(valueInteger(41), 1);
	const auto home = root.beginStringProbe(key).node;
	StringId neighbor = 0;
	for (int i = 0; i < 64 && !neighbor; ++i) {
		const auto candidate = cpu.stringPool().intern("colliding receiver key " + std::to_string(i));
		if (root.beginStringProbe(candidate).node == home) neighbor = candidate;
	}
	require(neighbor != 0u, "the receiver override must be displaced through a real hash link");
	root.setStringKey(neighbor, valueInteger(99));
	const auto ownSlot = root.setStringKey(key, valueBool(false));
	block->sideExits[0].tableRead.standalone = -1;
	require(ownSlot != static_cast<int>(hashCanonicalTableKey(valueString(key)) & 3u),
		"the receiver's method is not in its home slot");
	read(valueBool(false), 0);
	require(hint.standalone == ownSlot, "following the live chain rediscovers the shadow");
	firstMeta.setStringKey(indexKey, valueTable(middle.address()));
	root.setStringKey(key, valueNil());
	read(valueInteger(41), 2);
	require(hint.standalone == ownSlot, "an inherited hit preserves the receiver hint");
	const auto ram = memory.captureSaveState();
	const auto state = cpu.captureRuntimeState();

	holder.setStringKey(key, valueInteger(42));
	read(valueInteger(42), 2);
	for (int i = 0; i < 32; ++i) {
		holder.setStringKey(cpu.stringPool().intern("holder rehash " + std::to_string(i)), valueInteger(i));
		secondMeta.setStringKey(cpu.stringPool().intern("meta rehash " + std::to_string(i)), valueInteger(i));
		root.setStringKey(cpu.stringPool().intern("receiver rehash " + std::to_string(i)), valueInteger(i));
	}
	read(valueInteger(42), 2);
	// A live value at an intermediate table overrides the cached holder.
	middle.setStringKey(key, valueBool(false));
	read(valueBool(false), 1);
	middle.setStringKey(key, valueNil());
	root.setStringKey(key, valueInteger(43));
	read(valueInteger(43), 0);
	root.setStringKey(key, valueNil());
	holder.setStringKey(key, valueNil());
	read(valueNil(), 2);
	secondMeta.setStringKey(indexKey, valueBool(true));
	read(valueBool(true), 1, TableLookupStatus::Forward);

	memory.restoreSaveState(ram); cpu.restoreRuntimeState(state);
	read(valueInteger(41), 2);
	// Reuse object pages after dropping the holder edge. A recycled record
	// is not a valid holder unless the live __index member leads to it.
	secondMeta.setStringKey(indexKey, valueNil());
	cpu.collectHeap(receiver, valueString(key));
	require(cpu.gcHeap().tableRecordAddress(holder.address()) == 0, "the old holder really retired");
	// Request only object headers: backing allocations are a different owner
	// and could occupy the freed address before an object can reuse it.
	auto reused = cpu.createTable();
	for (int i = 0; i < 8 && reused.address() != holder.address(); ++i) reused = cpu.createTable();
	require(reused.address() == holder.address(), "the probe actually reuses the old owner's guest address");
	reused.setStringKey(key, valueInteger(44));
	read(valueNil(), 1);
	secondMeta.setStringKey(indexKey, valueTable(reused.address()));
	read(valueInteger(44), 2);
}

void stringReadsFollowLiveTables(CPU& cpu, Memory& memory) {
	const auto key = cpu.stringPool().intern("native read field");
	const auto indexKey = cpu.stringPool().intern("__index");
	const auto other = cpu.stringPool().intern("other read field");
	ValueSlots constants(1); constants.set(0, valueString(key));
	const std::array values{valueFromTag(ValueTag::False, 37), valueFloat(-0.0f),
		valueFloatBits(0xffa12345u), valueTable(cpu.createTable().address()), valueString(other), valueNil()};
	for (const auto op : {OpCode::GETFIELD, OpCode::SELF, OpCode::GETT}) for (bool alias : {false, true}) {
		std::array<DecodedInstruction, 7> decoded{};
		std::array<NativeBlockInstruction, 7> source{};
		const std::array ops{OpCode::MOV, OpCode::MOV, OpCode::MOV, op, OpCode::MOV, OpCode::MOV, OpCode::JMP};
		for (size_t i = 0; i < ops.size(); ++i) {
			decoded[i].op = static_cast<u8>(ops[i]); decoded[i].width = 1;
			decoded[i].baseCycles = BASE_CYCLES[decoded[i].op];
			source[i] = {&decoded[i], 0x1000u + static_cast<u32>(i) * INSTRUCTION_BYTES};
		}
		decoded[0].a = 8; decoded[0].b = 3;
		decoded[1].a = 2; decoded[1].b = 4;
		decoded[2].a = 1; decoded[2].b = 5;
		const int destination = alias ? (op == OpCode::GETT ? 1 : 0) : 6;
		decoded[3].a = destination; decoded[3].b = 0; decoded[3].c = op == OpCode::GETT ? 1 : 0;
		decoded[3].tableCacheSlot() = -1;
		decoded[4].a = 9; decoded[4].b = 8;
		decoded[5].a = 10; decoded[5].b = 2;
		decoded[6].setBx(0x2000u);
		const int cycles = instructionCharge(decoded);
		auto block = test::compileNative(source, memory, cpu.stringPool());
		auto table = cpu.createTable(0, 8);
		auto parent = cpu.createTable(0, 1);
		auto meta = cpu.createTable(0, 1);
		meta.setStringKey(indexKey, valueTable(parent.address())); table.setMetatableAddress(meta.address());
		for (const Value value : values) for (const int prediction : {-1, 100000}) {
			parent.setStringKey(key, value);
			block->sideExits[0].tableRead.standalone = prediction;
			ValueSlots registers(11); for (size_t i = 0; i < registers.capacity(); ++i) registers.set(i, valueInteger(73));
			registers.set(0, valueTable(table.address())); registers.set(3, values[3]);
			registers.set(4, values[0]); registers.set(5, valueString(key));
			const auto heap = std::pair{cpu.luaHeap().usedBytes(), cpu.luaHeap().collectionTarget()};
			NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap(), .tableIndexKey = indexKey, .remainingCycles = 100};
			const auto* exit = block->run(registers.view(), state);
			require(exit->exit == (op == OpCode::GETT ? NativeBlockExit::ReadIndex : NativeBlockExit::ReadField)
				&& registers.get(destination) == (destination == 0 ? valueTable(table.address()) : destination == 1 ? valueString(key) : valueInteger(73))
				&& registers.get(9) == valueInteger(73) && registers.get(10) == valueInteger(73),
				"a missing or inherited field leaves its destination and suffix to the shared semantic owner");
			if (op == OpCode::SELF) require(registers.get(destination + 1) == valueTable(table.address()), "SELF retains its receiver before the read");
			require(cpu.luaHeap().usedBytes() == heap.first
				&& cpu.luaHeap().collectionTarget() == heap.second,
				"read resolution changes neither tracked allocation nor collection thresholds");
			require(state.remainingCycles == 100 - instructionCharge(std::span(decoded).first<4>()),
				"the raw exit charges the started opcode; the semantic owner charges the fixed miss");
		}
		for (int mutation = 0; mutation < 4; ++mutation) {
			if (mutation == 0) block->sideExits[0].tableRead.standalone = table.setStringKey(key, values[0]);
			if (mutation == 1) {
				for (int i = 0; i != 64; ++i) table.setStringKey(cpu.stringPool().intern("read_rehash_" + std::to_string(i)), valueInteger(i));
			}
			if (mutation == 2) { table.setStringKey(key, valueNil()); parent.setStringKey(key, valueInteger(91)); }
			if (mutation == 3) { meta.setStringKey(indexKey, valueBool(false)); }
			ValueSlots registers(11);
			registers.set(0, valueTable(table.address())); registers.set(5, valueString(key));
			NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap(), .tableIndexKey = indexKey, .remainingCycles = 100};
			const auto* exit = block->run(registers.view(), state);
			const bool hit = exit->exit == NativeBlockExit::Continue;
			int liveSlot = -1;
			const auto ownValue = table.getStringKeyCached(key, liveSlot);
			require(hit == (!isNil(ownValue) && liveSlot == block->sideExits[0].tableRead.standalone),
				"only the checked live prediction completes in the native grant");
			if (hit)
				require(exit->nextPc == decoded[6].bx() && registers.get(destination) == values[0]
					&& state.remainingCycles == 100 - cycles, "a matching own lookup preserves raw bits and completes the suffix");
			else {
				const auto original = destination == 0 ? valueTable(table.address()) : destination == 1 ? valueString(key) : valueNil();
				require(exit->currentPc == source[3].pc && exit->nextPc == source[4].pc
					&& registers.get(destination) == original, "a moved, deleted, or inherited mapping is not a cached value");
			}
		}
		if (op == OpCode::GETT) {
			const auto objectKey = valueTable(table.address());
			meta.setStringKey(indexKey, valueTable(parent.address()));
			parent.set(valueInteger(-17), values[0]);
			parent.set(objectKey, values[0]);
			ValueSlots stringRegisters(11);
			stringRegisters.set(0, valueTable(table.address()));
			stringRegisters.set(5, valueString(key));
			NativeBlockRunState stringState{.heap = &cpu.gcHeap(), .tableIndexKey = indexKey, .remainingCycles = 100};
			const auto* stringExit = block->run(stringRegisters.view(), stringState);
			require(stringExit->exit == NativeBlockExit::ReadIndex,
				"the mixed site delegates its inherited string key to the shared resolver");
			const int stringHint = block->sideExits[0].tableRead.standalone;
			require(stringHint >= 0, "the site retains its prior own-slot prediction");
			for (const auto key : {valueInteger(-17), valueFloat(-17.0f), objectKey}) {
				ValueSlots registers(11);
				registers.set(0, valueTable(table.address()));
				registers.set(5, key);
				NativeBlockRunState state{.heap = &cpu.gcHeap(), .tableIndexKey = indexKey, .remainingCycles = 100};
				const auto* exit = block->run(registers.view(), state);
				require(exit->exit == NativeBlockExit::ReadIndex && exit->nextPc == source[4].pc
					&& state.remainingCycles == 100 - instructionCharge(std::span(decoded).first<4>()),
					"sparse numeric and object keys use the same precise semantic read boundary");
			}
			require(block->sideExits[0].tableRead.standalone == stringHint, "non-string misses keep the string hint at the mixed site");
			ValueSlots registers(11);
			registers.set(0, valueTable(table.address()));
			registers.set(3, valueInteger(73));
			NativeBlockRunState state{.heap = &cpu.gcHeap(), .tableIndexKey = indexKey, .remainingCycles = 100};
			require(block->run(registers.view(), state)->exit == NativeBlockExit::ReadIndex && registers.get(9) == valueNil(),
				"a nil key still takes the precise side exit without executing the suffix");
		}
		// A real bounded-chain error still takes the precise semantic side exit.
		meta.setStringKey(indexKey, valueTable(table.address()));
		ValueSlots registers(11); for (size_t i = 0; i < registers.capacity(); ++i) registers.set(i, valueInteger(73));
		registers.set(0, valueTable(table.address())); registers.set(5, valueString(key));
		NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap(), .tableIndexKey = indexKey, .remainingCycles = 100};
		const auto* exit = block->run(registers.view(), state);
		require(exit->exit == (op == OpCode::GETT ? NativeBlockExit::ReadIndex : NativeBlockExit::ReadField)
			&& exit->currentPc == 0x100cu && registers.get(destination) == (destination == 0 ? valueTable(table.address()) : destination == 1 ? valueString(key) : valueInteger(73)),
			"chain exhaustion publishes the exact prefix without committing the read destination or suffix");
		if (op == OpCode::SELF) require(registers.get(destination + 1) == valueTable(table.address()), "failed SELF keeps the preceding receiver copy");
		registers.set(0, valueString(key));
		require(block->run(registers.view(), state) == exit, "string receivers retain the existing typed semantic path");
	}

	auto table = cpu.createTable(0, 1);
	const auto ownSlot = table.setStringKey(key, valueInteger(59));
	constants.resize(2);
	for (const auto receiver : {valueTable(table.address()), valueString(other)}) {
		constants.set(1, receiver);
		for (const auto op : {OpCode::GETFIELD, OpCode::SELF}) {
			std::array<DecodedInstruction, 4> decoded{};
			std::array<NativeBlockInstruction, 4> source{};
			const std::array ops{OpCode::MOV, op, OpCode::K1, OpCode::JMP};
			for (size_t i = 0; i < ops.size(); ++i) {
				decoded[i].op = static_cast<u8>(ops[i]); decoded[i].width = 1;
				decoded[i].baseCycles = BASE_CYCLES[decoded[i].op];
				source[i] = {&decoded[i], 0x1000u + static_cast<u32>(i) * INSTRUCTION_BYTES};
			}
			decoded[0].b = -2; // Live receiver in R0, also the read destination.
			decoded[1].tableCacheSlot() = ownSlot;
			decoded[2].a = 2;
			decoded[3].setBx(0x2000);
			auto block = test::compileNative(source, memory, cpu.stringPool());
			ValueSlots registers(3);
			NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap(), .tableIndexKey = indexKey, .remainingCycles = 100};
			const auto* exit = block->run(registers.view(), state);
			const bool tableReceiver = valueIsTable(receiver);
			require((tableReceiver ? exit->exit == NativeBlockExit::Continue && exit->nextPc == decoded[3].bx()
				: exit == &block->sideExits.front() && exit->currentPc == source[1].pc)
				&& registers.get(0) == (tableReceiver ? valueInteger(59) : receiver)
				&& registers.get(2) == (tableReceiver ? valueInteger(1) : valueNil()),
				"a live receiver takes only its field path and a cold read keeps its destination and suffix");
			if (op == OpCode::SELF)
				require(registers.get(1) == receiver, "SELF publishes its aliased receiver before either read path");
			const int cycles = instructionCharge(std::span(decoded).first(tableReceiver ? decoded.size() : 2));
			require(state.remainingCycles == 100 - cycles, "the dynamic receiver retains the precise instruction charge");
		}
	}
}

void fieldPredictionsAreCheckedAtEverySize(CPU& cpu, Memory& memory) {
	const auto key = cpu.stringPool().intern("checked native prediction");
	const auto other = cpu.stringPool().intern("different native prediction");
	ValueSlots constants(1); constants.set(0, valueString(key));
	for (const u32 capacity : {1u, 8u, 256u}) {
		auto table = cpu.createTable(0, capacity);
		const int slot = table.setStringKey(key, valueFromTag(ValueTag::False, 73));
		DecodedInstruction lookup{.payload = DecodedInstruction::Payload::tableSlot(slot), .a = 1,
			.op = static_cast<u8>(OpCode::GETFIELD), .width = 1, .baseCycles = BASE_CYCLES[static_cast<u8>(OpCode::GETFIELD)]};
		const std::array source{NativeBlockInstruction{&lookup, 0x1000u}};
		auto block = test::compileNative(source, memory, cpu.stringPool());
		auto& prediction = block->sideExits.front().tableRead.standalone;
		ValueSlots registers(2); registers.set(0, valueTable(table.address()));
		NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap()};
		for (const int stale : {-1, static_cast<int>(capacity), std::numeric_limits<int>::max(), slot}) {
			prediction = stale; registers.set(1, valueInteger(31)); state.remainingCycles = lookup.baseCycles;
			const auto* exit = block->run(registers.view(), state);
			const bool hit = stale == slot;
			require(exit->exit == (hit ? NativeBlockExit::Continue : NativeBlockExit::ReadField)
				&& registers.get(1) == (hit ? valueFromTag(ValueTag::False, 73) : valueInteger(31))
				&& state.remainingCycles == 0 && prediction == stale,
				"the live unsigned bound works at every size and never changes the shared hint on a miss");
		}
		const u32 node = table.hashAddress() + (static_cast<u32>(slot) << HASH_NODE_SHIFT);
		for (const auto invalid : {HashNodeField::KeyWord, HashNodeField::KeyTag, HashNodeField::ValueTag}) {
			const auto offset = static_cast<u32>(invalid);
			const auto saved = invalid == HashNodeField::KeyWord ? memory.readRamRecordWord(node + offset) : memory.readRamRecordByte(node + offset);
			if (invalid == HashNodeField::KeyWord) memory.writeRamRecordWord(node + offset, other);
			else memory.writeRamRecordByte(node + offset, static_cast<u8>(ValueTag::Nil));
			registers.set(1, valueInteger(31)); state.remainingCycles = lookup.baseCycles;
			require(block->run(registers.view(), state)->exit == NativeBlockExit::ReadField
				&& registers.get(1) == valueInteger(31) && prediction == slot && state.remainingCycles == 0,
				"key identity, key tag and nil value each reject a stale node before publishing a value");
			if (invalid == HashNodeField::KeyWord) memory.writeRamRecordWord(node + offset, saved);
			else memory.writeRamRecordByte(node + offset, saved);
		}
	}
}

void storesRequireAPredictedOverwrite(CPU& cpu, Memory& memory) {
	const StringId key = cpu.stringPool().intern("native write field");
	ValueSlots constants(2); constants.set(0, valueString(key)); constants.set(1, valueFromTag(ValueTag::False, 37));
	const std::array values{valueFromTag(ValueTag::False, 37), valueFloat(-0.0f),
		valueFloatBits(0xffa12345u), valueTable(cpu.createTable().address()), valueString(key), valueNil()};
	for (bool generic : {false, true}) for (bool constant : {false, true}) {
		std::array<DecodedInstruction, 6> decoded{};
		std::array<NativeBlockInstruction, 6> source{};
		const std::array ops{OpCode::MOV, OpCode::MOV, OpCode::MOV,
			generic ? OpCode::SETT : OpCode::SETFIELD, OpCode::MOV, OpCode::JMP};
		for (size_t i = 0; i < ops.size(); ++i) {
			decoded[i].op = static_cast<u8>(ops[i]); decoded[i].width = 1;
			decoded[i].baseCycles = BASE_CYCLES[decoded[i].op];
			source[i] = {&decoded[i], 0x1000u + static_cast<u32>(i) * INSTRUCTION_BYTES};
		}
		decoded[0].a = 8; decoded[0].b = 3;
		decoded[1].a = 2; decoded[1].b = 4;
		decoded[2].a = 1; decoded[2].b = -1;
		decoded[3].a = 0; decoded[3].b = generic ? 1 : 0; decoded[3].c = constant ? -2 : 2;
		decoded[3].tableCacheSlot() = -1;
		decoded[4].a = 9; decoded[4].b = 8;
		decoded[5].setBx(0x2000);
		const int cycles = instructionCharge(decoded);
		auto block = test::compileNative(source, memory, cpu.stringPool());
		auto parent = cpu.createTable(0, 1); parent.setStringKey(key, valueInteger(71));
		auto meta = cpu.createTable(0, 1); meta.setStringKey(cpu.stringPool().intern("__index"), valueTable(parent.address()));
		for (size_t n = 0; n < values.size(); ++n) {
			auto table = cpu.createTable(0, 8); table.setMetatableAddress(meta.address());
			// Different receiver layouts share this one prediction site.
			for (size_t prior = 0; prior < n; ++prior)
				table.setStringKey(cpu.stringPool().intern("prior_" + std::to_string(prior)), valueInteger(prior));
			const auto previous = valueInteger(91);
			for (const bool own : {false, true}) for (const Value value : {values[n], valueNil()}) {
				block->sideExits[0].tableStore.standalone = table.setStringKey(key, own ? previous : valueNil());
				ValueSlots registers(10); for (size_t i = 0; i < registers.capacity(); ++i) registers.set(i, valueInteger(73));
				registers.set(0, valueTable(table.address())); registers.set(3, values[n]); registers.set(4, value);
				const auto before = table.trackedHeapBytes();
				NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap(), .remainingCycles = 100};
				const auto* exit = block->run(registers.view(), state);
				const Value expected = constant ? constants.get(1) : value;
				const bool hit = own && !isNil(expected);
				require(hit ? exit->exit == NativeBlockExit::Continue && exit->currentPc == source[5].pc && exit->nextPc == decoded[5].bx()
					: exit->exit == (generic ? NativeBlockExit::WriteIndex : NativeBlockExit::WriteField)
						&& exit->currentPc == source[3].pc && exit->nextPc == source[4].pc,
					"only a predicted non-nil overwrite runs directly; shape changes enter the semantic owner");
				require(table.getStringKey(key) == (hit ? expected : own ? previous : valueNil())
					&& table.trackedHeapBytes() == before, "direct overwrites preserve raw values and a miss leaves the table untouched");
				require(registers.get(8) == values[n] && registers.get(9) == (hit ? values[n] : valueInteger(73)) && registers.get(2) == value,
					"the checked exit publishes the prefix but not its suffix");
				require(parent.getStringKey(key) == valueInteger(71), "writes do not redirect through inherited fields");
				require(state.remainingCycles == 100 - (hit ? cycles : instructionCharge(std::span(decoded).first<4>())),
					"the raw gate charges only the steps it reached");
			}
		}
		// Growth is the only table-store case which can allocate. It must still
		// leave generated code before any mutation, publishing all live roots.
		auto empty = cpu.createTable();
		ValueSlots registers(10);
		registers.set(0, valueTable(empty.address())); registers.set(3, values[3]); registers.set(4, values[3]);
		NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap(), .remainingCycles = 100};
		const auto* exit = block->run(registers.view(), state);
		require(exit->exit == (generic ? NativeBlockExit::WriteIndex : NativeBlockExit::WriteField),
			"missing capacity retains the allocating semantic exit");
		require(empty.storedSlotCount() == 0 && isNil(empty.getStringKey(key)), "growth admission does not mutate the table");
		require(registers.get(8) == values[3] && registers.get(2) == values[3] && isNil(registers.get(9)),
			"growth publishes the prefix roots without executing the suffix");

		auto full = cpu.createTable(0, 1);
		const auto resident = cpu.stringPool().intern("resident field");
		full.setStringKey(resident, valueInteger(71));
		require(full.hashSlots() == 1 && full.hashFree() == 0, "the full hash still has a live free cursor");
		const size_t header = full.address() & RAM_RECORD_WORD_MASK;
		const size_t backing = full.hashAddress() & RAM_RECORD_WORD_MASK;
		std::array<u8, TableRecord::HEADER_BYTES> oldHeader;
		std::array<u8, 14> oldBacking;
		std::copy_n(memory.ramData() + header, oldHeader.size(), oldHeader.begin());
		std::copy_n(memory.ramData() + backing, oldBacking.size(), oldBacking.begin());
		registers.set(0, valueTable(full.address()));
		block->sideExits[0].tableStore.standalone = 0;
		auto& watches = memory.ramWriteWatches();
		require(!watches.anyWatched(), "exercise the miss without any code watches");
		for (const bool history : {false, true}) {
			if (history) watches.armHistoryWrites();
			state.remainingCycles = 100;
			const auto* miss = block->run(registers.view(), state);
			require(miss->exit == (generic ? NativeBlockExit::WriteIndex : NativeBlockExit::WriteField)
				&& miss->currentPc == source[3].pc && miss->nextPc == source[4].pc
				&& state.remainingCycles == 100 - instructionCharge(std::span(decoded).first<4>())
				&& isNil(registers.get(9)), "the full hash leaves at the started store before the suffix");
			require(std::equal(oldHeader.begin(), oldHeader.end(), memory.ramData() + header)
				&& std::equal(oldBacking.begin(), oldBacking.end(), memory.ramData() + backing),
				"a full-hash miss neither exhausts its free cursor nor changes its backing");
			if (history) {
				const size_t headerPage = header >> MAPPED_PAGE_BYTE_SHIFT;
				const size_t backingPage = backing >> MAPPED_PAGE_BYTE_SHIFT;
				require(!watches.historyPageDirty(headerPage, headerPage + 1)
					&& !watches.historyPageDirty(backingPage, backingPage + 1),
					"a declined raw store does not dirty history even without code watches");
				watches.disarmHistoryWrites();
			}
		}
	}
}
void compactArraySlots(CPU& cpu, Memory& memory) {
	auto table = cpu.createTable(4, 2);
	auto model = cpu.createTable(4, 2);
	const Value ref = valueTable(table.address());
	for (const bool generic : {false, true}) {
		DecodedInstruction write{}, read{};
		write.op = static_cast<u8>(generic ? OpCode::SETT : OpCode::SETI);
		read.op = static_cast<u8>(generic ? OpCode::GETT : OpCode::GETI);
		write.a = read.b = 0;
		write.b = read.c = 1;
		write.c = 2;
		read.a = 1; // commit only after consuming the aliased key
		write.width = read.width = 1;
		write.baseCycles = BASE_CYCLES[write.op];
		read.baseCycles = BASE_CYCLES[read.op];
		const std::array source{NativeBlockInstruction{&write, 0x1000}, NativeBlockInstruction{&read, 0x1004}};
		auto block = test::compileNative(source, memory, cpu.stringPool());
		ValueSlots registers(3);
		registers.set(0, ref);
		NativeBlockRunState state{.heap = &cpu.gcHeap()};
		for (int index : {1, 2, 4, 3, 4, 2, 1}) {
			const int slot = generic ? index : 1;
			for (Value v : {valueFloatBits(0xffa12345), ref, valueNil()}) {
				registers.set(1, valueInteger(slot));
				registers.set(2, v);
				state.remainingCycles = 100;
				model.setInteger(slot, v);
				const auto* exit = block->run(registers.view(), state);
				require(exit->exit == NativeBlockExit::Continue && exit->currentPc == source[1].pc
					&& exit->nextPc == source[1].pc + INSTRUCTION_BYTES && registers.get(1) == v && table.getInteger(slot) == v,
					"array writes and aliased loads transfer both raw planes without a table exit");
				require(table.lengthHint() == model.lengthHint() && TableRecord::length(&table) == TableRecord::length(&model),
					"native append and deletion apply the same length effect as the scalar owner");
				require(state.remainingCycles == 100 - write.baseCycles - read.baseCycles,
					"array hint effects add no guest charge");
			}
		}
		if (generic) for (Value k : {valueInteger(0), valueInteger(-1), valueInteger(5), valueFloat(1), valueBool(true)}) {
			registers.set(1, k);
			state.remainingCycles = 100;
			require(block->run(registers.view(), state) == &block->sideExits.front() && registers.get(1) == k,
				"non-array key leaves at its precise store for full table semantics");
		}
	}
}

void nonMarkTableStoresLeaveCollectorStateUnchanged() {
	for (const bool field : {false, true}) {
		Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses);
		auto owner = field ? cpu.createTable(0, 1) : cpu.createTable(2, 0);
		const Value child = field ? valueThread(cpu.luaHeap().allocateThreadRecord(0u)) : valueTable(cpu.createTable().address());
		const auto name = cpu.stringPool().intern("remark field");
		const int prediction = field ? owner.setStringKey(name, valueInteger(17)) : -1;
		const auto control = cpu.heapAllocator().managementOffset() + HEAP_GC_CONTROL_OFFSET;
		memory.writeRamRecordByte(control, static_cast<u8>(GcPhase::Pause));
		auto& heap = cpu.gcHeap();
		memory.writeRamRecordByte(owner.address() + GC_COLOR_OFFSET, heap.white());
		const auto changed = memory.readRamRecordWord(heap.changedHeadOffset());
		const auto childColor = memory.readRamRecordByte(valuePayload(child) + GC_COLOR_OFFSET);
		const auto traceHead = memory.readRamRecordWord(control + GC_TRACE_HEAD);

		// Exercise a register-source Table append and a trained field
		// overwrite with a Thread loaded directly from the constant bank.
		ValueSlots constants(2);
		constants.set(0, valueString(name)); constants.set(1, child);
		std::array<DecodedInstruction, 4> decoded{{
			{.a = 2, .op = static_cast<u8>(OpCode::K1)},
			{.payload = DecodedInstruction::Payload::tableSlot(prediction), .b = static_cast<i16>(field ? 0 : 1),
				.c = static_cast<i16>(field ? -2 : 1), .op = static_cast<u8>(field ? OpCode::SETFIELD : OpCode::SETI)},
			{.a = 3, .b = 2, .op = static_cast<u8>(OpCode::MOV)},
			{.payload = DecodedInstruction::Payload::bx(0x2000u), .op = static_cast<u8>(OpCode::JMP)},
		}};
		std::array<NativeBlockInstruction, decoded.size()> source;
		for (u32 row = 0; row < decoded.size(); ++row) {
			decoded[row].width = 1;
			decoded[row].baseCycles = BASE_CYCLES[decoded[row].op];
			source[row] = {&decoded[row], 0x1000u + row * INSTRUCTION_BYTES};
		}
		const auto block = test::compileNative(source, memory, cpu.stringPool());
		ValueSlots registers(4);
		registers.set(0, valueTable(owner.address()));
		registers.set(1, field ? valueInteger(-19) : child);
		NativeBlockRunState state{};
		state.constants = constants.view(); state.heap = &heap;
		state.remainingCycles = instructionCharge(decoded);
		const auto* exit = block->run(registers.view(), state);
		require(exit->exit == NativeBlockExit::Continue && exit->currentPc == source.back().pc
			&& exit->nextPc == 0x2000u && state.remainingCycles == 0 && registers.get(3) == valueInteger(1),
			"an admitted non-mark store preserves the native prefix and completes the next native instruction");
		require((field ? owner.getStringKey(name) : owner.getInteger(1)) == child
			&& owner.lengthHint() == (field ? 0u : 1u), "the exact input and append effect committed at the original store");
		const u32 record = valuePayload(child);
		require(memory.readRamRecordByte(owner.address() + GC_COLOR_OFFSET) == heap.white()
			&& memory.readRamRecordWord(heap.changedHeadOffset()) == changed
			&& memory.readRamRecordByte(record + GC_COLOR_OFFSET) == childColor
			&& memory.readRamRecordWord(control + GC_TRACE_HEAD) == traceHead,
			"an admitted non-mark store does not touch collector colors or lists");
	}
}

void firstPrivateArrayWriteMarksAllHistoryPages(CPU& cpu, Memory& memory) {
	auto table = cpu.createTable(4096, 0);
	const u32 words = table.arrayAddress(), tags = words + table.arrayCapacity() * sizeof(u32);
	const u32 hint = table.address() + static_cast<u32>(TableHeader::Length);
	const std::array pages{(words & RAM_RECORD_WORD_MASK) >> MAPPED_PAGE_BYTE_SHIFT,
		(tags & RAM_RECORD_WORD_MASK) >> MAPPED_PAGE_BYTE_SHIFT, (hint & RAM_RECORD_WORD_MASK) >> MAPPED_PAGE_BYTE_SHIFT};
	require(pages[0] != pages[1] && pages[0] != pages[2] && pages[1] != pages[2],
		"payload, tag and descriptor are in distinct tracked pages");
	DecodedInstruction store{};
	store.op = static_cast<u8>(OpCode::SETI);
	store.a = 0; store.b = 1; store.c = 2; store.width = 1;
	store.baseCycles = BASE_CYCLES[store.op];
	const std::array source{NativeBlockInstruction{&store, 0x1000u}};
	auto block = test::compileNative(source, memory, cpu.stringPool());
	ValueSlots registers(3);
	registers.set(0, valueTable(table.address()));
	registers.set(2, valueInteger(101));
	NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 100};
	auto& watches = memory.ramWriteWatches();
	watches.armHistoryWrites();
	require(block->run(registers.view(), state)->exit == NativeBlockExit::Continue
		&& table.getInteger(1) == valueInteger(101) && table.lengthHint() == 1,
		"the first private array write marks its history groups inline and completes the append");
	for (const u32 page : pages)
		require(watches.historyPageDirty(page, page + 1), "inline stores account for all three pages, including the hint");
	registers.set(2, valueInteger(102));
	state.remainingCycles = 100;
	require(block->run(registers.view(), state)->exit == NativeBlockExit::Continue && table.getInteger(1) == valueInteger(102),
		"an already tracked overwrite can complete directly");
	watches.disarmHistoryWrites();
}

void fieldHistoryRestoresBothPagesOfAStraddlingNode() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses);
	auto table = cpu.createTable(0, 256);
	for (unsigned attempt = 0; (table.hashAddress() & 15u) != 8u && attempt != 8; ++attempt) {
		cpu.heapAllocator().allocate(16, true);
		table = cpu.createTable(0, 256);
	}
	require((table.hashAddress() & 15u) == 8u, "the fixture uses a real eight-byte-aligned hash backing");
	u32 prediction = 0;
	while (((table.hashAddress() + (prediction << HASH_NODE_SHIFT) + static_cast<u32>(HashNodeField::ValueWord)) & 4095u) != 4092u)
		++prediction;
	require(prediction < table.hashSlots(), "a real hash node straddles the archive page boundary");
	StringId key = 0;
	for (unsigned i = 0; i != 8192 && !key; ++i) {
		const auto candidate = cpu.stringPool().intern("straddling field " + std::to_string(i));
		if (table.beginStringProbe(candidate).node == static_cast<i32>(prediction)) key = candidate;
	}
	require(key != 0, "an ordinary String key occupies the straddling slot");
	const auto before = valueInteger(0x12345678), after = valueFromTag(ValueTag::False, 0x87654321u);
	require(table.setStringKey(key, before) == static_cast<i32>(prediction), "the semantic table owner populates the selected slot");
	const u32 node = table.hashAddress() + (prediction << HASH_NODE_SHIFT);
	const u32 word = (node + static_cast<u32>(HashNodeField::ValueWord)) & RAM_RECORD_WORD_MASK;
	const u32 tag = (node + static_cast<u32>(HashNodeField::ValueTag)) & (MAIN_RAM_SIZE - 1u);
	DecodedInstruction store{.payload = DecodedInstruction::Payload::tableSlot(static_cast<i32>(prediction)),
		.c = 1, .op = static_cast<u8>(OpCode::SETFIELD), .width = 1,
		.baseCycles = BASE_CYCLES[static_cast<u8>(OpCode::SETFIELD)]};
	// The second write shares its admission, including the independently
	// located tag page, and the node address established by the first write.
	const std::array source{NativeBlockInstruction{&store, 0x1000u}, NativeBlockInstruction{&store, 0x1004u}};
	auto block = test::compileNative(source, memory, cpu.stringPool());
	ValueSlots constants(1), registers(2);
	constants.set(0, valueString(key)); registers.set(0, valueTable(table.address())); registers.set(1, after);
	RamHistory archive;
	RamHistory::PageMap first, second;
	archive.capture(memory, nullptr, first);
	NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap(), .remainingCycles = 2 * store.baseCycles};
	require(block->run(registers.view(), state)->exit == NativeBlockExit::Continue && table.getStringKey(key) == after,
		"a watched own-field overwrite completes in the admitted native sequence");
	for (const u32 offset : {word, tag}) {
		const u32 page = offset >> MAPPED_PAGE_BYTE_SHIFT;
		require(memory.ramWriteWatches().historyPageDirty(page, page + 1), "both value lanes mark their separate history groups");
	}
	archive.capture(memory, &first, second);
	require(first[word / 4096] != second[word / 4096] && first[tag / 4096] != second[tag / 4096],
		"both archive pages receive independent changed versions");
	archive.restore(memory, second, first);
	require(table.getStringKey(key) == before, "rewind restores the original payload and tag together");
	archive.restore(memory, first, second);
	require(table.getStringKey(key) == after, "forward restore retains the complete native write");
	memory.ramWriteWatches().disarmHistoryWrites();
}

void repeatedWritesShareHistoryWithoutLeakingProofs() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses);
	const auto key = cpu.stringPool().intern("one admitted field");
	auto firstTable = cpu.createTable(0, 256), secondTable = cpu.createTable(0, 256);
	const auto initial = valueInteger(17), middle = valueInteger(29), final = valueFromTag(ValueTag::False, 73);
	const auto slot = firstTable.setStringKey(key, initial);
	require(secondTable.setStringKey(key, initial) == slot, "both independent tables use the same predicted slot number");
	std::array decoded{
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(slot), .c = 1, .op = static_cast<u8>(OpCode::SETFIELD)},
		DecodedInstruction{.a = 3, .b = 0, .op = static_cast<u8>(OpCode::MOV)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(slot), .a = 3, .c = 2, .op = static_cast<u8>(OpCode::SETFIELD)},
	};
	std::array<NativeBlockInstruction, decoded.size()> source;
	for (size_t row = 0; row < decoded.size(); ++row) {
		decoded[row].width = 1;
		decoded[row].baseCycles = BASE_CYCLES[decoded[row].op];
		source[row] = {&decoded[row], 0x1000u + static_cast<u32>(row) * INSTRUCTION_BYTES};
	}
	const auto bytes = [&](bool shared, bool history) {
		decoded[1].b = shared ? 0 : 4;
		const std::array runs{NativeBlockSource{source}};
		const auto blocks = NativeCompiler{}.compile(runs, NativeCodeBindings(memory, cpu.stringPool(), nullptr, {}, history));
		return blocks.front()->region->codeBytes;
	};
	const auto sharedCost = bytes(true, true) - bytes(true, false);
	const auto separateCost = bytes(false, true) - bytes(false, false);
	require(sharedCost > 0 && separateCost > sharedCost,
		"one repeated receiver/key removes emitted history work while independent receiver definitions retain it");
	decoded[1].b = 0;
	auto block = test::compileNative(source, memory, cpu.stringPool());
	ValueSlots constants(1), registers(5);
	constants.set(0, valueString(key));
	registers.set(0, valueTable(firstTable.address())); registers.set(1, middle); registers.set(2, final);
	registers.set(4, valueTable(secondTable.address()));
	RamHistory archive;
	RamHistory::PageMap before, after, prefix, resumed;
	archive.capture(memory, nullptr, before);
	NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap(), .remainingCycles = 100};
	require(block->run(registers.view(), state) == &block->terminal
		&& firstTable.getStringKey(key) == final && secondTable.getStringKey(key) == initial,
		"a receiver copy retains the same admitted value lanes without touching another table");
	archive.capture(memory, &before, after);
	archive.restore(memory, after, before);
	require(firstTable.getStringKey(key) == initial, "rewind restores the first version before a coalesced sequence");
	archive.restore(memory, before, after);
	require(firstTable.getStringKey(key) == final, "forward replay restores the final coalesced value");
	archive.restore(memory, after, before);

	block->sideExits[1].tableStore.standalone = -1; // not an invalidation of the checked node
	registers.set(2, valueNil()); // deletion belongs to the semantic owner
	state.remainingCycles = 100;
	const auto* exit = block->run(registers.view(), state);
	require(exit == &block->sideExits[1] && firstTable.getStringKey(key) == middle,
		"a later deletion exits with the completed write prefix and has not mutated the node");
	archive.capture(memory, &before, prefix);
	auto continuation = test::compileNative(std::span(source).last(1), memory, cpu.stringPool());
	registers.set(2, final);
	state.remainingCycles = 100;
	require(continuation->run(registers.view(), state) == &continuation->terminal
		&& firstTable.getStringKey(key) == final, "a separately entered continuation admits its own history write");
	archive.capture(memory, &prefix, resumed);
	archive.restore(memory, resumed, prefix);
	require(firstTable.getStringKey(key) == middle, "the continuation remains recoverable after a new capture boundary");
	archive.restore(memory, prefix, before);

	block->sideExits[1].tableStore.standalone = slot;
	registers.set(0, valueTable(secondTable.address()));
	state.remainingCycles = 100;
	require(block->run(registers.view(), state) == &block->terminal && secondTable.getStringKey(key) == final,
		"a later invocation re-admits the current receiver rather than retaining an old dirty-page proof");
	archive.capture(memory, &before, after);
	archive.restore(memory, after, before);
	require(secondTable.getStringKey(key) == initial, "a rebound receiver is included in the next history version");
	memory.ramWriteWatches().disarmHistoryWrites();
}

void repeatedArrayWritesKeepConditionalHeaderAndNewKeys(CPU& cpu, Memory& memory) {
	auto table = cpu.createTable(4096, 0);
	std::array decoded{
		DecodedInstruction{.b = 1, .c = 1, .op = static_cast<u8>(OpCode::SETI)},
		DecodedInstruction{.b = 1, .c = 2, .op = static_cast<u8>(OpCode::SETI)},
		DecodedInstruction{.b = 3, .c = 2, .op = static_cast<u8>(OpCode::SETT)},
		DecodedInstruction{.a = 3, .op = static_cast<u8>(OpCode::KSMI)},
		DecodedInstruction{.b = 3, .c = 2, .op = static_cast<u8>(OpCode::SETT)},
	};
	decoded[3].setSbx(2049);
	std::array<NativeBlockInstruction, decoded.size()> source;
	for (size_t row = 0; row < decoded.size(); ++row) {
		decoded[row].width = 1; decoded[row].baseCycles = BASE_CYCLES[decoded[row].op];
		source[row] = {&decoded[row], 0x2000u + static_cast<u32>(row) * INSTRUCTION_BYTES};
	}
	auto block = test::compileNative(source, memory, cpu.stringPool());
	ValueSlots registers(4);
	registers.set(0, valueTable(table.address())); registers.set(1, valueNil());
	registers.set(2, valueInteger(41)); registers.set(3, valueInteger(2));
	const u32 words = table.arrayAddress(), tags = words + table.arrayCapacity() * sizeof(u32);
	auto& watches = memory.ramWriteWatches();
	watches.armHistoryWrites();
	NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 100};
	require(block->run(registers.view(), state) == &block->terminal && table.lengthHint() == 2
		&& table.getInteger(1) == valueInteger(41) && table.getInteger(2049) == valueInteger(41),
		"repeated array stores retain their length effects and changed dynamic-key definitions");
	for (const u32 address : {table.address() + static_cast<u32>(TableHeader::Length), words, tags,
		words + 2048u * static_cast<u32>(sizeof(u32)), tags + 2048u}) {
		const auto group = (address & RAM_RECORD_WORD_MASK) >> MAPPED_PAGE_BYTE_SHIFT;
		require(watches.historyPageDirty(group, group + 1),
			"a header first changed by the later write and both new key lanes retain independent history admission");
	}
	watches.disarmHistoryWrites();
}

void boundaryLengthRetainsNativeFrame(CPU& cpu, Memory& memory) {
	std::array<DecodedInstruction, 4> decoded{};
	std::array<NativeBlockInstruction, 4> source{};
	const std::array ops{OpCode::MOV, OpCode::LEN, OpCode::MOV, OpCode::JMP};
	for (size_t i = 0; i < ops.size(); ++i) {
		decoded[i].op = static_cast<u8>(ops[i]); decoded[i].width = 1;
		decoded[i].baseCycles = BASE_CYCLES[decoded[i].op];
		source[i] = {&decoded[i], 0x1000u + static_cast<u32>(i) * INSTRUCTION_BYTES};
	}
	decoded[0].a = 6; decoded[0].b = 1;
	decoded[1].a = 0; decoded[1].b = 0;
	decoded[2].a = 5; decoded[2].b = 6;
	decoded[3].setBx(0x2000);
	auto block = test::compileNative(source, memory, cpu.stringPool());
	const Value root = valueTable(cpu.createTable().address());
	const int cycles = instructionCharge(decoded);
	const int prefixCycles = instructionCharge(std::span(decoded).first<2>());
	for (const i32 expected : {1 << 30, INT32_MAX}) {
		auto table = cpu.createTable(0, 128);
		for (int bit = 30; bit >= 0; --bit) table.set(valueInteger(i32{1} << bit), valueBool(false));
		if (expected == INT32_MAX) table.set(valueInteger(expected), valueBool(false));
		ValueSlots registers(7);
		registers.set(0, valueTable(table.address())); registers.set(1, root);
		const int grant = cycles + 1;
		NativeBlockRunState state{.constants = {}, .heap = &cpu.gcHeap(), .remainingCycles = grant};
		const auto* exit = block->run(registers.view(), state);
		require(exit->exit == NativeBlockExit::Continue && exit->currentPc == source[3].pc && exit->nextPc == decoded[3].bx(),
			"table LEN and its suffix stay in one native invocation");
		require(registers.get(0) == valueInteger(expected), "native LEN returns a full signed Integer boundary and supports source aliasing");
		require(registers.get(5) == root && registers.get(6) == root, "live raw references survive the nonallocating length call");
		require(state.remainingCycles == 1, "length charges only its fixed instruction cost");

		for (const int shortGrant : {static_cast<int>(decoded[0].baseCycles) + 1, prefixCycles}) {
			registers.set(0, valueTable(table.address()));
			registers.set(5, valueNil());
			registers.set(6, valueNil());
			state.remainingCycles = shortGrant;
			state.registerTop = 0;
			const auto* boundary = block->run(registers.view(), state);
			require(boundary->exit == NativeBlockExit::Continue && boundary->currentPc == source[1].pc
				&& boundary->nextPc == source[2].pc && state.remainingCycles == shortGrant - prefixCycles,
				"LEN may exhaust its grant, but its continuation cannot begin");
			require(registers.get(0) == valueInteger(expected) && registers.get(6) == root && isNil(registers.get(5))
				&& state.registerTop == 7, "an exhausted LEN publishes its result and prefix, not the following MOV");
		}
	}
}

void guardedTableFactsFollowRegisterDefinitions(CPU& cpu, Memory& memory) {
	for (const bool alias : {false, true}) {
		std::array<DecodedInstruction, 6> decoded{};
		std::array<NativeBlockInstruction, 6> source{};
		const std::array ops{OpCode::MOV, OpCode::GETI, OpCode::GETI, OpCode::MOV, OpCode::GETI, OpCode::JMP};
		for (size_t i = 0; i < ops.size(); ++i) {
			decoded[i].op = static_cast<u8>(ops[i]);
			decoded[i].width = 1;
			decoded[i].baseCycles = BASE_CYCLES[decoded[i].op];
			source[i] = {&decoded[i], 0x3000u + static_cast<u32>(i) * INSTRUCTION_BYTES};
		}
		decoded[0].a = 0; decoded[0].b = 1;
		decoded[1].a = alias ? 0 : 2; decoded[1].b = 0; decoded[1].c = 1;
		decoded[2].a = 3; decoded[2].b = 0; decoded[2].c = 1;
		decoded[3].a = 0; decoded[3].b = 4;
		decoded[4].a = 5; decoded[4].b = 0; decoded[4].c = 1;
		decoded[5].setBx(0x4000u);
		auto block = test::compileNative(source, memory, cpu.stringPool());
		auto table = cpu.createTable(2);
		table.setInteger(1, valueInteger(23));
		for (const Value first : {valueTable(table.address()), valueNil()}) for (const Value next : {valueTable(table.address()), valueNil()}) {
			ValueSlots registers(6);
			registers.set(1, first); registers.set(4, next);
			NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 100};
			const auto* exit = block->run(registers.view(), state);
			if (isNil(first)) {
				require(exit->exit == NativeBlockExit::ReadInteger && exit->currentPc == 0x3004u,
					"the first access still guards a dynamic receiver");
			} else if (alias) {
				require(exit->exit == NativeBlockExit::ReadInteger && exit->currentPc == 0x3008u,
					"an aliased destination invalidates the table fact before the next access");
			} else if (isNil(next)) {
				require(exit->exit == NativeBlockExit::ReadInteger && exit->currentPc == 0x3010u,
					"overwriting a guarded receiver requires a new guard");
				require(registers.get(2) == valueInteger(23) && registers.get(3) == valueInteger(23),
					"both preceding accesses retained their values before the later fault");
			} else {
				require(exit->exit == NativeBlockExit::Continue && exit->nextPc == decoded[5].bx() && registers.get(2) == valueInteger(23)
					&& registers.get(3) == valueInteger(23) && registers.get(5) == valueInteger(23),
					"repeated guarded accesses preserve values without leaving the native body");
			}
		}
	}
}

void tableFactsAreValidatedAtIndependentRegionEntries(CPU& cpu, Memory& memory) {
	std::array<DecodedInstruction, 9> decoded{};
	std::array<NativeBlockInstruction, 9> instructions{};
	const std::array ops{OpCode::MOV, OpCode::GETI, OpCode::K1, OpCode::GETI, OpCode::JMP,
		OpCode::MOV, OpCode::JMP, OpCode::MOV, OpCode::JMP};
	for (size_t i = 0; i < ops.size(); ++i) {
		decoded[i].op = static_cast<u8>(ops[i]); decoded[i].width = 1;
		decoded[i].baseCycles = BASE_CYCLES[decoded[i].op];
		instructions[i] = {&decoded[i], 0x3000u + static_cast<u32>(i < 5 ? i : i + 11) * INSTRUCTION_BYTES};
	}
	decoded[0].a = 0; decoded[0].b = 1;
	decoded[1].a = 2; decoded[1].b = 0; decoded[1].c = 1;
	decoded[2].a = 5;
	decoded[3].a = 3; decoded[3].b = 0; decoded[3].c = 1;
	decoded[4].setBx(0x4000u);
	decoded[5].a = 0; decoded[5].b = 4;
	decoded[6].setBx(0x3008u);
	decoded[7].a = 0; decoded[7].b = 6;
	decoded[8].setBx(0x3008u);
	// The branch target is an independent source entry. A successful GETI
	// no longer manufactures a checkpoint for the following instruction.
	const std::array sources{NativeBlockSource{std::span(instructions).first<2>()},
		NativeBlockSource{std::span(instructions.data() + 2, 3)}, NativeBlockSource{std::span(instructions.data() + 5, 2)},
		NativeBlockSource{std::span(instructions.data() + 7, 2)}};
	auto blocks = NativeCompiler{}.compile(sources, NativeCodeBindings(memory, cpu.stringPool()));
	constexpr std::array entryIndices{0u, 2u, 5u, 7u};
	std::array<const NativeBlock*, entryIndices.size()> entries;
	for (size_t i = 0; i < entries.size(); ++i) {
		const auto block = std::find_if(blocks.begin(), blocks.end(), [&](const auto& block) {
			return block->firstPc == instructions[entryIndices[i]].pc;
		});
		require(block != blocks.end(), "each independent entry is published at its guest PC");
		entries[i] = block->get();
	}
	auto table = cpu.createTable(2); table.setInteger(1, valueInteger(23));
	for (const auto* entry : entries) for (const bool valid : {false, true}) {
		ValueSlots registers(7);
		for (int guest : {0, 1, 4, 6}) registers.set(guest, valid ? valueTable(table.address()) : valueNil());
		NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 100};
		const auto* exit = entry->run(registers.view(), state);
		if (valid) {
			require(exit->exit == NativeBlockExit::Continue && exit->nextPc == decoded[4].bx()
				&& registers.get(3) == valueInteger(23) && registers.get(5) == valueInteger(1),
				"successful fallthrough and both independent entries retain their table receiver");
		} else if (entry == entries.front()) {
			require(exit->exit == NativeBlockExit::ReadInteger && exit->currentPc == 0x3004u,
				"the first receiver guard still takes its semantic exit");
		} else {
			const bool completedEdge = entry != entries[1];
			const int prefix = completedEdge ? BASE_CYCLES[static_cast<u8>(OpCode::MOV)]
				+ BASE_CYCLES[static_cast<u8>(OpCode::JMP)] : 0;
			require(exit->exit == NativeBlockExit::ReadInteger && exit->currentPc == 0x300cu
				&& state.remainingCycles == 100 - prefix - BASE_CYCLES[static_cast<u8>(OpCode::K1)]
					- BASE_CYCLES[static_cast<u8>(OpCode::GETI)]
				&& registers.get(0) == valueNil() && registers.get(5) == valueInteger(1),
				"all unknown predecessors retain the receiver check at its actual consumer and preserve the completed prefix");
		}
	}
	ValueSlots registers(7);
	registers.set(6, valueTable(table.address()));
	NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 100};
	require(entries[2]->run(registers.view(), state)->exit == NativeBlockExit::ReadInteger && registers.get(0) == valueNil(),
		"the first internal predecessor cannot reuse the second predecessor's table fact");
	state.remainingCycles = 100;
	const auto* exit = entries[3]->run(registers.view(), state);
	require(exit->exit == NativeBlockExit::Continue && exit->nextPc == decoded[4].bx() && registers.get(3) == valueInteger(23),
		"another internal predecessor transfers its own table receiver");
}

void entryGuardsFollowConsumedTableFacts(CPU& cpu, Memory& memory) {
	std::array<DecodedInstruction, 7> decoded{};
	std::array<NativeBlockInstruction, 7> instructions{};
	const std::array ops{OpCode::MOV, OpCode::GETI, OpCode::MOV, OpCode::K1, OpCode::GETI, OpCode::JMP, OpCode::JMP};
	for (size_t i = 0; i < ops.size(); ++i) {
		decoded[i].op = static_cast<u8>(ops[i]); decoded[i].width = 1;
		decoded[i].baseCycles = BASE_CYCLES[decoded[i].op];
		instructions[i] = {&decoded[i], 0x5000u + static_cast<u32>(i) * INSTRUCTION_BYTES};
	}
	decoded[0].a = 0; decoded[0].b = 1;
	decoded[1].a = 2; decoded[1].b = 0; decoded[1].c = 1;
	decoded[2].a = 4; decoded[2].b = 0;
	decoded[3].a = 5;
	decoded[4].a = 3; decoded[4].b = 4; decoded[4].c = 1;
	decoded[5].setBx(0x6000u); decoded[6].setBx(0x6000u);
	{
		auto unusedDecoded = decoded;
		unusedDecoded[4] = decoded[5];
		auto unusedInstructions = instructions;
		unusedInstructions[4].decoded = &unusedDecoded[4];
		const std::array unusedSources{NativeBlockSource{std::span(unusedInstructions).first<2>()},
			NativeBlockSource{std::span(unusedInstructions.data() + 2, 3)}};
		auto blocks = NativeCompiler{}.compile(unusedSources, NativeCodeBindings(memory, cpu.stringPool()));
		ValueSlots registers(6);
		NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 100};
		const auto* exit = blocks[1]->run(registers.view(), state);
		require(exit->exit == NativeBlockExit::Continue && exit->nextPc == unusedDecoded[4].bx() && registers.get(5) == valueInteger(1),
			"an inherited but unused table fact does not reject an independent entry");
	}
	{
		const std::array usedSources{NativeBlockSource{std::span(instructions.data(), 2)},
			NativeBlockSource{std::span(instructions.data() + 2, 2)},
			NativeBlockSource{std::span(instructions.data() + 4, 2)}};
		auto blocks = NativeCompiler{}.compile(usedSources, NativeCodeBindings(memory, cpu.stringPool()));
		ValueSlots registers(6);
		NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 100};
		const auto* exit = blocks[1]->run(registers.view(), state);
		require(exit->exit == NativeBlockExit::ScalarBoundary && exit->nextPc == 0x5008u
			&& !exit->operands.replay.hasCompletedInstruction && registers.get(5) == valueNil(),
			"a copied receiver requires admission before its first downstream use");
		auto table = cpu.createTable(2); table.setInteger(1, valueInteger(23));
		registers.set(0, valueTable(table.address())); state.remainingCycles = 100;
		const auto* hit = blocks[1]->run(registers.view(), state);
		require(hit->exit == NativeBlockExit::Continue && hit->nextPc == decoded[5].bx() && registers.get(3) == valueInteger(23),
			"the guarded copied fact reaches its later use when the receiver is a table");
	}
}

void logicalFactsDoNotDependOnPhysicalEviction(CPU& cpu, Memory& memory) {
	for (const bool evict : {false, true}) {
		std::array<DecodedInstruction, 12> decoded{};
		std::array<NativeBlockInstruction, 12> instructions{};
		const std::array ops{OpCode::MOV, OpCode::GETI, OpCode::K1, OpCode::K1, OpCode::K1, OpCode::K1,
			OpCode::ADD, OpCode::ADD, OpCode::ADD, OpCode::GETI, OpCode::JMP, OpCode::JMP};
		for (size_t i = 0; i < ops.size(); ++i) {
			decoded[i].op = static_cast<u8>(ops[i]); decoded[i].width = 1;
			decoded[i].baseCycles = BASE_CYCLES[decoded[i].op];
			instructions[i] = {&decoded[i], 0x7000u + static_cast<u32>(i) * INSTRUCTION_BYTES};
		}
		decoded[0].a = 0; decoded[0].b = 1;
		decoded[1].a = 2; decoded[1].b = 0; decoded[1].c = 1;
		for (int i = 0; i < 4; ++i) decoded[2 + i].a = evict ? 4 + i : (i == 0 ? 0 : 3 + i);
		decoded[6].a = 8; decoded[6].b = 4; decoded[6].c = 5;
		decoded[7].a = 9; decoded[7].b = 6; decoded[7].c = 7;
		decoded[8].a = 10; decoded[8].b = 8; decoded[8].c = 9;
		decoded[9].a = 3; decoded[9].b = 0; decoded[9].c = 1;
		decoded[10].setBx(0x8000u); decoded[11].setBx(0x8000u);
		const std::array sources{NativeBlockSource{std::span(instructions).first<2>()},
			NativeBlockSource{std::span(instructions.data() + 2, 9)}};
		auto blocks = NativeCompiler{}.compile(sources, NativeCodeBindings(memory, cpu.stringPool()));
		ValueSlots registers(11);
		for (int operand : {4, 5, 6, 7}) registers.set(operand, valueInteger(0));
		NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 100};
		const auto* exit = blocks[1]->run(registers.view(), state);
		if (evict)
			require(exit->exit == NativeBlockExit::ScalarBoundary && exit->nextPc == 0x7008u
				&& registers.get(4) == valueInteger(0), "host eviction cannot discard a live logical admission proof");
		else
			require(exit->exit == NativeBlockExit::ReadInteger && exit->currentPc == 0x7024u
				&& registers.get(4) == valueInteger(1), "overwriting the receiver removes the earlier proof");
	}
}
} // namespace

int main() {
	try {
		Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses);
		inheritedReadFollowsLiveOwners(cpu, memory);
		stringReadsFollowLiveTables(cpu, memory);
		fieldPredictionsAreCheckedAtEverySize(cpu, memory);
		retainedFieldAddressesKeepIndependentLifetimes(cpu, memory);
		forwardedValuesRespectHeapAliasesAndExitPrefixes(cpu, memory);
		fieldJoinSelectsTheExecutedStore(cpu, memory);
		fieldEdgesInvalidateAliasesAndReboundReceivers(cpu, memory);
		loopFieldGuardsPrecedeGuestEffects(cpu, memory);
		recordedFieldRecurrencesRespectAliasesAndPartialLaps(cpu, memory);
		liveValuesSurviveFieldReadsAndColdExits(cpu, memory);
		numericFieldArithmeticKeepsNativeFrame(cpu, memory);
		storesRequireAPredictedOverwrite(cpu, memory);
		compactArraySlots(cpu, memory);
		nonMarkTableStoresLeaveCollectorStateUnchanged();

		firstPrivateArrayWriteMarksAllHistoryPages(cpu, memory);
		fieldHistoryRestoresBothPagesOfAStraddlingNode();
		repeatedWritesShareHistoryWithoutLeakingProofs();
		repeatedArrayWritesKeepConditionalHeaderAndNewKeys(cpu, memory);
		boundaryLengthRetainsNativeFrame(cpu, memory);
		guardedTableFactsFollowRegisterDefinitions(cpu, memory);
		tableFactsAreValidatedAtIndependentRegionEntries(cpu, memory);
		entryGuardsFollowConsumedTableFacts(cpu, memory);
		logicalFactsDoNotDependOnPhysicalEviction(cpu, memory);
		std::cout << "Native string table store tests passed\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n'; return 1;
	}
}
