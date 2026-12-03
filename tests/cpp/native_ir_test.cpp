#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/ir/dump.h"
#include "machine/cpu/jit/ir/type_propagation.h"
#include "machine/cpu/jit/ir/liveness.h"
#include "machine/cpu/jit/ir/numeric_plan.h"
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

void numericPlans() {
	constexpr auto integer = ValueTag::Integer, floating = ValueTag::Float;
	constexpr NativeArithmeticFeedback integers{integer, integer}, mixed{integer, floating};

	const auto fault = planNativeNumeric(OpCode::ADD, ValueTag::Nil, integer, integers, false);
	require(fault.action == NativeNumericAction::Fault && !fault.guardLeft && !fault.result,
		"a known Nil is a guest operand fault, not a missing proof");

	const auto generic = planNativeNumeric(OpCode::ADD, std::nullopt, std::nullopt, std::nullopt, false);
	require(generic.action == NativeNumericAction::Kernel && !generic.result && !generic.guardLeft && !generic.guardRight,
		"unknown operands with no stable feedback use the numeric kernel");

	const auto predicted = planNativeNumeric(OpCode::ADD, std::nullopt, std::nullopt, mixed, false);
	require(predicted.action == NativeNumericAction::Float && predicted.left == integer && predicted.right == floating
		&& predicted.result == floating && predicted.guardLeft && predicted.guardRight,
		"stable feedback permits independent guards for two unknown operands");

	const auto known = planNativeNumeric(OpCode::SUB, floating, std::nullopt, integers, false);
	require(known.action == NativeNumericAction::Float && known.left == floating && known.right == integer
		&& !known.guardLeft && known.guardRight && known.result == floating,
		"a proven operand keeps its tag even when feedback predicts a different one");

	const auto alias = planNativeNumeric(OpCode::MUL, std::nullopt, std::nullopt, integers, true);
	require(alias.action == NativeNumericAction::Word && alias.left == integer && alias.right == integer
		&& alias.guardLeft && !alias.guardRight && alias.result == integer,
		"two uses of one value share its guest tag guard");

	const auto division = planNativeNumeric(OpCode::DIV, integer, integer, std::nullopt, false);
	require(division.action == NativeNumericAction::Float && division.result == floating,
		"integer operands to DIV produce a Float");

	const auto modulo = planNativeNumeric(OpCode::MOD, integer, integer, std::nullopt, false);
	require(modulo.action == NativeNumericAction::IntegerDivMod && modulo.result == integer,
		"integer modulo uses signed word division with the guest floor correction");

	const auto bitwise = planNativeNumeric(OpCode::BNOT, floating, std::nullopt, std::nullopt, false);
	require(bitwise.action == NativeNumericAction::Kernel && bitwise.result == integer,
		"bitwise conversion is a kernel on Float and only yields an Integer");

	for (const auto op : {OpCode::BAND, OpCode::BXOR, OpCode::BOR}) {
		const auto word = planNativeNumeric(op, integer, integer, std::nullopt, false);
		const auto converted = planNativeNumeric(op, floating, integer, std::nullopt, false);
		const auto dynamic = planNativeNumeric(op, std::nullopt, integer, std::nullopt, false);
		require(word.action == NativeNumericAction::Word && converted.action == NativeNumericAction::Kernel
			&& dynamic.action == NativeNumericAction::DynamicWord && !dynamic.left && dynamic.right == integer
			&& dynamic.result == integer && !dynamic.resultDependsOnInputs,
			"an unknown logical operand selects a local integer arm without losing result proof");
	}

	const auto unary = planNativeNumeric(OpCode::UNM, floating, std::nullopt, std::nullopt, false);
	require(unary.action == NativeNumericAction::Float && unary.result == floating,
		"unary negation needs only its one operand proof");
}

void widenedNumericSitesHaveOnlyAnOperandFaultCheckpoint() {
	constexpr u32 pc = 0x4000u;
	const std::array constants{NativeImageConstant{0, valueInteger(7)}, NativeImageConstant{1, valueInteger(2)},
		NativeImageConstant{2, valueFloat(1.5f)}};
	const auto verify = [&](OpCode op, bool widened, i16 left, i16 right, NativeNumericAction action,
		std::optional<ValueTag> result, bool sample) {
		const DecodedInstruction prefix{.a = 4, .op = static_cast<u8>(OpCode::K1), .width = 1,
			.baseCycles = BASE_CYCLES[static_cast<u8>(OpCode::K1)]};
		DecodedInstruction arithmetic{.a = 7, .b = left, .c = right, .op = static_cast<u8>(op),
			.width = 2, .baseCycles = BASE_CYCLES[static_cast<u8>(op)]};
		if (widened) arithmetic.widenNativeNumericFeedback();
		const std::array rows{NativeBlockInstruction{&prefix, pc}, NativeBlockInstruction{&arithmetic, pc + INSTRUCTION_BYTES}};
		const std::array sources{NativeBlockSource{rows}};
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(sources, uses, false, {.observesArithmetic = true}, {.imageConstants = constants});
		const auto& block = region.blocks().front();
		require(block.instructions.size() == rows.size(), "numeric lowering retains the preceding instruction");
		const auto& instruction = block.instructions.back();
		const auto& plan = std::get<NativeNumericPlan>(std::get<NativeArithmetic>(instruction.operation).strategy);
		require(plan.action == action && plan.result == result && plan.sampleOperands == sample,
			"only widened ADD/SUB/MUL with unknown tags select the direct dynamic numeric plan");
		require(!plan.guardLeft && !plan.guardRight && !instruction.replay,
			"the numeric path does not speculate on operand tags or replay a legal pair");
		const auto exits = region.sideExits(block);
		if (action == NativeNumericAction::Word || action == NativeNumericAction::Float) {
			require(!instruction.slow && exits.empty(), "proved numeric operands keep the direct static operation");
		} else {
			require(instruction.slow && exits.size() == 1, "an unknown numeric operand has one fault checkpoint");
			const auto& fault = exits[*instruction.slow];
			require(fault.exit == NativeBlockExit::InvalidOperand && fault.currentPc == pc + INSTRUCTION_BYTES
				&& fault.lastPc == pc + 2u * INSTRUCTION_BYTES && fault.nextPc == pc + 3u * INSTRUCTION_BYTES
				&& fault.cycles == prefix.baseCycles + arithmetic.baseCycles && fault.top.extent() == 5,
				"the arithmetic fault pays the WIDE instruction, preserves its prefix PC and does not publish its destination");
		}
	};
	for (const auto op : {OpCode::ADD, OpCode::SUB, OpCode::MUL})
		verify(op, true, 1, 2, NativeNumericAction::DynamicNumber, std::nullopt, false);
	verify(OpCode::SUB, true, -3, 2, NativeNumericAction::DynamicNumber, ValueTag::Float, false);
	verify(OpCode::MUL, true, -1, -2, NativeNumericAction::Word, ValueTag::Integer, false);
	verify(OpCode::ADD, true, -1, -3, NativeNumericAction::Float, ValueTag::Float, false);
	verify(OpCode::ADD, false, 1, 2, NativeNumericAction::Kernel, std::nullopt, true);
	verify(OpCode::FLOORDIV, false, 1, 2, NativeNumericAction::Kernel, std::nullopt, false);
}

