#include "machine/cpu/upvalue.h"
#include "machine/cpu/thread_record.h"
#include "machine/cpu/jit/runtime/block.h"
#include "common/endian.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/common/numeric.h"
#include "machine/cpu/errors.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"

#include <array>
#include <iostream>
#include <stdexcept>
#include <string_view>
#include <vector>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

std::vector<int> fundingFor(int total, int quantum) {
	std::vector<int> funding(static_cast<size_t>(total / quantum), quantum);
	if (total % quantum != 0) funding.push_back(total % quantum);
	return funding;
}

struct CpuMachine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	CpuMachine(const test::Blua32TestImage& image, bool scalar)
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, image, test::RAM_CODE_FIXTURE_BYTES))
		, memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes)
		, irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	}
};

void requireParity(CpuMachine& native, CpuMachine& scalar) {
	const auto& first = *native.cpu.activeThread(); const auto& second = *scalar.cpu.activeThread();
	require(first.frameDepth() == second.frameDepth()
		&& native.cpu.readCurrentInstructionPc() == scalar.cpu.readCurrentInstructionPc()
		&& native.cpu.lastPc == scalar.cpu.lastPc && native.cpu.readLastExecutionDomain() == scalar.cpu.readLastExecutionDomain()
		&& native.cpu.readCauseWord() == scalar.cpu.readCauseWord() && native.cpu.readEpcWord() == scalar.cpu.readEpcWord()
		&& native.cpu.readBadAddressWord() == scalar.cpu.readBadAddressWord(),
		"completed calls and returns preserve exact frame, PC, execution-domain and fault observations");
	const CallFrame* firstFrame = first.firstFrame; const CallFrame* secondFrame = second.firstFrame;
	const auto sameValue = [&](Value left, Value right) {
		if (valueIsClosure(left)) require(valueIsClosure(right) && native.cpu.readClosureBinding(asClosure(left, native.cpu.gcHeap())).functionAddress == scalar.cpu.readClosureBinding(asClosure(right, scalar.cpu.gcHeap())).functionAddress,
			"corresponding closures retain the same raw function address");
		else require(left == right, "every published numeric/tagged value agrees across call transitions");
	};
	for (size_t index = 0; index < first.frameDepth(); ++index, firstFrame = firstFrame->next, secondFrame = secondFrame->next) {
		const auto& a = *firstFrame; const auto& b = *secondFrame;
		for (const auto field : {FrameField::Pc, FrameField::Top, FrameField::Function, FrameField::VarargCount,
			FrameField::ReturnBase, FrameField::ReturnCount, FrameField::CallSite, FrameField::Flags, FrameField::Protected})
			require(a.readControl(field) == b.readControl(field),
				"both executions retain the same caller, callee, live extent and result ranges after stack growth");
		for (int reg = 0; reg < a.readWindow(FrameField::Top); ++reg) sameValue(a.registers.get(reg), b.registers.get(reg));
		for (int arg = 0; arg < a.readWindow(FrameField::VarargCount); ++arg)
			sameValue(first.stack.get(a.readWindow(FrameField::VarargBase) + arg),
				second.stack.get(b.readWindow(FrameField::VarargBase) + arg));
	}
}

void ownedValueStack() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	auto& thread = *cpu.rootThread();
	require(thread.stackCapacity == 8, "a thread owns the initial eight Value slots");
	for (size_t index = 0; index < thread.stackCapacity; ++index)
		require(isNil(thread.stack.get(index)), "new stack slots contain the guest nil representation");
	const Value words[]{valueFloatBits(0x80000000), valueBool(true), valueNil(), valueFloatBits(0x7fc0002a)};
	for (size_t i = 0; i < std::size(words); ++i) thread.stack.set(i, words[i]);
	thread.stack.set(7, valueInteger(63));
	thread.setStackTop(4);
	thread.resizeStack(32);
	require(thread.stackCapacity == 32 && thread.stackTop() == 4, "capacity growth does not activate any stack slots");
	for (size_t index = 0; index < std::size(words); ++index)
		require(thread.stack.get(index) == words[index], "stack relocation preserves raw Value bits");
	require(thread.stack.get(7) == valueInteger(63), "relocation preserves allocated argument storage beyond the active prefix");
	for (size_t index = 8; index < thread.stackCapacity; ++index)
		require(isNil(thread.stack.get(index)), "growth initializes only the added allocation");
	auto storage = thread.stack;
	thread.resizeStack(32);
	require(thread.stack.words() == storage.words() && thread.stack.tags() == storage.tags(), "unchanged capacity retains the existing allocation");
	thread.setStackTop(0);
	thread.stack.clear(0, thread.stackCapacity);
	thread.resizeStack(8);
	for (size_t index = 0; index < thread.stackCapacity; ++index)
		require(isNil(thread.stack.get(index)), "a cleared root can restore a smaller empty backing");
}

void reusableFrameChain() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	auto& thread = *cpu.rootThread();
	auto* root = thread.acquireFrame();
	require(thread.currentFrame == nullptr && thread.frameDepth() == 0, "preparing a node does not expose an active frame");
	thread.enterFrame(root);
	root->addControlFlags(FRAME_EXCEPTION);
	for (int depth = 1; depth <= 8; ++depth) {
		auto* previous = thread.currentFrame;
		auto* frame = thread.acquireFrame();
		thread.reserveFrame(thread.stackCapacity);
		frame->initializeControl({});
		require(frame->previous == previous && previous->next == frame && frame->thread == &thread,
			"reusable nodes have stable identity and belong to their thread");
		thread.enterFrame(frame);
		require(thread.frameAtDepth(depth) == frame, "diagnostic depth follows the active chain");
	}
	while (thread.frameDepth() > 1) thread.leaveFrame();
	auto* prepared = thread.acquireFrame();
	require(thread.currentFrame == root && thread.frameDepth() == 1
		&& prepared->controlOffset == root->controlOffset + FRAME_CONTROL_BYTES,
		"the next physical frame is not active before entry");
	thread.enterFrame(prepared);
	prepared->writeControl(FrameField::Protected, 3);
	thread.leaveFrame();
	require(thread.currentFrame == root && thread.frameDepth() == 1, "the retired protected slot is not active");
	thread.leaveFrame();
	require(thread.currentFrame == nullptr && thread.frameDepth() == 0, "retirement leaves an empty activation chain");
	require(thread.acquireFrame() == root, "an empty view can reuse its first frame");
}

void inactiveFrameMetadata() {
	test::Blua32TestImage image;
	image.text.resize(2 * MAPPED_PAGE_BYTE_SIZE + 2 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::CLOSURE), 1, 0, 0);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::JMP), 0, 63, 63, 255);
	writeInstruction(image.text, DECODED_PAGE_WORDS, static_cast<u8>(OpCode::NEWT), 0, 0, 0);
	writeInstruction(image.text, DECODED_PAGE_WORDS + 1, static_cast<u8>(OpCode::RET), 0, 1, 0);
	writeInstruction(image.text, 2 * DECODED_PAGE_WORDS, static_cast<u8>(OpCode::KSMI), 0, 0, 27);
	writeInstruction(image.text, 2 * DECODED_PAGE_WORDS + 1, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord=0, .wordCount=5, .maxStack=8},
		{.firstWord=DECODED_PAGE_WORDS, .wordCount=2, .maxStack=8, .staticClosure=false},
		{.firstWord=2 * DECODED_PAGE_WORDS, .wordCount=2, .maxStack=128, .staticClosure=false}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)},
		{3, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}};
	CpuMachine generated(image, false), scalar(image, true);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	generated.cpu.prepareSystemNativeCode();
#endif
	test::runFixedOffer(generated.cpu, scalar.cpu, 2 * BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)]);
	for (auto* machine : {&generated, &scalar}) {
		auto& cpu = machine->cpu;
		auto* root = cpu.activeThread()->currentFrame;
		cpu.beginCompletionCall(asClosure(root->registers.get(0), cpu.gcHeap()));
	}
	test::runFixedOffer(generated.cpu, scalar.cpu, 1, 1);
	auto* spare = generated.cpu.activeThread()->currentFrame;
	auto oldRegisters = spare->registers;
	const u32 oldClosure = spare->readControl(bmsx::FrameField::Closure);
	auto* oldImage = spare->executionImage;
	const auto retiredTables = std::array{valuePayload(generated.cpu.activeThread()->currentFrame->registers.get(0)),
		valuePayload(scalar.cpu.activeThread()->currentFrame->registers.get(0))};
	const auto retiredClosures = std::array{oldClosure,
		scalar.cpu.activeThread()->currentFrame->readControl(FrameField::Closure)};
	for (auto* machine : {&generated, &scalar})
		require(valueIsTable(machine->cpu.activeThread()->currentFrame->registers.get(0)),
			"the retiring activation owns an actual newly allocated Table before returning");
	test::runFixedOffer(generated.cpu, scalar.cpu, 1, 1);
	for (auto* machine : {&generated, &scalar}) machine->cpu.activeThread()->currentFrame->registers.set(0, valueNil());
	const auto cleanCheckpoint = generated.cpu.captureRuntimeState();
	// Populate the inactive node with its genuine previous activation bits even
	// when the retirement implementation clears them. Neither collection nor
	// capture may follow these non-roots; the next activation overwrites them.
	spare->executionImage = oldImage;
	spare->writeControl(bmsx::FrameField::Closure, oldClosure);
	spare->registers = oldRegisters;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	auto* page = oldImage->nativeCodeLookup->find(generated.rom.textAddress, 0);
	const u32 word = (generated.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	require(page && page->nativeCode && (*page->nativeCode->cell(word)), "inactive hints can name a real published entry cell");
	spare->nativeContinuationCells = {&(*page->nativeCode->cell(word)), &(*page->nativeCode->cell(word))};
#endif
	require(generated.cpu.captureRuntimeState() == cleanCheckpoint && test::sameLanguageRam(generated.cpu, scalar.cpu),
		"inactive activation bits are not part of the checkpoint value graph");
	for (size_t index = 0; index < retiredTables.size(); ++index) {
		auto& cpu = index == 0 ? generated.cpu : scalar.cpu;
		cpu.collectHeap();
		require(cpu.gcHeap().tableRecordAddress(retiredTables[index]) == 0u
			&& cpu.gcHeap().closureRecordAddress(retiredClosures[index]) == 0u,
			"inactive closure and register pointers do not retain that owner's retired table or closure");
	}
	for (auto* machine : {&generated, &scalar}) {
		auto& cpu = machine->cpu;
		auto* thread = cpu.activeThread();
		auto* reused = thread->currentFrame->next;
		auto closure = asClosure(thread->currentFrame->registers.get(1), cpu.gcHeap());
		const auto capacity = thread->stackCapacity;
		cpu.beginCompletionCall(closure);
		require(thread->currentFrame == reused && thread->stackCapacity > capacity
			&& reused->closureAddress() == closure && reused->registers.words() == thread->stack.words() + reused->stackBase()
			&& reused->registers.tags() == thread->stack.tags() + reused->stackBase()
			&& reused->executionImage == reused->previous->executionImage,
			"a real activation reuses the node and rebinds all pointers after Value-stack growth");
		require(reused->decodedPage == nullptr && reused->compilationEntry
			&& reused->readControl(FrameField::Protected) == static_cast<u32>(-1) && !reused->hasControlFlag(FRAME_EXCEPTION) && !reused->hasControlFlag(FRAME_NMI),
			"reuse retains the required decode, protected-return and exception admission state");
		cpu.restoreRuntimeState(cpu.captureRuntimeState());
	}
	test::runFixedOffer(generated.cpu, scalar.cpu, BASE_CYCLES[static_cast<u8>(OpCode::KSMI)] + BASE_CYCLES[static_cast<u8>(OpCode::RET)] + 1, 1);
	requireParity(generated, scalar);
	for (auto* machine : {&generated, &scalar}) {
		const auto values = machine->cpu.readCompletionValues();
		require(values.size() == 1 && values.get(0) == valueInteger(27), "restored reused activations return their own result once");
	}
}

void protectedNestedFrames() {
	test::Blua32TestImage image;
	image.text.resize(11 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::GETGL), 0, 0, 0, 0x80);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::CLOSURE), 1, 0, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::CALL), 0, 2, 3);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::RET), 0, 3, 0);
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 6, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 7, static_cast<u8>(OpCode::CALL), 0, 1, 2);
	writeInstruction(image.text, 8, static_cast<u8>(OpCode::RET), 0, 2, 0);
	writeInstruction(image.text, 9, static_cast<u8>(OpCode::LOADK), 0, 0, 0);
	writeInstruction(image.text, 10, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord = 0, .wordCount = 5, .maxStack = 8},
		{.firstWord = 5, .wordCount = 4, .maxStack = 8}, {.firstWord = 9, .wordCount = 2, .maxStack = 8}};
	image.constants = {7};
	image.systemGlobalNames = {"pcall"};
	image.closureRelocations = {{2, test::blua32TestFunctionAddress(RomImageDomain::System, 1)},
		{6, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}};
	for (const bool scalar : {false, true}) {
		CpuMachine machine(image, scalar);
		machine.cpu.setSystemGlobalByKey(machine.cpu.stringPool().intern("pcall"), machine.cpu.createBuiltinFunction(BuiltinFunctionId::PCall));
		for (int grant = 0; grant < 20 && machine.cpu.getFrameDepth() != 3; ++grant) machine.cpu.runUntilDepth(0, 1);
		require(machine.cpu.getFrameDepth() == 3, "protected body invokes an ordinary child activation");
		auto* thread = machine.cpu.activeThread();
		require(thread->protectedDepth() == 1 && thread->currentFrame->readControl(FrameField::Protected) == static_cast<u32>(-1)
			&& thread->currentFrame->previous->readControl(FrameField::Protected) == 0, "only the protected target owns its return obligation");
		const auto state = machine.cpu.captureRuntimeState();
		const auto ram = machine.cpu.memory().captureSaveState();
		thread->resizeStack(1024);
		require(machine.cpu.heapAllocator().allocate(8192, true) != 0, "occupy the stack successor");
		const auto originalStack = thread->stackOffset();
		thread->resizeStack(2048);
		require(thread->stackOffset() != originalStack && thread->protectedWord(0, ProtectedField::Wanted) == 3
			&& thread->protectedWord(0, ProtectedField::Caller) == 0,
			"a live protected call relocates with its stack");
		machine.cpu.memory().restoreSaveState(ram);
		require(thread->frameAtDepth(1)->readControl(FrameField::Protected) == 0, "the target frame stores a continuation index");
		machine.cpu.restoreRuntimeState(state);
		thread = machine.cpu.activeThread();
		require(thread->currentFrame->readControl(FrameField::Protected) == static_cast<u32>(-1)
			&& thread->currentFrame->previous->readControl(FrameField::Protected) == 0, "restore installs protection on the target rather than its subtree");
		require(machine.cpu.runUntilDepth(2, 100) == RunResult::Halted && thread->protectedDepth() == 1,
			"ordinary child return must not finish protection");
		require(machine.cpu.runUntilDepth(0, 100) == RunResult::Halted && thread->protectedDepth() == 0,
			"only the protected target completes its continuation");
		const auto values = machine.cpu.readCompletionValues();
		require(values.size() == 2 && valueTag(values.get(0)) == ValueTag::True && values.get(1) == valueInteger(7), "protected result prefix remains exact");
		require(thread->protectedDepth() == 0, "the retired target leaves no pending obligation");
	}
}

