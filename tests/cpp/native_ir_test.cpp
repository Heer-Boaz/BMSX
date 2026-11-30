#include "machine/cpu/jit/compiler.h"
#include "machine/cpu/value_slots.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"
#include "spec/blua32/cop0.h"
#include "machine/cpu/jit/source_policy.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/ir/dump.h"
#include "machine/cpu/jit/ir/type_propagation.h"
#include "machine/cpu/jit/ir/liveness.h"
#include "machine/cpu/jit/ir/value_flow.h"

#include <array>
#include <iostream>
#include <limits>
#include <sstream>
#include <stdexcept>
#include <vector>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

void pairLoadCompilesARealTwoWordRamTransfer() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	constexpr u32 address = DYNAMIC_RAM_BASE + 0x100;
	memory.writeRamRecordWord(address, 0x87654321u);
	memory.writeRamRecordWord(address + 4, 0xfedcba98u);
	DecodedInstruction row{.a = 0, .b = 0, .op = static_cast<u8>(OpCode::LOAD_PAIR)};
	row.width = 1;
	row.baseCycles = BASE_CYCLES[row.op];
	const std::array instruction{NativeBlockInstruction{&row, 0x1000}};
	const std::array sources{NativeBlockSource{instruction}};
	const auto compiled = NativeCompiler{}.compile(sources, NativeCodeBindings(memory));
	auto& block = *compiled.front();
	ValueSlots registers(2);
	for (const auto offset : {0u, 4u}) {
		registers.set(0, valueFromTag(ValueTag::Table, address + offset));
		registers.set(1, valueFromTag(ValueTag::Float, 19));
		NativeBlockRunState state{.constants = {}, .remainingCycles = row.baseCycles};
		const auto* exit = block.run(registers.view(), state);
		require(state.remainingCycles == 0, "pair load charges its base cost exactly once");
		if (offset == 0) {
			require(exit == &block.terminal && valuePayload(registers.get(0)) == 0x87654321u
				&& registers.get(1) == valueFromTag(ValueTag::Float, 0xfedcba98u)
				&& valueTag(registers.get(0)) == ValueTag::Table, "native pair loads only the words, even if the address aliases a destination");
		} else {
			require(exit->exit == NativeBlockExit::ReadMemory && exit->operands.memory.wordCount == 2
				&& valuePayload(registers.get(0)) == address + offset && valuePayload(registers.get(1)) == 19,
				"misaligned pair load exits before either write");
		}
	}
}

void pairStoreCompilesARealTwoWordRamTransfer() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	constexpr u32 address = DYNAMIC_RAM_BASE + 0x100;
	DecodedInstruction row{.a = 0, .b = 2, .op = static_cast<u8>(OpCode::STORE_PAIR)};
	row.width = 1;
	row.baseCycles = BASE_CYCLES[row.op];
	const std::array instruction{NativeBlockInstruction{&row, 0x1000}};
	const std::array sources{NativeBlockSource{instruction}};
	const auto compiled = NativeCompiler{}.compile(sources, NativeCodeBindings(memory));
	auto& block = *compiled.front();
	ValueSlots registers(3);
	registers.view().writeWordPair(0, 0x87654321u, 0xfedcba98u);
	for (const auto offset : {4u, 0u}) {
		registers.view().writeWord(2, address + offset);
		NativeBlockRunState state{.constants = {}, .remainingCycles = row.baseCycles};
		const auto* exit = block.run(registers.view(), state);
		require(state.remainingCycles == 0, "pair store charges its base cost exactly once");
		if (offset == 0) {
			require(exit == &block.terminal && memory.readRamRecordWord(address) == 0x87654321u
				&& memory.readRamRecordWord(address + 4) == 0xfedcba98u, "native pair stores both words");
		} else {
			require(exit->exit == NativeBlockExit::WriteMemory && exit->operands.memory.wordCount == 2
				&& memory.readRamRecordWord(address + 4) == 0 && memory.readRamRecordWord(address + 8) == 0,
				"misaligned pair store exits before changing either word");
		}
	}
	// A watch on only the second word must divert the whole store.
	memory.ramWriteWatches().armCodeRange(address + 4 - RAM_BASE, 4);
	registers.view().writeWord(0, 61);
	registers.view().writeWord(1, 62);
	NativeBlockRunState state{.constants = {}, .remainingCycles = row.baseCycles};
	const auto* exit = block.run(registers.view(), state);
	require(exit->exit == NativeBlockExit::WriteMemory && state.remainingCycles == 0
		&& memory.readRamRecordWord(address) == 0x87654321u && memory.readRamRecordWord(address + 4) == 0xfedcba98u,
		"a watch on the second word diverts before either write");
}