void fieldChainHasAnExplicitResumePoint() {
	constexpr u32 pc = 0x4000u;
	std::array<DecodedInstruction, 3> decoded{};
	decoded[0].op = static_cast<u8>(OpCode::GETFIELD);
	decoded[0].a = 9; decoded[0].b = 6; decoded[0].tableCacheSlot() = 0;
	decoded[1].op = static_cast<u8>(OpCode::ADD);
	decoded[1].a = 8; decoded[1].b = 9; decoded[1].c = 1;
	decoded[2].op = static_cast<u8>(OpCode::SETFIELD);
	decoded[2].a = 6; decoded[2].c = 8; decoded[2].tableCacheSlot() = 0;
	for (auto& instruction : decoded) {
		instruction.width = 1;
		instruction.baseCycles = BASE_CYCLES[instruction.op];
	}
	// The arithmetic is WIDE; a miss must retry at its prefix, not its body.
	decoded[1].width = 2;
	for (unsigned sample = 0; sample < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++sample)
		decoded[1].observeNativeNumericTypes(valueFloat(10.5f), valueInteger(1));

	const std::array input{NativeBlockInstruction{&decoded[0], pc},
		NativeBlockInstruction{&decoded[1], pc + 4}, NativeBlockInstruction{&decoded[2], pc + 12}};
	const std::array sources{NativeBlockSource{input}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(sources, uses);
	const auto ops = region.blocks()[0].instructions;
	const auto& field = std::get<NativeTableAccess>(ops[0].operation);
	const auto& arithmetic = std::get<NativeArithmetic>(ops[1].operation);
	const auto& store = std::get<NativeTableAccess>(ops[2].operation);
	const auto& add = std::get<NativeNumericPlan>(arithmetic.strategy);
	require(!ops[1].slow && ops[1].replay, "the Float sum has only its scalar guard exit");
	const auto& replay = region.sideExits(region.blocks().front())[*ops[1].replay];
	require(field.resultTag == ValueTag::Float && region.sideExits(region.blocks().front())[*ops[0].slow].exit == NativeBlockExit::ReadField,
		"only a successful own-field hit provides the Float proof");
	require(add.action == NativeNumericAction::Float && add.left == ValueTag::Float
		&& add.right == ValueTag::Integer && !add.guardLeft && add.guardRight
		&& arithmetic.left == field.value && store.value == arithmetic.result,
		"the sum uses the proven field result, checks the other input and supplies the store");
	require(replay.exit == NativeBlockExit::ScalarBoundary && replay.operands.replay.hasCompletedInstruction
		&& replay.operands.replay.arithmetic == NativeArithmeticFeedback{ValueTag::Float, ValueTag::Integer}
		&& replay.currentPc == pc && replay.lastPc == pc && replay.nextPc == pc + 4
		&& replay.cycles == decoded[0].baseCycles && replay.top.extent() == 10,
		"a type miss retires only GETFIELD before replaying the WIDE sum");
}

void fieldSelectionPreservesColdCodeAndContinuation() {
	constexpr u32 pc = 0x5100;
	std::array<DecodedInstruction, 5> decoded{};
	std::array<NativeBlockInstruction, 5> source;
	const std::array opcodes{OpCode::K1, OpCode::GETFIELD, OpCode::MOV, OpCode::K1, OpCode::ADD};
	for (size_t i = 0; i < decoded.size(); ++i) {
		decoded[i].op = static_cast<u8>(opcodes[i]);
		decoded[i].width = 1;
		decoded[i].baseCycles = BASE_CYCLES[decoded[i].op];
		source[i] = {&decoded[i], pc + static_cast<u32>(i) * INSTRUCTION_BYTES};
	}
	decoded[1].a = 6;
	decoded[1].b = 3;
	decoded[1].tableCacheSlot() = 0;
	decoded[2].a = 9;
	decoded[2].b = 8;
	decoded[3].a = 7;
	decoded[4].a = 5;
	decoded[4].b = 6;
	decoded[4].c = 7;
	const std::array runs{NativeBlockSource{source}};
	{
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(runs, uses, false, {.observesArithmetic = true});
		require(region.instructionCount() == decoded.size() && region.blocks().size() == 1,
			"unknown types select generic arithmetic without removing its field load or unrelated instructions");
		require(nativeOperationFlow(region.blocks().front().instructions[1].operation) == NativeOperationFlow::Linear,
			"an untyped field hit stays in the admitted sequence and keeps its semantic miss exit");
		const auto& block = region.blocks().back();
		const auto& sum = block.instructions.back();
		const auto& plan = std::get<NativeNumericPlan>(std::get<NativeArithmetic>(sum.operation).strategy);
		const auto exits = region.sideExits(block);
		require(plan.action == NativeNumericAction::Kernel && plan.sampleOperands && !sum.replay
			&& sum.slow && exits.size() == 2,
			"the generic sum samples in its kernel without an exit to rebuild the region");
		const auto& fault = exits[*sum.slow];
		require(fault.exit == NativeBlockExit::InvalidOperand && fault.currentPc == sum.pc
			&& fault.nextPc == sum.pc + INSTRUCTION_BYTES && fault.top.extent() == 10
			&& fault.cycles == block.terminal.cycles,
			"passive sampling does not remove the generic sum's exact semantic fault");
	}

	for (unsigned sample = 0; sample < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++sample)
		decoded[4].observeNativeNumericTypes(valueFloat(1.5f), valueInteger(1));
	{
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(runs, uses);
		const auto& field = std::get<NativeTableAccess>(region.blocks().front().instructions[1].operation);
		require(region.blocks().size() == 1 && field.resultTag == ValueTag::Float,
			"an own-slot hit has a known type without a continuation checkpoint");
	}
	decoded[3].a = 6;
	{
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(runs, uses);
		const auto& field = std::get<NativeTableAccess>(region.blocks().front().instructions[1].operation);
		require(region.blocks().size() == 1 && !field.resultTag,
			"an overwritten field does not donate a type while its own hit remains linear");
	}
}

void distinctFieldValuesSurviveCopiesAndSlotReuse() {
	constexpr u32 pc = 0x5200;
	const std::array opcodes{OpCode::K1, OpCode::GETFIELD, OpCode::MOV, OpCode::GETFIELD, OpCode::ADD, OpCode::JMP};
	std::array<DecodedInstruction, opcodes.size()> decoded{};
	std::array<NativeBlockInstruction, opcodes.size()> source;
	for (size_t i = 0; i < decoded.size(); ++i) {
		auto& inst = decoded[i];
		inst.op = static_cast<u8>(opcodes[i]);
		inst.width = 1;
		inst.baseCycles = BASE_CYCLES[inst.op];
		source[i] = {&inst, pc + static_cast<u32>(i) * INSTRUCTION_BYTES};
	}
	decoded[1].a = decoded[3].a = 6;
	decoded[1].b = decoded[3].b = 3;
	decoded[1].tableCacheSlot() = decoded[3].tableCacheSlot() = 0;
	decoded[3].c = 1;
	decoded[2].a = 9; decoded[2].b = 6;
	decoded[4].a = 5; decoded[4].b = 9; decoded[4].c = 6;
	decoded[5].setBx(pc + 0x100);
	const std::array runs{NativeBlockSource{source}};
	NativeRegisterUses uses;
	NativeIrRegion cold;
	cold.build(runs, uses, false, {.observesArithmetic = true});
	const auto& coldSum = std::get<NativeArithmetic>(cold.blocks().front().instructions[4].operation);
	require(cold.instructionCount() == decoded.size() && cold.blocks().size() == 1 && std::get<NativeNumericPlan>(coldSum.strategy).sampleOperands,
		"initial generic code keeps both field producers and the consumer");

	for (unsigned sample = 0; sample < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++sample)
		decoded[4].observeNativeNumericTypes(valueFloat(1.5f), valueInteger(2));
	NativeIrRegion warm;
	warm.build(runs, uses);
	require(warm.blocks().size() == 1, "two proved field reads can share a native segment");
	const auto instructions = warm.blocks().front().instructions;
	const auto& values = warm.blocks().front().values.rows;
	const auto& sum = values[4];
	require(sum.inputs[0] == values[1].result && sum.inputs[1] == values[3].result
		&& sum.inputs[0] != sum.inputs[1],
		"copying and reusing the same guest slot do not merge two value definitions");
	require(std::get<NativeTableAccess>(instructions[1].operation).resultTag == ValueTag::Float
		&& std::get<NativeTableAccess>(instructions[3].operation).resultTag == ValueTag::Integer,
		"the optimizer proves each field result at its own producing instruction");
	const auto& plan = std::get<NativeNumericPlan>(std::get<NativeArithmetic>(instructions[4].operation).strategy);
	require(plan.action == NativeNumericAction::Float && !plan.guardLeft && !plan.guardRight,
		"the sum uses both field proofs, including the one forwarded by MOV");
}

void capturedOperandsShareOnlyLocalProofs() {
	constexpr u32 pc = 0x5600;
	DecodedInstruction copy{.a = 1, .b = 0, .op = static_cast<u8>(OpCode::MOV), .width = 1, .baseCycles = 1};
	DecodedInstruction replace{.op = static_cast<u8>(OpCode::LOADK), .width = 1, .baseCycles = 1};
	DecodedInstruction sum{.a = 2, .b = 0, .c = 1, .op = static_cast<u8>(OpCode::ADD), .width = 2, .baseCycles = 2};
	DecodedInstruction use{.a = 3, .b = 1, .c = 2, .op = static_cast<u8>(OpCode::ADD), .width = 1, .baseCycles = 2};
	for (unsigned sample = 0; sample < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++sample)
		sum.observeNativeNumericTypes(valueInteger(1), valueInteger(1));

	const std::array dependent{NativeBlockInstruction{&copy, pc}, NativeBlockInstruction{&sum, pc + 4},
		NativeBlockInstruction{&use, pc + 12}};
	const std::array local{NativeBlockSource{dependent}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(local, uses);
	const auto rows = region.blocks().front().instructions;
	const auto& checked = std::get<NativeNumericPlan>(std::get<NativeArithmetic>(rows[1].operation).strategy);
	const auto& proved = std::get<NativeNumericPlan>(std::get<NativeArithmetic>(rows[2].operation).strategy);
	require(checked.action == NativeNumericAction::Word && checked.guardLeft && !checked.guardRight && rows[1].replay,
		"copied inputs use a single guard and retain one exact replay site");
	require(proved.action == NativeNumericAction::Word && !proved.guardLeft && !proved.guardRight && !rows[2].replay,
		"the successful guard proves a later use of the copied value, not merely the checked register");

	const std::array overwritten{dependent[0], NativeBlockInstruction{&replace, pc + 4}, NativeBlockInstruction{&sum, pc + 8}};
	const std::array reassigned{NativeBlockSource{overwritten}};
	NativeIrRegion redefined;
	redefined.build(reassigned, uses);
	const auto& separate = std::get<NativeNumericPlan>(
		std::get<NativeArithmetic>(redefined.blocks().front().instructions.back().operation).strategy);
	require(separate.guardLeft && separate.guardRight, "a load into the old source slot creates a different value");

	const std::span chain(dependent);
	const std::array entries{NativeBlockSource{chain.first(1)}, NativeBlockSource{chain.subspan(1)}};
	NativeIrRegion independent;
	independent.build(entries, uses);
	const auto& admitted = std::get<NativeNumericPlan>(
		std::get<NativeArithmetic>(independent.blocks()[1].instructions.front().operation).strategy);
	require(admitted.guardLeft && admitted.guardRight,
		"a public entry cannot assume its incoming slots were copied by the preceding source run");
}

void rangeWritesAndMethodCopiesDefineValues() {
	std::array instructions{
		NativeInstruction(NativeTableAccess{2, 1, 0, NativeTableMode::ReadMethod, NativeTableKey::Field, {}}),
		NativeInstruction(NativeArithmetic{4, 1, 3, OpCode::ADD, NativeArithmeticHint{}}),
		NativeInstruction(NativeVararg{{3, -1}}),
		NativeInstruction(NativeArithmetic{4, 1, 3, OpCode::ADD, NativeArithmeticHint{}}),
		NativeInstruction(NativeMove{5, -1, ValueMoveKind::Copy}),
		NativeInstruction(NativeArithmetic{4, 5, -1, OpCode::ADD, NativeArithmeticHint{}}),
	};
	std::array blocks{NativeIrBlock{.instructions = instructions}};
	NativeRegionValues graph;
	graph.build(blocks, instructions.size());
	const auto rows = blocks[0].values.rows;
	const auto& method = rows[1];
	require(method.inputs[0] == method.inputs[1], "SELF binds A+1 to the captured receiver");
	const auto& open = rows[3];
	require(open.inputs[0] == method.inputs[0] && open.inputs[1] != method.inputs[1] && open.inputs[1].open(),
		"open results end earlier proofs inside their possible write range, not below it");
	const auto& captured = rows[4];
	const auto& live = rows[5];
	require(live.inputs[0] == captured.inputs[0] && live.inputs[1] != captured.inputs[0],
		"a copied RK value does not alias a later access to the live RAM-backed constant bank");
}

void guestDefinitionsEndAtUsesAndRealSnapshots() {
	std::array rows{
		NativeInstruction(NativeArithmetic{8, 9, 10, OpCode::ADD, NativeArithmeticHint{}}),
		NativeInstruction(NativeLiteral{9, valueInteger(1)}),
		NativeInstruction(NativeArithmetic{11, 8, 10, OpCode::ADD, NativeArithmeticHint{}}),
		NativeInstruction(NativeJump{}),
	};
	NativeIrBlock block{.instructions = rows, .deadAfter = {8, 12}};
	NativeRegisterUses uses;
	using Use = NativeRegisterUses::Use;
	uses.beginBlock(block, rows.size());
	require(uses.guestUse(0, 8).lifetime == Use::Dead && uses.guestUse(0, 9).lifetime == Use::LastInput
		&& uses.guestUse(0, 10).lifetime == Use::Live && uses.guestUse(2, 10).lifetime == Use::LastInput,
		"a definite rewrite or a dropped edge slot kills the old value only after its final operand use");
	rows[1].replay = 0;
	uses.beginBlock(block, rows.size());
	require(uses.guestUse(0, 9).lifetime == Use::Live && uses.guestUse(1, 9).lifetime == Use::Live
		&& uses.guestUse(1, 11).lifetime == Use::Live && uses.guestUse(2, 11).lifetime == Use::Dead,
		"a replay sees the old definition before this instruction's write and before a later write");
	require(uses.guestUse(rows.size(), 7).lifetime == Use::Live && uses.guestUse(rows.size(), 8).lifetime == Use::Dead,
		"a plain jump reconstructs live frame slots but not the discarded tail");
	rows[1].replay.reset();
	rows[1] = NativeInstruction(NativeVararg{{9, -1}});
	uses.beginBlock(block, rows.size());
	require(uses.guestUse(0, 9).lifetime == Use::Live, "an open result range is not a definite overwrite");
}

void loopInputsFollowCopiesAcrossBlocks() {
	std::array head{
		NativeInstruction(NativeArithmetic{20, 1, 1, OpCode::ADD, NativeArithmeticHint{}}),
		NativeInstruction(NativeMove{24, 22, ValueMoveKind::Copy}),
		NativeInstruction(NativeMove{22, 23, ValueMoveKind::Copy}),
		NativeInstruction(NativeMove{12, 8, ValueMoveKind::Copy}),
		NativeInstruction(NativeMove{13, 9, ValueMoveKind::Copy}),
	};
	std::array tail{
		NativeInstruction(NativeArithmetic{1, 1, 13, OpCode::ADD, NativeArithmeticHint{}}),
		NativeInstruction(NativeMove{14, 1, ValueMoveKind::Copy}),
		NativeInstruction(NativeArithmetic{1, 1, 12, OpCode::ADD, NativeArithmeticHint{}}),
		NativeInstruction(NativeMove{8, 12, ValueMoveKind::Copy}),
		NativeInstruction(NativeMove{16, 20, ValueMoveKind::Copy}),
		NativeInstruction(NativeMove{17, 20, ValueMoveKind::Copy}),
		NativeInstruction(NativeMove{23, 24, ValueMoveKind::Copy}),
	};
	std::array blocks{NativeIrBlock{.instructions = head, .successors = {1, 2}},
		NativeIrBlock{.instructions = tail, .successors = {0, 2}}};
	NativeRegionValues values;
	values.build(blocks, head.size() + tail.size());
	NativeBackwardFlow flow;
	flow.reset(blocks, [](const auto& b) { return b.successors; });
	NativeRegisterUses uses;
	uses.analyze(blocks, flow);
	uses.analyzeLoop(blocks);
	using Def = NativeRegisterUses::Producer;
	require(uses.loopGuest(14).right == Def{head.size(), 1} && uses.loopGuest(1).right == Def{head.size() + 2, 1},
		"two writes to the same physical slot name distinct PHI producers");
	require(uses.loopGuest(16).right == Def{0, 20} && uses.loopGuest(17).right == uses.loopGuest(16).right,
		"two copies through a block parameter have only one machine result to allocate");
	require(uses.loopGuest(22).phi && uses.loopGuest(23).phi && !uses.loopGuest(22).right && !uses.loopGuest(23).right,
		"swapped header inputs need a parallel edge transfer, not assignment to nonexistent producers");
	require(uses.loopGuest(1).phi && !uses.loopGuest(8).phi && !uses.loopGuest(9).phi,
		"arithmetic defines a recurrence, but copying an invariant back into its original slot does not");
	require(uses.loopGuest(8).distance < uses.loopGuest(9).distance,
		"allocation sees the actual uses of the invariant inputs through private block parameters");
}

void recordedLoopForwardsThePreviousFieldStore() {
	constexpr u32 pc = 0x5600;
	std::array rows{
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(1), .a = 1, .op = u8(OpCode::GETFIELD)},
		DecodedInstruction{.a = 2, .b = 1, .c = 3, .op = u8(OpCode::ADD)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(1), .c = 2, .op = u8(OpCode::SETFIELD)},
		DecodedInstruction{.op = u8(OpCode::JMP)},
	};
	rows.back().setBx(pc);
	for (unsigned i = 0; i < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++i)
		rows[1].observeNativeNumericTypes(valueInteger(3), valueInteger(1));
	std::array<NativeBlockInstruction, rows.size()> instructions;
	for (u32 r = 0; r < rows.size(); ++r) {
		rows[r].width = 1; rows[r].baseCycles = BASE_CYCLES[rows[r].op];
		instructions[r] = {&rows[r], pc + r * INSTRUCTION_BYTES};
	}
	const std::array sources{NativeBlockSource{instructions}};
	const std::array key{NativeImageConstant{0, valueString(42)}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(sources, uses, false, {}, {.imageConstants = key, .link = NativeTraceLink::Loop});
	const auto blocks = region.blocks();
	require(blocks.size() == 2 && blocks[0].successors[0] == 1 && blocks[1].successors[0] == 1
		&& !blocks[0].fieldParams.valuesIn, "only the steady-state body gets a field argument");
	const auto& first = std::get<NativeTableAccess>(blocks[0].instructions[0].operation);
	const auto& next = std::get<NativeForwardedLoad>(blocks[1].instructions[0].operation);
	const auto f = next.home - NATIVE_LOCAL_VALUE_HOMES;
	uses.analyzeLoop(blocks.last(1));
	require(uses.loopField(f).right == NativeRegisterUses::Producer{u16(blocks[1].values.firstRow + 1), 2}
		&& !uses.loopRef(NATIVE_OWN_FIELD_TEMPORARIES + f).phi && !uses.loopRef(NATIVE_OWN_FIELD_TEMPORARIES + f).right
		&& uses.loopRef(NATIVE_OWN_FIELD_TEMPORARIES + f).distance < uses.loopField(f).distance,
		"the payload has a backedge definition; its node is an invariant consumed later by HSTORE");
	require(first.resultTag == ValueTag::Integer && first.fieldNode && !first.fieldNode->input
		&& blocks[1].fieldParams.types[f] == ValueTag::Integer, "the first real field lookup establishes the node and payload type");
	for (const auto& lap : blocks) {
		const auto& store = std::get<NativeTableAccess>(lap.instructions[2].operation);
		require(!lap.instructions[2].slow && store.mode == NativeTableMode::Write && store.fieldNode && store.fieldNode->input
			&& store.retainValue && store.retainValue->home == next.home
			&& lap.fieldParams.arguments[f] == lap.values.rows[1].result,
			"both edges supply the actual sum to the PHI without eliding the ordered heap store");
	}
	// Change only the stored operand: deleting a field or supplying a
	// run-time value can still leave from the exact same checked address.
	rows[2].c = 4;
	for (const bool nil : {false, true}) {
		const std::array keys{key[0], NativeImageConstant{1, valueNil()}};
		if (nil) rows[2].c = -2;
		region.build(sources, uses, false, {}, {.imageConstants = keys, .link = NativeTraceLink::Loop});
		const auto& lap = region.blocks().front();
		const auto& store = lap.instructions[2];
		require(lap.nodeOperand(std::get<NativeTableAccess>(store.operation), 2)->input
			&& store.slow && region.sideExits(lap)[*store.slow].exit == NativeBlockExit::WriteField
			&& std::get<NativeTableAccess>(store.operation).store.nilValue == (nil ? NativeNilValue::Nil : NativeNilValue::Dynamic),
			"a write that may remove a field keeps its real semantic exit");
	}
	rows[2].c = 2;
	region.build(sources, uses);
	const auto& liveKey = region.blocks().front();
	const auto& write = liveKey.instructions[2];
	require(write.slow && liveKey.nodeOperand(std::get<NativeTableAccess>(write.operation), 2)->input
		&& region.sideExits(liveKey)[*write.slow].exit == NativeBlockExit::WriteField,
		"a live RAM key still needs its own key guard even for a proved non-nil replacement");
}

void loopParametersHaveDistinctPublicInputsAndPrivateArguments() {
	std::array header{NativeInstruction(NativeMove{3, 0, ValueMoveKind::Copy})};
	std::array body{NativeInstruction(NativeMove{0, 1, ValueMoveKind::Copy}),
		NativeInstruction(NativeArithmetic{1, 1, 3, OpCode::ADD, NativeArithmeticHint{}})};
	std::array blocks{NativeIrBlock{.instructions = header, .successors = {1, 2}},
		NativeIrBlock{.instructions = body, .successors = {0, 2}}};
	NativeRegionValues graph;
	graph.build(blocks, 3);
	const auto& head = blocks[0].values;
	const auto& back = blocks[1].values;
	require(head.rows[0].inputs[0] == head.parameter(0) && head.parameter(0) != back.parameter(0),
		"each independently admitted entry binds its own incoming frame");
	require(head.before(header, 1, 3) == head.parameter(0) && back.rows[1].inputs[1] == back.parameter(3)
		&& back.before(body, 2, 0) == back.parameter(1) && back.before(body, 2, 1) == back.rows[1].result,
		"private edges pass the copied and updated SSA arguments of the recurrence");
	require(back.before(body, 2, 72) == back.parameter(72),
		"an untouched live-through slot passes its input without a per-block slot array");
}

void nestedFieldsShareOnlyTheCheckedAddress() {
	constexpr u32 pc = 0x5300u;
	std::array decoded{
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(7), .a = 1, .b = 0, .c = 0, .op = static_cast<u8>(OpCode::GETFIELD)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(1), .a = 3, .b = 1, .c = 1, .op = static_cast<u8>(OpCode::GETFIELD)},
		DecodedInstruction{.a = 4, .b = 0, .op = static_cast<u8>(OpCode::MOV)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(7), .a = 2, .b = 4, .c = 0, .op = static_cast<u8>(OpCode::GETFIELD)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(2), .a = 5, .b = 2, .c = 2, .op = static_cast<u8>(OpCode::GETFIELD)},
		DecodedInstruction{.a = 6, .b = 3, .c = 5, .op = static_cast<u8>(OpCode::ADD)},
	};
	std::array<NativeBlockInstruction, decoded.size()> source;
	for (size_t row = 0; row < decoded.size(); ++row) {
		decoded[row].width = row == 3 ? 2 : 1;
		decoded[row].baseCycles = BASE_CYCLES[decoded[row].op];
		source[row] = {&decoded[row], pc + static_cast<u32>(row + (row > 3)) * INSTRUCTION_BYTES};
	}
	for (unsigned sample = 0; sample < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++sample)
		decoded.back().observeNativeNumericTypes(valueFloat(1.5f), valueInteger(2));
	const std::array runs{NativeBlockSource{source}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(runs, uses);
	require(region.blocks().size() == 1, "a repeated own-field path stays in one native segment");
	const auto& block = region.blocks().front();
	const auto& first = std::get<NativeTableAccess>(block.instructions[0].operation);
	const auto& second = std::get<NativeTableAccess>(block.instructions[3].operation);
	require(first.ownFieldAddress && first.ownFieldAddress == second.ownFieldAddress
		&& first.resultTag == ValueTag::Table && second.resultTag == ValueTag::Table,
		"the two t.a loads share a checked address but keep their own Table result checks");
	const auto& definition = block.ownFieldAddresses[*first.ownFieldAddress];
	require(block.ownFieldAddresses.size() == 3 && definition.definingRow == 0 && definition.receiver == 0
		&& definition.key == 0 && definition.lastUseRow == 3,
		"only the repeated receiver origin and key share a live address definition");
	const auto& b = std::get<NativeTableAccess>(block.instructions[1].operation);
	const auto& c = std::get<NativeTableAccess>(block.instructions[4].operation);
	require(b.receiverCheck == NativeTagCheck::Proved && c.receiverCheck == NativeTagCheck::Proved
		&& b.ownFieldAddress != c.ownFieldAddress && b.resultTag == ValueTag::Float && c.resultTag == ValueTag::Integer,
		"nested receivers use their own Table proofs and independent field addresses");
	const auto& miss = region.sideExits(block)[*block.instructions[3].slow];
	require(block.instructions[0].slow != block.instructions[3].slow && miss.exit == NativeBlockExit::ReadField
		&& miss.currentPc == source[3].pc && miss.lastPc == source[3].pc + INSTRUCTION_BYTES
		&& miss.nextPc == source[4].pc,
		"a reused address does not reuse the first read's semantic miss or WIDE timing");
	std::ostringstream report;
	dumpNativeIr(report, region);
	const auto text = report.str();
	require(text.find("%addr0 = checked-own-field R0, K0") != std::string::npos
		&& text.find("R1 = load-own-field %addr0") != std::string::npos
		&& text.find("R2 = load-own-field %addr0") != std::string::npos
		&& text.find(" miss=e") != std::string::npos,
		"the diagnostic exposes the checked address, both consumers and their semantic misses");

	const std::array rejected{NativeRejectedFieldProof{source[0].pc, ValueTag::Table}};
	NativeIrRegion adapted;
	adapted.build(runs, uses, false, {}, {.rejectedFieldProofs = rejected});
	const auto& adaptedBlock = adapted.blocks().front();
	const auto& adaptedFirst = std::get<NativeTableAccess>(adaptedBlock.instructions[0].operation);
	const auto& adaptedSecond = std::get<NativeTableAccess>(adaptedBlock.instructions[3].operation);
	require(adaptedFirst.ownFieldAddress == adaptedSecond.ownFieldAddress && !adaptedFirst.resultTag
		&& adaptedSecond.resultTag == ValueTag::Table,
		"field rejection removes only the contradictory proof; both sites still reuse the same checked address");
	const auto& adaptedMiss = adapted.sideExits(adaptedBlock)[*adaptedBlock.instructions[0].slow];
	require(adaptedMiss.exit == NativeBlockExit::ReadField && !adaptedMiss.operands.table.resultProof
		&& adaptedMiss.currentPc == source[0].pc,
		"the original semantic owner's recipe no longer carries the rejected result tag");
}

void fieldAddressRangesSurviveWorkspaceGrowth() {
	constexpr u32 pc = 0x5700u;
	constexpr auto getField = static_cast<u8>(OpCode::GETFIELD);
	std::array<DecodedInstruction, 24> decoded;
	std::array<NativeBlockInstruction, decoded.size()> rows;
	std::array<NativeBlockSource, decoded.size()> sources;
	for (u16 index = 0; index < decoded.size(); ++index) {
		decoded[index] = DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(index), .a = 1, .b = 0,
			.c = static_cast<i16>(index), .op = getField, .width = 1, .baseCycles = BASE_CYCLES[getField]};
		rows[index] = {&decoded[index], pc + index * INSTRUCTION_BYTES};
		sources[index] = {std::span(rows).subspan(index, 1)};
	}
	NativeRegisterUses uses;
	NativeIrRegion region;
	for (const auto count : {1u, 24u, 2u}) {
		region.build(std::span(sources).first(count), uses);
		require(region.blocks().size() == count, "each source retains its own field address range");
		for (u16 index = 0; index < count; ++index) {
			const auto& block = region.blocks()[index];
			require(block.ownFieldAddresses.size() == 1 && block.ownFieldAddresses[0].key == index,
				"earlier blocks keep their address definitions after scratch growth");
		}
	}
}

void fieldAddressesStopAtDefinitionsAndEffects() {
	enum class Boundary { Copy, EmptyVararg, FixedVararg, Redefinition, UncheckedField, Store, Upvalue, Global, Call, FieldKey, Prediction };
	for (const auto boundary : {Boundary::Copy, Boundary::Redefinition, Boundary::Store, Boundary::Upvalue,
		Boundary::Global, Boundary::Call, Boundary::UncheckedField, Boundary::FieldKey, Boundary::Prediction,
		Boundary::EmptyVararg, Boundary::FixedVararg}) {
		std::array decoded{
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(4), .a = 1, .op = static_cast<u8>(OpCode::GETFIELD)},
			DecodedInstruction{.a = 4, .op = static_cast<u8>(OpCode::MOV)},
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(4), .a = 2, .b = 4, .op = static_cast<u8>(OpCode::GETFIELD)},
		};
		auto& between = decoded[1];
		auto& after = decoded[2];
		switch (boundary) {
			case Boundary::Copy: break;
			case Boundary::EmptyVararg: case Boundary::FixedVararg:
				between.op = static_cast<u8>(OpCode::VARARG);
				between.b = boundary == Boundary::EmptyVararg ? 1 : 2;
				after.b = 0;
				break;
			case Boundary::Redefinition: between.b = 3; break;
			case Boundary::UncheckedField:
				between.op = static_cast<u8>(OpCode::GETFIELD);
				between.tableCacheSlot() = -1;
				after.b = 0;
				break;
			case Boundary::Store: between.op = static_cast<u8>(OpCode::SETI); after.b = 0; break;
			case Boundary::Upvalue: between.op = static_cast<u8>(OpCode::SETUP); after.b = 0; break;
			case Boundary::Global: between.op = static_cast<u8>(OpCode::SETGL); after.b = 0; break;
			case Boundary::Call: between.op = static_cast<u8>(OpCode::CALL); after.b = 0; break;
			case Boundary::FieldKey: after.c = 1; break;
			case Boundary::Prediction: after.tableCacheSlot() = 5; break;
		}
		std::array<NativeBlockInstruction, decoded.size()> source;
		for (size_t row = 0; row < decoded.size(); ++row) {
			decoded[row].width = 1;
			decoded[row].baseCycles = BASE_CYCLES[decoded[row].op];
			source[row] = {&decoded[row], 0x5400u + static_cast<u32>(row) * INSTRUCTION_BYTES};
		}
		const std::span instructions(source);
		const std::array runs{NativeBlockSource{boundary == Boundary::Call ? instructions.first(2) : instructions},
			NativeBlockSource{instructions.last(1)}};
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(std::span(runs).first(boundary == Boundary::Call ? 2 : 1), uses);
		const auto& firstBlock = region.blocks().front();
		const auto& lastBlock = region.blocks().back();
		const auto& first = std::get<NativeTableAccess>(firstBlock.instructions.front().operation);
		const auto& last = std::get<NativeTableAccess>(lastBlock.instructions.back().operation);
		require(first.ownFieldAddress && last.ownFieldAddress, "each fixed-field read has a checked address operand");
		const auto& definition = firstBlock.ownFieldAddresses[*first.ownFieldAddress];
		if (boundary == Boundary::Copy || boundary == Boundary::EmptyVararg || boundary == Boundary::Store
			|| boundary == Boundary::Prediction || boundary == Boundary::UncheckedField) {
			require(&firstBlock == &lastBlock && first.ownFieldAddress == last.ownFieldAddress
				&& definition.lastUseRow == 2 && !first.resultTag && !last.resultTag,
				"repeated untyped loads share the checked address across operations without conflicting effects");
		} else {
			require(!definition.lastUseRow,
				"different receivers, keys or intervening effects do not retain checked addresses");
		}
	}
}

