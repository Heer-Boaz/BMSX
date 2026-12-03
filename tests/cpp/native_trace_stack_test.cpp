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
	emit(child + 1, OpCode::GETGL, capacity - 1); // Requires a physical activation.
	emit(child + 2, OpCode::RET, 0, 2);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 8},
		{.firstWord = root, .wordCount = 10, .maxStack = 8}, {.firstWord = child, .wordCount = 3, .maxStack = capacity}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}};
	return test::encodeBlua32TestRom(RomImageDomain::System, image);
}

enum class Views { Retained, Unbound, ExceptionSlot };

void execute(const test::Blua32TestRom& rom, bool linked, u32 slots, Views views, int haltDepth) {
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
	frame.setTop(3);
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
	std::array<NativeTracePoint, prefix.size()> path;
	for (size_t i = 0; i < path.size(); ++i) path[i] = {prefix[i].pc, 0};
	const auto parent = NativeCompiler{}.compile(prefixSources, bindings, {}, {.trace = path});
	auto& exits = parent.front()->sideExits;
	auto guard = std::ranges::find_if(exits, [](const auto& exit) { return exit.link.guard; });
	require(guard != exits.end() && guard->nextPc == pc(root + 6), "the cold arm starts after the paid table write");

	const std::array body{row(root + 6), row(root + 7), row(child), row(child + 1)};
	const std::array sideRuns{NativeBlockSource{std::span(body).first(2)}, NativeBlockSource{std::span(body).subspan(2), nullptr, 1}};
	const std::array suffix{row(root + 8)};
	const std::array rootRuns{sideRuns[0], NativeBlockSource{suffix}, sideRuns[1]};
	const std::array trace{NativeTracePoint{body[0].pc, 0}, NativeTracePoint{body[1].pc, 0},
		NativeTracePoint{body[2].pc, 1}, NativeTracePoint{body[3].pc, 1}};
	const std::array frames{NativeInlineFramePlan{{rom.functionAddresses[2], pc(child), capacity, 0, 0},
		pc(root + 7), pc(root + 8), 0, 1, 1, 1}};
	const auto runs = linked ? std::span<const NativeBlockSource>(sideRuns) : std::span<const NativeBlockSource>(rootRuns);
	const auto callee = NativeCompiler{}.compile(runs, bindings, {}, {.inlineFrames = frames, .trace = trace,
		.parentSnapshot = linked ? &guard->link.guard->snapshot : nullptr});
	if (linked) callee.front()->linkFrom(*guard);
	else {
		NativeBlockRunState standalone{.constants = frame.executionImage->constPool, .remainingCycles = 100, .registerTop = 3};
		require(callee.front()->run(frame.registers, standalone)->exit == NativeBlockExit::ScalarBoundary
			&& standalone.remainingCycles == 100, "a standalone grant without a CPU frame bank cannot begin the inlined call path");
		require(callee[1]->firstPc == suffix.front().pc && callee[1]->run(frame.registers, standalone)->exit == NativeBlockExit::Halt,
			"an independently entered suffix does not require the frames of a call it cannot reach");
	}

	constexpr int grant = 100;
	NativeCpuRunState run(cpu, 0);
	run.enterFrame(frame, grant);
	auto* entry = (linked ? parent : callee).front()->entryAddress();
	const auto* bus = reinterpret_cast<NativeBlockGate::Entry>(nativeBlockGate().entry)(&run.state, entry, &frame.registers);
	if (run.error) std::rethrow_exception(run.error);
	const bool fits = slots >= stackEnd && views == Views::Retained && haltDepth != 1 && haltDepth != 2;
	require(!bus && run.replay && run.replay->pc == pc(fits ? child + 1 : root + 6),
		"a miss restarts before the caller's K1; an exact fit runs to the first physical callee operation");
	int paid = 0;
	if (linked) for (const auto& r : std::span(prefix).first(5)) paid += r.decoded->baseCycles;
	if (fits) for (const auto& r : std::span(body).first(3)) paid += r.decoded->baseCycles;
	require(cpu.instructionBudgetRemaining == grant - paid && table.getInteger(1) == valueInteger(linked ? 18 : 17),
		"admission consumes no credit, repeats no prior heap effect and never charges an unissued call");
	require(thread.frameDepth() == (fits ? 2 : 1) && thread.currentFrame->readControl(FrameField::Pc) == run.replay->pc,
		"only an issued activation is materialized at its first unissued PC");
	if (fits) require(frame.readControl(FrameField::Pc) == pc(root + 8) && thread.currentFrame->readWindow(FrameField::Top) == 1
		&& thread.currentFrame->registers.get(0) == valueInteger(1), "the admitted frame retains its virtual value and top");
	else require(thread.stackCapacity == slots && frame.registers.get(0) == frame.registers.get(7) && frame.registers.get(5) == valueNil(),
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
		}
	} catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
	return 0;
}
