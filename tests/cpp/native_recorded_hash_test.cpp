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

void recordedFieldOperands(CPU& cpu, Memory& memory) {
	const std::array keys{cpu.stringPool().intern("x"), cpu.stringPool().intern("z"),
		cpu.stringPool().intern("y"), cpu.stringPool().intern("w")};
	auto a = cpu.createTable(0, 8), b = cpu.createTable(0, 8);
	for (int k = 0; k < 4; ++k) {
		a.setStringKey(keys[k], valueInteger(100 + k));
		b.setStringKey(keys[k], valueInteger(200 + k));
	}
	ValueSlots constants(keys.size()), regs(7);
	std::array<NativeImageConstant, 4> names;
	std::array<NativeRecordedHashSlot, 4> nodes;
	for (u16 i = 0; i < keys.size(); ++i) {
		int slot = -1;
		require(a.getStringKeyCached(keys[i], slot) == valueInteger(100 + i), "record the actual node");
		nodes[i] = {a.hashSlots(), u32(slot)};
		constants.set(i, valueString(keys[i]));
		names[i] = {i, constants.get(i)};
	}
	// The scalar sites have NO valid prediction. This trace observed actual
	// own slots. R6 is a copy of R0 on this trace, but not on an independent recording of B.
	const auto miss = DecodedInstruction::Payload::tableSlot(-1);
	std::array rows{
		DecodedInstruction{.payload = miss, .a = 2, .b = 0, .c = 0, .op = u8(OpCode::GETFIELD)},
		DecodedInstruction{.payload = miss, .a = 0, .b = 1, .c = 1, .op = u8(OpCode::SETFIELD)},
		DecodedInstruction{.a = 6, .b = 0, .op = u8(OpCode::MOV)},
		DecodedInstruction{.payload = miss, .a = 3, .b = 6, .c = 2, .op = u8(OpCode::GETFIELD)},
		DecodedInstruction{.payload = miss, .a = 4, .b = 0, .c = 3, .op = u8(OpCode::GETFIELD)},
	};
	constexpr std::array<u16, 5> observed{1, 2, 0, 3, 4};
	std::array<NativeBlockInstruction, rows.size()> code;
	int charge = 0, prefix = 0;
	for (u32 i = 0; i < rows.size(); ++i) {
		rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
		code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES, {observed[i]}};
		charge += rows[i].baseCycles;
		if (i < 3) prefix = charge;
	}
	const std::array sources{NativeBlockSource{std::span(code).first<3>()}, NativeBlockSource{std::span(code).last<2>()}};
	const NativeCompileSpecializations specs{.imageConstants = names, .link = NativeTraceLink::Interpreter, .hashSlots = nodes};
	const NativeCodeBindings bindings(memory, cpu.stringPool());
	const auto blocks = NativeCompiler{}.compile(sources, bindings, {}, specs);
	require(blocks.size() == 1, "only the head is independently callable");
	const auto atB = NativeCompiler{}.compile(std::span(sources).last<1>(), bindings, {}, specs);
	const auto stored = valueFloatBits(0x80000000u);
	NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap()};
	regs.set(0, valueTable(a.address())); regs.set(1, stored);
	state.remainingCycles = charge;
	require(blocks[0]->run(regs.view(), state)->nextPc == code.back().pc + INSTRUCTION_BYTES && state.remainingCycles == 0
		&& a.getStringKey(keys[1]) == stored && regs.get(2) == valueInteger(100)
		&& regs.get(3) == valueInteger(102) && regs.get(4) == valueInteger(103), "fixed slots across the paid edge");

	// Same geometry, different vector: an independent dispatch supplies its
	// own receiver. The other physical slot need not be its alias.
	regs.set(6, valueTable(b.address())); state.remainingCycles = charge - prefix;
	require(atB.front()->run(regs.view(), state) == &atB.front()->terminal && state.remainingCycles == 0
		&& regs.get(3) == valueInteger(202) && regs.get(4) == valueInteger(103), "entry must not conflate two receiver parameters");

	// The cold GC barrier returns to the very same native region. It
	// preserves the full-width vector and the stored object identity.
	memory.writeRamRecordByte(a.address() + GC_COLOR_OFFSET, 3u);
	regs.set(1, valueTable(b.address())); state.remainingCycles = charge;
	require(blocks[0]->run(regs.view(), state)->nextPc == code.back().pc + INSTRUCTION_BYTES && a.getStringKey(keys[1]) == valueTable(b.address())
		&& regs.get(4) == valueInteger(103), "a returning barrier must not truncate an address");
	regs.set(1, stored);

	// A positive grant admits the whole recorded group. A separate B
	// must not reuse its hash proof, even with the same physical registers.
	state.remainingCycles = 1;
	require(blocks[0]->run(regs.view(), state)->nextPc == code.back().pc + INSTRUCTION_BYTES && state.remainingCycles == 1 - charge, "debit the admitted group");
	auto small = cpu.createTable(0, 1);
	for (Value other : {valueNil(), valueTable(small.address())}) {
		regs.set(6, other); state.remainingCycles = 19;
		const auto* exit = atB.front()->run(regs.view(), state);
		require(exit->exit == NativeBlockExit::ReadField && exit->currentPc == code[3].pc && state.remainingCycles == 19 - rows[3].baseCycles,
			"an independent B takes the ordinary field miss for a non-table or changed extent");
	}

	// Equal extent is NOT a shape proof. A nil old value must still take
	// the language lookup, after the preceding store but before its own result.
	a.setStringKey(keys[2], valueNil());
	a.setStringKey(keys[1], valueInteger(17)); regs.set(3, valueBool(false));
	state.remainingCycles = charge;
	const auto* exit = blocks[0]->run(regs.view(), state);
	require(exit->exit == NativeBlockExit::ReadField && exit->currentPc == code[3].pc
		&& a.getStringKey(keys[1]) == stored && regs.get(3) == valueBool(false)
		&& state.remainingCycles == charge - prefix - rows[3].baseCycles, "missing field restores the correct committed prefix");

	// An unrelated non-nil key at an in-bounds recorded offset fails HREFK
	// itself, even though its value would satisfy the result guard.
	auto wrong = cpu.createTable(0, a.hashSlots());
	StringId occupant;
	for (unsigned i = 0;; ++i) {
		occupant = cpu.stringPool().intern("different field " + std::to_string(i));
		if (u32(wrong.beginStringProbe(occupant).node) == nodes[2].slot) break;
	}
	require(u32(wrong.setStringKey(occupant, valueInteger(102))) == nodes[2].slot, "same slot occupied by a different key");
	regs.set(6, valueTable(wrong.address())); state.remainingCycles = charge;
	exit = atB.front()->run(regs.view(), state);
	require(exit->exit == NativeBlockExit::ReadField && exit->currentPc == code[3].pc && regs.get(3) == valueBool(false),
		"the live node must contain the selected key, not just a present value");
}

