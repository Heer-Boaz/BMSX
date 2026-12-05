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

constexpr u32 pc = 0x3000;
template <size_t N>
auto codeFor(std::array<DecodedInstruction, N>& rows) {
	std::array<NativeBlockInstruction, N> code;
	for (u32 i = 0; i < N; ++i) {
		rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
		code[i] = {&rows[i], pc + i * INSTRUCTION_BYTES};
	}
	return code;
}

void liveElements(CPU& cpu, const NativeCodeBindings& bindings) {
	std::array rows{
		DecodedInstruction{.a = 3, .b = 0, .c = 1, .op = u8(OpCode::GETT)},
		DecodedInstruction{.a = 5, .b = 0, .op = u8(OpCode::MOV)},
		DecodedInstruction{.a = 5, .b = 2, .c = 2, .op = u8(OpCode::SETI)},
		DecodedInstruction{.a = 4, .b = 0, .c = 2, .op = u8(OpCode::GETI)},
	};
	std::vector<NativeRecordedArray> arrays;
	auto code = codeFor(rows);
	code[0].observation.observeArray(arrays, 2, ValueTag::Float);
	code[3].observation.observeArray(arrays, 2, ValueTag::Float);
	const std::array sources{NativeBlockSource{std::span(code).first<2>()}, NativeBlockSource{std::span(code).last<2>()}};
	const NativeCompileSpecializations specs{.link = NativeTraceLink::Interpreter, .arrays = arrays};
	const auto blocks = NativeCompiler{}.compile(sources, bindings, {}, specs);
	ValueSlots regs(6);
	NativeBlockRunState state{.constants = {}, .heap = &cpu.gcHeap()};
	int charge = 0;
	for (const auto& row : rows) charge += row.baseCycles;
	const auto run = [&] { state.remainingCycles = charge; return blocks.front()->run(regs.view(), state); };
	const Value before = valueFloatBits(0x80000000u), after = valueFloatBits(0x7fa12345u);
	for (int capacity : {2, 9}) {
		auto table = cpu.createTable(capacity, 0);
		table.setIntegerArrayKey(2, before);
		regs.set(0, valueTable(table.address())); regs.set(1, valueInteger(2)); regs.set(2, after);
		require(run()->nextPc == code.back().pc + INSTRUCTION_BYTES && state.remainingCycles == 0
			&& regs.get(3) == before && regs.get(4) == after && table.get(valueInteger(2)) == after,
			"the two float loads see their own bits around a store through an alias, on each independent entry");
		for (const auto key : {valueInteger(0), valueInteger(-1), valueInteger(capacity + 1), valueFloat(2), valueString(cpu.stringPool().intern("2"))}) {
			regs.set(1, key); regs.set(3, valueInteger(42));
			const auto* miss = run();
			require(miss->exit == NativeBlockExit::ReadIndex && miss->currentPc == pc && regs.get(3) == valueInteger(42)
				&& state.remainingCycles == charge - rows[0].baseCycles, "key or bound miss before the destination");
		}
		regs.set(1, valueInteger(2)); regs.set(2, valueTable(table.address())); regs.set(4, valueBool(false));
		const auto* miss = run();
		require(miss->exit == NativeBlockExit::ReadInteger && miss->currentPc == code[3].pc && state.remainingCycles == 0
			&& regs.get(3) == after && valueTag(regs.get(4)) == ValueTag::False && table.get(valueInteger(2)) == regs.get(2),
			"a changed element takes its typed load exit after the store, not before it");
		for (int k = 1; k <= 32; ++k) table.set(valueInteger(k), before);
		require(table.arrayCapacity() >= 32, "dense growth supplies a wider array part");
		regs.set(1, valueInteger(32)); regs.set(2, after);
		require(run()->nextPc == code.back().pc + INSTRUCTION_BYTES && regs.get(3) == before && regs.get(4) == after,
			"re-entry after growth of the same table loads the new layout");
	}
}