void closureBindingAndClosingCycles() {
	test::Blua32TestImage image; image.text.resize(10 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, u8(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, u8(OpCode::CLOSURE), 2, 0, 0);
	writeInstruction(image.text, 2, u8(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 3, u8(OpCode::CLOSURE), 3, 0, 0);
	writeInstruction(image.text, 4, u8(OpCode::JMP), 1, 0, 0);
	writeInstruction(image.text, 5, u8(OpCode::RET), 2, 3, 0);
	writeInstruction(image.text, 6, u8(OpCode::GETUP), 0, 2, 0);
	writeInstruction(image.text, 7, u8(OpCode::SETUP), 0, 0, 0);
	writeInstruction(image.text, 8, u8(OpCode::GETUP), 0, 1, 0);
	writeInstruction(image.text, 9, u8(OpCode::RET), 0, 2, 0);
	image.globalNames = {"sibling"};
	image.functions = {{.firstWord=0, .wordCount=6, .maxStack=4},
		{.firstWord=6, .wordCount=4, .maxStack=1, .staticClosure=false, .upvalues={{true,0}, {true,0}, {true,1}}}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)},
		{3, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	for (bool scalar : {true,false}) for (bool pressure : {false,true}) {
		CpuMachine m(image, scalar); auto& cpu = m.cpu;
		auto& frame = *cpu.rootThread()->currentFrame;
		frame.registers.set(0, valueInteger(7)); frame.registers.set(1, valueInteger(47)); frame.setTop(2);
		u32 garbage = 0;
		if (pressure) {
			cpu.luaHeap().setCollectionTarget(cpu.luaHeap().capacity());
			garbage = cpu.createTable(2048).address();
			auto& arena = cpu.heapAllocator(); constexpr u32 cellBytes = GC_OBJECT_PREFIX + UPVALUE_RECORD_BYTES;
			const u32 fn = arena.allocate(GC_OBJECT_PREFIX + closureRecordBytes(3), false);
			const u32 oneCell = arena.allocate(cellBytes, false);
			// Leave room for a closure and one cell without prescribing their addresses or chunk sizes.
			while (arena.allocate(4088u, true)) {}
			while (arena.allocate(cellBytes, false)) {}
			arena.free(fn); arena.free(oneCell);
		}
		const int price = 2 * BASE_CYCLES[u8(OpCode::CLOSURE)] + BASE_CYCLES[u8(OpCode::JMP)] + BASE_CYCLES[u8(OpCode::RET)];
		require(cpu.runUntilDepth(0, price) == RunResult::Halted && cpu.instructionBudgetRemaining == 0,
			"CLOSURE, the closing jump and RET have only their opcode issue prices");
		if (pressure) require(cpu.gcHeap().tableRecordAddress(garbage) == 0, "the capture survived real memory pressure");
		const auto pair = cpu.readCompletionValues();
		require(pair.size() == 2, "factory returns two siblings");
		const u32 first = asClosure(pair.get(0), cpu.gcHeap()), second = asClosure(pair.get(1), cpu.gcHeap());
		cpu.setGlobalByKey(cpu.stringPool().intern("sibling"), valueClosure(second));
		cpu.beginCompletionCall(first);
		require(cpu.runUntilDepth(0, 1000) == RunResult::Halted && cpu.readCompletionValues().get(0) == valueInteger(47)
			&& cpu.readClosureUpvalue(second, 1) == valueInteger(47), "after closing, duplicate descriptors and sibling closures still share one variable");
	}
}

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
void haltedReceivingFrame() {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::CALL), 0, 1, 2);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::RET), 0, 2, 0);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::K1), 0, 0, 0);
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 4},
		{.firstWord = 4, .wordCount = 2, .numParams = 1}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	const int call = BASE_CYCLES[static_cast<u8>(OpCode::CALL)];
	const int ret = BASE_CYCLES[static_cast<u8>(OpCode::RET)]; // One result.
	for (bool scalar : {true, false}) for (bool returning : {false, true}) {
		CpuMachine machine(image, scalar);
		auto& cpu = machine.cpu;
		cpu.runUntilDepth(0, 1); // Bind the closure.
		if (returning) cpu.runUntilDepth(0, call + BASE_CYCLES[static_cast<u8>(OpCode::K1)]);
		auto state = cpu.captureRuntimeState();
		state.haltedUntilIrqThreadAddress = state.activeThreadAddress;
		state.haltedUntilIrqFrameDepth = returning ? 1 : 2;
		cpu.restoreRuntimeState(state);
		cpu.activeThread()->reserveFrame(cpu.activeThread()->stackCapacity);
		cpu.activeThread()->acquireFrame(); // The call gate can reuse an admitted node without allocating.
		if (!scalar) {
			cpu.prepareSystemNativeCode();
			const auto& lookup = *cpu.activeThread()->currentFrame->executionImage->nativeCodeLookup;
			for (int offset : {2, 3, 4}) {
				const u32 pc = machine.rom.textAddress + offset * INSTRUCTION_BYTES;
				const auto* page = lookup.find(pc, 0);
				require(page && page->nativeCode && (*page->nativeCode->cell((pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES)),
					"both frame destinations and CALL must have published code");
			}
		}
		require(cpu.runUntilDepth(0, 100) == RunResult::Halted && cpu.isHaltedUntilIrq()
			&& cpu.instructionBudgetRemaining == 100 - (returning ? ret : call),
			"frame transition completes before the matching HALT, without entering the receiver");
		const int depth = returning ? 0 : 1;
		require(cpu.getFrameDepth() == depth + 1
			&& cpu.readFramePc(depth) == machine.rom.textAddress + (returning ? 3 : 4) * INSTRUCTION_BYTES
			&& test::samePublishedValue(cpu.readFrameRegister(depth, 0), returning ? valueInteger(1) : valueNil()),
			"HALT retains the exact receiver PC and initialized result or formal");
		cpu.clearHaltUntilIrq();
		require(cpu.runUntilDepth(0, 100) == RunResult::Halted && cpu.getFrameDepth() == 0
			&& cpu.readCompletionValues().get(0) == valueInteger(1),
			"waking resumes the receiving instruction without replaying the frame transition");
	}
}

void nativeCallRouting(int params, int args, bool vararg, bool open, bool coldTarget, bool ramRecord, bool alias, int maxStack = 8, int grant = -1) {
	test::Blua32TestImage image;
	image.text.resize(3 * MAPPED_PAGE_BYTE_SIZE);
	const int base = alias ? 7 : 8;
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 6, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::MOV), base, 6, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::CALL), base, open ? 0 : args + 1, 2);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::JMP), 0, 63, 61, 255);
	writeInstruction(image.text, DECODED_PAGE_WORDS, static_cast<u8>(OpCode::RET), 0, 2, 0);
	writeInstruction(image.text, 2 * DECODED_PAGE_WORDS, static_cast<u8>(OpCode::SETGL), 0, 0, 0);
	writeInstruction(image.text, 2 * DECODED_PAGE_WORDS + 1, static_cast<u8>(OpCode::JMP), 0, 63, 62, 255);
	image.functions = {{.firstWord = 0, .wordCount = 5, .maxStack = 16u},
		{.firstWord = DECODED_PAGE_WORDS, .wordCount = 1, .numParams = static_cast<u32>(params),
			.maxStack = params == 0 ? 0u : static_cast<u32>(maxStack), .isVararg = vararg},
		{.firstWord = 2, .wordCount = 3, .maxStack = 16u},
		{.firstWord = 2 * DECODED_PAGE_WORDS, .wordCount = 2, .maxStack = 16u}};
	image.globalNames = {"nativeCallMarker"};
	const u32 record = DYNAMIC_RAM_BASE + 0x1ff0u;
	image.closureRelocations = {{1, ramRecord ? record : test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	CpuMachine machine(image, false);
	if (ramRecord) {
		machine.memory.writeBytes(record, machine.rom.bytes.data() + machine.rom.functionAddresses[1], BLUA32_FUNCTION_RECORD_SIZE);
		machine.memory.writeMappedU32LE(record + BLUA32_FUNCTION_MAX_STACK_OFFSET, 7);
	}
	const u32 markerPc = machine.rom.textAddress + 2 * MAPPED_PAGE_BYTE_SIZE;
	// The immutable caller suffix, callee, and marker have real ROM entry
	// records. Prepare them before execution; this is not a worker race test.
	machine.cpu.prepareSystemNativeCode();
	const u32 calleePc = machine.rom.textAddress + MAPPED_PAGE_BYTE_SIZE;
	machine.cpu.runUntilDepth(0, 256); // Make and retire the first real callee.
	machine.cpu.runUntilDepth(1, 100);
	machine.cpu.prepareSystemNativeCode(); // Publish the target observed by that call.
	auto* thread = machine.cpu.activeThread();
	auto* caller = thread->currentFrame;
	auto* spare = caller->next;
	require(spare && thread->frameDepth() == 1, "warm CALL owns a spare frame and adequate retained Value backing");
	const int count = vararg ? std::max(args - params, 0) : 0;
	const int capacity = std::max({ramRecord ? 7 : params == 0 ? 0 : maxStack, params, 1});
	const int calleeBase = base + 1 + (vararg ? args : 0);
	const int initializedExtent = std::max(params, capacity);
	require(static_cast<size_t>(calleeBase + initializedExtent + (alias ? 0 : 1)) <= thread->stackCapacity,
		"raw formals and a following sentinel remain inside the retained allocation");
	for (int i = 0; i < (vararg ? args : 0) + initializedExtent; ++i) thread->stack.set(base + 1 + i, valueInteger(63));
	const std::array<Value, 5> payloads{valueInteger(99), valueString(machine.cpu.stringPool().intern("native-call-payload")),
		valueFloatBits(0xffa12345), valueBool(true), valueFloatBits(0x80000000)};
	for (int index = 0; index < args; ++index) caller->registers.set(base + 1 + index, payloads[index]);

	caller->writeControl(bmsx::FrameField::Top, open ? base + 1 + args : caller->stackCapacity());
	if (ramRecord) {
		// The cross-page record can change after closure creation without
		// changing the reserved frame or native call target.
		machine.memory.writeMappedU32LE(record + BLUA32_FUNCTION_MAX_STACK_OFFSET, 1024);
	}
	const auto marker = machine.cpu.stringPool().intern("nativeCallMarker");
	machine.cpu.setGlobalByKey(marker, valueBool(false));
	const auto& lookup = *caller->executionImage->nativeCodeLookup;
	auto* calleePage = lookup.find(calleePc, 0);
	auto* alternate = lookup.find(markerPc, 0);
	const u32 word = (calleePc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	const u32 markerWord = (markerPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	require(calleePage->nativeCode && (*calleePage->nativeCode->cell(word)) && alternate->nativeCode && (*alternate->nativeCode->cell(markerWord)),
		"callee and independent marker have live raw native entries");
	// A cold body uses the original RET. Only the shared raw CALL gate can
	// select the independently redirected native body.
	(*calleePage->nativeCode->cell(word)) = coldTarget ? nullptr : (*alternate->nativeCode->cell(markerWord));
	if (coldTarget) calleePage->words[word].dispatchOp = static_cast<u8>(OpCode::RET);
	machine.cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0], machine.rom.textAddress + 2 * INSTRUCTION_BYTES);
	const int callerTop = static_cast<bmsx::i32>(caller->readControl(bmsx::FrameField::Top));
	const int callPrefix = BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + BASE_CYCLES[static_cast<u8>(OpCode::CALL)];
	if (grant < 0) grant = callPrefix + 1;
#if defined(BMSX_NATIVE_GATE_PROFILE)
	const auto& fallbackCalls = machine.cpu.nativeGateProfile().exits[static_cast<size_t>(NativeBlockExit::Call)].entries;
	const auto before = fallbackCalls;
#endif
	require(machine.cpu.runUntilDepth(0, grant) == RunResult::Yielded, "CALL placements and its first callee instruction retain grant accounting");
	if (grant <= callPrefix) {
		require(machine.cpu.instructionBudgetRemaining == grant - callPrefix
			&& valueTag(machine.cpu.getGlobalByKey(marker)) == ValueTag::False
			&& thread->currentFrame == spare && spare->readControl(bmsx::FrameField::Pc) == calleePc,
			"an exhausting CALL completes placement once without entering its raw callee body");
		return;
	}
	if (coldTarget) {
		const auto result = args == 0 ? valueNil() : payloads.front();
		require(valueTag(machine.cpu.getGlobalByKey(marker)) == ValueTag::False && thread->currentFrame == caller
			&& caller->registers.get(base) == result,
			"the admitted cold call enters the interpreter and returns the first formal to the caller");
#if defined(BMSX_NATIVE_GATE_PROFILE)
		require(fallbackCalls == before, "missing compiled code does not re-enter the semantic CALL dispatcher");
#endif
		return;
	}
	const Value first = params > 0 ? (args > 0 ? payloads[0] : valueNil()) : valueInteger(63);
	require(machine.cpu.getGlobalByKey(marker) == first && thread->currentFrame == spare && thread->frameDepth() == 2,
		"warm CALL tail-jumps through the raw native entry without the C++ CALL handler");
	require(caller->readControl(bmsx::FrameField::Pc) == machine.rom.textAddress + 4 * INSTRUCTION_BYTES && static_cast<bmsx::i32>(caller->readControl(bmsx::FrameField::Top)) == callerTop
		&& spare->readControl(FrameField::CallSite) == machine.rom.textAddress + 3 * INSTRUCTION_BYTES
		&& static_cast<bmsx::i32>(spare->readControl(bmsx::FrameField::ReturnBase)) == base && static_cast<bmsx::i32>(spare->readControl(bmsx::FrameField::ReturnCount)) == 2 && !spare->hasControlFlag(FRAME_COMPLETION),
		"native CALL publishes exact caller continuation and callee result obligations");
	require(static_cast<bmsx::i32>(spare->readControl(bmsx::FrameField::VarargBase)) == base + 1 + params && static_cast<bmsx::i32>(spare->readControl(bmsx::FrameField::VarargCount)) == count
		&& spare->stackBase() == calleeBase && static_cast<bmsx::i32>(spare->readControl(bmsx::FrameField::Top)) == params
		&& spare->stackCapacity() == capacity,
		"bound record fields govern shared argument and working windows, including formal parameters beyond maxStack");
	for (int index = 0; index < params; ++index) require(test::samePublishedValue(spare->registers.get(index), index < args ? payloads[index] : valueNil()),
		"fixed arguments retain raw Value bits and missing arguments are nil");
	for (int index = 0; index < count; ++index) require(thread->stack.get(static_cast<bmsx::i32>(spare->readControl(bmsx::FrameField::VarargBase)) + index) == payloads[params + index],
		"varargs retain their ordered original argument slots below the working frame");
}

void wideNativeClosureCallResumesAfterItsBody() {
	constexpr u32 prefix = 4, body = 5, continuation = 6;
	constexpr int callBase = 256;
	test::Blua32TestImage image;
	image.text.resize(2 * MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::WIDE), 1, 0, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::MOV), 0, 0, 0); // R256 = R0
	writeInstruction(image.text, prefix, static_cast<u8>(OpCode::WIDE), 1, 0, 0);
	writeInstruction(image.text, body, static_cast<u8>(OpCode::CALL), 0, 1, 2); // R256(), one result
	writeInstruction(image.text, continuation, static_cast<u8>(OpCode::K1), 1, 0, 0);
	writeInstruction(image.text, 7, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	writeInstruction(image.text, DECODED_PAGE_WORDS, static_cast<u8>(OpCode::KSMI), 0, 0, 27);
	writeInstruction(image.text, DECODED_PAGE_WORDS + 1, static_cast<u8>(OpCode::JMP), 0, 0, 0);
	writeInstruction(image.text, DECODED_PAGE_WORDS + 2, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord = 0, .wordCount = 8, .maxStack = callBase + 1},
		{.firstWord = DECODED_PAGE_WORDS, .wordCount = 3, .maxStack = 1},
		{.firstWord = prefix, .wordCount = 4, .maxStack = callBase + 1}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};

	CpuMachine native(image, false), scalar(image, true);
	native.cpu.prepareSystemNativeCode();
	require(test::runFixedOffer(native.cpu, scalar.cpu, 1000) == RunResult::Halted,
		"a complete guest call leaves a retained frame and sufficient stack backing");
	native.cpu.prepareSystemNativeCode();
	const u32 prefixPc = native.rom.textAddress + prefix * INSTRUCTION_BYTES;
	const u32 bodyPc = native.rom.textAddress + body * INSTRUCTION_BYTES;
	const u32 continuationPc = native.rom.textAddress + continuation * INSTRUCTION_BYTES;
	const u32 calleePc = native.rom.textAddress + MAPPED_PAGE_BYTE_SIZE;
	const auto& caller = *native.cpu.activeThread()->currentFrame;
	const auto& lookup = *caller.executionImage->nativeCodeLookup;
	const auto* page = lookup.find(prefixPc, 0);
	const u32 word = (prefixPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	require(page && page->nativeBlocks && page->nativeBlocks->entry(word)
		&& page->nativeBlocks->entry(word)->terminal.exit == NativeBlockExit::Call && (*page->nativeCode->cell(word)),
		"the exact WIDE prefix has a published native CALL body");
	const auto* calleeEntry = NativeCodeLookup::findEntryCellInRoot(lookup.root(0), calleePc);
	const auto* fallthrough = NativeCodeLookup::findEntryCellInRoot(lookup.root(0), continuationPc);
	require(calleeEntry && *calleeEntry && fallthrough && *fallthrough,
		"the closure entry and caller fallthrough both have live native bodies");
	for (auto* machine : {&native, &scalar}) {
		machine->cpu.clearHaltUntilIrq();
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], prefixPc);
		auto& registers = machine->cpu.activeThread()->currentFrame->registers;
		registers.set(callBase, registers.get(0));
		registers.set(1, valueInteger(0));
	}

	const int enterGrant = BASE_CYCLES[static_cast<u8>(OpCode::CALL)] + BASE_CYCLES[static_cast<u8>(OpCode::KSMI)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	require(test::runFixedOffer(native.cpu, scalar.cpu, enterGrant) == RunResult::Yielded,
		"the first grant enters the raw WIDE call and completes the callee's first source group");
	requireParity(native, scalar);
	require(native.cpu.getFrameDepth() == 2 && native.cpu.readFramePc(1) == calleePc + 2 * INSTRUCTION_BYTES
		&& native.cpu.readFrameRegister(1, 0) == valueInteger(27),
		"the callee's branch publishes its computed value before RET");
	require(native.cpu.readFrameCallSitePc(1) == bodyPc && native.cpu.readFramePc(0) == continuationPc,
		"the callee records the physical CALL body and its caller the following instruction");
	require(caller.nativeContinuationCells[0] == fallthrough && caller.nativeContinuationPc == continuationPc,
		"the direct native CALL gate, not the scalar helper, binds the caller's live continuation");

	const int returnGrant = BASE_CYCLES[static_cast<u8>(OpCode::RET)];
	require(test::runFixedOffer(native.cpu, scalar.cpu, returnGrant) == RunResult::Yielded,
		"the callee's RET exhausts the next grant");
	requireParity(native, scalar);
	require(native.cpu.getFrameDepth() == 1 && native.cpu.readFramePc(0) == continuationPc
		&& native.cpu.readFrameRegister(0, callBase) == valueInteger(27)
		&& native.cpu.readFrameRegister(0, 1) == valueInteger(0), "the return commits without executing the fallthrough");
	const int finishGrant = BASE_CYCLES[static_cast<u8>(OpCode::K1)] + BASE_CYCLES[static_cast<u8>(OpCode::HALT)];
	require(test::runFixedOffer(native.cpu, scalar.cpu, finishGrant) == RunResult::Halted,
		"the next grant completes the caller continuation");
	requireParity(native, scalar);
	require(native.cpu.lastPc == continuationPc + INSTRUCTION_BYTES && native.cpu.readFramePc(0) == continuationPc + 2 * INSTRUCTION_BYTES
		&& native.cpu.readFrameRegister(0, 1) == valueInteger(1), "resume executes the continuation after the WIDE body and its HALT");
}

