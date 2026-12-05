#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/jit/compiler.h"
#include "machine/cpu/jit/runtime/execution.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/devices/irq/controller.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"

#include <algorithm>
#include <array>
#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

constexpr u32 root = 8, child = DECODED_PAGE_WORDS;
constexpr u32 capacity = 32, stackEnd = 1 + capacity;

test::Blua32TestRom program() {
	test::Blua32TestImage image;
	image.text.resize(2 * MAPPED_PAGE_BYTE_SIZE);
	image.globalNames = {"value"};
	const auto emit = [&](u32 word, OpCode op, u8 a = 0, u8 b = 0, u8 c = 0) {
		writeInstruction(image.text, word, u8(op), a, b, c);
	};
	emit(0, OpCode::WIDE); emit(1, OpCode::CLOSURE, 7); emit(2, OpCode::HALT); emit(3, OpCode::RET, 0, 1);
	emit(root, OpCode::GETI, 3, 2, 1);
	emit(root + 1, OpCode::K1, 4);
	emit(root + 2, OpCode::ADD, 3, 3, 4);
	emit(root + 3, OpCode::SETI, 2, 1, 3);
	emit(root + 4, OpCode::JMPIF, 1, 0, 1);
	emit(root + 5, OpCode::HALT);
	emit(root + 6, OpCode::K1, 5);
	emit(root + 7, OpCode::CALL, 0, 1, 2);
	emit(root + 8, OpCode::HALT);
	emit(root + 9, OpCode::RET, 0, 2);
	emit(child, OpCode::K1);
	emit(child + 1, OpCode::GETGL, capacity - 1);
	emit(child + 2, OpCode::LOAD_MEM, capacity - 2, 0, u8(MemoryAccessKind::U8));
	emit(child + 3, OpCode::NEWT, 1);
	emit(child + 4, OpCode::SETLIST, 1); // Variable input count needs a physical activation.
	emit(child + 5, OpCode::RET, 0, 2);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 8},
		{.firstWord = root, .wordCount = 10, .maxStack = 8}, {.firstWord = child, .wordCount = 6, .maxStack = capacity}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}};
	return test::encodeBlua32TestRom(RomImageDomain::System, image);
}

enum class Views { Retained, Unbound, ExceptionSlot };

