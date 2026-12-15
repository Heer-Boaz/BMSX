#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"
#include "spec/bmsx/io.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/bytecode_writer.h"

#include <array>
#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;
void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

// The CPU has no stop at a chosen frame (a debugger's hook has): step one-cycle
// grants to the first instruction boundary where the thread has `frames` frames.
void runToFrameCount(CPU& cpu, int frames) {
	for (int grants = 100; grants > 0 && cpu.getFrameDepth() != frames; --grants) cpu.run(1);
	require(cpu.getFrameDepth() == frames, "the fixture reaches the frame it observes");
}

// Step one-cycle grants to the first instruction boundary where the root frame alone is at `pc`.
void runToRootPc(CPU& cpu, u32 pc) {
	for (int grants = 100; grants > 0 && (cpu.getFrameDepth() != 1 || cpu.readFramePc(0) != pc); --grants) cpu.run(1);
	require(cpu.getFrameDepth() == 1 && cpu.readFramePc(0) == pc, "the fixture reaches the loop head");
}

// A returned window leaves a prepared function in physical stack storage.
// It is not a callee register of the caller, even on a warm same-image call.
void callOutsideWindow(bool instrumented) {
	test::Blua32TestImage image;
	image.text.resize(7 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::CLOSURE, 0, 0);
	writeABC(image.text, 1, Bc::CALL, 0, 1, 1);
	writeABC(image.text, 2, Bc::CALL, 1, 1, 1);
	writeAJ(image.text, 3, Bc::JMP, 0, -1);
	writeAD(image.text, 4, Bc::CLOSURE, 0, 0);
	writeAD(image.text, 5, Bc::RET, 0, 1);
	writeAJ(image.text, 6, Bc::JMP, 0, -1);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 1},
		{.firstWord = 4, .wordCount = 2, .maxStack = 1}, {.firstWord = 6, .wordCount = 1, .maxStack = 1}};
	image.exceptionFunctionIndex = 2;
	const auto callee = test::blua32TestFunctionAddress(RomImageDomain::System, 1);
	image.closureRelocations = {{0, callee}, {4, callee}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses); cpu.reset();
	if (instrumented) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	cpu.run(1000);
	require(cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_INVALID_ARGUMENT && cpu.readEpcWord() == rom.textAddress + 2 * INSTRUCTION_BYTES,
		"CALL cannot execute a function left beyond the caller window");
}

void slidingFixedCall(bool interpreted) {
	test::Blua32TestImage image;
	image.text.resize(9 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::KSMI, 0, 1);
	writeAD(image.text, 1, Bc::CLOSURE, 4, 0);
	writeAD(image.text, 2, Bc::LOADK, 5, 0);
	writeABC(image.text, 3, Bc::CALL, 4, 2, 3);
	writeAJ(image.text, 4, Bc::JMP, 0, -4);
	writeAD(image.text, 7, Bc::MOV, 2, 0);
	writeAD(image.text, 8, Bc::RET, 0, 3);
	image.functions = {{.firstWord = 0, .wordCount = 5, .maxStack = 128},
		{.firstWord = 7, .wordCount = 2, .numParams = 2, .maxStack = 8}};
	image.constants = {37};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	cpu.reset();
	if (interpreted) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	cpu.run(20000);
	runToRootPc(cpu, rom.textAddress + INSTRUCTION_BYTES);
	auto* thread = cpu.activeThread();
	auto* parent = thread->currentFrame;
	require(parent->registers.get(0) == valueInteger(1), "the lower caller prefix survives calls");
	cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::LOADK)] + BASE_CYCLES[static_cast<u8>(OpCode::CALL)]);
	require(thread->frameDepth() == 2, "exhausted CALL grant leaves the callee before its first instruction");
	auto* child = thread->currentFrame;
	require(child->registers.get(0) == valueInteger(37) && isNil(child->registers.get(1)), "arguments stay in place and missing formals become nil");
	cpu.collectHeap();
	const auto snapshot = cpu.captureRuntimeState();
	cpu.restoreRuntimeState(snapshot);
	thread = cpu.activeThread();
	runToFrameCount(cpu, 1);
	parent = thread->currentFrame;
	require(parent->registers.get(4) == valueInteger(37) && isNil(parent->registers.get(5)), "overlapping return copies retain values and padding");
}
void slidingVarargCall(bool interpreted, bool open) {
	test::Blua32TestImage image;
	image.text.resize(18 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::KSMI, 0, 1);
	writeAD(image.text, 1, Bc::CLOSURE, 4, 0);
	writeAD(image.text, 2, Bc::LOADK, 5, 0);
	writeAD(image.text, 3, Bc::LOADK, 6, 1);
	writeAD(image.text, 4, Bc::LOADK, 7, 2);
	writeABC(image.text, 5, Bc::CALL, 4, 4, open ? 0 : 4);
	writeAJ(image.text, 6, Bc::JMP, 0, -6);
	writeAD(image.text, 15, Bc::KSMI, 0, 1);
	writeAD(image.text, 16, Bc::VARARG, 1, open ? 0 : 3);
	writeAD(image.text, 17, Bc::RET, 0, open ? 0 : 4);
	image.functions = {{.firstWord = 0, .wordCount = 7, .maxStack = 128},
		{.firstWord = 15, .wordCount = 3, .numParams = 1, .maxStack = 8, .isVararg = true}};
	image.constants = {37, false, Blua32FloatConstant{0x80000000u}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	cpu.reset();
	if (interpreted) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	cpu.run(20000);
	runToRootPc(cpu, rom.textAddress + INSTRUCTION_BYTES);
	cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)]
		+ 3 * BASE_CYCLES[static_cast<u8>(OpCode::LOADK)] + BASE_CYCLES[static_cast<u8>(OpCode::CALL)]);
	auto* thread = cpu.activeThread();
	require(thread->frameDepth() == 2, "vararg CALL enters before executing the body");
	auto* child = thread->currentFrame;
	require(child->registers.get(0) == valueInteger(37), "the vararg body receives its fixed parameter");
	cpu.collectHeap();
	const auto snapshot = cpu.captureRuntimeState();
	cpu.restoreRuntimeState(snapshot);
	runToFrameCount(cpu, 1);
	auto* parent = cpu.activeThread()->currentFrame;
	// Only the open CALL is a MULTRES producer; a fixed request leaves Top dead.
	require((!open || static_cast<bmsx::i32>(parent->top()) == 7) && parent->registers.get(4) == valueInteger(1)
		&& valueTag(parent->registers.get(5)) == ValueTag::False && parent->registers.get(6) == valueFloatBits(0x80000000u),
		"fixed and open VARARG/RET retain false and signed zero after parameter mutation and replay");
}