// Enter two instances of one prototype independently. Their captured parameters
// have different contents; the second cell is still open in the parked caller.
void immutableCaptureRootAndSide() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	image.text.resize(2 * MAPPED_PAGE_BYTE_SIZE);
	const auto emit = [&](u32 word, OpCode op, int a = 0, int b = 0, int c = 0) {
		writeInstruction(image.text, word, u8(op), a, b, c);
	};
	emit(0, OpCode::KSMI, 0, 0, 11);
	emit(1, OpCode::WIDE); emit(2, OpCode::CLOSURE, 1);
	emit(3, OpCode::JMP, 1); // Close the first instance.
	emit(4, OpCode::KSMI, 0, 0, 27);
	emit(5, OpCode::WIDE); emit(6, OpCode::CLOSURE, 2);
	emit(7, OpCode::HALT); emit(8, OpCode::JMP, 1); emit(9, OpCode::RET, 0, 1);
	emit(DECODED_PAGE_WORDS, OpCode::GETUP, 0);
	emit(DECODED_PAGE_WORDS + 1, OpCode::RET, 0, 2);
	image.functions = {{.firstWord = 0, .wordCount = 10, .maxStack = 4},
		{.firstWord = DECODED_PAGE_WORDS, .wordCount = 2, .maxStack = 1, .staticClosure = false, .upvalues = {{true, 0, true}}}};
	const u32 proto = test::blua32TestFunctionAddress(RomImageDomain::System, 1);
	image.closureRelocations = {{2, proto}, {6, proto}};
	CpuMachine machine(image, false);
	auto& cpu = machine.cpu;
	require(cpu.runUntilDepth(0, 1000) == RunResult::Halted, "factory creates both instances");
	cpu.clearHaltUntilIrq();
	const u32 first = valuePayload(cpu.readFrameRegister(0, 1)), second = valuePayload(cpu.readFrameRegister(0, 2));
	require(!Upvalue::isOpen(machine.memory, ClosureRecord::captureAddress(machine.memory, first, 0))
		&& Upvalue::isOpen(machine.memory, ClosureRecord::captureAddress(machine.memory, second, 0)), "independent open and closed cells");
	const auto finish = [&] {
		cpu.runUntilDepth(1, 200);
		require(cpu.getFrameDepth() == 1 && cpu.readCompletionValues().size() == 1, "reader returned a single value");
		return cpu.readCompletionValues().get(0);
	};
	const auto run = [&](u32 closure) { cpu.beginCompletionCall(closure); return finish(); };
	for (unsigned i = 0; i <= NativeTraceHotCounts::Initial; ++i)
		require(run(first) == valueInteger(11), "closed immutable root warms with its capture");
	const auto pc = cpu.readClosureBinding(first).entry.codeAddress;
	const auto* catalog = cpu.activeThread()->currentFrame->executionImage;
	const u32 word = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	cpu.runUntilDepth(0, 0);
	test::waitForNativePublication(cpu, [&] {
		const auto* page = catalog->nativeCodeLookup ? catalog->nativeCodeLookup->find(pc, 0) : nullptr;
		return page && page->nativeBlocks && page->nativeBlocks->entry(word);
	});
	const auto root = catalog->nativeCodeLookup->find(pc, 0)->nativeBlocks->entry(word)->region;
	for (unsigned i = 0; i <= NATIVE_SIDE_EXIT_THRESHOLD; ++i)
		require(run(second) == valueInteger(27), "unissued root identity miss reads the second open cell");
	cpu.runUntilDepth(0, 0);
	test::waitForNativePublication(cpu, [&] { return !root->sideTraces().empty(); });
	require(run(first) == valueInteger(11) && run(second) == valueInteger(27), "both specialized entries remain independent");

	// The BIOS editor sees real cells. As in LuaJIT's debug API it does
	// not turn a lexical constant in an already compiled trace into a load.
	BuiltinResults out;
	for (const auto closure : {first, second}) {
		cpu.beginCompletionCall(closure);
		const Value args[]{valueThread(cpu.activeThread()->address), valueInteger(1), valueInteger(0), valueInteger(71)};
		ThreadRecord::invokeDiagnostic(cpu.gcHeap(), BuiltinFunctionId::SetFrameUpvalue, {args, 4}, out);
		ThreadRecord::invokeDiagnostic(cpu.gcHeap(), BuiltinFunctionId::GetFrameUpvalue, {args, 3}, out);
		require(out[0] == valueInteger(71), "frame inspection reads the edited cell");
		out.clear();
		require(finish() == valueInteger(closure == first ? 11 : 27), "recorded root or side keeps the immutable literal");
	}
	root->retire(NativeRetirement::Feedback);
	require(run(first) == valueInteger(71) && run(second) == valueInteger(71), "fresh execution observes the edited cells");
}

void retainedOpenSlotOutlivesItsSource() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	image.text.resize(19 * INSTRUCTION_BYTES);
	const auto emit = [&](u32 word, OpCode op, u8 a = 0, u8 b = 0, u8 c = 0) {
		writeInstruction(image.text, word, u8(op), a, b, c);
	};
	emit(0, OpCode::WIDE); emit(1, OpCode::CLOSURE, 0);
	emit(2, OpCode::KBOOL, 1, 1); emit(3, OpCode::K0, 2);
	emit(4, OpCode::WIDE); emit(5, OpCode::CLOSURE, 4); emit(6, OpCode::CALL, 4, 1, 1);
	emit(7, OpCode::K1, 4);
	emit(8, OpCode::ADD, 2, 2, 4); emit(9, OpCode::MOV, 5, 2);
	writeInstruction(image.text, 10, u8(OpCode::JMPIF), 1, 63, 61, 255); // back to word 8
	emit(11, OpCode::HALT); emit(12, OpCode::JMP, 1); emit(13, OpCode::RET, 0, 1);
	emit(14, OpCode::K0, 5); emit(15, OpCode::GETUP, 0); emit(16, OpCode::RET, 0, 2);
	emit(17, OpCode::HALT); emit(18, OpCode::RET, 0, 1);
	image.functions = {{.firstWord = 0, .wordCount = 14, .maxStack = 6},
		{.firstWord = 14, .wordCount = 3, .maxStack = 6, .staticClosure = false, .upvalues = {{true, 5}}},
		{.firstWord = 17, .wordCount = 2, .maxStack = 1}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)},
		{5, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}};
	CpuMachine machine(image, false);
	auto& cpu = machine.cpu;
	require(cpu.runUntilDepth(0, 1000) == RunResult::Halted && cpu.getFrameDepth() == 2, "stopped in a callee borrowing the old reader's R5");
	const u32 reader = asClosure(cpu.readFrameRegister(0, 0), cpu.gcHeap());
	// Newly created closures would capture R1. The published branch proof
	// for that source need not name R5. The existing closure still can.
	image.functions[1].upvalues[0].index = 1;
	auto next = test::encodeBlua32TestRom(RomImageDomain::System, image, test::RAM_CODE_FIXTURE_BYTES);
	const u32 directory = next.functionAddresses[0];
	const u32 data = (u32(next.bytes.size()) + 3u) & ~3u;
	next.bytes.resize(data + sizeof(u32));
	writeLE32(next.bytes.data() + directory + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET, data);
	writeLE32(next.bytes.data() + directory + BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET, 1);
	writeLE32(next.bytes.data() + data, (10u << 16) | 5u);
	machine.memory.installSystemRom(next.bytes);
	cpu.replaceExecutionImage(machine.addresses.resolveSystemDomain());
	cpu.clearHaltUntilIrq();
	const auto state = cpu.captureRuntimeState();
	const auto ram = machine.memory.captureSaveState();
	for (const bool restore : {false, true}) {
		if (restore) { machine.memory.restoreSaveState(ram); cpu.restoreRuntimeState(state); }
		const u32 loop = next.textAddress + 8 * INSTRUCTION_BYTES;
		require(cpu.runUntilDepth(0, 100000) == RunResult::Yielded, "the retained writer warms a backedge");
		auto* page = cpu.activeThread()->currentFrame->executionImage->decodedPages.find(loop & ~MAPPED_PAGE_BYTE_MASK);
		test::waitForNativeEntry(cpu, *page, (loop & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
		const auto before = cpu.readClosureUpvalue(reader, 0);
		require(cpu.runUntilDepth(0, 4096) == RunResult::Yielded, "the native loop runs on a fresh grant");
		cpu.activeThread()->currentFrame->registers.set(1, valueBool(false));
		require(cpu.runUntilDepth(0, 100) == RunResult::Halted && cpu.readClosureUpvalue(reader, 0) != before
			&& cpu.readClosureUpvalue(reader, 0) == cpu.readFrameRegister(0, 2),
			"the native exit publishes the actual open cell after replacement and same-media restore");
		const auto saved = cpu.readFrameRegister(0, 2);
		cpu.clearHaltUntilIrq();
		require(cpu.runUntilDepth(0, 1000) == RunResult::Halted, "the replacement scope returns");
		cpu.beginCompletionCall(reader);
		require(cpu.runUntilDepth(0, 1000) == RunResult::Halted && cpu.readCompletionValues().get(0) == saved,
			"the retained reader sees the last update after its defining stack is reused");
	}
}

void recordedReturnLinksItsPhysicalCaller() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	image.text.resize(2 * MAPPED_PAGE_BYTE_SIZE);
	constexpr u32 root = 16, continuation = root + 1, child = DECODED_PAGE_WORDS;
	const auto emit = [&](u32 word, OpCode op, u8 a = 0, u8 b = 0, u8 c = 0) {
		writeInstruction(image.text, word, u8(op), a, b, c);
	};
	emit(0, OpCode::WIDE); emit(1, OpCode::CLOSURE, 7); emit(2, OpCode::HALT); emit(3, OpCode::RET, 0, 1);
	emit(root, OpCode::CALL, 0, 2, 2); emit(continuation, OpCode::K1, 3);
	writeInstruction(image.text, root + 2, u8(OpCode::JMPIF), 4, 63, 62, 255); // back to continuation
	emit(root + 3, OpCode::HALT); emit(root + 4, OpCode::RET, 0, 1);
	emit(child, OpCode::JMPIF, 0, 0, 1); emit(child + 1, OpCode::RET, 0, 1); emit(child + 2, OpCode::RET, 0, 2);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 8},
		{.firstWord = root, .wordCount = 5, .maxStack = 8},
		{.firstWord = child, .wordCount = 3, .numParams = 1, .maxStack = 1}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}};
	CpuMachine machine(image, false);
	auto& cpu = machine.cpu;
	require(cpu.runUntilDepth(0, 100) == RunResult::Halted, "boot binds the Lua callee");
	auto& frame = *cpu.activeThread()->currentFrame;
	const auto pc = [&](u32 word) { return machine.rom.textAddress + word * INSTRUCTION_BYTES; };
	const auto run = [&](u32 entry, bool branch, int grant = 100) {
		cpu.clearHaltUntilIrq();
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[1], pc(entry));
		frame.registers.set(0, frame.registers.get(7)); frame.registers.set(1, valueBool(branch)); frame.registers.set(3, valueNil());
		frame.setTop(2);
		return cpu.runUntilDepth(0, grant);
	};
	const auto poll = [&] { cpu.clearHaltUntilIrq(); cpu.runUntilDepth(0, 0); };
	const auto published = [&](u32 entry) {
		poll();
		auto* page = frame.executionImage->decodedPages.find(pc(entry) & ~MAPPED_PAGE_BYTE_MASK);
		const u32 word = (pc(entry) & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
		test::waitForNativeEntry(cpu, *page, word);
		return page->nativeBlocks->entry(word).get();
	};
	for (u32 i = 0; i <= NativeTraceHotCounts::Initial; ++i)
		require(run(root, false) == RunResult::Halted, "warm the returning call");
	const auto* head = published(root);
	frame.registers.set(4, valueBool(true));
	require(run(continuation, false, 4096) == RunResult::Yielded, "the caller continuation becomes an independent loop");
	const auto* target = published(continuation);
	frame.registers.set(4, valueBool(false));
	require(target->region->traceLink == NativeTraceLink::Loop && head->terminal.activation && head->region != target->region,
		"the call owns an inline activation; the continuation has its own public loop head");
	for (u32 i = 0; i < NATIVE_SIDE_EXIT_THRESHOLD; ++i)
		require(run(root, true) == RunResult::Halted && valueTag(frame.registers.get(0)) == ValueTag::True, "warm the other callee RET");
	poll();
	test::waitForNativePublication(cpu, [&] { return !head->region->sideTraces().empty(); });
	const auto& side = *head->region->sideTraces().front();
	const auto& tail = side.terminal;
	require(side.firstPc == pc(child + 2) && !tail.activation && tail.nextPc == target->firstPc && tail.link.patchAddress,
		"the side's inline RET links at the physical caller, not at a callee frame");
	require(run(root, true) == RunResult::Halted && tail.link.target == target && frame.registers.get(3) == valueInteger(1),
		"a funded RET reaches and links the caller marker");
	const int debit = BASE_CYCLES[u8(OpCode::CALL)] + BASE_CYCLES[u8(OpCode::JMPIF)] + BASE_CYCLES[u8(OpCode::RET)];
	require(run(root, true, debit) == RunResult::Yielded && cpu.instructionBudgetRemaining == 0 && cpu.getFrameDepth() == 1
		&& cpu.readFramePc(0) == pc(continuation) && frame.readWindow(FrameField::Top) == 1
		&& valueTag(frame.registers.get(0)) == ValueTag::True && isNil(frame.registers.get(3)),
		"an exhausted linked RET places and pays for one result without entering the caller marker");
	const auto targetRegion = target->region;
	targetRegion->retire(NativeRetirement::Capacity);
	require(!tail.link.target && run(root, true) == RunResult::Halted && valueTag(frame.registers.get(0)) == ValueTag::True
		&& frame.registers.get(3) == valueInteger(1), "withdrawal unlinks the tail without losing the returned value or continuation");
}

void recordedCallOnNextPage() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	image.textAlignment = MAPPED_PAGE_BYTE_SIZE;
	image.text.resize(2 * MAPPED_PAGE_BYTE_SIZE);
	constexpr u32 root = DECODED_PAGE_WORDS - 1, child = root + 5;
	const auto emit = [&](u32 word, OpCode op, u8 a = 0, u8 b = 0, u8 c = 0) {
		writeInstruction(image.text, word, u8(op), a, b, c);
	};
	// KSMI and CALL occupy the same word offset on different pages.
	emit(0, OpCode::KSMI, 2); emit(1, OpCode::WIDE); emit(2, OpCode::CLOSURE, 7); emit(3, OpCode::HALT); emit(4, OpCode::RET, 0, 1);
	emit(root, OpCode::MOV, 1, 3); emit(root + 1, OpCode::CALL, 0, 2, 2);
	emit(root + 2, OpCode::HALT); emit(root + 3, OpCode::RET, 0, 1);
	emit(child, OpCode::RET, 0, 2);
	image.functions = {{.firstWord=0, .wordCount=5, .maxStack=8}, {.firstWord=root, .wordCount=4, .maxStack=8},
		{.firstWord=child, .wordCount=1, .numParams=1}};
	image.closureRelocations = {{2, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}};
	CpuMachine machine(image, false);
	auto& cpu = machine.cpu;
	require(cpu.runUntilDepth(0, 100) == RunResult::Halted, "boot creates the identity closure");
	auto& frame = *cpu.activeThread()->currentFrame;
	const u32 pc = machine.rom.textAddress + root * INSTRUCTION_BYTES;
	const auto call = [&](Value function) {
		cpu.clearHaltUntilIrq();
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[1], pc);
		frame.registers.set(0, function); frame.registers.set(3, valueInteger(37)); frame.setTop(4);
		require(cpu.runUntilDepth(0, 100) == RunResult::Halted && frame.registers.get(0) == valueInteger(37),
			"the recorded call returns the supplied integer");
	};
	for (u32 i = 0; i <= NativeTraceHotCounts::Initial; ++i) call(valueBuiltinFunction(BuiltinFunctionId::ToInteger));
	cpu.clearHaltUntilIrq(); cpu.runUntilDepth(0, 0);
	auto* page = frame.executionImage->decodedPages.find(pc & ~MAPPED_PAGE_BYTE_MASK);
	test::waitForNativeEntry(cpu, *page, root);
	const auto& exit = page->nativeBlocks->entry(root)->terminal;
	require(exit.exit == NativeBlockExit::Call && exit.currentPc == pc + INSTRUCTION_BYTES,
		"the actual recorded body crosses the page before its CALL");
	call(frame.registers.get(7));
	cpu.clearHaltUntilIrq();
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0], machine.rom.textAddress);
	frame.registers.set(2, valueInteger(99));
	require(cpu.runUntilDepth(0, 100) == RunResult::Halted && frame.registers.get(2) == valueInteger(0),
		"observing a new callee preserves the instruction at the same offset on the entry page");
}

enum class CallProfile { Fixed, ExactClosure, PolymorphicPrototype, CancelRecording, DiscardSubmission };

