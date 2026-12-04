#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/compiler.h"
#include "machine/cpu/jit/ir/liveness.h"
#include "machine/cpu/jit/ir/region.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"

#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool ok, const char* message) {
	if (!ok) throw std::runtime_error(message);
}

// The two taken predicates, private body and backedge of a recorded numeric
// loop. Use real mutable limit/step slots, including a non-unit step on reentry.
struct Loop {
	static constexpr u32 pc = 0x3000, outside = pc + 64, atIndex = pc + 6 * INSTRUCTION_BYTES;
	static constexpr int grant = 10000;
	std::array<DecodedInstruction, 10> rows;
	std::array<NativeBlockInstruction, 10> code;
	std::array<NativeBlockSource, 3> blocks;
	std::array<NativeImageConstant, 4> constants;
	std::vector<NativeRecordedArray> arrays;
	std::array<NativeIntegerTest, 2> tests;
	NativeCompileSpecializations specs;
	enum Variant { Read, Write, ChangingStop, ChangingReceiver };

	Loop(bool up, i32 offset, i32 stop, u32 capacity, Variant variant = Read)
		: rows{{
			// A repeated comparison supplies a sample of the step, not a proof
			// of its direction. The native range guard must establish that itself.
			{.a = 0, .b = 3, .c = 3, .op = u8(OpCode::LE)},
			{.op = u8(OpCode::JMP)},
			{.a = 1, .b = i16(up ? 2 : 1), .c = i16(up ? 1 : 2), .op = u8(OpCode::LT)},
			{.op = u8(OpCode::JMP)},
			{.a = 7, .b = 1, .c = 1, .op = u8(OpCode::SETI)}, // Publish the current i first.
			{.a = 5, .b = 1, .c = -2, .op = u8(OpCode::ADD)},
			variant == Write ? DecodedInstruction{.a = 0, .b = 5, .c = 6, .op = u8(OpCode::SETT)}
				: DecodedInstruction{.a = 4, .b = 0, .c = 5, .op = u8(OpCode::GETT)},
			variant == ChangingStop ? DecodedInstruction{.a = 2, .b = 2, .c = -1, .op = u8(OpCode::ADD)}
				: variant == ChangingReceiver ? DecodedInstruction{.a = 0, .b = 0, .c = 1, .op = u8(OpCode::GETI)}
				: DecodedInstruction{.a = 8, .b = 1, .op = u8(OpCode::MOV)},
			{.a = 1, .b = 1, .c = 3, .op = u8(OpCode::ADD)},
			{.op = u8(OpCode::JMP)},
		}}, constants{{{0, valueInteger(1)}, {1, valueInteger(offset)}, {2, valueInteger(stop)}, {3, valueInteger(up ? 1 : -1)}}},
		tests{{{{up ? 1 : -1, up ? 1 : -1}}, {{up ? stop : stop + 1, up ? stop - 1 : stop}}}} {
		rows[1].setBx(outside); rows[3].setBx(outside); rows.back().setBx(pc);
		for (u32 i = 0; i < rows.size(); ++i) {
			auto& row = rows[i];
			row.width = 1; row.baseCycles = BASE_CYCLES[row.op];
			if (row.op == u8(OpCode::ADD))
				for (int j = 0; j < 4; ++j) row.observeNativeNumericTypes(valueInteger(3), valueInteger(1));
			code[i] = {&row, pc + i * INSTRUCTION_BYTES};
		}
		code[0].observation.index = 1; code[2].observation.index = 2;
		code[6].observation.observeArray(arrays, capacity, ValueTag::Integer);
		const auto span = std::span(code);
		blocks = {NativeBlockSource{span.first<1>(), &rows[1]}, NativeBlockSource{span.subspan<2, 1>(), &rows[3]},
			NativeBlockSource{span.subspan<4>()}};
		specs = {.imageConstants = constants, .link = NativeTraceLink::Loop, .arrays = arrays, .integerTests = tests};
	}
	void expectRange(unsigned expected, unsigned expectedCovered) const {
		NativeIrRegion ir;
		NativeRegisterUses uses;
		ir.build(blocks, uses, false, {}, specs);
		unsigned checks = 0, covered = 0;
		for (const auto& inst : ir.instructions()) if (const auto* a = std::get_if<NativeTableAccess>(&inst.operation)) {
			const auto& access = *a;
			checks += access.rangeGuard != nullptr; covered += access.boundsProved;
		}
		require(checks == expected && covered == expectedCovered, "pre-roll and steady lap need the same induction and layout proof");
	}
};

