#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/compiler.h"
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

// Record a numeric FORLOOP backedge. The live limit and step can differ on reentry.
struct Loop {
	static constexpr u32 pc = 0x3000, outside = pc + 5 * INSTRUCTION_BYTES, atIndex = pc + 2 * INSTRUCTION_BYTES;
	static constexpr int grant = 10000;
	std::array<DecodedInstruction, 5> rows;
	std::array<NativeBlockInstruction, 5> code;
	std::array<NativeBlockSource, 1> blocks;
	std::array<NativeImageConstant, 2> constants;
	std::vector<NativeRecordedArray> arrays;
	std::array<NativeRecordedFor, 1> controls;
	NativeCompileSpecializations specs;
	enum Variant { Read, Write, ChangingStop };

	Loop(bool up, i32 offset, i32 stop, u32 capacity, Variant variant = Read)
		: rows{{
			{.a = 7, .b = 1, .c = 1, .op = u8(OpCode::SETI)}, // Publish the current i first.
			{.a = 5, .b = 1, .c = -2, .op = u8(OpCode::ADD)},
			variant == Write ? DecodedInstruction{.a = 0, .b = 5, .c = 6, .op = u8(OpCode::SETT)}
				: DecodedInstruction{.a = 4, .b = 0, .c = 5, .op = u8(OpCode::GETT)},
			variant == ChangingStop ? DecodedInstruction{.a = 2, .b = 2, .c = -1, .op = u8(OpCode::ADD)}
				: DecodedInstruction{.a = 8, .b = 1, .op = u8(OpCode::MOV)},
			{.a = 1, .op = u8(OpCode::FORLOOP)},
		}}, constants{{{0, valueInteger(1)}, {1, valueInteger(offset)}}},
		controls{{{.tag = ValueTag::Integer, .ascending = up, .limit = stop, .step = up ? 1 : -1}}} {
		rows.back().setBx(pc);
		for (u32 i = 0; i < rows.size(); ++i) {
			auto& row = rows[i];
			row.width = 1; row.baseCycles = BASE_CYCLES[row.op];
			if (row.op == u8(OpCode::ADD))
				for (int j = 0; j < 4; ++j) row.observeNativeNumericTypes(valueInteger(3), valueInteger(1));
			code[i] = {&row, pc + i * INSTRUCTION_BYTES};
		}
		code[2].observation.observeArray(arrays, capacity, ValueTag::Integer);
		code.back().observation.index = 1;
		blocks = {NativeBlockSource{code}};
		specs = {.imageConstants = constants, .link = NativeTraceLink::Loop, .arrays = arrays, .numericFors = controls};
	}
};

void dynamicLoop(CPU& cpu, const NativeCodeBindings& bindings, bool up, Loop::Variant mode) {
	Loop loop(up, 1, up ? 5 : 1, 8, mode);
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
	const int start = up ? 3 : 9, stop = up ? 9 : 3, step = up ? 2 : -2;
	require(run(start, valueInteger(stop), valueInteger(step))->nextPc == Loop::outside
		&& r.get(1) == valueInteger(stop) && effect.get(valueInteger(1)) == valueInteger(stop),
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
	require(run(start, valueInteger(stop), valueInteger(up ? INT32_MAX : INT32_MIN))->nextPc == Loop::outside
		&& r.get(1) == valueInteger(start), "a step past the limit exits without a wrapped iteration");
	// This access itself actually needs the runtime. An endpoint outside the
	// sampled capacity is not by itself a requirement to stop at the first key.
	const int absent = up ? -2 : 12;
	const auto* miss = run(absent, valueInteger(stop), valueInteger(step));
	const auto tariff = loop.rows[0].baseCycles + loop.rows[1].baseCycles + loop.rows[2].baseCycles;
	require(miss->exit == (mode == Loop::Write ? NativeBlockExit::WriteIndex : NativeBlockExit::ReadIndex)
		&& miss->currentPc == Loop::atIndex && state.remainingCycles == Loop::grant - tariff
		&& valueTag(r.get(4)) == ValueTag::False && effect.get(valueInteger(1)) == valueInteger(absent),
		"an index exit publishes the earlier write and charges the issuing instruction");
}

void changingStop(CPU& cpu, const NativeCodeBindings& bindings) {
	// Raw BLua32 can write the limit slot inside the body. With step 3,
	// the observed 5 becomes 6, 7, 8: the read at 7 must not be skipped.
	Loop loop(true, 0, 5, 8, Loop::ChangingStop);
	const auto code = NativeCompiler{}.compile(loop.blocks, bindings, {}, loop.specs);
	auto table = cpu.createTable(8, 0), effect = cpu.createTable(1, 0);
	for (int i = 1; i <= 8; ++i) table.setIntegerArrayKey(i, valueInteger(i * 10));
	ValueSlots r(9); r.set(0, valueTable(table.address())); r.set(7, valueTable(effect.address()));
	r.set(1, valueInteger(1)); r.set(2, valueInteger(5)); r.set(3, valueInteger(3));
	NativeBlockRunState state{.constants = {}, .heap = &cpu.gcHeap(), .remainingCycles = Loop::grant};
	require(code.front()->run(r.view(), state)->nextPc == Loop::outside && r.get(2) == valueInteger(8)
		&& r.get(4) == valueInteger(70) && effect.get(valueInteger(1)) == valueInteger(7),
		"the live updated limit controls the reads and the last published write");
}
}

int main() {
	try {
		Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory); ExecutionAddressSpace space(memory); CPU cpu(memory, irq, space);
		const NativeCodeBindings bindings(memory, cpu.stringPool());
		for (bool up : {false, true}) for (auto mode : {Loop::Read, Loop::Write}) dynamicLoop(cpu, bindings, up, mode);
		changingStop(cpu, bindings);
	} catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
}