void formalReservationRoots(bool interpreted) {
	test::Blua32TestImage image;
	image.text.resize(4 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::CLOSURE, 4, 0);
	writeABC(image.text, 1, Bc::CALL, 4, 8, 8);
	writeAD(image.text, 2, Bc::RET, 4, 8);
	writeAD(image.text, 3, Bc::RET, 0, 8);
	image.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = 16},
		{.firstWord = 3, .wordCount = 1, .numParams = 7, .maxStack = 2}};
	image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses); cpu.reset();
	if (interpreted) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	auto* parent = cpu.activeThread()->currentFrame;
	for (int index = 0; index < 6; ++index) parent->registers.set(5 + index, valueInteger(index));
	auto table = cpu.createTable(1, 0); table.setInteger(1, valueInteger(73));
	parent->registers.set(11, valueTable(table.address())); parent->setTop(static_cast<bmsx::i32>(12));
	cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)] + BASE_CYCLES[static_cast<u8>(OpCode::CALL)]);
	auto* child = cpu.activeThread()->currentFrame;
	require(cpu.getFrameDepth() == 2 && cpu.getFrameRegisterCount(1) == 7,
		"the formal count owns every argument even when maxStack is smaller");
	cpu.collectHeap();
	const auto snapshot = cpu.captureRuntimeState();
	cpu.restoreRuntimeState(snapshot);
	child = cpu.activeThread()->currentFrame;
	require(asTable(child->registers.get(6), cpu.gcHeap()).getInteger(1) == valueInteger(73),
		"the last formal remains rooted through forced collection and restore");
	cpu.run(100);
	const auto values = cpu.readCompletionValues();
	require(values.size() == 7 && asTable(values.get(6), cpu.gcHeap()).getInteger(1) == valueInteger(73),
		"all formal results survive overlapping return transfer");
}