void structuralEffectsEndHashProofs() {
	std::array rows{
		DecodedInstruction{.a = 3, .b = 0, .op = u8(OpCode::GETFIELD)},
		DecodedInstruction{.a = 0, .b = 1, .c = 1, .op = u8(OpCode::SETFIELD)},
		DecodedInstruction{.a = 2, .b = 3, .c = i16(MemoryAccessKind::Word), .op = u8(OpCode::STORE_MEM)},
		DecodedInstruction{.a = 4, .b = 0, .c = 2, .op = u8(OpCode::GETFIELD)},
		DecodedInstruction{.a = 0, .b = 5, .op = u8(OpCode::MOV)},
		DecodedInstruction{.a = 4, .b = 0, .c = 3, .op = u8(OpCode::GETFIELD)},
	};
	constexpr std::array observed{NativeRecordedHashSlot{8, 0}, NativeRecordedHashSlot{8, 1},
		NativeRecordedHashSlot{8, 2}, NativeRecordedHashSlot{8, 3}};
	constexpr std::array<u16, 6> hash{1, 2, 0, 3, 0, 4};
	std::array<NativeBlockInstruction, rows.size()> code;
	for (u32 i = 0; i < rows.size(); ++i) {
		rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
		code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES, {hash[i]}};
	}
	NativeRegisterUses uses;
	NativeIrRegion ir;
	const std::array sources{NativeBlockSource{code}};
	ir.build(sources, uses, false, {}, {.link = NativeTraceLink::Interpreter, .hashSlots = observed});
	const auto body = ir.blocks().front().instructions;
	const auto& x = std::get<NativeTableAccess>(body[0].operation);
	const auto& z = std::get<NativeTableAccess>(body[1].operation);
	const auto& y = std::get<NativeTableAccess>(body[3].operation);
	const auto& w = std::get<NativeTableAccess>(body[5].operation);
	require(!x.hashInput && x.hashRef && z.hashInput && z.hashRef == x.hashRef, "a scalar store uses the proved vector");
	require(!y.hashInput && y.hashRef != x.hashRef && !w.hashInput && w.hashRef != y.hashRef,
		"a potential structural effect or a different receiver requires a fresh proof");
}

void privateBlocksInheritTheirHashProofs() {
	// Every table remains live across the intervening private blocks.
	// None of those blocks needs an independent set of hash imports.
	constexpr u16 fields = 40, transit = NATIVE_REGION_MAX_INSTRUCTIONS / fields + 1;
	constexpr size_t size = 2 * fields + transit;
	std::vector<DecodedInstruction> rows(size);
	std::vector<NativeBlockInstruction> code(size);
	const std::array observed{NativeRecordedHashSlot{8, 0}, NativeRecordedHashSlot{8, 1}};
	for (u16 i = 0; i < size; ++i) {
		const bool first = i < fields, last = i >= fields + transit;
		rows[i] = {.a = fields, .b = i16(first ? i : last ? i - fields - transit : fields + 1),
			.c = i16(last), .op = u8(first || last ? OpCode::GETFIELD : OpCode::MOV)};
		rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
		code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES, {u16(first ? 1 : last ? 2 : 0)}};
	}
	std::vector<NativeBlockSource> sources{{std::span(code).first(fields)}};
	for (u16 i = 0; i < transit; ++i) sources.push_back({std::span(code).subspan(fields + i, 1)});
	sources.push_back({std::span(code).last(fields)});
	NativeIrRegion ir;
	NativeRegisterUses uses;
	ir.build(sources, uses, false, {}, {.link = NativeTraceLink::Interpreter, .hashSlots = observed});
	require(ir.blocks().size() == sources.size(), "private transit blocks do not generate a quadratic import map");
	for (u16 i = 0; i < fields; ++i) {
		const auto& first = std::get<NativeTableAccess>(ir.blocks().front().instructions[i].operation);
		const auto& last = std::get<NativeTableAccess>(ir.blocks().back().instructions[i].operation);
		require(last.hashInput && last.hashRef == first.hashRef, "each transit receiver retains its own guarded hash vector");
	}
}

} // namespace

int main() {
	try {
		Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory); ExecutionAddressSpace space(memory); CPU cpu(memory, irq, space);
		recordedFieldOperands(cpu, memory);
		structuralEffectsEndHashProofs();
		privateBlocksInheritTheirHashProofs();
	} catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
}