void primitiveArrayResults(CPU& cpu, const NativeCodeBindings& bindings) {
	std::array rows{DecodedInstruction{.a = 1, .b = 0, .c = 1, .op = u8(OpCode::GETI)}};
	for (const auto tag : {ValueTag::Nil, ValueTag::False, ValueTag::True}) {
		std::vector<NativeRecordedArray> arrays;
		auto code = codeFor(rows);
		code[0].observation.observeArray(arrays, 1, tag);
		const std::array sources{NativeBlockSource{code}};
		const auto blocks = NativeCompiler{}.compile(sources, bindings, {}, {.link = NativeTraceLink::Interpreter, .arrays = arrays});
		auto table = cpu.createTable(1, 0), meta = cpu.createTable(0, 0);
		table.setIntegerArrayKey(1, valueFromTag(tag, 73));
		ValueSlots regs(2); regs.set(0, valueTable(table.address())); regs.set(1, valueInteger(11));
		NativeBlockRunState state{.constants = {}, .heap = &cpu.gcHeap(), .remainingCycles = 1};
		require(blocks[0]->run(regs.view(), state)->nextPc == pc + INSTRUCTION_BYTES && valueTag(regs.get(1)) == tag,
			"an unshadowed element yields its nil or boolean value");
		table.setMetatableAddress(meta.address());
		state.remainingCycles = 1; regs.set(1, valueInteger(11));
		const auto* exit = blocks[0]->run(regs.view(), state);
		if (tag == ValueTag::Nil)
			require(exit->exit == NativeBlockExit::ReadInteger && regs.get(1) == valueInteger(11),
				"a nil tag does not prove that the lookup is independent of the metatable");
		else require(exit->nextPc == pc + INSTRUCTION_BYTES && valueTag(regs.get(1)) == tag,
			"a present boolean bypasses the index metamethod");
	}
}

void receiverPhi(CPU& cpu, const NativeCodeBindings& bindings) {
	std::array rows{
		DecodedInstruction{.a = 2, .b = 0, .c = 1, .op = u8(OpCode::GETI)},
		DecodedInstruction{.a = 0, .b = 0, .c = 2, .op = u8(OpCode::GETI)},
		DecodedInstruction{.op = u8(OpCode::JMP)},
	};
	rows.back().setBx(pc);
	std::vector<NativeRecordedArray> arrays;
	auto code = codeFor(rows);
	code[0].observation.observeArray(arrays, 2, ValueTag::Integer);
	code[1].observation.observeArray(arrays, 2, ValueTag::Table);
	const std::array sources{NativeBlockSource{code}};
	const NativeCompileSpecializations specs{.link = NativeTraceLink::Loop, .arrays = arrays};
	const auto blocks = NativeCompiler{}.compile(sources, bindings, {}, specs);
	std::array ring{cpu.createTable(2, 0), cpu.createTable(7, 0), cpu.createTable(3, 0)};
	for (size_t t = 0; t < ring.size(); ++t) {
		ring[t].setIntegerArrayKey(1, valueInteger(10 + t));
		ring[t].setIntegerArrayKey(2, valueTable(ring[(t + 1) % ring.size()].address()));
	}
	ValueSlots regs(3); regs.set(0, valueTable(ring[0].address()));
	int lap = 0; for (const auto& r : rows) lap += r.baseCycles;
	NativeBlockRunState state{.constants = {}, .heap = &cpu.gcHeap(), .remainingCycles = 3 * lap};
	require(blocks[0]->run(regs.view(), state)->nextPc == pc && state.remainingCycles == 0
		&& regs.get(2) == valueInteger(12) && regs.get(0) == valueTable(ring[0].address()),
		"each lap uses the current receiver, not the pre-roll geometry of the first table");
}

void overlappingLayouts(CPU& cpu, const NativeCodeBindings& bindings) {
	// More simultaneously live arrays than the shared frame has spill pairs.
	constexpr u16 n = NATIVE_TABLE_REF_HOMES / 2 + 1;
	std::array<DecodedInstruction, 2 * n> rows;
	for (u16 i = 0; i < rows.size(); ++i)
		rows[i] = DecodedInstruction{.a = static_cast<u16>(n + i), .b = i16(i % n), .c = i16(1 + i / n), .op = u8(OpCode::GETI)};
	std::vector<NativeRecordedArray> arrays;
	auto code = codeFor(rows);
	for (auto& i : code) i.observation.observeArray(arrays, 2, ValueTag::Integer);
	const std::array sources{NativeBlockSource{std::span(code).first<n>()}, NativeBlockSource{std::span(code).last<n>()}};
	const auto blocks = NativeCompiler{}.compile(sources, bindings, {}, {.link = NativeTraceLink::Interpreter, .arrays = arrays});
	ValueSlots regs(3 * n);
	for (int i = 0; i < n; ++i) {
		auto table = cpu.createTable(i + 2, 0);
		table.setIntegerArrayKey(1, valueInteger(i));
		table.setIntegerArrayKey(2, valueInteger(i + n));
		regs.set(i, valueTable(table.address()));
	}
	NativeBlockRunState state{.constants = {}, .heap = &cpu.gcHeap(), .remainingCycles = 1};
	require(blocks[0]->run(regs.view(), state)->nextPc == code.back().pc + INSTRUCTION_BYTES, "array pressure reaches the private continuation");
	for (int i = 0; i < 2 * n; ++i)
		require(regs.get(n + i) == valueInteger(i), "simultaneously live receiver layouts do not overwrite each other");
}