void nativeCallProfileKeepsCaptures(int supplied, u32 formals, CallProfile profile = CallProfile::Fixed, bool restore = false) {
	const bool inlineCall = profile != CallProfile::Fixed;
	const int padded = static_cast<int>(formals) - supplied;
	test::Blua32TestImage image;
	image.mappedCode = false;
	image.text.resize(4 * MAPPED_PAGE_BYTE_SIZE);
	const auto instruction = [&](u32 word, OpCode op, int a = 0, int b = 0, int c = 0) {
		writeInstruction(image.text, word, static_cast<u8>(op), a, b, c);
	};
	instruction(0, OpCode::KSMI, 0, 0, 11);
	instruction(1, OpCode::WIDE);
	instruction(2, OpCode::CLOSURE, 1);
	instruction(3, OpCode::WIDE);
	instruction(4, OpCode::CLOSURE, 3); // A different function keeps the first cell alive independently.
	instruction(5, OpCode::JMP, 1);
	instruction(6, OpCode::KSMI, 0, 0, 27);
	instruction(7, OpCode::WIDE);
	instruction(8, OpCode::CLOSURE, 2);
	instruction(9, OpCode::JMP, 1);
	instruction(10, OpCode::HALT);
	// Another allocation of the same prototype, callable independently of boot.
	instruction(11, OpCode::KSMI, 0, 0, 53);
	instruction(12, OpCode::WIDE);
	instruction(13, OpCode::CLOSURE, 8);
	instruction(14, OpCode::JMP, 1);
	instruction(15, OpCode::MOV, 0, 8);
	instruction(16, OpCode::HALT);
	instruction(17, OpCode::RET, 0, 1);
	instruction(DECODED_PAGE_WORDS, OpCode::GETUP, 0);
	instruction(DECODED_PAGE_WORDS + 1, OpCode::RET, 0, 2);
	instruction(2 * DECODED_PAGE_WORDS, OpCode::KSMI, 0, 0, 39);
	instruction(2 * DECODED_PAGE_WORDS + 1, OpCode::RET, 0, 2);
	constexpr auto callWord = 3 * DECODED_PAGE_WORDS;
	const bool prefix = inlineCall && profile != CallProfile::PolymorphicPrototype;
	const u32 callBody = callWord + prefix;
	if (prefix) instruction(callWord, OpCode::K1, 9);
	instruction(callBody, OpCode::CALL, 4, supplied + 1, 2);
	instruction(callBody + 1, OpCode::HALT);
	instruction(callBody + 2, OpCode::RET, 0, 1);
	image.functions = {{.firstWord = 0, .wordCount = 18, .maxStack = 16},
		{.firstWord = DECODED_PAGE_WORDS, .wordCount = 2, .numParams = formals, .maxStack = 3,
			.staticClosure = false, .upvalues = {{true, 0}}},
		{.firstWord = 2 * DECODED_PAGE_WORDS, .wordCount = 2, .numParams = 2, .maxStack = 3,
			.staticClosure = false, .upvalues = {{true, 0}}},
		{.firstWord = callWord, .wordCount = 3u + prefix, .maxStack = 16}};
	const auto prototype = test::blua32TestFunctionAddress(RomImageDomain::System, 1);
	image.closureRelocations = {{2, prototype}, {8, prototype},
		{4, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}, {13, prototype}};
	CpuMachine generated(image, false), scalar(image, true);
	generated.cpu.prepareSystemNativeCode();
	require(test::runFixedOffer(generated.cpu, scalar.cpu, 100) == RunResult::Halted, "ROM constructs both actual closures");
	const auto allocateThird = [&] {
		for (auto* machine : {&generated, &scalar}) {
			machine->cpu.clearHaltUntilIrq();
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0],
				machine->rom.textAddress + 11 * INSTRUCTION_BYTES);
		}
		require(test::runFixedOffer(generated.cpu, scalar.cpu, 100) == RunResult::Halted, "allocate and close the third instance");
	};
	if (profile == CallProfile::PolymorphicPrototype) allocateThird();
	if (restore) {
		for (auto* machine : {&generated, &scalar}) machine->cpu.restoreRuntimeState(machine->cpu.captureRuntimeState());
		generated.cpu.prepareSystemNativeCode();
	}
	const u32 pc = generated.rom.textAddress + callWord * INSTRUCTION_BYTES;
	const u32 word = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	const u32 callPc = pc + prefix * INSTRUCTION_BYTES;
	const int prefixCycles = prefix ? BASE_CYCLES[u8(OpCode::K1)] : 0;
	const auto* owner = generated.cpu.activeThread()->currentFrame->executionImage;
	auto* page = owner->nativeCodeLookup->find(pc, 0);
	require(page && page->nativeBlocks && page->nativeBlocks->entry(word)
		&& page->nativeBlocks->entry(word)->terminal.callStrategy == NativeCallStrategy::Observe
		&& page->words[word + prefix].nativeCallTarget() == DecodedInstruction::CALL_TARGET_UNSEEN,
		"cold generated CALL has no invented target identity");
	const auto* original = page->nativeBlocks->entry(word).get();
	const auto originalRegion = original->region;
	const auto restart = [&](int selected) {
		for (auto* machine : {&generated, &scalar}) {
			machine->cpu.clearHaltUntilIrq();
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[3], pc);
			auto& registers = machine->cpu.activeThread()->currentFrame->registers;
			registers.set(4, registers.get(selected));
			registers.set(5, valueInteger(90));
			registers.set(6, valueInteger(91));
			registers.set(7, valueBool(true));
			if (prefix) registers.set(9, valueNil());
		}
	};
	restart(1);
	require(test::runFixedOffer(generated.cpu, scalar.cpu, 100) == RunResult::Halted
		&& generated.cpu.readFrameRegister(0, 4) == valueInteger(11),
		"first observation executes the actual ordinary CALL and its return");
	requireParity(generated, scalar);
	require(page->words[word + prefix].nativeCallTarget() == prototype && page->nativeBlocks
		&& page->nativeBlocks->entry(word).get() == original && original->region == originalRegion,
		"compiled execution records the installed prototype without replacing its own valid body");
	const auto& fixed = page->nativeBlocks->entry(word)->terminal;
	const auto fixedRegion = page->nativeBlocks->entry(word)->region;
	require(fixed.callStrategy == NativeCallStrategy::Fixed && fixed.fixedCall.plan.prototype == prototype
		&& fixed.fixedCall.plan.copied == supplied && fixed.fixedCall.plan.padded == padded
		&& fixed.fixedCall.entryCells[0] && *fixed.fixedCall.entryCells[0],
		"the installed call learns its guarded layout and entry cell without eviction or recompilation");
	if (inlineCall) {
		fixedRegion->retire(NativeRetirement::Feedback);
		for (u32 i = 0; i < NativeTraceHotCounts::Initial; ++i) {
			restart(1);
			require(test::runFixedOffer(generated.cpu, scalar.cpu, 100) == RunResult::Halted, "warm the verified caller");
		}
		restart(1);
		require(test::runFixedOffer(generated.cpu, scalar.cpu, prefixCycles + BASE_CYCLES[u8(OpCode::CALL)]) == RunResult::Yielded,
			"an exact CALL grant exposes the callee even on the first adaptive request");
		requireParity(generated, scalar);
		require(!page->nativeBlocks || !page->nativeBlocks->entry(word), "CALL alone has not recorded a callee instruction");
		if (prefix) {
			const auto callee = generated.cpu.readFrameRegister(0, 1);
			test::runFixedOffer(generated.cpu, scalar.cpu, 100, 1); // RET has issued; the recorder has not seen HALT.
			require(generated.cpu.getFrameDepth() == 1 && generated.cpu.readFramePc(0) == callPc + INSTRUCTION_BYTES,
				"the physical callee has returned before the trace is submitted");
			auto& registers = generated.cpu.activeThread()->currentFrame->registers;
			registers.set(1, valueNil());
			generated.cpu.collectHeap();
			require(generated.cpu.gcHeap().closureRecordAddress(valuePayload(callee)) == valuePayload(callee),
				"the active recorder owns its exact constant without a live Lua slot");
			if (profile != CallProfile::CancelRecording)
				require(test::runFixedOffer(generated.cpu, scalar.cpu, 100) == RunResult::Halted, "submit at the caller HALT");
			if (profile != CallProfile::ExactClosure) {
				generated.cpu.setInstructionObserver({});
				generated.cpu.collectHeap();
				require(!generated.cpu.gcHeap().closureRecordAddress(valuePayload(callee)),
					"cancelling the recording or discarding its submission releases the constant");
				return;
			}
			generated.cpu.collectHeap(); // No CPU publication poll since submission.
			require(generated.cpu.gcHeap().closureRecordAddress(valuePayload(callee)) == valuePayload(callee),
				"the submitted trace still owns the constant before the next grant");
			registers.set(1, callee);
		} else require(test::runFixedOffer(generated.cpu, scalar.cpu, 100) == RunResult::Halted, "execute the actual callee path");
		generated.cpu.clearHaltUntilIrq(); scalar.cpu.clearHaltUntilIrq();
		test::runFixedOffer(generated.cpu, scalar.cpu, 0);
		test::waitForNativeEntry(generated.cpu, *page, word);
		const auto& enter = page->nativeBlocks->entry(word)->terminal;
		require(enter.exit == NativeBlockExit::Continue && enter.activation && enter.activation->target.prototype == prototype,
			"the adaptive caller enters a private version of the already resident callee");
		requireParity(generated, scalar);
		const auto& block = *page->nativeBlocks->entry(word);
		const auto root = block.region;
		const auto guard = std::ranges::find_if(block.sideExits, [](const auto& site) {
			return site.exit == NativeBlockExit::ScalarBoundary && site.link.guard;
		});
		require(guard != block.sideExits.end(), "the trace can leave its specialized call path");
		const auto runClosure = [&](int selected, int expected) {
			restart(selected);
			require(test::runFixedOffer(generated.cpu, scalar.cpu, 100) == RunResult::Halted
				&& generated.cpu.readFrameRegister(0, 4) == valueInteger(expected), "each call reads its own current capture");
			requireParity(generated, scalar);
		};
		const auto& exact = enter.activation->closure;
		if (profile == CallProfile::PolymorphicPrototype) {
			require(!exact.address, "three allocations before recording guard the prototype, not the first observed closure");
			for (int i = 0; i < NATIVE_SIDE_EXIT_THRESHOLD; ++i) {
				runClosure(0, 53); runClosure(2, 27); runClosure(1, 11);
			}
			require(!guard->link.guard->visits && !guard->link.target, "all three distinct instances satisfy one prototype guard");
		} else {
			const auto first = valuePayload(generated.cpu.readFrameRegister(0, 1));
			require(exact.address == first,
				"two allocations still specialize on the recorded closure");
			for (auto* machine : {&generated, &scalar}) {
				const u32 closure = valuePayload(machine->cpu.readFrameRegister(0, 1));
				Upvalue::store(machine->cpu.gcHeap(), ClosureRecord::captureAddress(machine->memory, closure, 0), valueInteger(71));
			}
			runClosure(1, 71); // Fold UREFC, not the mutable value.
			for (int i = 0; i < NATIVE_SIDE_EXIT_THRESHOLD; ++i) runClosure(2, 27);
			generated.cpu.clearHaltUntilIrq(); scalar.cpu.clearHaltUntilIrq();
			test::runFixedOffer(generated.cpu, scalar.cpu, 0);
			test::waitForNativePublication(generated.cpu, [&] { return guard->link.target; });
			const auto* child = guard->link.target;
			require(child->firstPc == guard->nextPc && child->terminal.activation
				&& child->terminal.activation->closure.address == valuePayload(generated.cpu.readFrameRegister(0, 2)),
				"the linked side resumes its snapshot with the other closure of the same prototype");
			restart(2);
			for (auto* machine : {&generated, &scalar}) {
				auto& cpu = machine->cpu;
				auto result = cpu.runUntilDepth(0, prefixCycles);
				int spent = prefixCycles - cpu.instructionBudgetRemaining;
				if (result == RunResult::Yielded) {
					result = cpu.runUntilDepth(0, 100);
					spent += 100 - cpu.instructionBudgetRemaining;
				}
				require(result == RunResult::Halted && cpu.readFrameRegister(0, 9) == valueInteger(1)
					&& cpu.readFrameRegister(0, 4) == valueInteger(27)
					&& spent == prefixCycles + BASE_CYCLES[u8(OpCode::CALL)] + BASE_CYCLES[u8(OpCode::GETUP)]
						+ BASE_CYCLES[u8(OpCode::RET)] + BASE_CYCLES[u8(OpCode::HALT)],
					"the prefix and selected call return their values and are charged once across the offers");
			}
			requireParity(generated, scalar);
			runClosure(2, 27); runClosure(1, 71);
			for (auto* machine : {&generated, &scalar}) machine->cpu.activeThread()->currentFrame->registers.set(1, valueNil());
			generated.cpu.collectHeap();
			scalar.cpu.collectHeap();
			require(generated.cpu.gcHeap().closureRecordAddress(first) == first && !scalar.cpu.gcHeap().closureRecordAddress(first),
				"only the installed exact trace still owns the first closure");
			allocateThird();
			runClosure(0, 53); runClosure(2, 27);
		}
		runClosure(3, 39);
		require(page->nativeBlocks->entry(word)->region == root && page->words[word + prefix].nativeCallTarget() == prototype,
			"a different prototype takes the actual CALL without withdrawing a valid recorded path");
		if (profile == CallProfile::ExactClosure) {
			const auto first = exact.address;
			const auto second = valuePayload(generated.cpu.readFrameRegister(0, 2));
			generated.cpu.activeThread()->currentFrame->registers.set(2, valueNil());
			generated.cpu.collectHeap();
			require(generated.cpu.gcHeap().closureRecordAddress(second) == second &&
				Upvalue::load(generated.memory, ClosureRecord::captureAddress(generated.memory, second, 0)) == valueInteger(27),
				"the private side owns its closure and the collector follows its capture");
			root->retire(NativeRetirement::Feedback);
			generated.cpu.collectHeap();
			require(!generated.cpu.gcHeap().closureRecordAddress(first) && !generated.cpu.gcHeap().closureRecordAddress(second),
				"retiring the tree releases both constants even while a host observer holds the region");
		}
		return;
	}
	restart(2);
	require(test::runFixedOffer(generated.cpu, scalar.cpu, 100) == RunResult::Halted
		&& generated.cpu.readFrameRegister(0, 4) == valueInteger(27),
		"a warmed closure with its own captures calls and returns within one native grant");
	require(generated.cpu.getFrameDepth() == 1 && generated.cpu.getFrameRegisterCount(0) == 5,
		"the native return publishes only its live caller and selected result extent");
	requireParity(generated, scalar);
	const int callCycles = BASE_CYCLES[static_cast<u8>(OpCode::CALL)];
	const int throughGetup = callCycles + BASE_CYCLES[static_cast<u8>(OpCode::GETUP)];
	const int calleeCycles = BASE_CYCLES[static_cast<u8>(OpCode::GETUP)] + BASE_CYCLES[static_cast<u8>(OpCode::RET)];
	restart(2);
	require(test::runFixedOffer(generated.cpu, scalar.cpu, callCycles) == RunResult::Yielded,
		"exact CALL funding publishes admission before either backend enters the callee");
	for (auto* machine : {&generated, &scalar}) {
		const auto& callee = *machine->cpu.activeThread()->currentFrame;
		require(machine->cpu.getFrameDepth() == 2 && test::samePublishedValue(callee.registers.get(1), padded ? valueNil() : valueInteger(91)),
			"fixed arity preserves the supplied argument or nil-pads the missing one");
		if (formals == 3) require(isNil(callee.registers.get(2)), "padding clears every missing tagged slot");
	}
	requireParity(generated, scalar);
	require(test::runFixedOffer(generated.cpu, scalar.cpu, calleeCycles) == RunResult::Yielded
		&& generated.cpu.instructionBudgetRemaining == 0 && scalar.cpu.instructionBudgetRemaining == 0,
		"the complete capture-read and return pays each opcode once");
	require(generated.cpu.getFrameDepth() == 1 && generated.cpu.readFramePc(0) == pc + INSTRUCTION_BYTES
		&& generated.cpu.readFrameRegister(0, 4) == valueInteger(27),
		"the actual closure's capture returns without executing the caller continuation");
	requireParity(generated, scalar);

	// Bounded-group progress belongs to the native implementation. Give the
	// independent completion schedules below enough authored funding for HALT.
	restart(2);
	require(generated.cpu.runUntilDepth(0, throughGetup) == RunResult::Yielded
		&& generated.cpu.getFrameDepth() == 1 && generated.cpu.readFramePc(0) == pc + INSTRUCTION_BYTES
		&& generated.cpu.readFrameRegister(0, 4) == valueInteger(27)
		&& generated.cpu.instructionBudgetRemaining == throughGetup - callCycles - calleeCycles,
		"positive native callee admission completes its return and retains the complete negative debt");
	const int completeCycles = callCycles + calleeCycles + BASE_CYCLES[static_cast<u8>(OpCode::HALT)];
	for (const int grant : {1, callCycles, throughGetup}) {
		restart(2);
#if defined(BMSX_NATIVE_GATE_PROFILE)
		const auto& coldCalls = generated.cpu.nativeGateProfile().exits[static_cast<size_t>(NativeBlockExit::Call)].entries;
		const u64 before = coldCalls;
#endif
		for (auto* machine : {&generated, &scalar}) {
			const auto executed = test::runFixtureSchedule(machine->cpu, {grant, completeCycles - grant});
			require(executed.result == RunResult::Halted && executed.consumed == completeCycles
				&& machine->cpu.getFrameDepth() == 1 && machine->cpu.getFrameRegisterCount(0) == 5
				&& machine->cpu.readFrameRegister(0, 4) == valueInteger(27),
				"fixed independent funding completes the actual capture call with exact result placement and tariff");
		}
#if defined(BMSX_NATIVE_GATE_PROFILE)
		require(coldCalls == before + static_cast<u64>(grant <= callCycles),
			"the known prototype only takes semantic CALL when the grant cannot enter its body");
#endif
		requireParity(generated, scalar);
	}
	restart(3);
	require(test::runFixedOffer(generated.cpu, scalar.cpu, 100) == RunResult::Halted
		&& generated.cpu.readFrameRegister(0, 4) == valueInteger(39), "a new prototype calls the actual semantic target");
	require(page->words[word + prefix].nativeCallTarget() == DecodedInstruction::CALL_TARGET_DISABLED
		&& page->nativeBlocks->entry(word).get() == original && original->region == fixedRegion
		&& fixed.callStrategy == NativeCallStrategy::Generic,
		"a different prototype removes the call guard without retiring or recompiling the region");

	auto replacement = generated.rom.bytes;
	const u32 newEntry = generated.rom.textAddress + 2u * MAPPED_PAGE_BYTE_SIZE;
	writeLE32(replacement.data() + prototype + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, newEntry);
	writeLE32(replacement.data() + prototype + BLUA32_FUNCTION_NUM_PARAMS_OFFSET, 1u);
	writeLE32(replacement.data() + prototype + BLUA32_FUNCTION_MAX_STACK_OFFSET, 7u);
	for (auto* machine : {&generated, &scalar}) {
		const auto closure = asClosure(machine->cpu.readFrameRegister(0, 2), machine->cpu.gcHeap());
		machine->memory.installSystemRom(replacement);
		require(machine->cpu.readClosureBinding(closure).entry.maxStack == 3u, "unpublished physical bytes do not change the bound version");
		machine->cpu.replaceExecutionImage(machine->addresses.resolveSystemDomain());
		const auto binding = machine->cpu.readClosureBinding(closure);
		require(binding.entry.codeAddress == newEntry && binding.entry.maxStack == 7u && binding.entry.numParams == 1u
			&& binding.recordUpvalueCount == 1u, "the same closure projects the new published layout without losing its captures");
	}
	restart(2);
	generated.cpu.prepareSystemNativeCode();
	const auto& newImage = *generated.cpu.activeThread()->currentFrame->executionImage;
	auto* newPage = newImage.nativeCodeLookup->find(pc, 0);
	const auto* newOriginal = newPage->nativeBlocks->entry(word).get();
	const auto newRegion = newOriginal->region;
	require(newPage->words[word].nativeCallTarget() == DecodedInstruction::CALL_TARGET_UNSEEN,
		"the replacement source starts without feedback from the old code");
	require(test::runFixedOffer(generated.cpu, scalar.cpu, 100) == RunResult::Halted
		&& generated.cpu.readFrameRegister(0, 4) == valueInteger(39), "the same live closure calls the replacement code");
	require(newPage->words[word].nativeCallTarget() == prototype && newPage->nativeBlocks
		&& newPage->nativeBlocks->entry(word).get() == newOriginal && newOriginal->region == newRegion,
		"learning the replacement target leaves the published body installed");
	newRegion->retire(NativeRetirement::Capacity);
	generated.cpu.prepareSystemNativeCode();
	const auto& newFixed = newPage->nativeBlocks->entry(word)->terminal;
	require(newFixed.callStrategy == NativeCallStrategy::Fixed && newFixed.fixedCall.plan.entryPc == newEntry
		&& newFixed.fixedCall.plan.capacity == 7u && newFixed.fixedCall.plan.padded == 0,
		"replacement invalidates old feedback, code cells and specialized argument placement");
}