void unsignedWordComparisonUsesBitsAndSkipsWholeInstruction() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	constexpr u32 pc = 0x1000;
	DecodedInstruction skipped{.op = static_cast<u8>(OpCode::KSMI)};
	skipped.width = 2;
	for (const auto op : {OpCode::LTU, OpCode::LEU}) for (const u16 polarity : {u16{0}, u16{1}}) {
		DecodedInstruction row{.a = polarity, .b = 0, .c = 1, .op = static_cast<u8>(op)};
		row.width = 1;
		row.baseCycles = BASE_CYCLES[row.op];
		const std::array instruction{NativeBlockInstruction{&row, pc}};
		const std::array sources{NativeBlockSource{instruction, &skipped}};
		const auto compiled = NativeCompiler{}.compile(sources, NativeCodeBindings(memory));
		ValueSlots registers(2);
		for (const auto [left, right] : std::array{std::pair{0x80000000u, 1u},
			std::pair{1u, 0x80000000u}, std::pair{0x80000000u, 0x80000000u}}) {
			// Neither software tag participates in the unsigned predicate.
			registers.set(0, valueFloatBits(left));
			registers.set(1, valueFromTag(ValueTag::Table, right));
			NativeBlockRunState state{.constants = {}, .remainingCycles = row.baseCycles};
			const auto* exit = compiled.front()->run(registers.view(), state);
			const bool match = op == OpCode::LTU ? left < right : left <= right;
			const bool skip = match != (polarity != 0);
			require(exit->exit == NativeBlockExit::Continue && state.remainingCycles == 0
				&& exit->nextPc == pc + (skip ? 3u : 1u) * INSTRUCTION_BYTES,
				"native unsigned compare ignores tags and uses the complete width of a skipped instruction");
		}
	}
}

void floatWordComparisonUsesExactBinary32Predicates() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	constexpr u32 pc = 0x1000;
	DecodedInstruction skipped{.op = static_cast<u8>(OpCode::KSMI)};
	skipped.width = 2;
	for (const auto op : {OpCode::FEQ, OpCode::FLT, OpCode::FLE}) for (const u16 polarity : {u16{0}, u16{1}}) {
		DecodedInstruction row{.a = polarity, .b = 0, .c = 1, .op = static_cast<u8>(op)};
		row.width = 1;
		row.baseCycles = BASE_CYCLES[row.op];
		const std::array instruction{NativeBlockInstruction{&row, pc}};
		const std::array sources{NativeBlockSource{instruction, &skipped}};
		const auto compiled = NativeCompiler{}.compile(sources, NativeCodeBindings(memory));
		ValueSlots registers(2);
		struct Operands { u32 left, right; bool equal, less; };
		for (const auto& args : std::array{Operands{0x80000000u, 0, true, false},
			Operands{0xbf800000u, 0x3f800000u, false, true}, Operands{0x7f800000u, 0x3f800000u, false, false},
			Operands{0x7fc00000u, 0x7fc00000u, false, false}, Operands{0, 0x7fc00000u, false, false}}) {
			registers.view().writeWordPair(0, args.left, args.right);
			NativeBlockRunState state{.constants = {}, .remainingCycles = row.baseCycles};
			const auto* exit = compiled.front()->run(registers.view(), state);
			const bool match = op == OpCode::FEQ ? args.equal : op == OpCode::FLT ? args.less : args.less || args.equal;
			const bool skip = match != (polarity != 0);
			require(exit->exit == NativeBlockExit::Continue && state.remainingCycles == 0
				&& exit->nextPc == pc + (skip ? 3u : 1u) * INSTRUCTION_BYTES,
				"native binary32 predicates consume word bits and handle ordered NaN and signed zero");
		}
	}
}

void nativeArithmeticPublishesRawWords() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	struct Case { OpCode op; u32 left, right, result; };
	for (const auto& item : std::array{
		Case{OpCode::ADD, 0xffffffffu, 2, 1},
		Case{OpCode::SUB, 0, 1, 0xffffffffu},
		Case{OpCode::MUL, 0x80000001u, 2, 2},
		Case{OpCode::BAND, 0xf0f0u, 0x0fffu, 0x00f0u},
		Case{OpCode::BOR, 0xf0f0u, 0x0fffu, 0xffffu},
		Case{OpCode::BXOR, 0xf0f0u, 0x0fffu, 0xff0fu},
		Case{OpCode::BNOT, 0xffffff00u, 0, 0xffu},
		Case{OpCode::SHL, 0x80000000u, 0xffffffffu, 0x40000000u},
		Case{OpCode::SHR, 1, 0xffffffe1u, 0x80000000u},
		Case{OpCode::SHL, 1, 32, 0},
		Case{OpCode::SHR, 1, 0x80000000u, 0},
		Case{OpCode::FADD, 0x3f800000u, 0x40000000u, 0x40400000u},
		Case{OpCode::FSUB, 0x3f800000u, 0x40000000u, 0xbf800000u},
		Case{OpCode::FMUL, 0x80000000u, 0x3f800000u, 0x80000000u},
		Case{OpCode::FDIV, 0x3f800000u, 0x80000000u, 0xff800000u},
		Case{OpCode::FDIV, 0, 0, 0x7fc00000u},
		Case{OpCode::FADD, 0x7f800000u, 0xff800000u, 0x7fc00000u},
		Case{OpCode::FNEG, 0x7f800042u, 0, 0xff800042u},
		Case{OpCode::ITOF, 0x80000000u, 0, 0xcf000000u},
		Case{OpCode::ITOF, 0x01000001u, 0, 0x4b800000u}}) {
		DecodedInstruction row{.a = 0, .b = 0, .c = 1, .op = static_cast<u8>(item.op)};
		row.width = 1;
		row.baseCycles = BASE_CYCLES[row.op];
		const std::array instruction{NativeBlockInstruction{&row, 0x1000}};
		const std::array sources{NativeBlockSource{instruction}};
		const auto compiled = NativeCompiler{}.compile(sources, NativeCodeBindings(memory));
		ValueSlots registers(2);
		registers.set(0, valueFromTag(ValueTag::Table, item.left));
		registers.set(1, valueFromTag(ValueTag::Closure, item.right));
		NativeBlockRunState state{.constants = {}, .remainingCycles = row.baseCycles};
		const auto& block = *compiled.front();
		const auto* outcome = block.run(registers.view(), state);
		if (valuePayload(registers.get(0)) != item.result) std::cerr << unsigned(item.op) << ": " << std::hex << valuePayload(registers.get(0)) << " != " << item.result << '\n';
		require(outcome == &block.terminal && state.remainingCycles == 0
			&& valuePayload(registers.get(0)) == item.result
			&& registers.get(1) == valueFromTag(ValueTag::Closure, item.right),
			"native raw arithmetic publishes the exact result without reading operand tags or clobbering the other input");
	}
}