// No control word stores a frame's extent: a return gives the caller its
// function's registers again, so a shrinking stack keeps room for them.
void suspendedCallerRegisters(bool interpreted, u32 callerStack) {
	test::Blua32TestImage image;
	image.text.resize(4 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::CLOSURE, 0, 0);
	writeABC(image.text, 1, Bc::CALL, 0, 1, 2);
	writeAD(image.text, 2, Bc::RET, 0, 2);
	writeAD(image.text, 3, Bc::RET, 0, 2);
	image.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = callerStack}, {.firstWord = 3, .wordCount = 1, .maxStack = 8}};
	image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses); cpu.reset();
	if (interpreted) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	auto* thread = cpu.activeThread();
	// A frame is identified by its base: the thread has one running view.
	const bmsx::i32 callerBase = thread->currentFrame->stackBase();
	cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)] + BASE_CYCLES[static_cast<u8>(OpCode::CALL)]);
	require(cpu.getFrameDepth() == 2 && thread->currentFrame->stackBase() == callerBase + 1, "the callee runs on the caller's register");
	thread->resizeStack(512);
	// The callee runs low in the stack: only the caller's function needs more.
	require(thread->stackTop() * 3 < 512, "the running frame alone would let the stack shrink");
	cpu.collectHeap();
	require(thread->stackCapacity == (callerStack == 200u ? 512u : 256u), "a suspended caller keeps room for its function's registers");
	cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::RET)]);
	require(cpu.getFrameDepth() == 1 && thread->currentFrame->stackBase() == callerBase
		&& thread->stackTop() == callerBase + static_cast<bmsx::i32>(callerStack)
		&& thread->currentFrame->registers.size() == callerStack, "the caller resumes with its function's registers");
}

// A frame slot holds the activation's function. A capture open on it would let
// the callee store to its own frame slot; a capture on any other register only
// aliases a value.
void capturedCalleeRegister(bool interpreted, u32 captured) {
	test::Blua32TestImage image;
	image.text.resize(5 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::CLOSURE, 0, 0);
	writeABC(image.text, 1, Bc::CALL, 0, 1, 1);
	writeAJ(image.text, 2, Bc::JMP, 0, -1);
	writeAD(image.text, 3, Bc::RET, 0, 1);
	writeAJ(image.text, 4, Bc::JMP, 0, -1);
	image.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = 8},
		{.firstWord = 3, .wordCount = 1, .maxStack = 1, .programEntry = false, .upvalues = {{true, captured}}},
		{.firstWord = 4, .wordCount = 1, .maxStack = 8}};
	image.exceptionFunctionIndex = 2;
	image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses); cpu.reset();
	if (interpreted) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)] + BASE_CYCLES[static_cast<u8>(OpCode::CALL)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::RET)] + BASE_CYCLES[static_cast<u8>(OpCode::JMP)]);
	auto* thread = cpu.activeThread();
	if (captured == 0) {
		require(cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_INVALID_ARGUMENT && thread->frameDepth() == 2
			&& thread->currentFrame->functionAddress() == rom.functionAddresses[2],
			"CALL refuses a callee register that is an open capture");
		const auto* handler = thread->currentFrame;
		const Value* link = handler->linkSlot();
		require((valueHeader(*link) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED && handler->hasControlFlag(FRAME_EXCEPTION)
			&& valueIsInteger(link[-FrameControlSlot::EntryMultres]) && handler->entryMultres() == thread->multres()
			&& static_cast<u32>(handler->stackBase()) == ThreadRecord::frameAt(cpu.memory(), thread->address, static_cast<u32>(thread->frameDepth()) - 2u, static_cast<u32>(thread->frameDepth())).end + FRAME_DETACHED_SLOTS + 1u,
			"the fault handler is detached: its kind is in its link and the interrupted MULTRES in a Value slot below it");
	} else {
		require(cpu.readLuaFaultReasonWord() == 0u && thread->frameDepth() == 1,
			"a capture above the callee register does not stop the call");
	}
}