void nativeCallChainIsRestorableAtBlockedMmio(bool openOuter, bool inlineCalls = false) {
	test::Blua32TestImage image;
	image.mappedCode = false;
	image.text.resize(3 * MAPPED_PAGE_BYTE_SIZE);
	constexpr u32 parentCall = 16;
	constexpr u32 middle = DECODED_PAGE_WORDS;
	constexpr u32 leaf = 2 * DECODED_PAGE_WORDS;
	const auto emit = [&](u32 word, OpCode op, u32 a = 0u, u32 b = 0u, u32 c = 0u) {
		writeInstruction(image.text, word, static_cast<u8>(op), a, b, c);
	};
	emit(0, OpCode::WIDE);
	emit(1, OpCode::CLOSURE, 8);
	emit(2, OpCode::WIDE);
	emit(3, OpCode::CLOSURE, 9);
	emit(4, OpCode::HALT);
	emit(5, OpCode::RET, 0, 1);
	emit(parentCall, OpCode::CALL, 0, openOuter ? 0 : 4, openOuter ? 0 : 2);
	emit(parentCall + 1, OpCode::HALT);
	emit(parentCall + 2, OpCode::RET, 0, 1);
	emit(middle, OpCode::CALL, 0, 3, 2);
	emit(middle + 1, OpCode::RET, 0, 2);
	emit(leaf, OpCode::GETI, 2, 1, 1);
	emit(leaf + 1, OpCode::K1, 3);
	emit(leaf + 2, OpCode::ADD, 2, 2, 3);
	emit(leaf + 3, OpCode::SETI, 1, 1, 2); // Committed before the MMIO exit.
	const u32 tail = leaf + (inlineCalls ? 8u : 4u);
	if (inlineCalls) {
		image.constants = {static_cast<i32>(DYNAMIC_RAM_BASE)};
		emit(leaf + 4, OpCode::LOADK, 3);
		emit(leaf + 5, OpCode::EQ, 1, 0, 3);     // RAM takes the paired JMP.
		emit(leaf + 6, OpCode::JMP, 0, 0, 1);
		emit(leaf + 7, OpCode::K1, 3);           // MMIO-only side, two virtual frames deep.
	}
	emit(tail, OpCode::MOV, 1, 0);
	emit(tail + 1, OpCode::KSMI, 0, 1, 9);
	emit(tail + 2, OpCode::STORE_MEM_D, 0, 1, static_cast<u32>(MemoryAccessKind::U32LE));
	emit(tail + 3, OpCode::RET, 0, 2);
	image.functions = {{.firstWord=0, .wordCount=6, .maxStack=16},
		{.firstWord=middle, .wordCount=2, .numParams=3, .maxStack=3},
		{.firstWord=leaf, .wordCount=tail + 4u - leaf, .numParams=2, .maxStack=4},
		{.firstWord=parentCall, .wordCount=3, .maxStack=16}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)},
		{3, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}};
	CpuMachine generated(image, false), scalar(image, true);
	struct Device {
		CpuMachine& machine;
		bool openOuter;
		u32 resume;
		bool ready = true;
		unsigned committed = 0;
		int rootTop = 4;
		void verifyFrames(u32 leafPcWord) const {
			const auto& thread = *machine.cpu.activeThread();
			const u32 text = machine.rom.textAddress;
			require(thread.frameDepth() == 3u && thread.stackTop() == 6, "the actual bus observer sees all three activations");
			const auto& parent = *thread.frameAtDepth(0);
			const auto& body = *thread.frameAtDepth(1);
			const auto& leafFrame = *thread.frameAtDepth(2);
			require(leafFrame.readControl(FrameField::Function) == machine.rom.functionAddresses[2]
				&& leafFrame.readControl(FrameField::CallSite) == text + middle * INSTRUCTION_BYTES
				&& leafFrame.readControl(FrameField::Pc) == text + leafPcWord * INSTRUCTION_BYTES
				&& leafFrame.stackBase() == 2 && leafFrame.readWindow(FrameField::Top) == 4
				&& leafFrame.registers.get(0) == valueInteger(73)
				&& leafFrame.registers.get(1) == valueInteger(IO_GX_GPU_GP0),
				"the bus observes the leaf's real continuation and live register window");
			require(body.readControl(FrameField::Function) == machine.rom.functionAddresses[1]
				&& body.readControl(FrameField::CallSite) == text + parentCall * INSTRUCTION_BYTES
				&& body.readControl(FrameField::Pc) == text + (middle + 1u) * INSTRUCTION_BYTES
				&& body.stackBase() == 1 && body.readWindow(FrameField::Top) == 3
				&& body.readWindow(FrameField::ReturnBase) == 0 && body.readWindow(FrameField::ReturnCount) == (openOuter ? 0 : 2)
				&& parent.readControl(FrameField::Pc) == text + (parentCall + 1u) * INSTRUCTION_BYTES
				&& parent.readWindow(FrameField::Top) == rootTop,
				"the two parked callers retain their own continuation, top and result placement");
		}
	};
	Device devices[]{{generated, openOuter, tail + 3}, {scalar, openOuter, tail + 3}};
	for (auto& device : devices) {
		device.machine.memory.mapIoWrite(IO_GX_GPU_GP0, &device, [](void* context, u32, u32 value, MappedBusSignals) {
			require(value == 73u, "the observer receives the original request from the callee");
			++static_cast<Device*>(context)->committed;
		});
		device.machine.memory.mapIoWriteReady(IO_GX_GPU_GP0, [](void* context, u32, MappedBusSignals) {
			auto& device = *static_cast<Device*>(context);
			device.verifyFrames(device.resume);
			return device.ready;
		});
	}
	generated.cpu.prepareSystemNativeCode();
	require(test::runFixedOffer(generated.cpu, scalar.cpu, 100) == RunResult::Halted,
		"the initial halt retains both ordinary ROM closures");
	for (auto* machine : {&generated, &scalar}) {
		auto table = machine->cpu.createTable(1);
		table.setInteger(1, valueInteger(0));
		machine->cpu.activeThread()->currentFrame->registers.set(10, valueTable(table.address()));
	}
	const auto increments = [](CpuMachine& m) {
		return asTable(m.cpu.readFrameRegister(0, 10), m.cpu.gcHeap()).get(valueInteger(1));
	};
	const auto restart = [&](u32 target = IO_GX_GPU_GP0) {
		for (auto* machine : {&generated, &scalar}) {
			machine->cpu.clearHaltUntilIrq();
			auto& frame = *machine->cpu.activeThread()->currentFrame;
			auto& registers = frame.registers;
			registers.set(0, registers.get(8));
			registers.set(1, registers.get(9));
			registers.set(2, valueInteger(target));
			registers.set(3, registers.get(10));
			frame.setTop(4);
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[3],
				machine->rom.textAddress + parentCall * INSTRUCTION_BYTES);
		}
	};
	auto& lookup = *generated.cpu.activeThread()->currentFrame->executionImage->nativeCodeLookup;
	struct CallEntry {
		DecodedInstructionPage* page;
		u32 word, prototype;
		const NativeBlock* block;
		std::shared_ptr<NativeCodeRegion> region;
	};
	std::array<CallEntry, 2> calls;
	for (u32 i = 0; i < calls.size(); ++i) {
		const u32 pc = generated.rom.textAddress + (i == 0 ? parentCall : middle) * INSTRUCTION_BYTES;
		auto* page = lookup.find(pc, 0);
		const u32 word = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
		const auto* block = page->nativeBlocks->entry(word).get();
		require(block && block->terminal.callStrategy == (openOuter && i == 0
			? NativeCallStrategy::Generic : NativeCallStrategy::Observe), "open arguments cannot specialize their placement");
		calls[i] = {page, word, generated.rom.functionAddresses[i + 1u], block, block->region};
	}
	restart();
	require(test::runFixedOffer(generated.cpu, scalar.cpu, 200) == RunResult::Halted, "warm both genuine call sites");
	for (u32 i = 0; i < calls.size(); ++i) {
		const auto& call = calls[i];
		require(((openOuter && i == 0) || call.page->words[call.word].nativeCallTarget() == call.prototype) && call.page->nativeBlocks
			&& call.page->nativeBlocks->entry(call.word).get() == call.block && call.block->region == call.region,
			"passive observations preserve the exact published nested bodies");
	}
	if (inlineCalls) {
		auto& outer = calls[0];
		outer.region->retire(NativeRetirement::Feedback);
		for (u32 i = 0; i < NativeTraceHotCounts::Initial; ++i) {
			restart(DYNAMIC_RAM_BASE);
			require(test::runFixedOffer(generated.cpu, scalar.cpu, 200) == RunResult::Halted, "warm the outer call on RAM");
		}
		restart(DYNAMIC_RAM_BASE);
		require(test::runFixedOffer(generated.cpu, scalar.cpu, BASE_CYCLES[static_cast<u8>(OpCode::CALL)]) == RunResult::Yielded,
			"request the outer adaptive region without executing a leaf instruction");
		require(test::runFixedOffer(generated.cpu, scalar.cpu, 200) == RunResult::Halted, "record the nested calls and their actual leaf");
		generated.cpu.clearHaltUntilIrq(); scalar.cpu.clearHaltUntilIrq();
		test::runFixedOffer(generated.cpu, scalar.cpu, 0);
		test::waitForNativeEntry(generated.cpu, *outer.page, outer.word);
		const auto& entry = outer.page->nativeBlocks->entry(outer.word)->terminal;
		require(entry.exit == NativeBlockExit::Continue && entry.activation && entry.activation->target.prototype == outer.prototype,
			"the outer call is a local edge, not the resident CALL gate");
		const u32 pc = generated.rom.textAddress + leaf * INSTRUCTION_BYTES;
		const auto& leafSource = *lookup.find(pc, 0);
		const auto* region = outer.page->nativeBlocks->entry(outer.word)->region.get();
		auto* use = leafSource.nativeUsers;
		while (use && use->region != region) use = use->next;
		const auto first = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
		require(use && use->footprint.heads[first] && use->footprint.heads[first + 3] && !use->footprint.heads[first + 7]
			&& leafSource.nativeBlocks->entry(first)->region.get() != region,
			"the root owns the recorded leaf and its table write, not the MMIO arm or the leaf's independent entry");

		for (u32 i = 0; i < NATIVE_SIDE_EXIT_THRESHOLD; ++i) {
			restart();
			require(test::runFixedOffer(generated.cpu, scalar.cpu, 200) == RunResult::Halted,
				"the cold nested guard commits one write and reaches the MMIO observer");
		}
		generated.cpu.clearHaltUntilIrq(); scalar.cpu.clearHaltUntilIrq();
		test::runFixedOffer(generated.cpu, scalar.cpu, 0);
		test::waitForNativePublication(generated.cpu, [&] { return !region->sideTraces().empty(); });
		require(region->sideTraces().front()->firstPc == generated.rom.textAddress + (leaf + 7) * INSTRUCTION_BYTES,
			"the patch starts at the MMIO-only arm, after the committed table increment");

		// Independently supply one cycle, then the balance of a fixed total.
		// The scalar CALL and the recorded bounded group need not stop together.
		restart();
		const auto before = asInteger(increments(generated));
		const auto busWrites = devices[0].committed;
		int toGuard = 0;
		for (auto op : {OpCode::CALL, OpCode::CALL, OpCode::GETI, OpCode::K1, OpCode::ADD,
			OpCode::SETI, OpCode::LOADK, OpCode::EQ}) toGuard += BASE_CYCLES[u8(op)];
		for (auto& device : devices) {
			device.rootTop = 13;
			device.machine.cpu.activeThread()->currentFrame->setTop(device.rootTop);
		}
		require(test::runFixedOffer(generated.cpu, scalar.cpu, 1) == RunResult::Yielded, "a tiny grant admits bounded work");
		auto& thread = *generated.cpu.activeThread();
		require(generated.cpu.instructionBudgetRemaining == 1 - toGuard && thread.frameDepth() == 3
			&& thread.frameAtDepth(0)->readWindow(FrameField::Top) == 13 && thread.frameAtDepth(1)->readWindow(FrameField::Top) == 3
			&& thread.currentFrame->readWindow(FrameField::Top) == 4
			&& thread.currentFrame->readControl(FrameField::Pc) == generated.rom.textAddress + (leaf + 7) * INSTRUCTION_BYTES
			&& increments(generated) == valueInteger(before + 1) && devices[0].committed == busWrites,
			"the exhausted guard restores the dynamic caller and both fixed tops, not the linked MMIO arm");
		for (auto& device : devices) {
			auto& cpu = device.machine.cpu;
			require(cpu.runUntilDepth(0, 256 + cpu.instructionBudgetRemaining, 0u, CpuRunKind::Direct) == RunResult::Halted
				&& increments(device.machine) == valueInteger(before + 1) && device.committed == busWrites + 1,
				"resumption completes one table increment and one MMIO write");
			device.rootTop = 4;
		}
		requireParity(generated, scalar);

		restart();
		const Value expected = valueInteger(asInteger(increments(generated)) + 1);
		int prefix = 0;
		for (const auto op : {OpCode::CALL, OpCode::CALL, OpCode::GETI, OpCode::K1, OpCode::ADD,
			OpCode::SETI, OpCode::LOADK, OpCode::EQ, OpCode::K1, OpCode::MOV, OpCode::KSMI}) prefix += BASE_CYCLES[static_cast<u8>(op)];
		// Native can admit the store with the rest of the bounded group.
		// The bus callback above checks its actual PC, live slots and frames
		// at issue; compare counts only at a common observation (HALT).
		constexpr int total = 256;
		const auto committed = devices[0].committed;
		require(test::runFixedOffer(generated.cpu, scalar.cpu, prefix) == RunResult::Yielded,
			"the separately funded prefix yields in both engines");
		const auto generatedPrefix = prefix - generated.cpu.instructionBudgetRemaining;
		const auto scalarPrefix = prefix - scalar.cpu.instructionBudgetRemaining;
		for (auto& device : devices)
			require(increments(device.machine) == expected, "the admitted prefix includes the increment");
		require(test::runFixedOffer(generated.cpu, scalar.cpu, total - prefix) == RunResult::Halted,
			"the second independent offer completes the nested call");
		for (auto& device : devices)
			require(device.committed == committed + 1 && increments(device.machine) == expected,
				"the split grant commits exactly one MMIO store and never replays the increment");
		require(generatedPrefix + (total - prefix - generated.cpu.instructionBudgetRemaining)
			== scalarPrefix + (total - prefix - scalar.cpu.instructionBudgetRemaining),
			"the complete nested call pays the same tariff");
		requireParity(generated, scalar);
	} else {
		for (u32 i = 0; i < calls.size(); ++i)
			if (i == 0 || calls[i].region != calls[0].region)
				calls[i].region->retire(NativeRetirement::Capacity);
		generated.cpu.prepareSystemNativeCode();
		for (u32 i = 0; i < calls.size(); ++i) {
			const auto& call = calls[i];
			const auto& block = call.page->nativeBlocks->entry(call.word);
			require(block && block->terminal.callStrategy == (openOuter && i == 0
				? NativeCallStrategy::Generic : NativeCallStrategy::Fixed),
				"the inner call is fixed, even when the open outer call remains generic");
		}
	}
#if defined(BMSX_NATIVE_GATE_PROFILE)
	const auto& coldCalls = generated.cpu.nativeGateProfile().exits[static_cast<size_t>(NativeBlockExit::Call)].entries;
	const u64 before = coldCalls;