void closedCellVersions() {
	const std::array<u32, 2> cells{0x2810, 0x2820};
	for (int path = 0; path < 3; ++path) {
		// Different virtual GETUP results may read the same closed cell.
		// A store through even an unknown capture can change its table.
		std::array rows{
			DecodedInstruction{.a = 1, .op = u8(OpCode::GETUP)},
			DecodedInstruction{.a = 2, .b = 1, .c = 1, .op = u8(OpCode::GETI)},
			path == 1 ? DecodedInstruction{.a = 3, .b = 1, .op = u8(OpCode::SETUP)} : DecodedInstruction{.a = 3, .b = 4, .op = u8(OpCode::MOV)},
			DecodedInstruction{.a = 4, .b = 2, .op = u8(OpCode::GETUP)},
			DecodedInstruction{.a = 5, .b = 4, .c = 2, .op = u8(OpCode::GETI)},
		};
		auto code = codeFor(rows);
		code[0].observation.index = 1; code[3].observation.index = path == 2 ? 2 : 1;
		const std::array sources{NativeBlockSource{code}};
		NativeIrRegion ir; NativeRegisterUses uses;
		ir.build(sources, uses, false, {}, {.link = NativeTraceLink::Interpreter, .closedCells = cells});
		const auto& use = std::get<NativeTableAccess>(ir.blocks().back().instructions.back().operation);
		require(bool(use.arrayLayout && use.arrayLayout->input) == (path == 0),
			"only equal closed cells without an intervening write identify the same table");
	}
}

void structuralKills() {
	// This bus write is after the last array use on the lap. It must still
	// prevent lifting the layout over the backedge.
	std::array rows{
		DecodedInstruction{.a = 2, .b = 0, .c = 1, .op = u8(OpCode::GETI)},
		DecodedInstruction{.a = 3, .b = 0, .c = 2, .op = u8(OpCode::GETI)},
		DecodedInstruction{.a = 4, .b = 5, .c = i16(MemoryAccessKind::Word), .op = u8(OpCode::STORE_MEM)},
		DecodedInstruction{.op = u8(OpCode::JMP)},
	};
	rows.back().setBx(pc);
	for (const auto op : {OpCode::STORE_MEM, OpCode::SETUP, OpCode::MOV}) {
		const bool kill = op == OpCode::STORE_MEM;
		if (op == OpCode::SETUP) rows[2] = DecodedInstruction{.a = 3, .b = 1, .op = u8(op)};
		if (op == OpCode::MOV) rows[2] = DecodedInstruction{.a = 4, .b = 5, .op = u8(OpCode::MOV)};
		auto code = codeFor(rows);
		const std::array sources{NativeBlockSource{code}};
		NativeIrRegion ir; NativeRegisterUses uses;
		ir.build(sources, uses, false, {}, {.link = NativeTraceLink::Loop});
		const auto before = ir.blocks().front().instructions;
		const auto at = std::ranges::find(ir.blocks(), true, &NativeIrBlock::peeledLoopHeader);
		const auto def = std::get<NativeTableAccess>(before[0].operation).arrayLayout;
		const auto first = std::get<NativeTableAccess>(at->instructions[0].operation).arrayLayout;
		const auto next = std::get<NativeTableAccess>(at->instructions[1].operation).arrayLayout;
		require(def && !def->input && first && first->input != kill && next && next->input && next->size == first->size && next->vector == first->vector,
			"the SSA layout dominates both uses on a lap, but only crosses a kill-free backedge");
	}
}
} // namespace

int main() {
	try {
		Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory); ExecutionAddressSpace space(memory); CPU cpu(memory, irq, space);
		const NativeCodeBindings bindings(memory, cpu.stringPool());
		liveElements(cpu, bindings);
		primitiveArrayResults(cpu, bindings);
		receiverPhi(cpu, bindings);
		overlappingLayouts(cpu, bindings);
		closedCellVersions();
		structuralKills();
	} catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
}