void fieldAddressRetentionIsBoundedByLifetime() {
	constexpr size_t keyCount = 1 + NATIVE_OWN_FIELD_TEMPORARIES;
	std::array<DecodedInstruction, 2 + 2 * keyCount> decoded;
	std::array<NativeBlockInstruction, decoded.size()> source;
	// The source-row and block-row numbering differ after the checkpoint;
	// the block's address lifetime must not include that earlier segment.
	decoded[0] = {.a = 12, .b = 13, .op = static_cast<u8>(OpCode::LEN)};
	decoded[1] = {.a = 14, .op = static_cast<u8>(OpCode::K1)};
	for (size_t row = 2; row < decoded.size(); ++row) {
		const auto key = static_cast<u16>((row - 2) % keyCount);
		decoded[row] = {.payload = DecodedInstruction::Payload::tableSlot(key), .a = static_cast<u16>(row + 1), .c = static_cast<i16>(key),
			.op = static_cast<u8>(OpCode::GETFIELD)};
	}
	for (size_t row = 0; row < decoded.size(); ++row) {
		decoded[row].width = 1;
		decoded[row].baseCycles = BASE_CYCLES[decoded[row].op];
		source[row] = {&decoded[row], 0x5500u + static_cast<u32>(row) * INSTRUCTION_BYTES};
	}
	const std::array runs{NativeBlockSource{source}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(runs, uses);
	require(region.blocks().size() == 2, "LEN keeps its own checkpoint");
	const auto& block = region.blocks().back();
	require(block.ownFieldAddresses.size() == keyCount + 1,
		"retention avoids exceeding the overlap budget");
	for (size_t key = 0; key < keyCount; ++key) {
		const size_t firstRow = key + 1, lastRow = keyCount + firstRow;
		const auto& first = std::get<NativeTableAccess>(block.instructions[firstRow].operation);
		const auto& repeated = std::get<NativeTableAccess>(block.instructions[lastRow].operation);
		const auto& definition = block.ownFieldAddresses[*first.ownFieldAddress];
		if (key < NATIVE_OWN_FIELD_TEMPORARIES)
			require(first.ownFieldAddress == repeated.ownFieldAddress && definition.lastUseRow == lastRow,
				"the definition remains live through its final use in this block");
		else
			require(first.ownFieldAddress != repeated.ownFieldAddress && !definition.lastUseRow,
				"the excess use computes its checked address anew");
	}
}

void feedbackDoesNotDependOnStoreAdjacency() {
	DecodedInstruction sum{.a = 3, .b = 1, .c = 2, .op = static_cast<u8>(OpCode::ADD)};
	DecodedInstruction store{.payload = DecodedInstruction::Payload::tableSlot(-1), .c = 3, .op = static_cast<u8>(OpCode::SETFIELD)};
	for (auto* instruction : {&sum, &store}) {
		instruction->width = 1;
		instruction->baseCycles = BASE_CYCLES[instruction->op];
	}
	for (unsigned sample = 0; sample < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++sample)
		sum.observeNativeNumericTypes(valueInteger(2), valueFloat(1.5f));
	const std::array source{NativeBlockInstruction{&sum, 0x5300u}, NativeBlockInstruction{&store, 0x5304u}};
	for (const size_t count : {1, 2}) {
		const std::array runs{NativeBlockSource{std::span(source).first(count)}};
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(runs, uses);
		const auto& operation = std::get<NativeArithmetic>(region.blocks().front().instructions.front().operation);
		const auto& plan = std::get<NativeNumericPlan>(operation.strategy);
		require(plan.action == NativeNumericAction::Float && plan.left == ValueTag::Integer && plan.right == ValueTag::Float
			&& plan.result == ValueTag::Float && plan.guardLeft && plan.guardRight,
			"the same arithmetic feedback gives the same guards with or without a following SETFIELD");
	}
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
	const std::array linear{NativeBlockSource{std::span(rows).first(5)}, NativeBlockSource{std::span(rows).last(1)}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(linear, uses);
	require(region.blocks().size() == 2 && region.blocks().front().instructions.size() == 5,
		"direct memory accesses remain in their source group with precise checked exits");
	std::array<NativeBlockSource, 6> runs;
	for (size_t i = 0; i < runs.size(); ++i) runs[i] = {std::span(rows).subspan(i, 1)};
	region.build(runs, uses);
	const std::array expected{0, 0, 3, 3, 0, 3};
	require(region.blocks().size() == expected.size(), "explicit source entries retain independent memory admission");
	for (unsigned i = 0; i < expected.size(); ++i)
		require(region.blocks()[i].entryAlignment == expected[i],
			"only a successful load from the unchanged base moves alignment to public admission");
	DecodedInstruction alternate{.op = static_cast<u8>(OpCode::JMP), .width = 1};
	alternate.setBx(rows[2].pc);
	const std::array edge{NativeBlockInstruction{&alternate, 0x5600u}};
	const std::array joined{runs[0], runs[1], runs[2], runs[3], runs[4], runs[5], NativeBlockSource{edge}};
	region.build(joined, uses);
	require(region.blocks()[2].entryAlignment == 0,
		"an alternative predecessor cannot borrow the adjacent load's address proof");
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
		require(op.store == (producer == OpCode::KSMI ? NativeWordSource::Integer : NativeWordSource::Dynamic),
			"a counted store omits tag admission only for a fully proven Integer range");
	}
	for (const i16 missing : {4, 6, 9}) {
		DecodedInstruction first{.a = 3, .op = static_cast<u8>(OpCode::KSMI)};
		DecodedInstruction second{.a = 5, .op = static_cast<u8>(OpCode::KSMI)};
		DecodedInstruction store{.a = missing, .b = 7, .c = 1, .op = static_cast<u8>(OpCode::STORE_MEM_WORDS)};
		const std::array source{NativeBlockInstruction{&first, 0x5300}, NativeBlockInstruction{&second, 0x5304},
			NativeBlockInstruction{&store, 0x5308}};
		const std::array runs{NativeBlockSource{source}};
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(runs, uses);
		const auto& op = std::get<NativeMemoryAccess>(region.blocks().front().instructions.back().operation);
		require(op.store == NativeWordSource::Dynamic,
			"an untracked range slot cannot borrow a later Integer fact or read beyond the sparse map");
	}
}

void decodedFieldsBecomeOperationsAndEffects() {
	DecodedInstruction memory, call, rk;
	memory.op = static_cast<u8>(OpCode::STORE_MEM_WORDS_D);
	memory.a = 20; memory.b = 6; memory.c = 3; memory.setBx(7);
	memory.width = 2; memory.baseCycles = BASE_CYCLES[memory.op];
	call.op = static_cast<u8>(OpCode::CALL);
	call.a = 4; call.b = 3; call.c = 0;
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
	const auto& invoke = std::get<NativeCallSite>(transfer.operation);
	require(store.mode == NativeMemoryMode::StoreWords && store.format == MemoryAccessKind::Word
		&& store.displacement == 28 && store.address == 6 && store.wordCount == 3
		&& write.slots.readsRange.first == 20 && write.slots.readsRange.end() == 23 && !write.slots.readsRange.open,
		"a counted displaced write carries a byte displacement and a register address");
	const auto& direct = std::get<NativeMemoryAccess>(region.blocks()[2].instructions.front().operation);
	require(direct.address == -1 && direct.displacement == 0, "only the undisplaced form takes an RK address");
	require(invoke.callee == 4 && invoke.supplied == 2 && invoke.requested < 0
		&& transfer.slots.readsRange.end() == 7 && transfer.slots.writes.first == 4 && transfer.slots.writes.open,
		"a call carries a selected argument range, not the biased instruction operand");
	std::ostringstream report;
	dumpNativeIr(report, region);
	const auto text = report.str();
	require(text.find("memory R6 reads=R20..R22 store-words") != std::string::npos
		&& text.find("R4..top = call R4 reads=R5..R6") != std::string::npos,
		"the dump preserves counted source and open destination operands");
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
	arithmetic.op = static_cast<u8>(OpCode::ADD); arithmetic.a = 1; arithmetic.b = arithmetic.c = 7;
	arithmetic.width = 1; arithmetic.baseCycles = BASE_CYCLES[arithmetic.op];
	const std::array before{NativeBlockInstruction{&load, producerPc}, NativeBlockInstruction{&jump, producerPc + 4}};
	const std::array after{NativeBlockInstruction{&arithmetic, consumerPc}};
	const std::array sources{NativeBlockSource{before}, NativeBlockSource{after}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(sources, uses);
	const auto& entry = region.blocks()[1];
	require(entry.entryTypes.size() == 1 && entry.entryTypes[0].slot == 7 && entry.entryTypes[0].tag == ValueTag::Integer,
		"the successor has an explicit Integer entry proof independently of host allocation");
	const auto& plan = std::get<NativeNumericPlan>(std::get<NativeArithmetic>(entry.instructions[0].operation).strategy);
	require(plan.action == NativeNumericAction::Word && !plan.guardLeft && !plan.guardRight
		&& region.sideExits(entry).empty() && !region.blocks()[0].edgeReplay[0],
		"the sum consumes its block's admission proof without a redundant semantic or replay exit");
}

void admissionReplaysPreserveTheExactFusedPredecessor() {
	constexpr u32 pc = 0x4000, successorPc = pc + 12;
	DecodedInstruction compare{}, jump{}, prefix{}, tail{};
	compare.op = static_cast<u8>(OpCode::EQ); compare.width = 1;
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
	require(source.successors == std::array<size_t, 2>{1, 1}
		&& !source.edgeReplay[0] && !source.edgeReplay[1],
		"a positive successor grant needs no prefix-sized replay descriptor on either fused outcome");
	const auto& replay = replays[target.entryReplay];
	require(replay.exit == NativeBlockExit::ScalarBoundary && replay.nextPc == successorPc
		&& replay.cycles == 0 && replay.top.extent() == 0 && !replay.operands.replay.hasCompletedInstruction,
		"an independent window/type admission still precedes every target effect");
	const auto& withoutJump = region.sideExits(source)[*source.taken];
	require(source.terminal.currentPc == pc + 4 && source.terminal.lastPc == pc + 8
		&& withoutJump.currentPc == pc && withoutJump.lastPc == pc,
		"fused-jump and skipped-jump grant exits identify their actual completed instructions");
	std::ostringstream report;
	dumpNativeIr(report, region);
	const auto text = report.str();
	require(text.find(" taken=e" + std::to_string(*source.taken)) != std::string::npos
		&& text.find(" fused-jump-pc=" + std::to_string(pc + INSTRUCTION_BYTES) + " jump-target=" + std::to_string(successorPc)
			+ " jump-cycles=" + std::to_string(jump.baseCycles) + " before-jump=e" + std::to_string(*source.beforeFusedJump)) != std::string::npos,
		"the dump names the planned jump fusion, skip and short-grant exit");
	// The skipped and executed WIDE JMP reach the same PC, but only
	// the observed edge can carry its debit into the private successor.
	auto path = sources;
	for (auto observed : {NativePairedJump::Issued, NativePairedJump::Decoded}) {
		path[0].jump = observed;
		region.build(path, uses, false, {}, {.link = NativeTraceLink::Interpreter});
		const auto& head = region.blocks().front();
		const bool issued = observed == NativePairedJump::Issued;
		require(head.traceExit == unsigned(issued) && head.successors[issued] == region.blocks().size()
			&& head.successors[!issued] == 1, "the recorded predecessor is not inferred from equal destination PCs");
	}
	path[0].jump = NativePairedJump::ResumeAtJump;
	region.build(std::span(path).first(1), uses, false, {}, {.link = NativeTraceLink::Root, .stopPc = pc + 4});
	const auto& stopped = region.blocks().front();
	require(!stopped.hasFusedJump && stopped.traceExit == 1 && stopped.terminal.nextPc == pc + 4
		&& stopped.terminal.cycles == compare.baseCycles && region.sideExits(stopped)[*stopped.taken].nextPc == successorPc,
		"stopping at a compiled JMP keeps its own charge at the target, but still skips its full width on the other arm");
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
	const std::array opcodes{OpCode::K1, OpCode::K1, OpCode::JMP, OpCode::MOV, OpCode::SETGL, OpCode::JMP, OpCode::ADD};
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
	decoded[4].a = 8;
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
		require(blocks[target - 1].provesEntryTo(target) && blocks[target].entryTypes.size() == 1,
			"only the consumed proof reaches each block's entry contract");
	require(blocks[1].entryTypes[0].slot == 7 && blocks[2].entryTypes[0].slot == 10
		&& blocks[2].entryTypes[0].tag == ValueTag::Integer,
		"the proof follows the copied value, not the separately read global-store operand");
	require(std::get<NativeGlobalAccess>(blocks[1].instructions[1].operation).barrier == NativeGcBarrier::Dynamic,
		"a global store does not buy an entry guard solely to remove its dynamic edge check");
}

void gcBarrierPlansFollowProvedValueTypes() {
	for (const auto tag : {ValueTag::Nil, ValueTag::False, ValueTag::True, ValueTag::Integer, ValueTag::Float,
		ValueTag::String, ValueTag::Table, ValueTag::Closure, ValueTag::BuiltinFunction, ValueTag::Thread}) {
		for (const bool known : {false, true}) {
			std::array decoded{
				DecodedInstruction{.a = 1, .op = static_cast<u8>(OpCode::LOADK)},
				DecodedInstruction{.a = 1, .op = static_cast<u8>(OpCode::SETGL)},
				DecodedInstruction{.a = 1, .op = static_cast<u8>(OpCode::SETSYS)},
				DecodedInstruction{.c = 1, .op = static_cast<u8>(OpCode::SETFIELD)},
				DecodedInstruction{.b = 1, .c = 1, .op = static_cast<u8>(OpCode::SETI)},
				DecodedInstruction{.a = 1, .op = static_cast<u8>(OpCode::SETUP)},
			};
			std::array<NativeBlockInstruction, decoded.size()> source;
			for (size_t i = 0; i != decoded.size(); ++i) {
				decoded[i].width = 1; decoded[i].baseCycles = BASE_CYCLES[decoded[i].op];
				source[i] = {&decoded[i], 0x9000u + static_cast<u32>(i) * INSTRUCTION_BYTES};
			}
			const std::array constants{NativeImageConstant{0, valueFromTag(tag, 0)}};
			const std::array runs{NativeBlockSource{source}};
			NativeRegisterUses uses;
			NativeIrRegion region;
			region.build(runs, uses, false, {}, {.imageConstants = known ? std::span(constants) : std::span<const NativeImageConstant>{}});
			const auto expected = !known ? NativeGcBarrier::Dynamic
				: valueTagHasGcEdge(tag) ? NativeGcBarrier::Reference : NativeGcBarrier::None;
			const auto& rows = region.blocks().front().instructions;
			require(rows.size() == decoded.size(), "all admitted stores retain their value proof in the source region");
			for (size_t i : {1u, 2u})
				require(std::get<NativeGlobalAccess>(rows[i].operation).barrier == expected,
					"both global banks use the exact source's edge proof");
			for (size_t i : {3u, 4u})
				require(std::get<NativeTableAccess>(rows[i].operation).store.barrier == expected,
					"field and array stores use a proved edge, proved scalar, or one dynamic tag test");
			require(std::get<NativeUpvalueAccess>(rows[5].operation).barrier == expected,
				"closed captures classify the same value independently of history admission");
		}
	}
}

void forwardJoinMeetsTagsNotValues() {
	constexpr u32 leftPc = 0x4000, rightPc = 0x4100, joinPc = 0x4200;
	for (const bool matching : {true, false}) {
		std::array decoded{
			DecodedInstruction{.a = 7, .op = static_cast<u8>(OpCode::K1)},
			DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
			DecodedInstruction{.a = 7, .op = static_cast<u8>(matching ? OpCode::KSMI : OpCode::KFALSE)},
			DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
			DecodedInstruction{.a = 2, .b = 7, .c = 7, .op = static_cast<u8>(OpCode::ADD)},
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
		const auto& plan = std::get<NativeNumericPlan>(std::get<NativeArithmetic>(entry.instructions[0].operation).strategy);
		if (matching) {
			require(entry.entryTypes.size() == 1 && entry.entryTypes[0].slot == 7
				&& entry.entryTypes[0].tag == ValueTag::Integer && blocks[0].provesEntryTo(2) && blocks[1].provesEntryTo(2),
				"both forward edges discharge the same public tag contract after distinct definitions");
			require(plan.action == NativeNumericAction::Word && region.sideExits(entry).empty(),
				"the joined arithmetic consumes the proof without a per-operation guard");
		} else require(entry.entryTypes.empty() && plan.action == NativeNumericAction::Kernel,
			"one conflicting forward edge prevents importing that slot's tag");
	}
}

void rootLoopProofsIncludeEveryBackedge() {
	constexpr u32 header = 0x9000u;
	std::array decoded{
		DecodedInstruction{.a = 0, .b = 0, .c = 1, .op = static_cast<u8>(OpCode::ADD)},
		DecodedInstruction{.a = 2, .b = 2, .c = 3, .op = static_cast<u8>(OpCode::ADD)},
		DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
	};
	std::array<NativeBlockInstruction, decoded.size()> rows;
	for (size_t i = 0; i < decoded.size(); ++i) {
		auto& instruction = decoded[i];
		instruction.width = instruction.baseCycles = 1;
		rows[i] = {&instruction, header + static_cast<u32>(i) * INSTRUCTION_BYTES};
	}
	decoded.back().setBx(header);
	for (unsigned sample = 0; sample < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++sample) {
		decoded[0].observeNativeNumericTypes(valueInteger(3), valueInteger(1));
		decoded[1].observeNativeNumericTypes(valueFloat(1.5f), valueFloat(0.5f));
	}
	const std::array sources{NativeBlockSource{rows}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(sources, uses);
	const auto& block = region.blocks().front();
	require(block.entryTypes.size() == 4 && block.provesEntryTo(0),
		"a root selfloop has an admitted type contract proved by its own backedge");
	for (const int slot : {0, 1, 2, 3}) {
		require(uses.entryReads(0, slot) && block.entryTypes[slot].slot == slot
			&& block.entryTypes[slot].tag == (slot < 2 ? ValueTag::Integer : ValueTag::Float),
			"selfloop liveness includes both carried values and invariant operands");
	}
	for (size_t row = 0; row < 2; ++row) {
		const auto& plan = std::get<NativeNumericPlan>(std::get<NativeArithmetic>(block.instructions[row].operation).strategy);
		require(!plan.guardLeft && !plan.guardRight
			&& plan.action == (row == 0 ? NativeNumericAction::Word : NativeNumericAction::Float),
			"the admitted loop has direct arithmetic with no repeated operand guards");
	}
}

void loopProofsFlowThroughCopiesAndConflictingPredecessors() {
	constexpr u32 header = 0xa000u, body = 0xa100u, preheader = 0xa200u, other = 0xa300u;
	std::array decoded{
		DecodedInstruction{.a = 2, .b = 0, .c = 1, .op = static_cast<u8>(OpCode::ADD)},
		DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
		DecodedInstruction{.a = 0, .b = 2, .op = static_cast<u8>(OpCode::MOV)},
		DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
		DecodedInstruction{.a = 0, .op = static_cast<u8>(OpCode::K1)},
		DecodedInstruction{.a = 1, .op = static_cast<u8>(OpCode::K1)},
		DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
		DecodedInstruction{.a = 0, .op = static_cast<u8>(OpCode::KFALSE)},
		DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
	};
	for (auto& instruction : decoded) instruction.width = instruction.baseCycles = 1;
	decoded[1].setBx(body);
	for (const size_t index : {3u, 6u, 8u}) decoded[index].setBx(header);
	const std::array headRows{NativeBlockInstruction{&decoded[0], header}, NativeBlockInstruction{&decoded[1], header + 4}};
	const std::array bodyRows{NativeBlockInstruction{&decoded[2], body}, NativeBlockInstruction{&decoded[3], body + 4}};
	const std::array initialRows{NativeBlockInstruction{&decoded[4], preheader}, NativeBlockInstruction{&decoded[5], preheader + 4},
		NativeBlockInstruction{&decoded[6], preheader + 8}};
	const std::array otherRows{NativeBlockInstruction{&decoded[7], other}, NativeBlockInstruction{&decoded[8], other + 4}};
	const std::array sources{NativeBlockSource{headRows}, NativeBlockSource{bodyRows}, NativeBlockSource{initialRows}, NativeBlockSource{otherRows}};
	for (const bool conflict : {false, true}) {
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(std::span(sources).first(conflict ? 4 : 3), uses);
		const auto blocks = region.blocks();
		const auto& plan = std::get<NativeNumericPlan>(std::get<NativeArithmetic>(blocks[0].instructions[0].operation).strategy);
		if (conflict) {
			require(blocks[0].entryTypes.empty() && plan.action == NativeNumericAction::Kernel,
				"a later conflicting or unknown predecessor widens the complete cyclic proof before specialization");
		} else {
			require(blocks[0].entryTypes.size() == 2 && blocks[1].entryTypes.size() == 2
				&& blocks[0].provesEntryTo(1) && blocks[1].provesEntryTo(0) && blocks[2].provesEntryTo(0)
				&& plan.action == NativeNumericAction::Word && !plan.guardLeft && !plan.guardRight,
				"an out-of-order preheader establishes carried and invariant Integer proofs across a copied backedge");
			require(blocks[0].entryTypes[0].slot == 0 && blocks[0].entryTypes[1].slot == 1
				&& blocks[1].entryTypes[0].slot == 1 && blocks[1].entryTypes[1].slot == 2,
				"only consumed tag dependencies survive the cyclic copy, including the untouched invariant");
		}
	}
}

void nativeTableGuardProvesTheFollowingReceiver() {
	constexpr u32 pc = 0x6000;
	std::array decoded{
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(-1), .a = 1, .b = 0,
			.op = static_cast<u8>(OpCode::GETFIELD)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(-1), .a = 2, .b = 0, .c = 1,
			.op = static_cast<u8>(OpCode::GETFIELD)},
	};
	for (auto& row : decoded) { row.width = 1; row.baseCycles = BASE_CYCLES[row.op]; }
	const std::array source{NativeBlockInstruction{&decoded[0], pc}, NativeBlockInstruction{&decoded[1], pc + INSTRUCTION_BYTES}};
	const std::array sources{NativeBlockSource{source}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(sources, uses);
	const auto blocks = region.blocks();
	const auto& first = std::get<NativeTableAccess>(blocks[0].instructions[0].operation);
	const auto& second = std::get<NativeTableAccess>(blocks[0].instructions[1].operation);
	require(first.receiverCheck == NativeTagCheck::Dynamic && second.receiverCheck == NativeTagCheck::Proved
		&& blocks.size() == 1 && blocks[0].entryTypes.empty(),
		"a successful receiver guard is reused by the next field within the admitted sequence");
}

void tableIndexProofsFollowTheKeyAcrossEntries() {
	constexpr u32 firstPc = 0x6100, joinPc = 0x6120;
	struct Case {
		OpCode definition;
		NativeTableIndexType index;
		std::optional<ValueTag> tag;
	};
	const std::array cases{
		Case{OpCode::K1, NativeTableIndexType::Integer, ValueTag::Integer},
		Case{OpCode::LOADK, NativeTableIndexType::String, ValueTag::String},
		Case{OpCode::GETI, NativeTableIndexType::Table, ValueTag::Table},
		Case{OpCode::MOV, NativeTableIndexType::Dynamic, {}},
	};
	const std::array constants{NativeImageConstant{0, valueString(12)}, NativeImageConstant{1, valueNil()}};
	for (const auto& item : cases) for (const bool nil : {false, true}) {
		std::array decoded{
			DecodedInstruction{.a = 1, .op = static_cast<u8>(item.definition)},
			DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
			DecodedInstruction{.a = 4, .b = 1, .op = static_cast<u8>(OpCode::MOV)},
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(-1), .a = 0, .b = 4, .c = 2,
				.op = static_cast<u8>(OpCode::SETT)},
			DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(-1), .a = 3, .b = 0, .c = 4,
				.op = static_cast<u8>(OpCode::GETT)},
		};
		if (nil) decoded[3].c = -2;
		if (item.definition == OpCode::LOADK) decoded[0].setBx(0);
		if (item.definition == OpCode::GETI) {
			decoded[0].a = 5;
			decoded[0].b = decoded[0].c = 1;
		}
		for (auto& row : decoded) { row.width = 1; row.baseCycles = BASE_CYCLES[row.op]; }
		decoded[1].setBx(joinPc);
		const std::array first{NativeBlockInstruction{&decoded[0], firstPc}, NativeBlockInstruction{&decoded[1], firstPc + 4}};
		const std::array join{NativeBlockInstruction{&decoded[2], joinPc}, NativeBlockInstruction{&decoded[3], joinPc + 4},
			NativeBlockInstruction{&decoded[4], joinPc + 8}};
		const std::array sources{NativeBlockSource{first}, NativeBlockSource{join}};
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(sources, uses, true, {}, {.imageConstants = constants});
		int accesses = 0;
		for (const auto& block : region.blocks()) {
			if (block.firstPc == joinPc) {
				require(block.entryTypes.size() == static_cast<size_t>(item.tag.has_value())
					&& (!item.tag || (block.entryTypes[0].slot == 1 && block.entryTypes[0].tag == *item.tag)),
					"imported index proofs guard the source of the copied key at a public entry");
			}
			for (const auto& row : block.instructions) {
				if (row.pc != joinPc + 4 && row.pc != joinPc + 8) continue;
				const auto& op = std::get<NativeTableAccess>(row.operation);
				const bool write = row.pc == joinPc + 4;
				require(op.keyKind == NativeTableKey::Value && op.key == 4 && op.indexType == item.index
					&& (!write || !nil || op.store.nilValue == NativeNilValue::Nil),
					"both dynamic-key operations select the proved type without changing the key selector");
				const auto& exit = region.sideExits(block)[*row.slow];
				require(exit.exit == (write ? NativeBlockExit::WriteIndex : NativeBlockExit::ReadIndex)
					&& exit.operands.table.key == 4 && exit.currentPc == row.pc,
					"a specialized index still uses the original semantic continuation");
				++accesses;
			}
		}
		require(accesses == 2, "both table operations are present in the region");
	}
}

void dataflowPlansTableAndMemoryInputs() {
	constexpr u32 pc = 0x5300;
	std::array<DecodedInstruction, 7> decoded{};
	std::array<NativeBlockInstruction, 7> source;
	const std::array opcodes{OpCode::LOADK, OpCode::KFALSE, OpCode::K1, OpCode::LOADK, OpCode::JMP, OpCode::SETFIELD, OpCode::STORE_MEM};
	for (size_t index = 0; index < decoded.size(); ++index) {
		auto& instruction = decoded[index];
		instruction.op = static_cast<u8>(opcodes[index]);
		instruction.width = 1;
		instruction.baseCycles = BASE_CYCLES[instruction.op];
		source[index] = {&instruction, pc + static_cast<u32>(index) * INSTRUCTION_BYTES};
	}
	decoded[0].a = 7;
	decoded[1].a = 8;
	decoded[2].a = 9;
	decoded[3].a = 10;
	decoded[3].setBx(1);
	decoded[4].setBx(source[5].pc);
	decoded[5].a = 7;
	decoded[5].b = 2;
	decoded[5].c = 8;
	decoded[6].a = 10;
	decoded[6].b = 9;
	decoded[6].c = static_cast<i16>(MemoryAccessKind::F32LE);
	const std::span instructions(source);
	const std::array runs{NativeBlockSource{instructions.first(5)}, NativeBlockSource{instructions.last(2)}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(runs, uses);
	const auto blocks = region.blocks();
	const auto& table = std::get<NativeTableAccess>(blocks[1].instructions.front().operation);
	const auto& memory = std::get<NativeMemoryAccess>(blocks[1].instructions[1].operation);
	const auto& receiver = std::get<NativeConstantLoad>(blocks[0].instructions.front().operation);
	require(receiver.index == 0 && receiver.result == 7
		&& table.receiverCheck == NativeTagCheck::Dynamic
		&& table.store.nilValue == NativeNilValue::Present,
		"the table plan distinguishes a live constant bank load from an immediate with a proved tag");
	require(memory.addressCheck == NativeTagCheck::Proved && memory.store == NativeWordSource::Dynamic,
		"the memory plan receives the immediate address proof but no tag proof for the live constant value");
	std::ostringstream report;
	dumpNativeIr(report, region);
	const auto text = report.str();
	require(text.find("checked-own-field R7, K2") != std::string::npos && text.find("store-own-field %addr0 R8 receiver=guard value=present") != std::string::npos
		&& text.find("address=proved") != std::string::npos && text.find("source-word=dynamic") != std::string::npos
		&& text.find("terminal kind=") != std::string::npos,
		"the dump exposes store, address, value and continuation choices directly");
}

void rejectedReceiverDoesNotAdvertiseAFieldDatapath() {
	std::array decoded{
		DecodedInstruction{.op = static_cast<u8>(OpCode::KFALSE)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(1), .a = 1, .op = static_cast<u8>(OpCode::GETFIELD)},
	};
	for (auto& row : decoded) { row.width = 1; row.baseCycles = BASE_CYCLES[row.op]; }
	const std::array source{NativeBlockInstruction{&decoded[0], 0x5400}, NativeBlockInstruction{&decoded[1], 0x5404}};
	NativeRegisterUses uses;
	const std::array runs{NativeBlockSource{source}};
	NativeIrRegion region;
	region.build(runs, uses);
	std::ostringstream report;
	dumpNativeIr(report, region);
	const auto text = report.str();
	require(text.find("table-semantic R0 K0 receiver=rejected miss=e") != std::string::npos
		&& text.find("checked-own-field") == std::string::npos,
		"an operation that always leaves has no emitted checked address");
}

void dumpDistinguishesFoldedEdgesFromPublicEntries() {
	constexpr u32 pc = 0x5500, branchPc = pc + 8, fallthrough = branchPc + 8, taken = pc + 32;
	std::array decoded{
		DecodedInstruction{.a = 7},
		DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
		DecodedInstruction{.a = 7, .op = static_cast<u8>(OpCode::JMPIF)},
		DecodedInstruction{.op = static_cast<u8>(OpCode::K1)},
		DecodedInstruction{.op = static_cast<u8>(OpCode::HALT)},
	};
	for (auto& row : decoded) { row.width = 1; row.baseCycles = BASE_CYCLES[row.op]; }
	decoded[1].setBx(branchPc);
	decoded[2].setBx(taken);
	decoded[2].width = 2;
	const std::array entry{NativeBlockInstruction{&decoded[0], pc}, NativeBlockInstruction{&decoded[1], pc + 4}};
	const std::array condition{NativeBlockInstruction{&decoded[2], branchPc}};
	const std::array left{NativeBlockInstruction{&decoded[3], fallthrough}, NativeBlockInstruction{&decoded[4], fallthrough + 4}};
	const std::array right{NativeBlockInstruction{&decoded[3], taken}, NativeBlockInstruction{&decoded[4], taken + 4}};
	const std::array sources{NativeBlockSource{entry}, NativeBlockSource{condition}, NativeBlockSource{left}, NativeBlockSource{right}};
	for (const bool truthy : {false, true}) {
		decoded[0].op = static_cast<u8>(truthy ? OpCode::KTRUE : OpCode::KFALSE);
		decoded[0].baseCycles = BASE_CYCLES[decoded[0].op];
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(sources, uses);
		const auto blocks = region.blocks();
		const auto& branch = blocks[1];
		const size_t chosen = truthy ? 3 : 2, discarded = truthy ? 2 : 3;
		const auto& jump = std::get<NativeJump>(branch.instructions.front().operation);
		const u32 destination = truthy ? taken : fallthrough;
		const auto replays = region.admissionReplays();
		require(jump.target == destination && branch.terminal.nextPc == destination
			&& branch.successors == std::array<size_t, 2>{chosen, blocks.size()}
			&& !branch.taken && region.sideExits(branch).empty(),
			"the proven WIDE branch has exactly the selected destination and no conditional exit");
		require(branch.entryTypes.size() == 1 && branch.entryTypes[0].slot == 7
			&& branch.entryTypes[0].tag == (truthy ? ValueTag::True : ValueTag::False) && blocks[0].provesEntryTo(1),
			"an independently entered branch still checks the proof that selected its jump");
		require(!branch.edgeReplay[0] && !branch.edgeReplay[1] && replays.size() == blocks.size(),
			"a successor without entry assumptions needs no linked admission replay");
		require(branch.terminal.currentPc == branchPc && branch.terminal.lastPc == branchPc + 4
			&& branch.terminal.cycles == decoded[2].baseCycles,
			"the selected edge retains the completed WIDE branch and its full charge");
		std::ostringstream report;
		dumpNativeIr(report, region);
		const auto text = report.str();
		require(text.find("edge b" + std::to_string(chosen)) != std::string::npos
			&& text.find("edge b" + std::to_string(discarded)) == std::string::npos
			&& text.find("block b" + std::to_string(discarded) + " pc=") != std::string::npos,
			"folding removes the dead edge from the plan, not its independent entry");
	}
}

void dumpReportsSelectedBuiltinAndVarargPaths() {
	constexpr u32 pc = 0x5600;
	std::array decoded{
		DecodedInstruction{.a = 7, .b = 1, .op = static_cast<u8>(OpCode::VARARG)},
		DecodedInstruction{.a = 3, .b = 3, .c = 2, .op = static_cast<u8>(OpCode::CALL)},
		DecodedInstruction{.op = static_cast<u8>(OpCode::HALT)},
	};
	for (auto& row : decoded) { row.width = 1; row.baseCycles = BASE_CYCLES[row.op]; }
	const std::array entry{NativeBlockInstruction{&decoded[0], pc}, NativeBlockInstruction{&decoded[1], pc + 4}};
	const std::array after{NativeBlockInstruction{&decoded[2], pc + 8}};
	const std::array sources{NativeBlockSource{entry}, NativeBlockSource{after}};
	NativeRegisterUses uses;
	NativeIrRegion eligible;
	eligible.build(sources, uses, true);
	const auto& block = eligible.blocks().front();
	require(block.instructions.size() == 2 && !block.instructions.front().slow && block.completedCall,
		"a no-result VARARG has no exit and an eligible CALL has a returning builtin arm");
	std::ostringstream eligibleReport;
	dumpNativeIr(eligibleReport, eligible);
	const auto text = eligibleReport.str();
	require(text.find("vararg no-results\n") != std::string::npos
		&& text.find("builtin-tag=guard completed-call=e" + std::to_string(*block.completedCall)) != std::string::npos,
		"the dump reports the empty placement and names the actual returning builtin arm");
	decoded[0].op = static_cast<u8>(OpCode::K1);
	decoded[0].a = decoded[1].a;
	decoded[0].baseCycles = BASE_CYCLES[decoded[0].op];
	NativeIrRegion rejected;
	rejected.build(sources, uses, true);
	const auto& fallback = rejected.blocks().front();
	require(!fallback.completedCall && std::get<NativeCallSite>(fallback.instructions.back().operation).calleeCheck
		== NativeTagCheck::Rejected, "the proved integer callee prevents emitting the builtin arm");
	std::ostringstream rejectedReport;
	dumpNativeIr(rejectedReport, rejected);
	require(rejectedReport.str().find("builtin-tag=") == std::string::npos
		&& rejectedReport.str().find("completed-call=") == std::string::npos,
		"a rejected builtin candidate is not printed as an emitted fast path");
}

void recordPlanUsesTypedEntriesAndFullRomWords() {
	DecodedInstruction allocation{.c = 2, .op = static_cast<u8>(OpCode::NEWT)};
	DecodedInstruction first{.payload = DecodedInstruction::Payload::tableSlot(-1), .c = -1, .op = static_cast<u8>(OpCode::SETFIELD)};
	DecodedInstruction last{.payload = DecodedInstruction::Payload::tableSlot(-1), .b = 1, .c = 70, .op = static_cast<u8>(OpCode::SETFIELD)};
	allocation.width = first.width = 1;
	last.width = 2;
	for (auto* instruction : {&allocation, &first, &last}) instruction->baseCycles = BASE_CYCLES[instruction->op];
	constexpr u32 page = 0x1000;
	const std::array constants{NativeImageConstant{0, valueString(0x1000)}, NativeImageConstant{1, valueString(0x1010)}};
	for (const u32 start : {page, page + MAPPED_PAGE_BYTE_SIZE - 3 * INSTRUCTION_BYTES}) {
		const std::array head{NativeBlockInstruction{&allocation, start}};
		const std::array fields{NativeBlockInstruction{&first, start + INSTRUCTION_BYTES},
			NativeBlockInstruction{&last, start + 2 * INSTRUCTION_BYTES}};
		// Publish out of address order to exercise the typed entry directory.
		const std::array sources{NativeBlockSource{fields}, NativeBlockSource{head}};
		NativeRegisterUses uses;
		NativeIrRegion writable;
		writable.build(sources, uses, true);
		require(writable.recordPlans().empty(), "writable code never owns a record recipe");
		NativeIrRegion readonly;
		readonly.build(sources, uses, true, {.immutableSource = true}, {.imageConstants = constants});
		const auto& entry = readonly.blocks().back();
		const auto& allocation = std::get<NativeTableAllocation>(entry.instructions.back().operation);
		const auto* recipe = allocation.record ? &readonly.recordPlans()[*allocation.record] : nullptr;
		if (start != page) {
			require(!recipe, "a WIDE body must also belong to the captured immutable page");
			continue;
		}
		require(recipe && recipe->count == 2 && recipe->requiredSlots == 71
			&& recipe->keys[0] == 0x1000 && recipe->keys[1] == 0x1010 && recipe->operands[0] == -1 && recipe->operands[1] == 70
			&& recipe->lastInstructionPc == start + 2 * INSTRUCTION_BYTES && recipe->lastWordPc == start + 3 * INSTRUCTION_BYTES
			&& recipe->nextPc == start + 4 * INSTRUCTION_BYTES && entry.sourceWords == 4,
			"the typed plan preserves operands, guest positions and complete source coverage");
		require(readonly.blocks()[0].firstPc == fields[0].pc && readonly.blocks()[0].instructions[1].pc == fields[1].pc,
			"the ordinary field sequence retains each semantic instruction and its precise exit");
		std::ostringstream report;
		dumpNativeIr(report, readonly);
		require(report.str().find("allocate-record {S4096=K0, S4112=R70}") != std::string::npos,
			"the fused constructor recipe is visible in the IR beside ordinary field entries");
	}
}

void registerUses() {
	std::array first{NativeInstruction(NativeLiteral{1, valueInteger(0)})};
	std::array left{NativeInstruction(NativeClearSlots{10, 2})};
	std::array right{NativeInstruction(NativeLiteral{11, valueInteger(0)})};
	std::array join{NativeInstruction(NativeArithmetic{8, 10, 12, OpCode::ADD, NativeArithmeticHint{}})};
	std::array blocks{
		NativeIrBlock{.instructions = first, .successors = {1, 2}}, NativeIrBlock{.instructions = left, .successors = {3, 3}},
		NativeIrBlock{.instructions = right, .successors = {3, 4}}, NativeIrBlock{.instructions = join, .successors = {4, 4}},
	};
	NativeRegisterUses uses;
	NativeBackwardFlow flow;
	flow.reset(blocks, [](const auto& block) { return block.successors; });
	uses.analyze(blocks, flow);
	require(uses.entryReads(0, 10) && !uses.entryReads(1, 10) && uses.entryReads(2, 10)
		&& uses.entryReads(1, 12) && uses.entryReads(3, 10) && !uses.entryReads(3, 11),
		"entry liveness follows both edges but excludes values overwritten before they are read");

	blocks[3].successors = {0, 0};
	flow.reset(blocks, [](const auto& block) { return block.successors; });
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
	instructions[5] = NativeInstruction(NativeMemoryAccess{15, 16, 12u, MemoryAccessKind::Word, NativeMemoryMode::StoreWords, 3});
	instructions[6] = NativeInstruction(NativeClosure{{65537u, 1, CLOSURE_ADDRESS_REGISTER_FLAG}});
	instructions[63] = NativeInstruction(NativeLiteral{10, valueInteger(0)});
	blocks[0].instructions = instructions;
	uses.beginBlock(blocks[0], instructions.size());
	constexpr int never = std::numeric_limits<int>::max();
	require(uses.nextUse(1, 10) == 1 && uses.nextUse(2, 10) == 0 && uses.nextUse(3, 10) == 1,
		"next use counts both reads and overwrites");
	require(uses.guestUse(2, 10).distance == 0 && uses.guestUse(3, 10).distance == never && uses.guestUse(5, 17).distance == 0,
		"an overwrite kills ordinary uses of the previous definition; a range read consumes it");
	require(uses.nextUse(3, 11) == 1 && uses.nextUse(3, 12) == never,
		"LOADNIL overwrites exactly its supplied range");
	require(uses.nextUse(5, 14) == never && uses.nextUse(5, 15) == 0 && uses.nextUse(5, 16) == 0
		&& uses.nextUse(5, 17) == 0 && uses.nextUse(5, 18) == never,
		"word-store liveness includes the exact source range and an aliased address");
	require(uses.nextUse(6, 65537) == 0 && uses.nextUse(6, 1) == 0 && uses.nextUse(6, 65538) == never,
		"register-address CLOSURE reads the complete Bx slot and independently defines its result");
	require(uses.nextUse(62, 10) == 1 && uses.nextUse(63, 10) == 0 && uses.nextUse(64, 10) == never,
		"next use includes the final instruction in a full block");

	std::array consumers{
		NativeInstruction(NativeComparison{10, 11, OpCode::EQ, true, NativeTaggedEquality{ValueTag::Nil, true}}),
		NativeInstruction(NativeNot{11, 11}),
		NativeInstruction(NativeMove{11, 12, ValueMoveKind::Copy}),
		NativeInstruction(NativeComparison{10, 11, OpCode::LT, true, NativeComparisonStrategy::LeftInteger}),
		NativeInstruction(NativeMove{12, 11, ValueMoveKind::Copy, ValueTag::Float}),
	};
	blocks[0].instructions = consumers;
	uses.beginBlock(blocks[0], consumers.size());
	require(uses.nextOperandDemand(0, 11) == NativeOperandDemand::Tag
		&& uses.nextOperandDemand(0, 10) == NativeOperandDemand::None,
		"equality against a proven nil consumes only the other operand's tag");
	require(uses.nextOperandDemand(1, 11) == NativeOperandDemand::Tag
		&& uses.nextOperandDemand(2, 11) == NativeOperandDemand::None
		&& uses.nextOperandDemand(2, 12) == NativeOperandDemand::Value,
		"an aliased NOT reads its input tag; a copy consumes its input but not the old destination");
	require(uses.nextOperandDemand(3, 10) == NativeOperandDemand::Payload
		&& uses.nextOperandDemand(3, 11) == NativeOperandDemand::Value
		&& uses.nextOperandDemand(4, 11) == NativeOperandDemand::Payload,
		"typed consumers use the payload alone; a mixed comparison still needs the dynamic operand tag");
}

void knownFaultEndsOnlyTheNativePath() {
	constexpr u32 pc = 0x5800, target = 0x5810, independent = 0x5820;
	std::array decoded{
		DecodedInstruction{.op = static_cast<u8>(OpCode::KFALSE)},
		DecodedInstruction{.op = static_cast<u8>(OpCode::JMP)},
		DecodedInstruction{.a = 1, .op = static_cast<u8>(OpCode::K1)},
		DecodedInstruction{.a = 2, .c = 1, .op = static_cast<u8>(OpCode::ADD)},
		DecodedInstruction{.a = 3, .b = 1, .op = static_cast<u8>(OpCode::LEN)},
		DecodedInstruction{.op = static_cast<u8>(OpCode::HALT)},
	};
	for (auto& row : decoded) { row.width = 1; row.baseCycles = BASE_CYCLES[row.op]; }
	decoded[1].setBx(target);
	decoded[3].width = 2;
	const std::array from{NativeBlockInstruction{&decoded[0], pc}, NativeBlockInstruction{&decoded[1], pc + 4}};
	const std::array body{NativeBlockInstruction{&decoded[2], target}, NativeBlockInstruction{&decoded[3], target + 4},
		NativeBlockInstruction{&decoded[4], target + 12}};
	const std::array publicEntry{NativeBlockInstruction{&decoded[5], independent}};
	const std::array sources{NativeBlockSource{from}, NativeBlockSource{body}, NativeBlockSource{publicEntry}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(sources, uses);
	const auto blocks = region.blocks();
	const auto& fault = blocks[1];
	require(blocks.size() == 3 && blocks[0].provesEntryTo(1) && fault.entryTypes.size() == 1
		&& fault.entryTypes[0].slot == 0 && fault.entryTypes[0].tag == ValueTag::False,
		"the fault consumes the incoming tag proof and its separately callable entry still admits it");
	require(fault.instructions.size() == 2 && std::holds_alternative<NativeInvalidOperand>(fault.instructions.back().operation)
		&& region.sideExits(fault).empty() && fault.successors == std::array<size_t, 2>{blocks.size(), blocks.size()}
		&& fault.terminal.exit == NativeBlockExit::InvalidOperand && fault.terminal.currentPc == target + 4
		&& fault.terminal.lastPc == target + 8 && fault.terminal.nextPc == target + 12
		&& fault.terminal.cycles == decoded[2].baseCycles + decoded[3].baseCycles
		&& fault.terminal.top.extent() == 2 && fault.sourceWords == 4 && blocks[2].firstPc == independent,
		"the fault is the only terminal: the dead LEN cannot add an exit, charge or top, and source dependencies stay intact");

	// Recording the fault stops at the faulting instruction. An independent
	// trace starting at the ADD's block does not inherit KFALSE from outside.
	const std::array faultPath{NativeBlockSource{from}, NativeBlockSource{std::span(body).first<2>()}};
	region.build(faultPath, uses, false, {}, {.link = NativeTraceLink::Interpreter});
	require(region.blocks().size() == 2 && region.blocks()[1].entry == NativeIrBlock::Local
		&& !region.blocks()[1].traceExit && region.blocks()[1].terminal.exit == NativeBlockExit::InvalidOperand,
		"a recorded fault ends the private path without an exit for an unissued branch");
	decoded[4].op = u8(OpCode::JMPIF);
	decoded[4].setBx(independent + 16);
	region.build(std::span(sources).subspan(1), uses, false, {}, {.link = NativeTraceLink::Interpreter});
	require(region.blocks()[0].firstPc == target && region.blocks()[0].entry == NativeIrBlock::Public
		&& region.blocks()[0].traceExit == 1 && region.blocks()[1].entry == NativeIrBlock::Local,
		"a fresh trace can pass the ADD and guard the observed fallthrough without borrowing the earlier tag");
}

void knownFaultEndsTheFieldAddressLifetime() {
	std::array decoded{
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(1), .a = 2, .op = static_cast<u8>(OpCode::GETFIELD)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(1), .a = 3, .op = static_cast<u8>(OpCode::GETFIELD)},
		DecodedInstruction{.a = 1, .op = static_cast<u8>(OpCode::KFALSE)},
		DecodedInstruction{.a = 4, .b = 1, .c = 2, .op = static_cast<u8>(OpCode::ADD)},
		DecodedInstruction{.payload = DecodedInstruction::Payload::tableSlot(1), .a = 5, .op = static_cast<u8>(OpCode::GETFIELD)},
	};
	std::array<NativeBlockInstruction, decoded.size()> rows;
	for (size_t row = 0; row < rows.size(); ++row) {
		decoded[row].width = 1;
		decoded[row].baseCycles = BASE_CYCLES[decoded[row].op];
		rows[row] = {&decoded[row], 0x5900 + static_cast<u32>(row) * INSTRUCTION_BYTES};
	}
	const std::array sources{NativeBlockSource{rows}};
	NativeRegisterUses uses;
	NativeIrRegion region;
	region.build(sources, uses);
	const auto& block = region.blocks().front();
	require(region.blocks().size() == 1 && block.instructions.size() == 4 && block.ownFieldAddresses.size() == 1
		&& block.ownFieldAddresses[0].lastUseRow == 1 && region.sideExits(block).size() == 2,
		"a checked address remains shared only through the last reachable consumer");
}

void imageLiteralsProveNativeComparisonTypes() {
	std::array<DecodedInstruction, 2> decoded{};
	decoded[0].op = static_cast<u8>(OpCode::LOADK);
	decoded[0].setBx(23);
	decoded[1].op = static_cast<u8>(OpCode::LT);
	decoded[1].c = -1;
	for (auto& instruction : decoded) {
		instruction.width = 1;
		instruction.baseCycles = BASE_CYCLES[instruction.op];
	}
	const std::array rows{NativeBlockInstruction{&decoded[0], 0x1000}, NativeBlockInstruction{&decoded[1], 0x1004}};
	const std::array sources{NativeBlockSource{rows}};
	const auto verify = [&](std::span<const NativeImageConstant> constants, NativeComparisonStrategy expected) {
		NativeRegisterUses uses;
		NativeIrRegion region;
		region.build(sources, uses, false, {}, {.imageConstants = constants});
		const auto instructions = region.blocks().front().instructions;
		require(std::get<NativeComparisonStrategy>(std::get<NativeComparison>(instructions[1].operation).strategy) == expected,
			"only the owning image's literal tags establish a direct native comparison");
		if (const auto loaded = nativeImageConstant(constants, 23))
			require(std::get<NativeLiteral>(instructions[0].operation).value == *loaded,
				"a fixed LOADK becomes a literal before lowering");
	};
	verify({}, NativeComparisonStrategy::Kernel);
	const std::array words{NativeImageConstant{0, valueInteger(-9)}, NativeImageConstant{23, valueInteger(-12)}};
	verify(words, NativeComparisonStrategy::Word);
	verify(std::span(words).first(1), NativeComparisonStrategy::RightInteger);
	verify(std::span(words).last(1), NativeComparisonStrategy::LeftInteger);
	const std::array floats{NativeImageConstant{0, valueFloat(0.5f)}, NativeImageConstant{23, valueFloat(1.5f)}};
	verify(floats, NativeComparisonStrategy::Float);
	decoded[1].op = static_cast<u8>(OpCode::EQ);
	decoded[1].baseCycles = BASE_CYCLES[decoded[1].op];
	for (const auto tag : {ValueTag::Nil, ValueTag::False, ValueTag::True, ValueTag::String,
			ValueTag::Table, ValueTag::Closure, ValueTag::BuiltinFunction, ValueTag::Thread}) {
		for (bool knownLeft : {false, true}) {
			const std::array constant{NativeImageConstant{knownLeft ? 23u : 0u, valueFromTag(tag, 0x1234)}};
			NativeRegisterUses uses;
			NativeIrRegion region;
			region.build(sources, uses, false, {}, {.imageConstants = constant});
			const auto& op = std::get<NativeComparison>(region.blocks().front().instructions[1].operation);
			const auto& plan = std::get<NativeTaggedEquality>(op.strategy);
			require(plan.tag == tag && plan.knownLeft == knownLeft, "equality consumes the proven nonnumeric operand");
		}
	}
}

void fixedWindowCountsOnlyAdmittedAccesses() {
	struct Case { OpCode op; u16 a; i16 b, c; bool cpuOwned; u32 slots; };
	const std::array cases{
		Case{OpCode::MOV, 0, 31, 0, true, 32},
		Case{OpCode::LOADNIL, 31, 0, 0, true, 0},
		Case{OpCode::LOADNIL, 5, 4, 0, true, 9},
		Case{OpCode::SELF, 5, 2, 40, true, 7},
		Case{OpCode::STORE_MEM_WORDS, 31, 2, 0, true, 3},
		Case{OpCode::STORE_MEM_WORDS, 5, 2, 4, true, 9},
		Case{OpCode::VARARG, 31, 0, 0, true, 0},
		Case{OpCode::VARARG, 31, 5, 0, true, 0},
		Case{OpCode::CONCAT, 31, 21, 22, true, 32},
		Case{OpCode::RET, 31, 9, 0, true, 0},
		Case{OpCode::CALL, 9, 7, 9, true, 10},
		Case{OpCode::CALL, 9, 3, 2, true, 12},
		Case{OpCode::CALL, 9, 3, 2, false, 0},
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
	try {
		numericPlans();
		widenedNumericSitesHaveOnlyAnOperandFaultCheckpoint();
		fieldChainHasAnExplicitResumePoint();
		fieldSelectionPreservesColdCodeAndContinuation();
		distinctFieldValuesSurviveCopiesAndSlotReuse();
		capturedOperandsShareOnlyLocalProofs();
		rangeWritesAndMethodCopiesDefineValues();
		guestDefinitionsEndAtUsesAndRealSnapshots();
		loopInputsFollowCopiesAcrossBlocks();
		recordedLoopForwardsThePreviousFieldStore();
		loopParametersHaveDistinctPublicInputsAndPrivateArguments();
		nestedFieldsShareOnlyTheCheckedAddress();
		fieldAddressRangesSurviveWorkspaceGrowth();
		fieldAddressesStopAtDefinitionsAndEffects();
		fieldAddressRetentionIsBoundedByLifetime();
		feedbackDoesNotDependOnStoreAdjacency();
		countedWordStoreProof();
		loadAlignmentFollowsTheAddressValue();
		decodedFieldsBecomeOperationsAndEffects();
		undefinedMoveKindDoesNotBecomeANumericWordMove();
		successorsImportLogicalTypesBeforeLowering();
		admissionReplaysPreserveTheExactFusedPredecessor();
		onlyConsumedEntryProofsSurviveCopies();
		gcBarrierPlansFollowProvedValueTypes();
		forwardJoinMeetsTagsNotValues();
		rootLoopProofsIncludeEveryBackedge();
		loopProofsFlowThroughCopiesAndConflictingPredecessors();
		nativeTableGuardProvesTheFollowingReceiver();
		tableIndexProofsFollowTheKeyAcrossEntries();
		dataflowPlansTableAndMemoryInputs();
		rejectedReceiverDoesNotAdvertiseAFieldDatapath();
		dumpDistinguishesFoldedEdgesFromPublicEntries();
		dumpReportsSelectedBuiltinAndVarargPaths();
		recordPlanUsesTypedEntriesAndFullRomWords();
		registerUses();
		knownFaultEndsOnlyTheNativePath();
		knownFaultEndsTheFieldAddressLifetime();
		imageLiteralsProveNativeComparisonTypes();
		fixedWindowCountsOnlyAdmittedAccesses();
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
