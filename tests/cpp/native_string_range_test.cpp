#include "common/endian.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/compiler.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/model.h"
#include "support/cartridge_fixture.h"

#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool ok, const char* message) {
	if (!ok) throw std::runtime_error(message);
}

void sliceEdges(bool commute) {
	constexpr u32 record = 0x40;
	std::array<std::array<u8, 128>, 3> rom{};
	for (size_t i = 0; i < rom.size(); ++i) {
		writeLE32(rom[i].data() + record + BLUA32_STRING_LENGTH_OFFSET, 3);
		rom[i][record + BLUA32_STRING_RECORD_HEADER_SIZE + i] = 0xff;
	}
	Memory memory(MemoryInit{std::span<const u8>(rom[0]), test::cartridgeSlots(rom[1], rom[2])}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace space(memory); CPU cpu(memory, irq, space);
	auto& strings = cpu.stringPool();
	const auto key = strings.intern("alias"); // Identity, not the method's spelling.
	const auto byte = strings.intern(std::string_view("\xff", 1));
	const auto text = valueString(strings.intern(std::string_view("x\0\xff", 3)));
	const auto sub = valueBuiltinFunction(BuiltinFunctionId::StringSub);
	auto lib = cpu.createTable(0, 4);
	const auto node = lib.setStringKey(key, sub);
	cpu.gcHeap().stringIndexTable = valueTable(lib.address());
	const std::array probes{NativePrototypeProbe{{lib.hashSlots(), u32(node)}, 0, ValueTag::BuiltinFunction, false, ValueTag::String}};
	const std::array literals{NativeImageConstant{0, valueString(key)}, NativeImageConstant{1, valueString(byte), 255}};
	const NativeCompileSpecializations specs{.imageConstants = literals, .link = NativeTraceLink::Interpreter, .prototypeProbes = probes};
	const NativeCodeBindings bindings(memory, strings, &cpu);
	std::array rows{
		DecodedInstruction{.a = 3, .b = 0, .c = 0, .op = u8(OpCode::SELF)},
		DecodedInstruction{.a = 3, .b = 4, .c = 2, .op = u8(OpCode::CALL)},
		DecodedInstruction{.a = 7, .b = 3, .op = u8(OpCode::MOV)},
		DecodedInstruction{.a = 8, .op = u8(OpCode::LOADK)},
		DecodedInstruction{.a = 0, .b = i16(commute ? 8 : 7), .c = i16(commute ? 7 : 8), .op = u8(OpCode::EQ)},
	};
	rows[3].setBx(1);
	std::array<NativeBlockInstruction, rows.size()> code;
	u32 pc = 0x33ec; // The WIDE LOADK head and operand straddle the decoded page.
	int charge = BUILTIN_CYCLES[size_t(BuiltinFunctionId::StringSub)];
	for (size_t i = 0; i < rows.size(); ++i) {
		rows[i].width = i == 1 || i == 3 ? 2 : 1;
		rows[i].baseCycles = BASE_CYCLES[rows[i].op];
		code[i] = {&rows[i], pc};
		pc += rows[i].width * INSTRUCTION_BYTES; charge += rows[i].baseCycles;
	}
	code[0].observation.index = NativeTraceObservation::Prototype | 1;
	code[1].observation.index = u16(StringBacking::Ram);
	DecodedInstruction skipped{.op = u8(OpCode::K1), .width = 1};
	std::array sources{NativeBlockSource{code, &skipped, 0, NativePairedJump::Decoded, {3, 10}, 2}};
	NativeCompiler compiler;
	auto blocks = compiler.compile(sources, bindings, {}, specs);
	ValueSlots regs(10), pool(2); pool.set(0, valueString(key)); pool.set(1, valueString(byte));
	regs.set(0, text);
	NativeBlockRunState state{.constants = pool.view(), .heap = &cpu.gcHeap()};
	auto run = [&](Value a, Value b, int grant = 100) {
		regs.set(5, a); regs.set(6, b);
		state.remainingCycles = grant; state.registerTop = 7;
		return blocks.front()->run(regs.view(), state);
	};
	for (int pos : {1, 2, 3}) {
		auto* exit = run(valueInteger(pos), valueInteger(pos));
		require(exit->exit == NativeBlockExit::Continue && exit->nextPc == pc + (pos == 3 ? INSTRUCTION_BYTES : 0)
			&& state.remainingCycles == 100 - charge && exit->top.resolve(7) == 9, "live byte, both outcomes, full CALL-through-EQ tariff/top");
	}
	// Same offset in both sockets, with the selected bank left at its reset
	// value. The String ID, not the live bus selector, chooses the bytes.
	const std::array<StringId, 3> ids{record, romStringId(CART_ROM_BASE + record, 0), romStringId(CART_ROM_BASE + record, 1)};
	for (size_t i = 0; i < ids.size(); ++i) {
		code[1].observation.index = u16(stringIdBacking(ids[i]));
		auto fromRom = compiler.compile(sources, bindings, {}, specs);
		regs.set(0, valueString(ids[i]));
		for (u32 j = 0; j < 3; ++j) {
			regs.set(5, valueInteger(j + 1)); regs.set(6, valueInteger(j + 1));
			state.remainingCycles = 100;
			const auto* edge = fromRom.front()->run(regs.view(), state);
			require(edge->exit == NativeBlockExit::Continue && edge->nextPc == pc + (j == i ? INSTRUCTION_BYTES : 0)
				&& state.remainingCycles == 100 - charge, "byte load uses the recorded physical String backing");
		}
		regs.set(0, text); state.remainingCycles = 100;
		require(fromRom.front()->run(regs.view(), state)->nextPc == code[1].pc, "a different backing replays the original CALL");
	}
	code[1].observation.index = u16(StringBacking::Ram);
	auto callReplay = [&](const NativeBlockExitSite* edge, int grant = 100) {
		return edge->exit == NativeBlockExit::ScalarBoundary && edge->nextPc == code[1].pc
			&& state.remainingCycles == grant - rows[0].baseCycles && regs.get(4) == text;
	};
	for (auto [a, b] : {std::pair{0, 0}, {-1,-1}, {4,4}, {1,3}})
		require(callReplay(run(valueInteger(a), valueInteger(b))), "general Lua range starts at unpaid CALL with the original receiver");
	require(callReplay(run(valueFloat(2), valueInteger(2))), "numeric conversion is owned by the real builtin");
	const int shortGrant = charge - rows.back().baseCycles;
	const auto* unfunded = run(valueInteger(3), valueInteger(3), shortGrant);
	require(callReplay(unfunded, shortGrant) && !unfunded->link.guard, "a suspended real String is not a recordable type alternative");

	auto replacement = cpu.createTable(0, 4);
	const auto other = valueBuiltinFunction(BuiltinFunctionId::StringByte);
	replacement.setStringKey(key, other);
	cpu.gcHeap().stringIndexTable = valueTable(replacement.address());
	const auto* changed = run(valueInteger(1), valueInteger(1));
	require(callReplay(changed) && changed->link.guard && regs.get(3) == other, "an alternate callee can record from its own CALL snapshot");
	cpu.gcHeap().stringIndexTable = valueFromTag(ValueTag::Nil, 123); regs.set(4, valueInteger(999));
	auto* edge = run(valueInteger(1), valueInteger(1));
	require(edge->exit == NativeBlockExit::ScalarBoundary && edge->nextPc == code[0].pc && state.remainingCycles == 100
		&& regs.get(4) == valueInteger(999), "failed SELF has not committed its argument slot or read a nil payload");
	cpu.gcHeap().stringIndexTable = valueTable(lib.address());
	const std::array split{NativeBlockSource{std::span(code).first(1)},
		NativeBlockSource{std::span(code).subspan(1), &skipped, 0, NativePairedJump::Decoded, {3, 10}, 1}};
	auto linked = compiler.compile(split, bindings, {}, specs);
	for (int pos : {1, 0}) {
		regs.set(5, valueInteger(pos)); regs.set(6, valueInteger(pos));
		state.remainingCycles = pos ? shortGrant : 100;
		const auto* miss = linked.front()->run(regs.view(), state);
		require(miss->exit == NativeBlockExit::ScalarBoundary && miss->nextPc == code[1].pc
			&& miss->operands.replay.hasCompletedInstruction && miss->currentPc == code[0].pc && miss->lastPc == code[0].pc,
			"both the observer/credit and type exits keep the preceding block's completed PC");
	}
	sources[0].deadAfter.first = 4;
	auto escaping = compiler.compile(sources, bindings, {}, specs);
	state.remainingCycles = 100;
	require(escaping.front()->run(regs.view(), state)->exit == NativeBlockExit::Call && regs.get(3) == sub,
		"a result live on either arm needs the allocating CALL");
	cpu.requestNonMaskableInterrupt();
	require(callReplay(run(valueInteger(1), valueInteger(1))), "pending NMI observes the real builtin completion");
}

void absentField() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace space(memory); CPU cpu(memory, irq, space);
	auto t = cpu.createTable(0, 4), meta = cpu.createTable(0, 2);
	const auto key = cpu.stringPool().intern("optional");
	const std::array names{NativeImageConstant{0, valueString(key)}};
	const std::array probes{NativePrototypeProbe{.hit = {}, .tag = ValueTag::Nil}};
	DecodedInstruction d{.a = 1, .b = 0, .op = u8(OpCode::GETFIELD), .width = 1};
	d.baseCycles = BASE_CYCLES[d.op];
	std::array code{NativeBlockInstruction{&d, 0x4000, {NativeTraceObservation::Prototype | 1}}};
	const std::array sources{NativeBlockSource{code}};
	const NativeCompileSpecializations specs{.imageConstants = names, .link = NativeTraceLink::Interpreter, .prototypeProbes = probes};
	auto blocks = NativeCompiler{}.compile(sources, NativeCodeBindings(memory, cpu.stringPool(), &cpu), {}, specs);
	ValueSlots regs(2), pool(1); pool.set(0, valueString(key)); regs.set(0, valueTable(t.address()));
	NativeBlockRunState state{.constants = pool.view(), .heap = &cpu.gcHeap()};
	const auto run = [&] { regs.set(1, valueInteger(17)); state.remainingCycles = 100; return blocks.front()->run(regs.view(), state); };
	require(run()->nextPc == 0x4004 && isNil(regs.get(1)), "absent raw field is nil without leaving generated code");
	t.setStringKey(key, valueInteger(42));
	require(run()->nextPc == 0x4000 && regs.get(1) == valueInteger(17) && state.remainingCycles == 100, "insertion invalidates the absence proof before GETFIELD");
	t.setStringKey(key, valueNil());
	require(run()->nextPc == 0x4004 && isNil(regs.get(1)), "a tombstone is absent");
	meta.setStringKey(cpu.gcHeap().indexKey, valueTable(cpu.createTable().address()));
	t.setMetatableAddress(meta.address());
	require(run()->nextPc == 0x4000 && regs.get(1) == valueInteger(17), "installing __index reissues the lookup");
}
} // namespace

int main() {
	try { sliceEdges(false); sliceEdges(true); absentField(); }
	catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
}