// A warm loop makes the same comparison in its CALL. The capture on
// register 2 is open for the whole loop and lies below the callee register 4;
// the later one is on `late`.
void capturedCalleeRegisterInWarmLoop(bool interpreted, u32 late) {
	test::Blua32TestImage image;
	image.text.resize(11 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::CLOSURE, 1, 0);
	writeAD(image.text, 1, Bc::CLOSURE, 3, 0);
	writeAD(image.text, 2, Bc::MOV, 4, 3);
	writeABC(image.text, 3, Bc::CALL, 4, 1, 1);
	writeAJ(image.text, 4, Bc::JMPIFNOT, 0, -3);
	writeAD(image.text, 5, Bc::CLOSURE, 7, 0);
	writeAJ(image.text, 6, Bc::JMP, 0, -5);
	for (int word = 7; word < 10; ++word) writeAD(image.text, word, Bc::RET, 0, 1);
	writeAJ(image.text, 10, Bc::JMP, 0, -1);
	image.functions = {{.firstWord = 0, .wordCount = 7, .maxStack = 8},
		{.firstWord = 7, .wordCount = 1, .maxStack = 1},
		{.firstWord = 8, .wordCount = 1, .maxStack = 1, .programEntry = false, .upvalues = {{true, 2}}},
		{.firstWord = 9, .wordCount = 1, .maxStack = 1, .programEntry = false, .upvalues = {{true, late}}},
		{.firstWord = 10, .wordCount = 1, .maxStack = 8}};
	image.exceptionFunctionIndex = 4;
	image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 2)},
		{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)},
		{5, test::blua32TestFunctionAddress(RomImageDomain::System, 3)}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses); cpu.reset();
	if (interpreted) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	auto* thread = cpu.activeThread();
	thread->currentFrame->registers.set(0, valueBool(false));
	const int closure = BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)];
	const int lap = BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + BASE_CYCLES[static_cast<u8>(OpCode::CALL)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::RET)] + BASE_CYCLES[static_cast<u8>(OpCode::JMPIFNOT)];
	cpu.run(2 * closure + 512 * lap);
	runToFrameCount(cpu, 1);
	require(cpu.readLuaFaultReasonWord() == 0u, "a capture below the callee register does not stop a warm call");
	thread->currentFrame->registers.set(0, valueBool(true));
	cpu.run(2 * lap + closure + BASE_CYCLES[static_cast<u8>(OpCode::JMP)]);
	if (late == 4u) {
		require(cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_INVALID_ARGUMENT && thread->frameDepth() == 2
			&& thread->currentFrame->functionAddress() == rom.functionAddresses[4],
			"a warm CALL refuses a callee register that became an open capture");
	} else {
		runToFrameCount(cpu, 1);
		require(cpu.readLuaFaultReasonWord() == 0u, "a capture above the callee register does not stop a warm call");
	}
}

void frameSlotLink(bool interpreted) {
	test::Blua32TestImage image;
	image.text.resize(4 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::CLOSURE, 2, 0);
	writeABC(image.text, 1, Bc::CALL, 2, 1, 1);
	writeAJ(image.text, 2, Bc::JMP, 0, -1);
	writeAD(image.text, 3, Bc::RET, 0, 1);
	image.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = 8}, {.firstWord = 3, .wordCount = 1, .maxStack = 2}};
	image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses); cpu.reset();
	if (interpreted) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	auto* thread = cpu.activeThread();
	cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)] + BASE_CYCLES[static_cast<u8>(OpCode::CALL)]);
	require(thread->frameDepth() == 2, "the funded CALL enters its callee");
	const auto caller = ThreadRecord::frameAt(cpu.memory(), thread->address, 0u, 2u); auto* callee = thread->currentFrame;
	require(static_cast<u32>(callee->stackBase()) == caller.base + 3u && cpu.readFramePc(0) == rom.textAddress + 2u * INSTRUCTION_BYTES
		&& frameLinkRegister(memory, *callee->linkSlot()) == 2u,
		"the callee register is the frame slot; its link names that register and the word after the CALL");
	require((valueHeader(*caller.linkSlot()) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED && caller.flags() == 0u
		&& (valueHeader(*callee->linkSlot()) & FRAME_TYPE_MASK) == 0u,
		"no CALL word entered the thread's first frame; the callee's link is an ordinary one");
	const Value during = cpu.readFrameRegister(0, 2);
	require(valueHeader(during) == static_cast<u32>(ValueTag::RomFunction), "a host reader sees the function without the link");
	runToFrameCount(cpu, 1);
	require(thread->frameDepth() == 1 && cpu.readFrameRegister(0, 2) == during, "the register holds the plain function again after the call");
}

// LuaJIT BC_IFUNCV: the real link stays below the arguments; the slot below
// the relocated window is a copy of the function with the distance down.
void variadicFrameSlots(bool interpreted) {
	test::Blua32TestImage image;
	image.text.resize(6 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::CLOSURE, 0, 0);
	writeASD(image.text, 1, Bc::KSMI, 1, 5);
	writeASD(image.text, 2, Bc::KSMI, 2, 6);
	writeABC(image.text, 3, Bc::CALL, 0, 3, 1);
	writeAJ(image.text, 4, Bc::JMP, 0, -1);
	writeAD(image.text, 5, Bc::RET, 0, 1);
	image.functions = {{.firstWord = 0, .wordCount = 5, .maxStack = 8}, {.firstWord = 5, .wordCount = 1, .numParams = 1, .maxStack = 2, .isVararg = true}};
	image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses); cpu.reset();
	if (interpreted) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	auto* thread = cpu.activeThread();
	cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)] + 2 * BASE_CYCLES[static_cast<u8>(OpCode::KSMI)] + BASE_CYCLES[static_cast<u8>(OpCode::CALL)]);
	require(thread->frameDepth() == 2, "the funded CALL enters its variadic callee");
	const u32 callerBase = ThreadRecord::frameAt(cpu.memory(), thread->address, 0u, 2u).base; auto* callee = thread->currentFrame;
	require(static_cast<u32>(callee->stackBase()) == callerBase + 4u && callee->varargDistance() == 3u && cpu.readFramePc(0) == rom.textAddress + 4u * INSTRUCTION_BYTES
		&& callee->registers.get(0) == valueInteger(5),
		"the window lies above the supplied arguments, its lower slot points down to the callee register, which links to the word after the CALL");
	const Value during = cpu.readFrameRegister(0, 0);
	require(valueHeader(during) == static_cast<u32>(ValueTag::RomFunction) && cpu.readFrameRegister(0, 3) == during,
		"a host reader sees the function on both slots");
	runToFrameCount(cpu, 1);
	require(thread->frameDepth() == 1 && cpu.readFrameRegister(0, 0) == during && cpu.readFrameRegister(0, 3) == during
		&& cpu.readFrameRegister(0, 2) == valueInteger(6),
		"both slots hold the plain function again after the call and the extra argument is untouched");
}