#endif
	// Stale inactive controls do not participate in a native call/return chain.
	auto& parkedMiddle = *generated.cpu.activeThread()->currentFrame->next;
	auto& parkedLeaf = *parkedMiddle.next;
	const u32 inactiveCallSite = generated.rom.textAddress;
	parkedMiddle.writeControl(FrameField::CallSite, inactiveCallSite);
	parkedLeaf.writeControl(FrameField::CallSite, inactiveCallSite);
	restart(DYNAMIC_RAM_BASE);
	require(test::runFixedOffer(generated.cpu, scalar.cpu, 200) == RunResult::Halted
		&& generated.memory.readU32(DYNAMIC_RAM_BASE) == 73u && scalar.memory.readU32(DYNAMIC_RAM_BASE) == 73u
		&& generated.cpu.readFrameRegister(0, 0) == valueInteger(73),
		"the complete native chain returns its value without exposing departed frames");
	requireParity(generated, scalar);
	const Value expected = valueInteger(asInteger(increments(generated)) + 1);
	restart();
	for (auto& device : devices) device.ready = false;
	require(test::runFixedOffer(generated.cpu, scalar.cpu, 200) == RunResult::Halted
		&& generated.cpu.isMemoryWriteBlocked() && generated.cpu.getFrameDepth() == 3,
		"the nested grant materializes both pending activations when the real MMIO write blocks");
#if defined(BMSX_NATIVE_GATE_PROFILE)
	require(coldCalls == before, "neither CALL entered general runtime dispatch before the mapped observer");
#endif
	requireParity(generated, scalar);
	for (auto* machine : {&generated, &scalar})
		require(increments(*machine) == expected, "the admitted array increment precedes the blocked device write");
	const auto cpuSnapshot = generated.cpu.captureRuntimeState();
	const auto ramSnapshot = generated.memory.captureSaveState();
	for (const bool restore : {false, true}) {
		if (restore) {
			for (auto* machine : {&generated, &scalar}) {
				machine->memory.restoreSaveState(ramSnapshot);
				machine->cpu.restoreRuntimeState(cpuSnapshot);
			}
			for (const auto& device : devices) {
				require(device.machine.cpu.isMemoryWriteBlocked()
					&& device.machine.cpu.stalledMemoryWriteAddress() == IO_GX_GPU_GP0,
					"restoring the snapshot restores the same blocked request");
				// A rejected write parks the PC on the instruction to retry.
				device.verifyFrames(tail + 2u);
			}
		}
		for (auto& device : devices) {
			device.ready = true;
			device.committed = 0;
			device.machine.cpu.resumeMemoryWrite(IO_GX_GPU_GP0);
		}
		require(test::runFixedOffer(generated.cpu, scalar.cpu, 200) == RunResult::Halted
			&& generated.cpu.readFrameRegister(0, 0) == valueInteger(73)
			&& generated.cpu.activeThread()->currentFrame->readWindow(FrameField::Top) == 1,
			"the blocked store and both returns continue after restoring the saved RAM frames");
		for (auto& device : devices) require(device.committed == 1 && increments(device.machine) == expected,
			"resuming or restoring commits the device write once without repeating the earlier table increment");
		requireParity(generated, scalar);
	}

	// Same transient nested call with its selected continuation withdrawn.
	// An absent cell cannot commit any of the generated frame-pop writes.
	generated.cpu.prepareSystemNativeCode();
	auto& thread = *generated.cpu.activeThread();
	const u32 receivingPc = generated.rom.textAddress + (middle + 1u) * INSTRUCTION_BYTES;
	auto& code = *thread.currentFrame->executionImage->nativeCodeLookup;
	auto* page = code.find(receivingPc, 0);
	const u32 word = (receivingPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	require(page && page->nativeCode && (*page->nativeCode->cell(word)),
		"the real inner return would resume a published continuation");
	(*page->nativeCode->cell(word)) = nullptr;
	page->words[word].dispatchOp = static_cast<u8>(OpCode::RET);
	auto& retiredLeaf = *thread.currentFrame->next->next;
	retiredLeaf.writeControl(FrameField::CallSite, inactiveCallSite);
	restart(DYNAMIC_RAM_BASE);
	require(test::runFixedOffer(generated.cpu, scalar.cpu, 200) == RunResult::Halted
		&& generated.cpu.readFrameRegister(0, 0) == valueInteger(73)
		&& thread.frameDepth() == 1 && thread.currentFrame->readWindow(FrameField::Top) == 1,
		"the admitted cold RET publishes its still-live parent and places the result once");
	requireParity(generated, scalar);
}

void callReturnPlacement(int produced, int requested, int first) {
	// CALL's result starts one slot below the arguments. Three actual
	// parameters make the open RET and the overlapping forward copy observable.
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	const auto put = [&](u32 word, OpCode op, int a, int b, int c) {
		writeInstruction(image.text, word, static_cast<u8>(op), a, b, c);
	};
	put(0, OpCode::WIDE, 0, 0, 0);
	put(1, OpCode::CLOSURE, 1, 0, 0);
	put(2, OpCode::KSMI, 2, 0, 23);
	put(3, OpCode::KBOOL, 3, 0, 0);
	put(4, OpCode::KBOOL, 4, 1, 0);
	put(5, OpCode::CALL, 1, 4, requested + 1);
	put(6, OpCode::HALT, 0, 0, 0);
	put(7, OpCode::RET, 0, 1, 0);
	put(8, OpCode::RET, first, produced + 1, 0);
	image.functions = {{.firstWord=0, .wordCount=8, .maxStack=8},
		{.firstWord=8, .wordCount=1, .numParams=3, .maxStack=3}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	CpuMachine generated(image, false), scalar(image, true);
	generated.cpu.prepareSystemNativeCode();
	require(test::runFixedOffer(generated.cpu, scalar.cpu, 120) == RunResult::Halted, "warm the actual CALL");
	const int call = BASE_CYCLES[u8(OpCode::CLOSURE)] + BASE_CYCLES[u8(OpCode::KSMI)] + BASE_CYCLES[u8(OpCode::KBOOL)]
		+ BASE_CYCLES[u8(OpCode::KBOOL)] + BASE_CYCLES[u8(OpCode::CALL)];
	const int finish = BASE_CYCLES[u8(OpCode::RET)] + BASE_CYCLES[u8(OpCode::HALT)];
	const int available = produced < 0 ? std::max(3 - first, 0) : produced;
	const int count = requested < 0 ? available : requested;
	const std::array values{valueInteger(23), valueBool(false), valueBool(true)};
	for (const bool publishCallee : {false, true}) {
		for (auto* m : {&generated, &scalar}) {
			auto& cpu = m->cpu;
			cpu.clearHaltUntilIrq();
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
			if (publishCallee) require(cpu.runUntilDepth(0, call) == RunResult::Yielded && cpu.getFrameDepth() == 2,
				"an exhausted CALL publishes its callee before RET");
			require(cpu.runUntilDepth(0, publishCallee ? finish : call + finish) == RunResult::Halted
				&& cpu.instructionBudgetRemaining == 0 && cpu.getFrameDepth() == 1, "CALL and RET retire at their fixed prices");
			require(cpu.activeThread()->currentFrame->readWindow(FrameField::Top) == 1 + count, "caller selects the result extent");
			for (int i = 0; i < count; ++i)
				require(test::samePublishedValue(cpu.readFrameRegister(0, 1 + i), i < available ? values[first + i] : valueNil()),
					"overlapping returns preserve value order and pad only the requested suffix");
		}
		requireParity(generated, scalar);
	}
}

void nativeReturnPublishesCallerTopAtMappedObserver() {
	constexpr u32 continuation = 5u;
	test::Blua32TestImage image;
	image.text.resize(2u * MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 4, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::KSMI), 5, 0, 23);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::K1), 7, 0, 0);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::CALL), 4, 2, 2);
	writeInstruction(image.text, continuation, static_cast<u8>(OpCode::LOAD_MEM_D), 0, 1, static_cast<u8>(MemoryAccessKind::U32LE));
	writeInstruction(image.text, continuation + 1u, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	writeInstruction(image.text, DECODED_PAGE_WORDS, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord = 0, .wordCount = 7, .maxStack = 8},
		{.firstWord = DECODED_PAGE_WORDS, .wordCount = 1, .numParams = 1}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	for (const bool enough : {false, true}) {
		CpuMachine machine(image, false);
		auto& cpu = machine.cpu;
		const u32 nextPc = machine.rom.textAddress + continuation * INSTRUCTION_BYTES;
		struct Observer { CPU& cpu; u32 pc; int reads = 0; } observer{cpu, nextPc};
		constexpr u32 address = IO_BASE + 0x5000u;
		machine.memory.mapIoRead(address, &observer, [](void* context, u32, MappedBusSignals) -> u32 {
			auto& current = *static_cast<Observer*>(context);
			require(current.cpu.getFrameDepth() == 1 && current.cpu.readFramePc(0) == current.pc + INSTRUCTION_BYTES
				&& current.cpu.getFrameRegisterCount(0) == 5 && current.cpu.readFrameRegister(0, 4) == valueInteger(23),
				"the mapped observer sees the returned value, exact caller top and next PC");
			++current.reads;
			return 71;
		});
		cpu.rootThread()->currentFrame->registers.set(1, valueInteger(address));
		cpu.prepareSystemNativeCode();
		const int callerCharge = BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)]
			+ BASE_CYCLES[static_cast<u8>(OpCode::KSMI)] + BASE_CYCLES[static_cast<u8>(OpCode::K1)]
			+ BASE_CYCLES[static_cast<u8>(OpCode::CALL)];
		require(cpu.runUntilDepth(0, callerCharge) == RunResult::Yielded && cpu.instructionBudgetRemaining == 0,
			"the caller grant publishes the completed CALL without entering its callee");
		require(cpu.getFrameDepth() == 2 && cpu.getFrameRegisterCount(0) == 8
			&& cpu.readFramePc(1) == machine.rom.textAddress + MAPPED_PAGE_BYTE_SIZE, "the real call suspends a wider logical caller range");

		const int resultCycles = BASE_CYCLES[static_cast<u8>(OpCode::RET)];
		const int readCycles = BASE_CYCLES[static_cast<u8>(OpCode::LOAD_MEM_D)];
#if defined(BMSX_NATIVE_GATE_PROFILE)
		const auto& exits = cpu.nativeGateProfile().exits[static_cast<size_t>(NativeBlockExit::Return)].entries;
		const auto before = exits;
#endif
		const int grant = resultCycles + (enough ? readCycles : 0);
		require(cpu.runUntilDepth(0, grant) == RunResult::Yielded && cpu.instructionBudgetRemaining == 0
			&& observer.reads == (enough ? 1 : 0), "only an adequate RET grant reaches the mapped observer");
#if defined(BMSX_NATIVE_GATE_PROFILE)
		require(exits == before + static_cast<u64>(!enough), "only an exhausted native return uses the semantic RET dispatcher");
#endif
		require(cpu.getFrameDepth() == 1 && cpu.getFrameRegisterCount(0) == 5
			&& cpu.readFrameRegister(0, 4) == valueInteger(23), "every grant boundary exposes the selected caller range");
		if (!enough)
			require(cpu.runUntilDepth(0, readCycles) == RunResult::Yielded && observer.reads == 1,
				"the next grant observes the committed caller without retrying RET");
		require(cpu.readFrameRegister(0, 0) == valueInteger(71), "the mapped access completed once");
	}
}

#endif

void callFrameInitialization(int params, int maxStack, int args, bool vararg, bool alias) {
	const u32 record = DYNAMIC_RAM_BASE + 0x1800u;
	const int base = alias ? 7 : 8;
	test::Blua32TestImage image;
	image.text.resize(6 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 6, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::MOV), base, 6, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::CALL), base, args + 1, 2);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::JMP), 0, 63, 61, 255);
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord = 0, .wordCount = 5, .maxStack = 16u},
		{.firstWord = 5, .wordCount = 1, .numParams = static_cast<u32>(params), .maxStack = 32, .isVararg = vararg}};
	image.closureRelocations = {{1, record}};
	CpuMachine native(image, false), scalar(image, true);
	for (auto* machine : {&native, &scalar}) {
		machine->memory.writeBytes(record, machine->rom.bytes.data() + machine->rom.functionAddresses[1], BLUA32_FUNCTION_RECORD_SIZE);
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 12000);
	test::runFixedOffer(native.cpu, scalar.cpu, 100, 1);
	for (auto* machine : {&native, &scalar}) {
		auto* thread = machine->cpu.activeThread();
		auto* caller = thread->currentFrame;
		machine->memory.writeMappedU32LE(record + BLUA32_FUNCTION_MAX_STACK_OFFSET, static_cast<u32>(maxStack));
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], machine->rom.textAddress);
		machine->cpu.runUntilDepth(0, 1);
		require(thread->stackCapacity >= 40, "an actual earlier call retained backing beyond the smaller raw frame reservation");
		for (size_t i = thread->stackTop(); i < thread->stackCapacity; ++i) thread->stack.set(i, valueInteger(63));
		const std::array<Value, 5> payloads{valueFloatBits(0x80000000), valueFloatBits(0xffa12345), valueBool(true),
			valueString(machine->cpu.stringPool().intern("frame-argument")), valueInteger(99)};
		for (int index = 0; index < args; ++index) caller->registers.set(base + 1 + index, alias ? valueInteger(71 + index) : payloads[index]);
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], machine->rom.textAddress + 2 * INSTRUCTION_BYTES);
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 3);
	requireParity(native, scalar);
	for (auto* machine : {&native, &scalar}) {
		auto* thread = machine->cpu.activeThread();
		auto* callee = thread->currentFrame;
		const int count = vararg ? std::max(args - params, 0) : 0;
		const int capacity = std::max({maxStack, params, 1});
		require(thread->frameDepth() == 2 && callee->readControl(bmsx::FrameField::Pc) == machine->rom.textAddress + 5 * INSTRUCTION_BYTES
			&& callee->stackCapacity() == capacity && static_cast<bmsx::i32>(callee->readControl(bmsx::FrameField::Top)) == params && static_cast<bmsx::i32>(callee->readControl(bmsx::FrameField::VarargCount)) == count,
			"CALL exposes exact fixed-parameter and reserved-capacity counts at its exhausted grant");
		const std::array<Value, 5> payloads{valueFloatBits(0x80000000), valueFloatBits(0xffa12345), valueBool(true),
			valueString(machine->cpu.stringPool().intern("frame-argument")), valueInteger(99)};
		for (int index = 0; index < params; ++index) require(test::samePublishedValue(callee->registers.get(index),
			index < args ? alias ? valueInteger(71 + index) : payloads[index] : valueNil()),
			"supplied raw arguments survive and missing fixed formals are nil, inside the owned formal reservation");
		for (int index = 0; index < count; ++index) require(thread->stack.get(static_cast<bmsx::i32>(callee->readControl(bmsx::FrameField::VarargBase)) + index)
			== (alias ? valueInteger(71 + params + index) : payloads[params + index]),
			"saved varargs remain in their original slots below relocated fixed parameters");
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 100, 1);
	requireParity(native, scalar);
	if (alias) return;
	// Exercise the raw-argument owner as well, with the same reused storage and
	// unnormalized function record, rather than only bytecode CALL admission.
	for (auto* machine : {&native, &scalar}) {
		auto* thread = machine->cpu.activeThread();
		auto* caller = thread->currentFrame;
		for (size_t i = thread->stackTop(); i < thread->stackCapacity; ++i) thread->stack.set(i, valueInteger(63));
		const std::array<Value, 5> payloads{valueFloatBits(0x80000000), valueFloatBits(0xffa12345), valueBool(true),
			valueString(machine->cpu.stringPool().intern("frame-argument")), valueInteger(99)};
		machine->cpu.beginCompletionCall(asClosure(caller->registers.get(6), machine->cpu.gcHeap()), BuiltinArgsView(payloads.data(), args));
		auto* callee = thread->currentFrame;
		require(callee->stackCapacity() == std::max({maxStack, params, 1}) && static_cast<bmsx::i32>(callee->readControl(bmsx::FrameField::Top)) == params && callee->hasControlFlag(FRAME_COMPLETION),
			"raw argument calls retain the same frame sizing and completion owner");
		for (int index = 0; index < params; ++index) require(test::samePublishedValue(callee->registers.get(index), index < args ? payloads[index] : valueNil()),
			"raw argument admission preserves supplied bits and initializes only the missing formal tail");
		for (int index = 0; index < static_cast<bmsx::i32>(callee->readControl(bmsx::FrameField::VarargCount)); ++index) require(thread->stack.get(static_cast<bmsx::i32>(callee->readControl(bmsx::FrameField::VarargBase)) + index) == payloads[params + index],
			"raw argument varargs retain their separate ordered window");
	}
	requireParity(native, scalar);
}

void returnGrowthCollection() {
	test::Blua32TestImage image;
	image.text.resize(6 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::CALL), 0, 1, 63);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::JMP), 0, 63, 63, 255);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 8},
		{.firstWord = 4, .wordCount = 1, .maxStack = 8}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	for (const bool scalar : {false, true}) {
		CpuMachine machine(image, scalar);
		while (machine.cpu.activeThread()->frameDepth() != 2) machine.cpu.runUntilDepth(0, 1);
		auto* caller = machine.cpu.activeThread()->firstFrame;
		auto* callee = machine.cpu.activeThread()->currentFrame;
		const Value result = valueString(machine.cpu.stringPool().intern("retained-only-by-returning-frame"));
		callee->registers.set(0, result);
		callee->writeControl(bmsx::FrameField::Top, 1);
		const auto heap = std::pair{machine.cpu.luaHeap().usedBytes(), machine.cpu.luaHeap().collectionTarget()};
		machine.cpu.luaHeap().setCollectionTarget(heap.first);
		require(machine.cpu.runUntilDepth(1, 100) == RunResult::Halted, "return stops at the caller depth after growing its window");
		require(machine.cpu.collecting(), "return window growth triggers an allocation assist");
		require(machine.cpu.stringPool().find("retained-only-by-returning-frame") == asStringId(result)
			&& caller->registers.get(0) == result && caller->stackCapacity() == 64 && static_cast<bmsx::i32>(caller->readControl(bmsx::FrameField::Top)) == 62,
			"return values remain rooted across collection and caller/callee window relocation");
		for (int index = 1; index < 62; ++index) require(isNil(caller->registers.get(index)), "missing fixed returns are nil");
		require(machine.cpu.activeThread()->currentFrame == caller && caller->next == callee,
			"return retires the same callee only after result transfer completes");
	}
}