void exactFloatConversionTrapsWithoutWritingOrReplaying() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	constexpr u32 pc = 0x1000;
	DecodedInstruction row{.a = 0, .b = 0, .op = static_cast<u8>(OpCode::FTOI)};
	row.width = 2;
	row.baseCycles = BASE_CYCLES[row.op];
	const std::array instruction{NativeBlockInstruction{&row, pc}};
	const std::array sources{NativeBlockSource{instruction}};
	const auto compiled = NativeCompiler{}.compile(sources, NativeCodeBindings(memory));
	const auto& block = *compiled.front();
	ValueSlots registers(1);
	struct Case { u32 input, result; bool exact; };
	for (const auto& item : std::array{Case{0x80000000u, 0, true}, Case{0x40400000u, 3, true},
		Case{0xcf000000u, 0x80000000u, true}, Case{0x4effffffu, 0x7fffff80u, true},
		Case{0x4f000000u, 0, false}, Case{0xcf000001u, 0, false}, Case{0xbf000000u, 0, false},
		Case{1, 0, false}, Case{0x7fc00001u, 0, false}, Case{0x7f800000u, 0, false}}) {
		registers.view().writeWord(0, item.input);
		NativeBlockRunState state{.constants = {}, .remainingCycles = row.baseCycles};
		const auto* exit = block.run(registers.view(), state);
		require(state.remainingCycles == 0, "FTOI charges once for either outcome");
		if (item.exact) {
			require(exit == &block.terminal && valuePayload(registers.get(0)) == item.result,
				"FTOI publishes its exact signed word");
		} else {
			require(exit->exit == NativeBlockExit::HardwareTrap && exit->operands.trapCause == CPU_CAUSE_CODE_TRAP && exit->currentPc == pc
				&& valuePayload(registers.get(0)) == item.input,
				"FTOI traps at the prefix without overwriting its aliased input");
		}
	}
}

void provenIntegerDivmodDispatchesTheDedicatedHardwareTrap() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	constexpr u32 pc = 0x1000;
	for (const auto op : {OpCode::FLOORDIV, OpCode::MOD}) {
		DecodedInstruction prefix{.a = 0, .op = static_cast<u8>(OpCode::KSMI)};
		prefix.width = 1;
		prefix.baseCycles = BASE_CYCLES[prefix.op];
		prefix.setSbx(-13);
		DecodedInstruction faulting{.a = 0, .b = 0, .c = -1, .op = static_cast<u8>(op)};
		faulting.width = 2;
		faulting.baseCycles = BASE_CYCLES[faulting.op];
		const std::array instructions{NativeBlockInstruction{&prefix, pc},
			NativeBlockInstruction{&faulting, pc + INSTRUCTION_BYTES}};
		const std::array sources{NativeBlockSource{instructions}};
		const std::array constants{NativeImageConstant{0, valueInteger(0)}};
		const auto compiled = NativeCompiler{}.compile(sources, NativeCodeBindings(memory), {}, constants);
		ValueSlots registers(1);
		NativeBlockRunState state{.constants = {}, .remainingCycles = prefix.baseCycles + faulting.baseCycles};
		const auto* exit = compiled.front()->run(registers.view(), state);
		require(exit->exit == NativeBlockExit::HardwareTrap
			&& exit->operands.trapCause == CPU_CAUSE_CODE_INTEGER_DIVIDE_BY_ZERO
			&& exit->currentPc == pc + INSTRUCTION_BYTES && state.remainingCycles == 0
			&& registers.get(0) == valueInteger(-13),
			"integer zero divisor traps at the WIDE head without replay or overwriting the completed prefix");
	}
}