void privatePhysicalStack() {
	test::Blua32TestImage image;
	image.text.resize(3 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::MOV, 1, 0);
	writeASD(image.text, 1, Bc::KSMI, 2, 37);
	writeAJ(image.text, 2, Bc::JMP, 0, -3);
	image.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = 8}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses); cpu.reset();
	const int cycles = BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + BASE_CYCLES[static_cast<u8>(OpCode::KSMI)] + BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	auto* thread = cpu.activeThread(); auto& regs = thread->currentFrame->registers;
	regs.set(0, valueInteger(41));
	thread->currentFrame->setTop(1);
	cpu.run(512 * cycles);
	// Register 0 lies above the first frame's slot.
	const u32 offset = thread->stackOffset() + static_cast<u32>(thread->currentFrame->stackBase()) * THREAD_STACK_SLOT_BYTES, slot = RAM_BASE + offset;
	require(slot >= memory.ramBusEnd(), "the actual stack resides outside the public aperture");
	for (const u32 address : {slot, thread->address}) {
		memory.clearBusFault();
		require(memory.readMappedBusU32LE(address, MAPPED_BUS_INSTRUCTION_FETCH) == 0u
			&& memory.readIoU32(IO_SYS_BUS_FAULT_CODE) == BUS_FAULT_UNMAPPED,
			"the instruction bus cannot observe the active thread or its Value storage");
	}
	memory.clearBusFault(); require(memory.readMappedU32LE(slot) == 0u, "a private stack supplies no ordinary bus payload");
	require(memory.readIoU32(IO_SYS_BUS_FAULT_CODE) == BUS_FAULT_UNMAPPED, "an ordinary private-stack read faults");
	memory.clearBusFault(); memory.writeMappedU32LE(slot, 73u);
	require(memory.readIoU32(IO_SYS_BUS_FAULT_CODE) == BUS_FAULT_UNMAPPED && regs.get(0) == valueInteger(41), "an ordinary bus store cannot alter the private register");
	memory.writeRamRecordWord(slot, 73u);
	require(regs.get(0) == valueInteger(73), "the bound Value plane is the physical RAM");
	require(cpu.readFramePc(0) == rom.textAddress, "whole loop iterations end at the loop head");
	cpu.run(cycles);
	require(regs.get(1) == valueInteger(73), "warmed execution reads the private physical register");
	const auto checkpoint = cpu.captureRuntimeState(); const auto ram = memory.captureSaveState();
	regs.set(1, valueInteger(7)); memory.restoreSaveState(ram); cpu.restoreRuntimeState(checkpoint);
	require(cpu.readFrameRegister(0, 1) == valueInteger(73), "restore rebinds the active private Value plane");
}


}

int main() {
	try {
		callOutsideWindow(true); callOutsideWindow(false);
		slidingFixedCall(true);
		slidingFixedCall(false);
		formalReservationRoots(true); formalReservationRoots(false);
		privatePhysicalStack();
		for (bool interpreted : {true, false}) for (u32 captured : {0u, 1u}) capturedCalleeRegister(interpreted, captured);
		for (bool interpreted : {true, false}) for (u32 late : {4u, 6u}) capturedCalleeRegisterInWarmLoop(interpreted, late);
		frameSlotLink(true); frameSlotLink(false);
		variadicFrameSlots(true); variadicFrameSlots(false);
		for (bool interpreted : {true, false}) for (u32 registers : {8u, 200u}) suspendedCallerRegisters(interpreted, registers);
		for (bool interpreted : {true, false}) for (bool open : {false, true}) slidingVarargCall(interpreted, open);
		std::cout << "shared stack tests passed\n";
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