void failedCallAdmission() {
	test::Blua32TestImage image;
	image.text.resize(6 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::CALL), 0, 1, 2);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::JMP), 0, 63, 63, 255);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::RET), 0, 2, 0);
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::JMP), 0, 63, 63, 255);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 8},
		{.firstWord = 4, .wordCount = 1, .maxStack = PSX_MACHINE_SPEC.ramBytes},
		{.firstWord = 5, .wordCount = 1, .maxStack = 8}};
	image.exceptionFunctionIndex = 2;
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	for (const bool scalar : {false, true}) for (const bool completion : {false, true}) {
		CpuMachine machine(image, scalar);
		machine.cpu.runUntilDepth(0, 1);
		auto* thread = machine.cpu.activeThread();
		auto* caller = thread->currentFrame;
		if (completion) {
			bool rejected = false;
			try { machine.cpu.beginCompletionCall(asClosure(caller->registers.get(0), machine.cpu.gcHeap())); }
			catch (const LuaOutOfMemorySignal&) { rejected = true; }
			require(rejected && thread->frameDepth() == 1 && thread->stackTop() == 8,
				"failed completion admission never publishes an unallocated stack extent");
			require(caller->next->executionImage == nullptr,
				"the unadmitted reusable node retains no callee references");
		} else {
			machine.cpu.runUntilDepth(0, 2);
			require(machine.cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_OUT_OF_MEMORY
				&& thread->frameDepth() == 2 && thread->stackTop() == 16 && thread->currentFrame->stackBase() == 8,
				"failed guest CALL enters its fault handler above the real caller, not a phantom callee window");
		}
		require(thread->firstFrame == caller && caller->stackBase() == 0 && caller->stackCapacity() == 8,
			"call admission preserves the caller's live register extent");
	}
}

void weakCanonicalClosuresAndStaticEntry() {
	const u32 record = DYNAMIC_RAM_BASE + 0x5000u;
	test::Blua32TestImage image;
	image.text.resize(4 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::JMP), 0, 63, 61, 255);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::RET), 0, 1, 0);
	image.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = 2},
		{.firstWord = 3, .wordCount = 1, .maxStack = 2}};
	image.closureRelocations = {{1, record}};
	for (bool scalar : {false, true}) {
		CpuMachine machine(image, scalar);
		machine.memory.writeBytes(record, machine.rom.bytes.data() + machine.rom.functionAddresses[1], BLUA32_FUNCTION_RECORD_SIZE);
		for (u32 version = 1; version <= 64; ++version) {
			machine.memory.writeMappedU32LE(record + BLUA32_FUNCTION_MAX_STACK_OFFSET, version);
			machine.cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0], machine.rom.textAddress);
			machine.cpu.runUntilDepth(0, 1);
		}
		const auto countVersions = [&]() {
			struct Probe { Memory& memory; u32 function; size_t count = 0; } probe{machine.memory, record};
			machine.cpu.gcHeap().visitObjectRecords(&probe, [](void* context, u32 address) {
				auto& probe = *static_cast<Probe*>(context);
				if (probe.memory.readRamRecordByte(address) == static_cast<u8>(ValueTag::Closure)
					&& probe.memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS) == probe.function
					&& (probe.memory.readRamRecordByte(address + CLOSURE_BINDING_FLAGS) & CLOSURE_CANONICAL) != 0u)
					++probe.count;
			});
			return probe.count;
		};
		const auto before = machine.cpu.captureRuntimeState();
		const Value lastBeforeSweep = machine.cpu.readFrameRegister(0, 0);
		require(countVersions() == 64, "snapshot retains uncollected weak canonical entries");
		machine.cpu.restoreRuntimeState(before);
		require(countVersions() == 64, "restore retains the uncollected interning state");
		machine.cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0], machine.rom.textAddress);
		machine.cpu.runUntilDepth(0, 1);
		require(machine.cpu.readFrameRegister(0, 0) == lastBeforeSweep,
			"reindexing the dense bucket preserves the current closure identity");
		const size_t bytesBefore = machine.cpu.luaHeap().usedBytes();
		machine.cpu.collectHeap();
		require(countVersions() == 1 && machine.cpu.luaHeap().usedBytes() < bytesBefore,
			"guest GC removes unreachable record versions from the weak index and heap");
		const auto last = asClosure(machine.cpu.readFrameRegister(0, 0), machine.cpu.gcHeap());
		require(machine.cpu.readClosureBinding(last).entry.maxStack == 64, "the live closure survives guest GC");
		machine.cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0], machine.rom.textAddress);
		machine.cpu.runUntilDepth(0, 1);
		require(machine.cpu.readFrameRegister(0, 0) == lastBeforeSweep && countVersions() == 1,
			"retiring other versions preserves the surviving singleton's lookup");
		machine.memory.writeMappedU32LE(record + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, 3);
		machine.memory.writeMappedU32LE(record + BLUA32_FUNCTION_MAX_STACK_OFFSET, 4096);
		const auto pressure = std::pair{machine.cpu.luaHeap().usedBytes(), machine.cpu.luaHeap().collectionTarget()};
		machine.cpu.luaHeap().setCollectionTarget(pressure.first + 32);
		machine.cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, record);
		require(machine.cpu.luaHeap().collectionTarget() > pressure.first + 32,
			"callee stack growth collected while admitting a freshly created canonical closure");
		const auto direct = machine.cpu.activeThread()->currentFrame->closureAddress();
		require(machine.cpu.readClosureBinding(direct).recordUpvalueCount == 3 && ClosureRecord::captureCount(machine.cpu.memory(), direct) == 0,
			"direct STATIC entry binds raw descriptor count but has no captured slots");
		const auto directState = machine.cpu.captureRuntimeState();
		machine.cpu.restoreRuntimeState(directState);
		const auto restored = machine.cpu.activeThread()->currentFrame->closureAddress();
		require(machine.cpu.readClosureBinding(restored).recordUpvalueCount == 3 && ClosureRecord::captureCount(machine.cpu.memory(), restored) == 0,
			"snapshot preserves the distinction without reading nonexistent upvalues");
	}
}

// The caller executes from writable RAM; its callee and function record stay in ROM.
void rewriteActiveReturnAddress() {
	const u32 callerPc = DYNAMIC_RAM_BASE + 2 * MAPPED_PAGE_BYTE_SIZE;
	test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 4, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::MOV), 0, 4, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::CALL), 0, 1, 2);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::MOV), 6, 0, 0);
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::JMP), 0, 63, 60, 255);
	writeInstruction(image.text, 6, static_cast<u8>(OpCode::K1), 0, 0, 0);
	writeInstruction(image.text, 7, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord = 0, .wordCount = 6, .maxStack = 8}, {.firstWord = 6, .wordCount = 2}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	CpuMachine native(image, false), scalar(image, true);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// Precompile the immutable callee. The single warm-up job under test is
	// the writable caller and its continuation; do not race two submissions.
	native.cpu.prepareSystemNativeCode();
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	native.cpu.setNativeCompilationProfiling(true);
#endif
#endif
	for (auto* m : {&native, &scalar}) {
		m->memory.writeBytes(callerPc, m->rom.bytes.data() + m->rom.textAddress, 6 * INSTRUCTION_BYTES);
		m->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], callerPc);
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 4096);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	const auto& pages = native.cpu.activeThread()->firstFrame->executionImage->decodedPages;
	const auto& ramPage = *pages.find(callerPc);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	// Publish each submitted job before expecting the next hot RAM entry.
	// A zero-grant publication poll alone cannot submit a deferred suffix.
	test::waitForFixtureWorkerRequests(native.cpu);
	for (u32 pass = 0; pass < image.functions[0].wordCount
		&& (!ramPage.nativeBlocks || !ramPage.nativeBlocks->entry(2) || !ramPage.nativeBlocks->entry(4)); ++pass) {
		test::runFixedOffer(native.cpu, scalar.cpu, 4096);
		test::waitForFixtureWorkerRequests(native.cpu);
	}
#endif
	require(ramPage.nativeBlocks && ramPage.nativeBlocks->entry(2) && ramPage.nativeBlocks->entry(4),
		"the writable caller and continuation both have translations before suspending the caller");
	const u32 calleePc = native.rom.textAddress + 6 * INSTRUCTION_BYTES;
	const auto& romPage = *pages.find(calleePc & ~MAPPED_PAGE_BYTE_MASK);
	require(romPage.nativeBlocks != nullptr, "the full backed ROM page publishes the planned callee");
	const auto& calleeEntry = romPage.nativeBlocks->entry((calleePc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	require(calleeEntry && calleeEntry->terminal.exit == NativeBlockExit::Return,
		"callee has a generated return while the original RAM continuation is still live");
#endif
	test::runFixedOffer(native.cpu, scalar.cpu, 100, 1);
	const u32 returnPc = callerPc + 4 * INSTRUCTION_BYTES;
	std::vector<u8> replacement(INSTRUCTION_BYTES);
	writeInstruction(replacement, 0, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	for (auto* m : {&native, &scalar}) {
		m->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], callerPc + 2 * INSTRUCTION_BYTES);
		m->cpu.activeThread()->firstFrame->registers.set(6, valueInteger(73));
	}
	test::runFixedOffer(native.cpu, scalar.cpu, BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + BASE_CYCLES[static_cast<u8>(OpCode::CALL)]);
	for (auto* m : {&native, &scalar}) {
		require(m->cpu.activeThread()->frameDepth() == 2 && m->cpu.activeThread()->firstFrame->readControl(bmsx::FrameField::Pc) == returnPc,
			"the original caller is suspended at its generated return address");
		m->memory.writeMappedWord(returnPc, readLE32(replacement.data()));
	}
	require(test::runFixedOffer(native.cpu, scalar.cpu, 100) == RunResult::Halted,
		"RET executes the replacement HALT rather than the retired MOV and backedge");
	for (auto* m : {&native, &scalar}) {
		require(m->cpu.activeThread()->frameDepth() == 1 && m->cpu.readFramePc(0) == returnPc + INSTRUCTION_BYTES
			&& m->cpu.readFrameRegister(0, 0) == valueInteger(1) && m->cpu.readFrameRegister(0, 6) == valueInteger(73),
			"RET transfers the result once without executing the obsolete caller instruction");
	}
	requireParity(native, scalar);
}

void crossPageCalls(bool open, u32 recordOffset) {
	const int callPrefix = BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + 2 * BASE_CYCLES[static_cast<u8>(OpCode::LOADK)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::CALL)];
	const u32 record = DYNAMIC_RAM_BASE + recordOffset;
	const u32 largeRecord = record + 0x40u, secondRecord = record + 0x80u, unalignedEntryRecord = record + 0xc0u;
	test::Blua32TestImage image; image.text.resize(2 * MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::MOV), 4, 0, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::LOADK), 5, 0, 0);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::LOADK), 6, 0, 1);
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::CALL), 4, open ? 0 : 3, open ? 0 : 3);
	writeInstruction(image.text, 6, static_cast<u8>(OpCode::ADD), 3, 4, 5);
	writeInstruction(image.text, 7, static_cast<u8>(OpCode::JMP), 0, 63, 58, 255);
	for (const u32 start : {DECODED_PAGE_WORDS, DECODED_PAGE_WORDS + 32u}) {
		writeInstruction(image.text, start, static_cast<u8>(start == DECODED_PAGE_WORDS ? OpCode::ADD : OpCode::SUB), 2, 0, 1);
		writeInstruction(image.text, start + 1u, static_cast<u8>(OpCode::MOV), 3, start == DECODED_PAGE_WORDS ? 0 : 1, 0);
		writeInstruction(image.text, start + 2u, static_cast<u8>(OpCode::RET), 2, open ? 0 : 3, 0);
	}
	for (const u32 site : {16u, 18u, 20u}) {
		writeInstruction(image.text, site, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
		writeInstruction(image.text, site + 1, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	}
	image.functions = {{.firstWord = 0, .wordCount = 22, .maxStack = 8},
		{.firstWord = DECODED_PAGE_WORDS, .wordCount = 3, .numParams = 2, .maxStack = 8},
		{.firstWord = DECODED_PAGE_WORDS + 32u, .wordCount = 3, .numParams = 2, .maxStack = 1024}};
	image.constants = {3, 4}; image.closureRelocations = {{1, record}, {17, largeRecord}, {19, secondRecord}, {21, unalignedEntryRecord}};
	CpuMachine native(image, false), scalar(image, true);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	native.cpu.setNativeCompilationProfiling(true);
#endif
	for (auto* machine : {&native, &scalar}) {
		machine->memory.writeBytes(record, machine->rom.bytes.data() + machine->rom.functionAddresses[1], BLUA32_FUNCTION_RECORD_SIZE);
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 20000);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	for (int pass = 0; pass < 4; ++pass) {
		test::waitForFixtureWorkerRequests(native.cpu);
		bool call = false, ret = false;
		for (const auto& decodedEntry : native.cpu.activeThread()->frameAtDepth(0)->executionImage->decodedPages.entries()) {
			auto& page = decodedEntry->page;
			if (!page.nativeBlocks) continue;
			for (const auto& block : page.nativeBlocks->blocks()) if (block) {
				call |= block->terminal.exit == NativeBlockExit::Call;
				ret |= block->terminal.exit == NativeBlockExit::Return;
			}
		}
		if (call && ret) break;
		test::runFixedOffer(native.cpu, scalar.cpu, 20000);
	}
	test::waitForFixtureWorkerRequests(native.cpu);
#endif
	test::runFixedOffer(native.cpu, scalar.cpu, 100, 1);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	bool call = false, ret = false;
	for (const auto& decodedEntry : native.cpu.activeThread()->frameAtDepth(0)->executionImage->decodedPages.entries()) {
		auto& page = decodedEntry->page;
		if (!page.nativeBlocks) continue;
		for (const auto& block : page.nativeBlocks->blocks()) if (block) {
			call |= block->terminal.exit == NativeBlockExit::Call; ret |= block->terminal.exit == NativeBlockExit::Return;
		}
	}
	require(call && ret, "both callers and their cross-page callees execute generated blocks");
#endif
	const int loopCycles = callPrefix + 2 * BASE_CYCLES[static_cast<u8>(OpCode::ADD)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + BASE_CYCLES[static_cast<u8>(OpCode::RET)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	for (int grant = 1; grant <= 128; ++grant) {
		const auto funding = fundingFor(8 * loopCycles, grant);
		for (auto* machine : {&native, &scalar}) {
			auto& frame = *machine->cpu.activeThread()->currentFrame;
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID,
				machine->rom.functionAddresses[0], machine->rom.textAddress + 2 * INSTRUCTION_BYTES);
			frame.registers.set(3, valueInteger(99)); frame.registers.clear(4, 3); frame.setTop(1);
			const auto executed = test::runFixtureSchedule(machine->cpu, funding);
			require(executed.result == RunResult::Yielded && executed.consumed == 8 * loopCycles
				&& machine->cpu.getFrameDepth() == 1 && machine->cpu.readFramePc(0) == machine->rom.textAddress + 2 * INSTRUCTION_BYTES
				&& machine->cpu.getFrameRegisterCount(0) == 6 && machine->cpu.readFrameRegister(0, 3) == valueInteger(10)
				&& machine->cpu.readFrameRegister(0, 4) == valueInteger(7) && machine->cpu.readFrameRegister(0, 5) == valueInteger(3)
				&& machine->cpu.readFrameRegister(0, 6) == valueInteger(4),
				"independent short funding completes eight cross-page calls, returns and caller continuations with exact values and tariffs");
		}
		requireParity(native, scalar);
	}
	for (auto* machine : {&native, &scalar}) {
		machine->cpu.runUntilDepth(1, 100);
		machine->cpu.activeThread()->frameAtDepth(0)->registers.set(3, valueInteger(99));
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], machine->rom.textAddress + 2u * INSTRUCTION_BYTES);
		require(machine->cpu.runUntilDepth(0, callPrefix) == RunResult::Yielded && machine->cpu.activeThread()->frameDepth() == 2,
			"CALL cannot consume a callee instruction without a further cycle grant");
		require(machine->cpu.runUntilDepth(1, 50) == RunResult::Halted && machine->cpu.instructionBudgetRemaining == 50 - BASE_CYCLES[static_cast<u8>(OpCode::ADD)] - BASE_CYCLES[static_cast<u8>(OpCode::MOV)] - BASE_CYCLES[static_cast<u8>(OpCode::RET)]
			&& machine->cpu.readFrameRegister(0, 3) == valueInteger(99),
			"a hot RET respects target depth before a hot caller continuation executes");
	}
	requireParity(native, scalar);
	for (auto* machine : {&native, &scalar}) {
		const auto capacity = machine->cpu.activeThread()->stackCapacity;
		machine->memory.writeBytes(largeRecord, machine->rom.bytes.data() + machine->rom.functionAddresses[1], BLUA32_FUNCTION_RECORD_SIZE);
		machine->memory.writeMappedU32LE(largeRecord + BLUA32_FUNCTION_MAX_STACK_OFFSET, 1024);
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], machine->rom.textAddress + 16u * INSTRUCTION_BYTES);
		machine->cpu.runUntilDepth(0, 1);
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], machine->rom.textAddress + 2u * INSTRUCTION_BYTES);
		const auto heap = std::pair{machine->cpu.luaHeap().usedBytes(), machine->cpu.luaHeap().collectionTarget()};
		machine->cpu.luaHeap().setCollectionTarget(heap.first);
		require(machine->cpu.runUntilDepth(0, callPrefix) == RunResult::Yielded && machine->cpu.activeThread()->frameDepth() == 2,
			"stack growth leaves the CALL tariff unchanged");
		require(machine->cpu.runUntilDepth(1, 50) == RunResult::Halted && machine->cpu.activeThread()->frameDepth() == 1
			&& machine->cpu.activeThread()->stackCapacity > capacity && machine->cpu.readFrameRegister(0, 4) == valueInteger(7),
			"a hot call relocates the stack before a hot callee and return use the new register bases");
	}
	requireParity(native, scalar);
	for (auto* machine : {&native, &scalar}) {
		const u32 entry = machine->rom.textAddress + 2u * INSTRUCTION_BYTES;
		machine->cpu.activeThread()->currentFrame->registers.set(1, machine->cpu.activeThread()->currentFrame->registers.get(0));
		machine->memory.writeBytes(secondRecord, machine->rom.bytes.data() + machine->rom.functionAddresses[2], BLUA32_FUNCTION_RECORD_SIZE);
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], entry);
		machine->cpu.runUntilDepth(0, callPrefix); machine->cpu.runUntilDepth(1, 100);
		require(machine->cpu.readFrameRegister(0, 4) == valueInteger(7), "publishing a separate prototype leaves the original callable");
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], machine->rom.textAddress + 18u * INSTRUCTION_BYTES);
		machine->cpu.runUntilDepth(0, 1);
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], entry);
		machine->cpu.runUntilDepth(0, 20000); machine->cpu.runUntilDepth(1, 100);
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], entry);
		machine->cpu.runUntilDepth(0, callPrefix);
		auto* active = machine->cpu.activeThread()->currentFrame;
		require(active->readControl(bmsx::FrameField::Pc) == machine->rom.textAddress + (DECODED_PAGE_WORDS + 32u) * INSTRUCTION_BYTES,
			"the rebound closure reached its new callee");
		const auto activeSnapshot = machine->cpu.captureRuntimeState();
		machine->cpu.restoreRuntimeState(activeSnapshot);
		active = machine->cpu.activeThread()->currentFrame;
		require(active->readControl(bmsx::FrameField::Pc) == machine->rom.textAddress + (DECODED_PAGE_WORDS + 32u) * INSTRUCTION_BYTES
			&& active->executionImage->executionDomainId == SYSTEM_EXECUTION_DOMAIN_ID,
			"snapshot restores an active frame and its published prototype");
		machine->cpu.runUntilDepth(1, 100);
		require(machine->cpu.readFrameRegister(0, 4) == valueInteger(-1), "the new closure calls its separate prototype");
		const auto oldFunction = machine->cpu.readFrameRegister(0, 1);
		const auto newFunction = machine->cpu.readFrameRegister(0, 0);
		require(oldFunction != newFunction && machine->cpu.readClosureBinding(asClosure(oldFunction, machine->cpu.gcHeap())) != machine->cpu.readClosureBinding(asClosure(newFunction, machine->cpu.gcHeap()))
			&& machine->cpu.readClosureBinding(asClosure(oldFunction, machine->cpu.gcHeap())).entry.codeAddress != machine->cpu.readClosureBinding(asClosure(newFunction, machine->cpu.gcHeap())).entry.codeAddress,
			"different static prototypes have distinct canonical closures");
		const u32 oldCode = machine->cpu.readClosureBinding(asClosure(oldFunction, machine->cpu.gcHeap())).entry.codeAddress;
		const u32 newCode = machine->cpu.readClosureBinding(asClosure(newFunction, machine->cpu.gcHeap())).entry.codeAddress;
		const auto snapshot = machine->cpu.captureRuntimeState();
		const auto ram = machine->memory.captureSaveState();
		machine->cpu.restoreRuntimeState(snapshot);
		const auto restoredOld = machine->cpu.readFrameRegister(0, 1);
		const auto restoredNew = machine->cpu.readFrameRegister(0, 0);
		require(restoredOld != restoredNew && machine->cpu.readClosureBinding(asClosure(restoredOld, machine->cpu.gcHeap())).entry.codeAddress == oldCode
			&& machine->cpu.readClosureBinding(asClosure(restoredNew, machine->cpu.gcHeap())).entry.codeAddress == newCode,
			"snapshot restores both distinct canonical prototypes");
		// A hot-resume relocation can bind two previously distinct closures to
		// identical records. Their identities and hash keys must still survive.
		const u32 oldAddress = valuePayload(oldFunction), newAddress = valuePayload(newFunction);
		machine->memory.writeRamRecordWord(oldAddress + CLOSURE_PROTOTYPE_ADDRESS, secondRecord);
		for (u32 field = 0; field < CLOSURE_LATCHED_PROTOTYPE_BYTES; field += sizeof(u32)) {
			machine->memory.writeRamRecordWord(ClosureRecord::captureWordAddress(oldAddress, 0) + field,
				machine->memory.readRamRecordWord(ClosureRecord::captureWordAddress(newAddress, 0) + field));
		}
		machine->cpu.restoreRuntimeState(snapshot);
		const auto relocatedOld = asClosure(machine->cpu.readFrameRegister(0, 1), machine->cpu.gcHeap());
		const auto relocatedNew = asClosure(machine->cpu.readFrameRegister(0, 0), machine->cpu.gcHeap());
		require(relocatedOld != relocatedNew && machine->cpu.readClosureBinding(relocatedOld) == machine->cpu.readClosureBinding(relocatedNew),
			"restore preserves distinct physical identities even when bound records coincide");
		machine->memory.restoreSaveState(ram);
		machine->cpu.restoreRuntimeState(snapshot);
		machine->memory.writeBytes(unalignedEntryRecord, machine->rom.bytes.data() + machine->rom.functionAddresses[1], BLUA32_FUNCTION_RECORD_SIZE);
		machine->memory.writeMappedU32LE(unalignedEntryRecord + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, machine->rom.textAddress + DECODED_PAGE_WORDS * INSTRUCTION_BYTES + 1u);
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], machine->rom.textAddress + 20u * INSTRUCTION_BYTES);
		machine->cpu.runUntilDepth(0, 1);
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], entry);
		require(machine->cpu.runUntilDepth(0, callPrefix) == RunResult::Yielded && machine->cpu.readBadAddressWord() == 0u,
			"an exhausted call grant leaves a raw unaligned callee PC unfetched");
		machine->cpu.runUntilDepth(0, 1);
		require(machine->cpu.readBadAddressWord() == machine->rom.textAddress + DECODED_PAGE_WORDS * INSTRUCTION_BYTES + 1u,
			"a resumed unaligned PC takes the ordinary instruction address exception");
	}
	requireParity(native, scalar);
}