void dynamicLoop(CPU& cpu, const NativeCodeBindings& bindings, bool up, Loop::Variant mode) {
	Loop loop(up, 1, up ? 5 : 1, 8, mode);
	loop.expectRange(1, 1);
	const auto code = NativeCompiler{}.compile(loop.blocks, bindings, {}, loop.specs);
	auto table = cpu.createTable(12, 0), effect = cpu.createTable(1, 0);
	for (int i = 1; i <= 12; ++i) table.setIntegerArrayKey(i, valueInteger(i * 10));
	ValueSlots r(9);
	r.set(0, valueTable(table.address())); r.set(6, valueInteger(73)); r.set(7, valueTable(effect.address()));
	NativeBlockRunState state{.constants = {}, .heap = &cpu.gcHeap()};
	const auto run = [&](i32 start, Value stop, Value step) {
		r.set(1, valueInteger(start)); r.set(2, stop); r.set(3, step); r.set(4, valueBool(false));
		state.remainingCycles = Loop::grant;
		return code.front()->run(r.view(), state);
	};
	const auto checkMiss = [&](int start, Value stop, Value step) {
		const auto* miss = run(start, stop, step);
		const auto tariff = loop.rows[0].baseCycles + loop.rows[2].baseCycles + loop.rows[4].baseCycles
			+ loop.rows[5].baseCycles + loop.rows[6].baseCycles;
		require(miss->exit == (mode == Loop::Write ? NativeBlockExit::WriteIndex : NativeBlockExit::ReadIndex)
			&& miss->currentPc == Loop::atIndex && state.remainingCycles == Loop::grant - tariff
			&& r.get(4) == valueBool(false) && effect.get(valueInteger(1)) == valueInteger(start),
			"a strengthened miss publishes the earlier write and charges the index, without doing it");
	};
	const int start = up ? 3 : 9, stop = up ? 9 : 3, step = up ? 2 : -2;
	require(run(start, valueInteger(stop), valueInteger(step))->nextPc == Loop::outside
		&& r.get(1) == valueInteger(stop + step) && effect.get(valueInteger(1)) == valueInteger(stop),
		"the live stop, step and start, not the recording, control both loop directions");
	if (mode == Loop::Write) {
		for (int i = 1; i <= 12; ++i)
			require(table.get(valueInteger(i)) == valueInteger(i >= 4 && i <= 10 && !(i & 1) ? 73 : i * 10),
				"only reached array elements were written");
	} else {
		require(r.get(4) == valueInteger((stop + 1) * 10), "the covered ALOAD still reads the current element");
		// The range is valid but the following iteration's element is not the recorded type.
		table.setIntegerArrayKey(start + step + 1, valueBool(true));
		const auto* miss = run(start, valueInteger(stop), valueInteger(step));
		require(miss->exit == NativeBlockExit::ReadIndex && r.get(1) == valueInteger(start + step)
			&& r.get(4) == valueInteger((start + 1) * 10), "an element tag is never a loop invariant");
	}
	checkMiss(start, valueInteger(stop), valueInteger(0));
	checkMiss(start, valueInteger(stop), valueInteger(-step));
	checkMiss(start, valueFloat(stop), valueInteger(step));
	checkMiss(start, valueInteger(stop), valueFloat(step));
	if (up) checkMiss(start, valueInteger(stop), valueInteger(INT32_MAX));
	else require(run(start, valueInteger(stop), valueInteger(INT32_MIN))->nextPc == Loop::outside,
		"a large negative step that cannot underflow must be accepted");
	checkMiss(start, valueInteger(up ? 12 : -1), valueInteger(step));
	checkMiss(up ? -2 : 12, valueInteger(stop), valueInteger(step));
	auto shortTable = cpu.createTable(3, 0);
	r.set(0, valueTable(shortTable.address()));
	checkMiss(up ? 1 : 4, valueInteger(up ? 9 : 1), valueInteger(step));
}