void retiredTableEncodingsCannotEnterNativeCode() {
	for (u32 raw = 0; raw < OPCODE_COUNT; ++raw)
		if (isReservedOpcode(static_cast<OpCode>(raw)))
			require(!nativeBlockSupports(static_cast<u8>(raw)), "reserved encoding admitted to native code");
}

void rangeWritesAndCopiesDefineValues() {
	std::array instructions{
		NativeInstruction(NativeMove{3, 1, ValueMoveKind::Copy}),
		NativeInstruction(NativeWordArithmetic{4, 1, 3, OpCode::BAND}),
		NativeInstruction(NativeClearSlots{3, 1}),
		NativeInstruction(NativeWordArithmetic{4, 1, 3, OpCode::BAND}),
		NativeInstruction(NativeMove{5, -1, ValueMoveKind::Copy}),
		NativeInstruction(NativeWordArithmetic{4, 5, -1, OpCode::BAND}),
	};
	NativeSlotValues values;
	values.beginRegion(instructions);
	values.beginScope();
	values.advance(instructions[0], 0);
	const auto method = values.advance(instructions[1], 1);
	require(method.inputs[0] == method.inputs[1], "MOV retains the source value");
	values.advance(instructions[2], 2);
	const auto open = values.advance(instructions[3], 3);
	require(open.inputs[0] == method.inputs[0] && open.inputs[1] != method.inputs[1]
		&& values.origin(open.inputs[1]).producer == 2,
		"clearing a slot ends its prior proof without changing the neighboring value");
	const auto captured = values.advance(instructions[4], 4);
	const auto live = values.advance(instructions[5], 5);
	require(live.inputs[0] == captured.inputs[0] && live.inputs[1] != captured.inputs[0],
		"a copied RK value does not alias a later access to the live RAM-backed constant bank");
}