void rawClosureCallBinding(bool ramRecord, bool marker) {
	const u32 sourceRecord = DYNAMIC_RAM_BASE + 0x1800u;
	// Both immutable records must replace the same native prototype cache
	// slot. The earlier record's entry cell stays published throughout.
	constexpr size_t replacement = 65;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	static_assert(replacement - 1 == RomCallBinding::slotCount);
#endif
	test::Blua32TestImage image;
	image.text.resize(4 * MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::MOV), 4, 0, 0);
	// Keep this a generic native CALL: MOV sets top to R4 + 1 and the
	// open argument suffix is empty, independently of prototype feedback.
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::CALL), 4, 0, 2);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	for (u32 page = 1; page <= 2; ++page) {
		writeInstruction(image.text, page * DECODED_PAGE_WORDS, static_cast<u8>(OpCode::KSMI), 0, 0, page == 1 ? 11 : 27);
		writeInstruction(image.text, page * DECODED_PAGE_WORDS + 1, static_cast<u8>(OpCode::RET), 0, 2, 0);
	}
	writeInstruction(image.text, 3 * DECODED_PAGE_WORDS, static_cast<u8>(OpCode::SETGL), 7, 0, 0);
	writeInstruction(image.text, 3 * DECODED_PAGE_WORDS + 1, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord=0, .wordCount=5, .maxStack=16},
		{.firstWord=DECODED_PAGE_WORDS, .wordCount=2, .maxStack=8, .staticClosure=false},
		{.firstWord=2 * DECODED_PAGE_WORDS, .wordCount=2, .maxStack=8, .staticClosure=false},
		{.firstWord=3 * DECODED_PAGE_WORDS, .wordCount=2, .maxStack=8}};
	if (!ramRecord) {
		const auto prior = image.functions[1], next = image.functions[2];
		image.functions.resize(replacement, prior);
		image.functions.push_back(next);
	}
	image.closureRelocations = {{1, ramRecord ? sourceRecord : test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	image.globalNames = {"rawBindingMarker"};
	CpuMachine generated(image, false), scalar(image, true);
	for (auto* machine : {&generated, &scalar}) {
		if (ramRecord) machine->memory.writeBytes(sourceRecord,
			machine->rom.bytes.data() + machine->rom.functionAddresses[1], BLUA32_FUNCTION_RECORD_SIZE);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		if (machine == &generated) machine->cpu.prepareSystemNativeCode();
#endif
		machine->cpu.runUntilDepth(0, BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)]);
		require(machine->cpu.readFramePc(0) == machine->rom.textAddress + 2 * INSTRUCTION_BYTES,
			"CLOSURE construction finishes before the first CALL");
		machine->cpu.runUntilDepth(0, 100);
		require(machine->cpu.isHaltedUntilIrq() && machine->cpu.readFrameRegister(0, 4) == valueInteger(11),
			"one real call/return admits the spare frame before testing the native gate");
		if (!ramRecord) {
			machine->cpu.clearHaltUntilIrq();
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0],
				machine->rom.textAddress + 2 * INSTRUCTION_BYTES);
			machine->cpu.runUntilDepth(0, 100);
			require(machine->cpu.isHaltedUntilIrq() && machine->cpu.readFrameRegister(0, 4) == valueInteger(11),
				"the call with an admitted spare frame can bind the incumbent ROM prototype");
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			if (machine == &generated) {
				const auto* owner = machine->cpu.activeThread()->currentFrame->executionImage;
				const auto address = machine->rom.functionAddresses[1];
				const auto& incumbent = owner->romCallBindings[
					(address / BLUA32_FUNCTION_RECORD_SIZE) % RomCallBinding::slotCount];
				require(incumbent.functionAddress == address && incumbent.entryCells[0] && *incumbent.entryCells[0],
					"the incumbent cache entry has a live native target before replacement");
			}
#endif
		}
		machine->cpu.clearHaltUntilIrq();
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0],
			machine->rom.textAddress + 2 * INSTRUCTION_BYTES);
		auto* frame = machine->cpu.activeThread()->currentFrame;
		const u32 closure = valuePayload(frame->registers.get(0));
		require(machine->cpu.readClosureBinding(closure).entry.codeAddress
			== machine->rom.textAddress + MAPPED_PAGE_BYTE_SIZE, "the newly constructed closure binds the original code record");
		if (ramRecord) {
			// Updating the source record does not change the construction-time RAM latch.
			machine->memory.writeMappedU32LE(sourceRecord + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, machine->rom.textAddress);
			const u32 tail = ClosureRecord::captureWordAddress(closure, 0);
			require(machine->memory.readRamRecordWord(tail) == machine->rom.textAddress + MAPPED_PAGE_BYTE_SIZE,
				"a RAM prototype is sampled once by CLOSURE, independently of later source stores");
			machine->memory.writeRamRecordWord(tail, machine->rom.textAddress + 2 * MAPPED_PAGE_BYTE_SIZE);
		} else {
			machine->memory.writeRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS, machine->rom.functionAddresses[replacement]);
		}
		frame->registers.set(12, valueInteger(73));
	}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (marker) {
		auto& cpu = generated.cpu;
		auto* owner = cpu.activeThread()->currentFrame->executionImage;
		const u32 targetPc = generated.rom.textAddress + 2 * MAPPED_PAGE_BYTE_SIZE;
		const u32 markerPc = generated.rom.textAddress + 3 * MAPPED_PAGE_BYTE_SIZE;
		auto* target = owner->nativeCodeLookup->find(targetPc, 0);
		auto* alternate = owner->nativeCodeLookup->find(markerPc, 0);
		require(target && alternate && target->nativeCode && alternate->nativeCode,
			"both raw target and independent marker have real native publications");
		(*target->nativeCode->cell((targetPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES))
			= (*alternate->nativeCode->cell((markerPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES));
		cpu.runUntilDepth(0, 100);
		require(cpu.getGlobalByKey(cpu.stringPool().intern("rawBindingMarker")) == valueInteger(73)
			&& cpu.getFrameDepth() == 2, "native CALL reads the live raw binding and enters its independently redirected native target without general VM dispatch");
		return;
	}
#else
	(void)marker;
#endif
	const auto savedCpu = std::array{generated.cpu.captureRuntimeState(), scalar.cpu.captureRuntimeState()};
	const auto savedRam = std::array{generated.memory.captureSaveState(), scalar.memory.captureSaveState()};
	const int completeCycles = BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + BASE_CYCLES[static_cast<u8>(OpCode::CALL)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::KSMI)] + BASE_CYCLES[static_cast<u8>(OpCode::RET)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::HALT)];
	for (const bool restore : {false, true}) {
		for (size_t index = 0; index < savedCpu.size(); ++index) {
			auto* machine = index == 0 ? &generated : &scalar;
			if (restore) {
				machine->memory.restoreSaveState(savedRam[index]);
				machine->cpu.restoreRuntimeState(savedCpu[index]);
			}
			const auto executed = test::runFixtureSchedule(machine->cpu, {0, 1, 2, 3, 5, 32, 1, 100});
			require(executed.result == RunResult::Halted && executed.consumed == completeCycles
				&& machine->cpu.readFrameRegister(0, 4) == valueInteger(27)
				&& machine->cpu.readFrameRegister(0, 12) == valueInteger(73),
				"independent short funding completes the raw-binding call with exact result, preserved values and tariff");
		}
		requireParity(generated, scalar);
		require(test::samePublishedCpuState(generated.cpu.captureRuntimeState(), scalar.cpu.captureRuntimeState())
			&& test::sameLanguageRam(generated.cpu, scalar.cpu),
			"completed raw-binding calls agree in published values, public RAM and CPU latches after own-backend restore");
	}
}

} // namespace

int main(int argc, char** argv) {
	try {
		for (const bool ram : {false, true}) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			rawClosureCallBinding(ram, true);
#endif
			rawClosureCallBinding(ram, false);
		}
		if (argc == 2 && std::string_view(argv[1]) == "--raw-bindings-only") {
			std::cout << "Raw closure CALL binding tests passed\n";
			return 0;
		}
		rewriteActiveReturnAddress();
		ownedValueStack();
		reusableFrameChain();
		inactiveFrameMetadata();
		protectedNestedFrames();
		closureBindingAndClosingCycles();
		weakCanonicalClosuresAndStaticEntry();
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		haltedReceivingFrame();
		for (const int grant : {1, 3, 5}) {
			nativeCallRouting(3, 1, false, false, false, false, false, 8, grant);
			nativeCallRouting(3, 1, true, false, false, false, false, 8, grant);
		}
		nativeCallRouting(3, 5, true, true, false, false, false);
		nativeCallRouting(4, 1, false, false, false, false, false);
		nativeCallRouting(0, 0, false, true, false, false, false);
		nativeCallRouting(3, 5, true, false, false, true, false);
		nativeCallRouting(3, 2, false, true, true, false, false);
		nativeCallRouting(3, 5, true, true, true, false, false);
		nativeCallRouting(1, 1, false, false, false, false, true);
		nativeCallRouting(10, 1, false, false, false, false, false, 2);
		nativeCallRouting(6, 4, false, false, false, false, false, 2);
		nativeCallRouting(3, 1, false, false, false, false, false, 0);
		wideNativeClosureCallResumesAfterItsBody();
		immutableCaptureRootAndSide();
		retainedOpenSlotOutlivesItsSource();
		recordedReturnLinksItsPhysicalCaller();
		recordedCallOnNextPage();
		for (int supplied : {1, 2}) nativeCallProfileKeepsCaptures(supplied, 2);
		nativeCallProfileKeepsCaptures(1, 3);
		nativeCallProfileKeepsCaptures(2, 2, CallProfile::ExactClosure);
		nativeCallProfileKeepsCaptures(2, 2, CallProfile::CancelRecording);
		nativeCallProfileKeepsCaptures(2, 2, CallProfile::DiscardSubmission);
		nativeCallProfileKeepsCaptures(2, 2, CallProfile::PolymorphicPrototype);
		nativeCallProfileKeepsCaptures(2, 2, CallProfile::PolymorphicPrototype, true);
		for (const bool openOuter : {false, true}) nativeCallChainIsRestorableAtBlockedMmio(openOuter);
		nativeCallChainIsRestorableAtBlockedMmio(false, true);
		callReturnPlacement(-1, -1, 0);
		callReturnPlacement(3, 2, 0);
		callReturnPlacement(-1, 4, 1);
		callReturnPlacement(-1, 2, 5);
		callReturnPlacement(3, 0, 0);
		nativeReturnPublishesCallerTopAtMappedObserver();
#endif
		callFrameInitialization(4, 8, 1, false, false);
		callFrameInitialization(8, 8, 0, false, false);
		callFrameInitialization(6, 2, 1, false, false);
		callFrameInitialization(6, 2, 4, false, false);
		callFrameInitialization(3, 0, 1, false, false);
		callFrameInitialization(0, 0, 0, false, false);
		callFrameInitialization(2, 4, 5, true, false);
		callFrameInitialization(1, 4, 3, true, true);
		returnGrowthCollection();
		failedCallAdmission();
		for (const bool open : {false, true}) for (const u32 offset : {0x1800u, 0x1ff0u}) crossPageCalls(open, offset);
		std::cout << "Compiled call/return tests passed\n"; return 0;
	} catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