void descendingOverflow(CPU& cpu, const NativeCodeBindings& bindings) {
	for (bool fixedStop : {false, true}) {
		Loop loop(false, 3, -1, 8);
		// Either the negative stop is immutable or the negative step is
		// immutable: rec_for_check folds ADDOV to a single signed limit.
		if (fixedStop) loop.rows[2].c = -3;
		else loop.rows[8].c = -4;
		loop.expectRange(1, 1);
		const auto code = NativeCompiler{}.compile(loop.blocks, bindings, {}, loop.specs);
		auto table = cpu.createTable(8, 0);
		for (int k = 1; k <= 8; ++k) table.setIntegerArrayKey(k, valueInteger(k * 10));
		ValueSlots r(9); r.set(0, valueTable(table.address())); r.set(7, r.get(0));
		r.set(1, valueInteger(2)); r.set(2, valueInteger(-1)); r.set(3, valueInteger(-1));
		NativeBlockRunState state{.constants = {}, .heap = &cpu.gcHeap(), .remainingCycles = Loop::grant};
		require(code.front()->run(r.view(), state)->nextPc == Loop::outside && r.get(4) == valueInteger(20),
			"a descending recurrence accepts a representable endpoint with either immutable operand");
		r.set(1, valueInteger(2)); r.set(fixedStop ? 3 : 2, valueInteger(INT32_MIN)); r.set(4, valueBool(false));
		state.remainingCycles = Loop::grant;
		const auto* miss = code.front()->run(r.view(), state);
		require(miss->exit == NativeBlockExit::ReadIndex && miss->currentPc == Loop::atIndex && r.get(4) == valueBool(false),
			"a downward final increment that could wrap cannot certify the array access");
	}
}

void repeatedReference() {
	Loop loop(true, 1, 5, 8);
	loop.rows[7] = loop.rows[6]; loop.rows[7].a = 8;
	loop.code[7].observation.observeArray(loop.arrays, 8, ValueTag::Integer);
	loop.specs.arrays = loop.arrays;
	loop.expectRange(1, 3); // Reuse the pre-roll ABC as well as both in the steady lap.
}

void wrapIsNotAValidStart(CPU& cpu, const NativeCodeBindings& bindings) {
	// i+offset wraps into a real slot (3) at the first access. It is not
	// below the mathematically proved endpoint (1) and cannot seed that range.
	Loop loop(true, INT32_MIN + 3, INT32_MAX - 1, 8);
	loop.expectRange(1, 1);
	const auto code = NativeCompiler{}.compile(loop.blocks, bindings, {}, loop.specs);
	auto table = cpu.createTable(8, 0);
	table.setIntegerArrayKey(3, valueInteger(42));
	ValueSlots r(9); r.set(0, valueTable(table.address())); r.set(7, r.get(0));
	r.set(1, valueInteger(INT32_MIN)); r.set(2, valueInteger(INT32_MAX - 1)); r.set(3, valueInteger(1));
	NativeBlockRunState state{.constants = {}, .heap = &cpu.gcHeap(), .remainingCycles = Loop::grant};
	const auto* miss = code.front()->run(r.view(), state);
	require(miss->exit == NativeBlockExit::ReadIndex && miss->currentPc == Loop::atIndex && r.get(5) == valueInteger(3)
		&& table.get(valueInteger(1)) == valueInteger(INT32_MIN), "wrapped key must not certify future array slots");
}
}

int main() {
	try {
		Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory); ExecutionAddressSpace space(memory); CPU cpu(memory, irq, space);
		const NativeCodeBindings bindings(memory, cpu.stringPool());
		for (bool up : {false, true}) for (auto mode : {Loop::Read, Loop::Write}) dynamicLoop(cpu, bindings, up, mode);
		wrapIsNotAValidStart(cpu, bindings);
		descendingOverflow(cpu, bindings);
		repeatedReference();
		Loop(true, 1, 12, 8).expectRange(0, 0); // The sampled endpoint was outside the array.
		Loop(true, 0, 5, 8, Loop::ChangingStop).expectRange(0, 0);
		Loop(true, 0, 5, 8, Loop::ChangingReceiver).expectRange(0, 0);
	} catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
}