void execute(const test::Blua32TestRom& rom, bool linked, u32 slots, Views views, int haltDepth, int incoming = 3) {
	Memory memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	cpu.reset();
	require(cpu.runUntilDepth(0, 100) == RunResult::Halted, "boot binds an ordinary Lua closure");
	cpu.clearHaltUntilIrq();
	if (haltDepth != -1) {
		auto state = cpu.captureRuntimeState();
		state.haltedUntilIrqThreadAddress = state.activeThreadAddress;
		state.haltedUntilIrqFrameDepth = haltDepth;
		cpu.restoreRuntimeState(state);
	}
	cpu.prepareSystemNativeCode();
	auto& thread = *cpu.activeThread();
	thread.resizeStack(slots);
	if (views != Views::ExceptionSlot) thread.reserveFrame(slots);
	if (views != Views::Unbound) thread.acquireFrame();
	auto& frame = *thread.currentFrame;
	auto table = cpu.createTable(1);
	table.setInteger(1, valueInteger(17));
	frame.registers.set(0, frame.registers.get(7));
	frame.registers.set(1, valueBool(true));
	frame.registers.set(2, valueTable(table.address()));
	frame.setTop(incoming);
	cpu.setGlobalByKey(cpu.stringPool().intern("value"), valueInteger(91));
	const auto pc = [&](u32 word) { return rom.textAddress + word * INSTRUCTION_BYTES; };
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[1], pc(linked ? root : root + 6));

	const auto row = [&](u32 word) {
		const auto at = pc(word);
		const auto* page = frame.executionImage->nativeCodeLookup->find(at, 0);
		return NativeBlockInstruction{&page->words[(at & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES], at};
	};
	const NativeCodeBindings bindings(memory, cpu.stringPool(), &cpu);
	const std::array prefix{row(root), row(root + 1), row(root + 2), row(root + 3), row(root + 4), row(root + 5)};
	const std::array prefixSources{NativeBlockSource{std::span(prefix).first(5)}, NativeBlockSource{std::span(prefix).last(1)}};
	const auto parent = NativeCompiler{}.compile(prefixSources, bindings, {}, {.link = NativeTraceLink::Interpreter});
	auto& exits = parent.front()->sideExits;
	auto guard = std::ranges::find_if(exits, [](const auto& exit) { return exit.link.guard; });
	require(guard != exits.end() && guard->nextPc == pc(root + 6), "the cold arm starts after the paid table write");

	const std::array body{row(root + 6), row(root + 7), row(child), row(child + 1), row(child + 2), row(child + 3), row(child + 4)};
	const std::array sideRuns{NativeBlockSource{std::span(body).first(2)}, NativeBlockSource{std::span(body).subspan(2), nullptr, 1}};
	const std::array frames{NativeInlineFramePlan{{rom.functionAddresses[2], pc(child), capacity, 0, 0},
		pc(root + 7), pc(root + 8), 0, 1, 1, 1}};
	const auto callee = NativeCompiler{}.compile(sideRuns, bindings, {}, {.inlineFrames = frames, .link = NativeTraceLink::Interpreter,
		.parentSnapshot = linked ? &guard->link.guard->snapshot : nullptr});
	if (linked) callee.front()->linkFrom(*guard);
	else {
		NativeBlockRunState standalone{.constants = frame.executionImage->constPool, .remainingCycles = 100, .registerTop = incoming};
		require(callee.front()->run(frame.registers, standalone)->exit == NativeBlockExit::ScalarBoundary
			&& standalone.remainingCycles == 100, "a standalone grant without a CPU frame bank cannot begin the inlined call path");
		require(callee.size() == 1, "an independently called root publishes only its observed entry");
	}

	int prefixCycles = 0, bodyCycles = 0;
	if (linked) for (const auto& r : std::span(prefix).first(5)) prefixCycles += r.decoded->baseCycles;
	for (const auto& r : body) bodyCycles += r.decoded->baseCycles;
	const int grant = prefixCycles + bodyCycles;
	NativeCpuRunState run(cpu, 0);
	run.enterFrame(frame, grant);
	auto* entry = (linked ? parent : callee).front()->entryAddress();
	const auto* bus = reinterpret_cast<NativeBlockGate::Entry>(nativeBlockGate().entry)(&run.state, entry, &frame.registers);
	if (run.error) std::rethrow_exception(run.error);
	const bool fits = slots >= stackEnd && views == Views::Retained && haltDepth != 1 && haltDepth != 2;
	require(!bus && (fits ? !run.replay : run.replay && run.replay->pc == pc(root + 6)),
		"a miss restarts before the caller's K1; an exact fit issues the physical SETLIST once");
	require(cpu.instructionBudgetRemaining == (fits ? 0 : bodyCycles) && table.getInteger(1) == valueInteger(linked ? 18 : 17),
		"admission consumes no credit, repeats no prior heap effect and never charges an unissued call");
	require(thread.frameDepth() == (fits ? 2 : 1) && thread.currentFrame->readControl(FrameField::Pc) == pc(fits ? child + 5 : root + 6),
		"only an issued activation is materialized and its PC names the next unissued operation");
	if (fits) {
		const auto result = thread.currentFrame->registers.get(1);
		require(valueIsTable(result), "the callee owns the new array");
		const TableRecord array(cpu.gcHeap(), valuePayload(result));
		require(frame.readControl(FrameField::Pc) == pc(root + 8) && frame.readWindow(FrameField::Top) == std::max(incoming, 6)
			&& thread.currentFrame->readWindow(FrameField::Top) == 2 && thread.currentFrame->registers.get(0) == valueInteger(1)
			&& array.getInteger(capacity - 2) == valueInteger(91) && array.getInteger(capacity - 3) == valueInteger(rom.bytes[1]),
			"SETLIST copies the virtual callee's global and bus load from its own window, then narrows its live top");
	} else require(thread.stackCapacity == slots && frame.readWindow(FrameField::Top) == (linked ? std::max(incoming, 5) : incoming)
		&& frame.registers.get(0) == frame.registers.get(7) && isNil(frame.registers.get(5)),
		"a refused entry neither grows the backing nor executes a caller or callee store");
	cpu.clearHaltUntilIrq();
	require(cpu.runUntilDepth(0, 200) == RunResult::Halted && cpu.getFrameDepth() == 1
		&& frame.registers.get(0) == valueInteger(1) && table.getInteger(1) == valueInteger(linked ? 18 : 17),
		"the ordinary CALL can grow or bind storage and returns once without repeating the paid prefix");
}

} // namespace

int main() {
	try {
		const auto rom = program();
		for (bool linked : {false, true}) {
			execute(rom, linked, stackEnd - 1, Views::Retained, -1);
			execute(rom, linked, stackEnd, Views::Unbound, -1);
			execute(rom, linked, stackEnd, Views::ExceptionSlot, -1);
			for (int halt : {-1, 1, 2, 3}) execute(rom, linked, stackEnd, Views::Retained, halt);
			execute(rom, linked, stackEnd, Views::Retained, -1, 8);
		}
	} catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
	return 0;
}