void loadAlignmentFollowsTheAddressValue() {
	std::array<DecodedInstruction, 6> loads{};
	std::array<NativeBlockInstruction, 6> rows{};
	for (unsigned i = 0; i < loads.size(); ++i) {
		auto& load = loads[i];
		load.a = i == 3 ? 9 : 10;
		load.b = 9;
		load.c = static_cast<i16>(i == 0 ? MemoryAccessKind::U16LE : MemoryAccessKind::Word);
		load.op = static_cast<u8>(i == 5 ? OpCode::STORE_MEM_D : OpCode::LOAD_MEM_D);
		load.setBx(i);
		load.width = 1;
		rows[i] = {&load, 0x5400u + i * INSTRUCTION_BYTES};
	}
	const std::array runs{NativeBlockSource{std::span(rows).first(5)}, NativeBlockSource{std::span(rows).last(1)}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(runs, uses);
	const std::array expected{0, 0, 3, 3, 0, 3};
	require(region.blocks().size() == expected.size(), "each memory continuation has a public entry");
	for (unsigned i = 0; i < expected.size(); ++i)
		require(region.blocks()[i].entryAlignment == expected[i],
			"only a successful load from the unchanged base moves alignment to public admission");
}

void countedWordStoreProof() {
	for (const auto producer : {OpCode::KSMI, OpCode::KFALSE, OpCode::MOV}) {
		DecodedInstruction first{.a = 3, .op = static_cast<u8>(OpCode::KSMI)};
		DecodedInstruction second{.a = 4, .b = 8, .op = static_cast<u8>(producer)};
		DecodedInstruction store{.a = 3, .b = 7, .c = 2, .op = static_cast<u8>(OpCode::STORE_MEM_WORDS)};
		const std::array source{NativeBlockInstruction{&first, 0x5300}, NativeBlockInstruction{&second, 0x5304},
			NativeBlockInstruction{&store, 0x5308}};
		const std::array runs{NativeBlockSource{source}};
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(runs, uses);
		const auto& op = std::get<NativeMemoryAccess>(region.blocks().front().instructions.back().operation);
		require(op.mode == NativeMemoryMode::StoreWords && op.wordCount == 2,
			"a counted raw-word store does not constrain the input tags");
	}
}

void decodedFieldsBecomeOperationsAndEffects() {
	DecodedInstruction memory, call, rk;
	memory.op = static_cast<u8>(OpCode::STORE_MEM_WORDS_D);
	memory.a = 20; memory.b = 6; memory.c = 3; memory.setBx(7);
	memory.width = 2; memory.baseCycles = BASE_CYCLES[memory.op];
	call.op = static_cast<u8>(OpCode::JREG);
	call.a = 4; call.b = 3; call.c = static_cast<i16>(RegisterJumpMode::Link);
	call.width = 1; call.baseCycles = BASE_CYCLES[call.op];
	const std::array first{NativeBlockInstruction{&memory, 0x4000}};
	const std::array second{NativeBlockInstruction{&call, 0x4008}};
	rk = memory;
	rk.op = static_cast<u8>(OpCode::STORE_MEM_WORDS);
	rk.b = -1; rk.width = 1;
	const std::array third{NativeBlockInstruction{&rk, 0x4010}};
	const std::array source{NativeBlockSource{first}, NativeBlockSource{second}, NativeBlockSource{third}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(source, uses);
	const auto& write = region.blocks()[0].instructions.front();
	const auto& transfer = region.blocks()[1].instructions.front();
	const auto& store = std::get<NativeMemoryAccess>(write.operation);
	const auto& invoke = std::get<NativeRegisterJump>(transfer.operation);
	require(store.mode == NativeMemoryMode::StoreWords && store.format == MemoryAccessKind::Word
		&& store.displacementWords == 7 && store.address == 6 && store.wordCount == 3
		&& write.slots.readsRange.first == 20 && write.slots.readsRange.end() == 23 && !write.slots.readsRange.open,
		"a counted displaced write carries a word displacement and a register address");
	const auto& direct = std::get<NativeMemoryAccess>(region.blocks()[2].instructions.front().operation);
	require(direct.address == -1 && direct.displacementWords == 0, "only the undisplaced form takes an RK address");
	require(invoke.target == 4 && invoke.link == 3 && transfer.slots.writes.first == 3
		&& transfer.slots.writes.count == 1 && !transfer.slots.writes.open,
		"JREG carries only the target and the physical link slot");
	std::ostringstream report;
	dumpNativeIr(report, region);
	require(report.str().find("memory R6 reads=R20..R22 store-words") != std::string::npos,
		"the dump preserves the counted memory source");
}

void undefinedMoveKindDoesNotBecomeANumericWordMove() {
	DecodedInstruction move;
	move.op = static_cast<u8>(OpCode::MOV);
	move.a = 2;
	move.b = 1;
	move.c = MAX_EXT_REGISTER_BC;
	move.width = 2;
	move.baseCycles = BASE_CYCLES[move.op];
	const std::array instructions{NativeBlockInstruction{&move, 0x4100}};
	const std::array sources{NativeBlockSource{instructions}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(sources, uses);
	const auto& row = region.blocks()[0].instructions[0];
	const auto exits = region.sideExits(region.blocks().front());
	require(std::holds_alternative<NativeReplay>(row.operation) && row.replay && exits.size() == 1
		&& exits[*row.replay].exit == NativeBlockExit::ScalarBoundary && exits[*row.replay].nextPc == 0x4100
		&& exits[*row.replay].cycles == 0 && !exits[*row.replay].operands.replay.hasCompletedInstruction,
		"an unhandled move replays from its start without committing the numeric transfer");
}

void successorsImportLogicalTypesBeforeLowering() {
	constexpr u32 producerPc = 0x4000, consumerPc = 0x4200;
	DecodedInstruction load, jump, arithmetic;
	load.op = static_cast<u8>(OpCode::K1); load.a = 7; load.width = load.baseCycles = 1;
	jump.op = static_cast<u8>(OpCode::JMP); jump.setBx(consumerPc); jump.width = jump.baseCycles = 1;
	arithmetic.op = static_cast<u8>(OpCode::BAND); arithmetic.a = 1; arithmetic.b = arithmetic.c = 7;
	arithmetic.width = 1; arithmetic.baseCycles = BASE_CYCLES[arithmetic.op];
	const std::array before{NativeBlockInstruction{&load, producerPc}, NativeBlockInstruction{&jump, producerPc + 4}};
	const std::array after{NativeBlockInstruction{&arithmetic, consumerPc}};
	const std::array sources{NativeBlockSource{before}, NativeBlockSource{after}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(sources, uses);
	const auto& entry = region.blocks()[1];
	require(entry.entryTypes.empty(), "word arithmetic does not require an operand tag");
	const bool wordOp = std::holds_alternative<NativeWordArithmetic>(entry.instructions[0].operation);
	require(wordOp
		&& region.sideExits(entry).empty() && !region.blocks()[0].edgeReplay[0],
		"the sum consumes its block's admission proof without a redundant semantic or replay exit");
}

void admissionReplaysPreserveTheExactFusedPredecessor() {
	constexpr u32 pc = 0x4000, successorPc = pc + 12;
	DecodedInstruction compare{}, jump{}, prefix{}, tail{};
	compare.op = static_cast<u8>(OpCode::IEQ); compare.width = 1;
	jump.op = static_cast<u8>(OpCode::JMP); jump.width = 2; jump.setBx(successorPc);
	prefix.op = static_cast<u8>(OpCode::K1); prefix.width = 1;
	tail.op = static_cast<u8>(OpCode::HALT); tail.width = 1;
	for (auto* inst : {&compare, &jump, &prefix, &tail}) inst->baseCycles = BASE_CYCLES[inst->op];
	const std::array before{NativeBlockInstruction{&compare, pc}};
	const std::array after{NativeBlockInstruction{&prefix, successorPc},
		NativeBlockInstruction{&tail, successorPc + 4}};
	const std::array sources{NativeBlockSource{before, &jump}, NativeBlockSource{after}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(sources, uses);
	const auto& source = region.blocks()[0];
	const auto& target = region.blocks()[1];
	const auto replays = region.admissionReplays();
	require(target.admissionCycles == prefix.baseCycles && source.successors == std::array<size_t, 2>{1, 1}
		&& source.edgeReplay[0] && source.edgeReplay[1] && source.edgeReplay[0] != source.edgeReplay[1],
		"two fused outcomes leading to the same admission preserve different completed instructions");
	for (const auto id : {target.entryReplay, *source.edgeReplay[0], *source.edgeReplay[1]}) {
		const auto& replay = replays[id];
		require(replay.exit == NativeBlockExit::ScalarBoundary && replay.nextPc == successorPc
			&& replay.cycles == 0 &&!replay.operands.replay.arithmetic,
			"admission never charges the denied target or republishes the predecessor's top floor");
	}
	const auto& withJump = replays[*source.edgeReplay[0]];
	const auto& withoutJump = replays[*source.edgeReplay[1]];
	require(!replays[target.entryReplay].operands.replay.hasCompletedInstruction
		&& withJump.operands.replay.hasCompletedInstruction && withJump.currentPc == pc + 4 && withJump.lastPc == pc + 8
		&& withoutJump.operands.replay.hasCompletedInstruction && withoutJump.currentPc == pc && withoutJump.lastPc == pc,
		"public, fused-jump and skipped-jump admission each identify the actual completed guest prefix");
	std::ostringstream report;
	dumpNativeIr(report, region);
	const auto text = report.str();
	require(text.find(" taken=e" + std::to_string(*source.taken)) != std::string::npos
		&& text.find(" fused-jump-pc=" + std::to_string(pc + INSTRUCTION_BYTES) + " jump-target=" + std::to_string(successorPc)
			+ " jump-cycles=" + std::to_string(jump.baseCycles) + " before-jump=e" + std::to_string(*source.beforeFusedJump)) != std::string::npos,
		"the dump names the planned jump fusion, skip and short-grant exit");
	const std::array prefixed{NativeBlockInstruction{&prefix, pc - 4}, before.front()};
	const std::array prefixedSources{NativeBlockSource{prefixed, &jump}, sources.back()};
	NativeIrRegion prefixedRegion;
	prefixedRegion.build(prefixedSources, uses);
	const auto& prefixedBlock = prefixedRegion.blocks().front();
	require(prefixedBlock.hasFusedJump && !prefixedBlock.beforeFusedJump
		&& prefixedBlock.admissionCycles == prefix.baseCycles + compare.baseCycles
		&& prefixedRegion.admissionReplays()[prefixedBlock.entryReplay].nextPc == pc - 4,
		"an existing prefix admission covers the compare and replays from the full block start");
	jump.dispatchOp = static_cast<u8>(DecodedDispatchOp::Observe);
	NativeIrRegion notFused;
	notFused.build(sources, uses);
	std::ostringstream observed;
	dumpNativeIr(observed, notFused);
	require(observed.str().find("fused-jump-pc=") == std::string::npos,
		"a compare with a separately observed following jump does not advertise fusion");
}

void onlyConsumedEntryProofsSurviveCopies() {
	constexpr u32 firstPc = 0x4000, copyPc = 0x4100, consumerPc = 0x4200;
	std::array<DecodedInstruction, 7> decoded{};
	const std::array opcodes{OpCode::K1, OpCode::K1, OpCode::JMP, OpCode::MOV, OpCode::MOV, OpCode::JMP, OpCode::BAND};
	for (size_t index = 0; index < decoded.size(); ++index) {
		auto& inst = decoded[index];
		inst.op = static_cast<u8>(opcodes[index]);
		inst.width = 1;
		inst.baseCycles = BASE_CYCLES[inst.op];
	}
	decoded[0].a = 7;
	decoded[1].a = 8;
	decoded[2].setBx(copyPc);
	decoded[3].a = 10;
	decoded[3].b = 7;
	decoded[4].a = 9;
	decoded[4].b = 8;
	decoded[4].c = static_cast<i16>(ValueMoveKind::Payload);
	decoded[5].setBx(consumerPc);
	decoded[6].a = 1;
	decoded[6].b = decoded[6].c = 10;
	const std::array producer{NativeBlockInstruction{&decoded[0], firstPc},
		NativeBlockInstruction{&decoded[1], firstPc + 4}, NativeBlockInstruction{&decoded[2], firstPc + 8}};
	const std::array copy{NativeBlockInstruction{&decoded[3], copyPc},
		NativeBlockInstruction{&decoded[4], copyPc + 4}, NativeBlockInstruction{&decoded[5], copyPc + 8}};
	const std::array consumer{NativeBlockInstruction{&decoded[6], consumerPc}};
	const std::array sources{NativeBlockSource{producer}, NativeBlockSource{copy}, NativeBlockSource{consumer}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(sources, uses);
	const auto blocks = region.blocks();
	for (size_t target : {1u, 2u})
		require(blocks[target].entryTypes.empty(), "word arithmetic does not request a tag after copies");
}

void forwardJoinMeetsTagsNotValues() {
	constexpr u32 leftPc = 0x4000, rightPc = 0x4100, joinPc = 0x4200;
	for (const bool matching : {true, false}) {
		std::array decoded{
			DecodedInstruction{.a = 7, .op = static_cast<u8>(OpCode::K1)},
			DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
			DecodedInstruction{.a = 7, .op = static_cast<u8>(matching ? OpCode::KSMI : OpCode::KFALSE)},
			DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
			DecodedInstruction{.a = 2, .b = 7, .c = 7, .op = static_cast<u8>(OpCode::BAND)},
		};
		for (auto& op : decoded) { op.width = 1; op.baseCycles = BASE_CYCLES[op.op]; }
		decoded[1].setBx(joinPc);
		decoded[2].setSbx(3);
		decoded[3].setBx(joinPc);
		const std::array left{NativeBlockInstruction{&decoded[0], leftPc}, NativeBlockInstruction{&decoded[1], leftPc + 4}};
		const std::array right{NativeBlockInstruction{&decoded[2], rightPc}, NativeBlockInstruction{&decoded[3], rightPc + 4}};
		const std::array join{NativeBlockInstruction{&decoded[4], joinPc}};
		const std::array sources{NativeBlockSource{left}, NativeBlockSource{right}, NativeBlockSource{join}};
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(sources, uses);
		const auto blocks = region.blocks();
		const auto& entry = blocks[2];
		const bool wordOp = std::holds_alternative<NativeWordArithmetic>(entry.instructions[0].operation);
		require(entry.entryTypes.empty() && wordOp && region.sideExits(entry).empty(),
			"register tags on incoming edges do not affect the word operation");
	}
}

void registerUses() {
	std::array first{NativeInstruction(NativeLiteral{1, valueInteger(0)})};
	std::array left{NativeInstruction(NativeClearSlots{10, 2})};
	std::array right{NativeInstruction(NativeLiteral{11, valueInteger(0)})};
	std::array join{NativeInstruction(NativeWordArithmetic{8, 10, 12, OpCode::BAND})};
	std::array blocks{
		NativeIrBlock{first, std::nullopt, {1, 2}}, NativeIrBlock{left, std::nullopt, {3, 3}},
		NativeIrBlock{right, std::nullopt, {3, 4}}, NativeIrBlock{join, std::nullopt, {4, 4}},
	};
	NativeRegisterUses uses;
	NativeBackwardFlow flow;
	flow.reset(blocks);
	uses.analyze(blocks, flow);
	require(uses.entryReads(0, 10) && !uses.entryReads(1, 10) && uses.entryReads(2, 10)
		&& uses.entryReads(1, 12) && uses.entryReads(3, 10) && !uses.entryReads(3, 11),
		"entry liveness follows both edges but excludes values overwritten before they are read");

	blocks[3].successors = {0, 0};
	flow.reset(blocks);
	uses.analyze(blocks, flow);
	require(uses.entryReads(0, 12) && uses.entryReads(1, 12) && !uses.entryReads(1, 10),
		"a cyclic diamond propagates reads but not killed definitions");
	blocks[0].instructions = join;
	blocks[3].instructions = first;
	uses.analyze(blocks, flow);
	require(uses.entryReads(3, 10) && uses.entryReads(3, 12) && !uses.entryReads(1, 10),
		"an already processed backedge predecessor is revisited when its successor gains live slots");

	blocks[3].successors = {blocks.size(), blocks.size()};
	uses.analyze(blocks, flow);
	require(!uses.entryReads(3, 10) && !uses.entryReads(2, 12),
		"reusing the predecessor schedule does not import requirements across removed edges");

	std::vector<NativeInstruction> instructions(64, NativeInstruction(NativeLiteral{1, valueInteger(0)}));
	instructions[0] = NativeInstruction(NativeMove{10, 9, ValueMoveKind::Copy});
	instructions[2] = NativeInstruction(NativeMove{8, 10, ValueMoveKind::Copy});
	instructions[4] = NativeInstruction(NativeClearSlots{10, 2});
	instructions[5] = NativeInstruction(NativeMemoryAccess{15, 16, 3u, MemoryAccessKind::Word, NativeMemoryMode::StoreWords, 3});
	instructions[6] = NativeInstruction(NativeJump{0x240u, 1});
	instructions[63] = NativeInstruction(NativeLiteral{10, valueInteger(0)});
	uses.beginBlock(instructions);
	constexpr int never = std::numeric_limits<int>::max();
	require(uses.nextUse(1, 10) == 1 && uses.nextUse(2, 10) == 0 && uses.nextUse(3, 10) == 1,
		"next use counts both reads and overwrites");
	require(uses.nextRead(2, 10) == 0 && uses.nextRead(3, 10) == never && uses.nextRead(5, 17) == 0,
		"an overwrite kills ordinary uses of the previous definition; a range read consumes it");
	require(uses.nextUse(3, 11) == 1 && uses.nextUse(3, 12) == never,
		"LOADNIL overwrites exactly its supplied range");
	require(uses.nextUse(5, 14) == never && uses.nextUse(5, 15) == 0 && uses.nextUse(5, 16) == 0
		&& uses.nextUse(5, 17) == 0 && uses.nextUse(5, 18) == never,
		"word-store liveness includes the exact source range and an aliased address");
	require(uses.nextRead(6, 0x240) == never && uses.nextUse(6, 1) == 0 && uses.nextUse(6, 0x240) == never,
		"JAL defines the link register without reading a register for its literal target");
	require(uses.nextUse(62, 10) == 1 && uses.nextUse(63, 10) == 0 && uses.nextUse(64, 10) == never,
		"next use includes the final instruction in a full block");

	const std::array consumers{
		NativeInstruction(NativeComparison{10, 11, OpCode::IEQ, true}),
		NativeInstruction(NativeMove{11, 12, ValueMoveKind::Copy}),
		NativeInstruction(NativeComparison{10, 11, OpCode::ILT, true}),
		NativeInstruction(NativeMove{12, 11, ValueMoveKind::Copy, ValueTag::Float}),
	};
	uses.beginBlock(consumers);
	require(uses.nextOperandDemand(0, 11) == NativeOperandDemand::Payload
		&& uses.nextOperandDemand(0, 10) == NativeOperandDemand::Payload,
		"word equality consumes both payloads, not their tags");
	require(uses.nextOperandDemand(1, 11) == NativeOperandDemand::None
		&& uses.nextOperandDemand(1, 12) == NativeOperandDemand::Value,
		"a copy consumes its input but not the old destination");
	require(uses.nextOperandDemand(2, 10) == NativeOperandDemand::Payload
		&& uses.nextOperandDemand(2, 11) == NativeOperandDemand::Payload
		&& uses.nextOperandDemand(3, 11) == NativeOperandDemand::Payload,
		"typed consumers use the payload alone; a mixed comparison still needs the dynamic operand tag");
}

void nextUseCrossesInstructionBitmapBoundaries() {
	const NativeInstruction literal(NativeLiteral{1, valueInteger(0)});
	std::vector<NativeInstruction> rows(140, literal);
	rows[64] = NativeInstruction(NativeMove{9, 7, ValueMoveKind::Copy});
	rows[132] = NativeInstruction(NativeMove{9, 7, ValueMoveKind::Copy});
	NativeRegisterUses uses;
	uses.beginBlock(rows);
	require(uses.nextUse(0, 7) == 64 && uses.nextUse(64, 7) == 0
		&& uses.nextUse(65, 7) == 67 && uses.nextUse(133, 7) == std::numeric_limits<int>::max(),
		"next-use distances cross all chunks without wrapping their word index");
}

void fixedWindowCountsOnlyAdmittedAccesses() {
	struct Case { OpCode op; u16 a; i16 b, c; bool cpuOwned; u32 slots; };
	const std::array cases{
		Case{OpCode::MOV, 0, 31, 0, true, 32},
		Case{OpCode::LOADNIL, 31, 0, 0, true, 0},
		Case{OpCode::LOADNIL, 5, 4, 0, true, 9},
		Case{OpCode::STORE_MEM_WORDS, 31, 2, 0, true, 3},
		Case{OpCode::STORE_MEM_WORDS, 5, 2, 4, true, 9},
	};
	for (const auto& [op, a, b, c, cpuOwned, slots] : cases) {
		std::array<DecodedInstruction, 2> decoded{};
		decoded[0].op = static_cast<u8>(op);
		decoded[0].a = a; decoded[0].b = b; decoded[0].c = c;
		decoded[1].op = static_cast<u8>(OpCode::HALT);
		for (auto& row : decoded) { row.width = 1; row.baseCycles = BASE_CYCLES[row.op]; }
		const std::array rows{NativeBlockInstruction{&decoded[0], 0x1000}, NativeBlockInstruction{&decoded[1], 0x1004}};
		const std::array sources{NativeBlockSource{rows}};
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(sources, uses, cpuOwned);
		require(region.blocks().front().requiredSlots == slots, "the entry admits fixed operands, not dynamic receiving ranges");
	}
}
} // namespace

int main() {
	pairLoadCompilesARealTwoWordRamTransfer();
	pairStoreCompilesARealTwoWordRamTransfer();
	unsignedWordComparisonUsesBitsAndSkipsWholeInstruction();
	floatWordComparisonUsesExactBinary32Predicates();
	nativeArithmeticPublishesRawWords();
	exactFloatConversionTrapsWithoutWritingOrReplaying();
	provenIntegerDivmodDispatchesTheDedicatedHardwareTrap();
	try {
		retiredTableEncodingsCannotEnterNativeCode();
		rangeWritesAndCopiesDefineValues();
		loadAlignmentFollowsTheAddressValue();
		countedWordStoreProof();
		decodedFieldsBecomeOperationsAndEffects();
		undefinedMoveKindDoesNotBecomeANumericWordMove();
		successorsImportLogicalTypesBeforeLowering();
		admissionReplaysPreserveTheExactFusedPredecessor();
		onlyConsumedEntryProofsSurviveCopies();
		forwardJoinMeetsTagsNotValues();
		registerUses();
		nextUseCrossesInstructionBitmapBoundaries();
		fixedWindowCountsOnlyAdmittedAccesses();
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
