#include "machine/cpu/cpu.h"
#include "common/utf8.h"
#include "machine/common/numeric.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"

#include <algorithm>
#include <array>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <tuple>

namespace {
using namespace bmsx;

constexpr int NATIVE_WARM_SCALE = (NATIVE_BLOCK_COMPILATION_THRESHOLD + 7) / 8;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

struct CpuMachine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	CpuMachine(const test::Blua32TestImage& image, bool scalar = false,
		CartridgeSocketMediaPair cartridges = test::cartridgeSlots())
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, image, test::RAM_CODE_FIXTURE_BYTES))
		, memory(MemoryInit{rom.bytes, cartridges}, PSX_MACHINE_SPEC.ramBytes)
		, irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	}
};

void publishedFixtureOracle() {
	test::Blua32TestImage image; image.text.resize(INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 1, .maxStack = 4}};
	CpuMachine native(image), scalar(image, true);
	auto a = native.cpu.createTable(0, 8), b = scalar.cpu.createTable(0, 8);
	require(a.address() == b.address(), "the shared oracle fixture starts with identical object identities");
	native.cpu.activeThread()->currentFrame->registers.set(0, valueTable(a.address()));
	scalar.cpu.activeThread()->currentFrame->registers.set(0, valueTable(b.address()));
	for (auto* machine : {&native, &scalar}) machine->cpu.activeThread()->currentFrame->extendTop(2);
	const std::array keys{valueInteger(-5), valueInteger(-17)};
	for (auto table : {a, b}) {
		table.set(keys[0], valueInteger(11)); table.set(keys[1], valueInteger(22));
	}
	require(test::sameLanguageRam(native.cpu, scalar.cpu), "matching published roots and table mappings agree");
	// This real allocation is not reachable from any guest root. Its contents
	// and allocator metadata must not become a cross-tier byte contract.
	auto garbage = native.cpu.createTable(16, 8);
	garbage.setInteger(1, valueInteger(973));
	require(test::sameLanguageRam(native.cpu, scalar.cpu), "unreachable private allocations are outside language parity");
	auto& nativeThread = *native.cpu.activeThread();
	const u32 originalBacking = nativeThread.stackOffset();
	nativeThread.resizeStack(1024, valueTable(a.address()));
	nativeThread.currentFrame->growRegisterWindow(64);
	require(nativeThread.stackOffset() != originalBacking
		&& nativeThread.currentFrame->stackCapacity() != scalar.cpu.activeThread()->currentFrame->stackCapacity()
		&& nativeThread.stackTop() != scalar.cpu.activeThread()->stackTop(),
		"real window growth relocates the backing and changes only physical reservation extents");
	nativeThread.currentFrame->registers.set(3, valueInteger(137));
	nativeThread.currentFrame->registers.set(63, valueFloatBits(0xffc01234u));
	require(test::sameLanguageRam(native.cpu, scalar.cpu), "inactive slots, frame capacity and moved stack backing are private");
	nativeThread.currentFrame->setTop(3);
	require(!test::sameLanguageRam(native.cpu, scalar.cpu), "different live result extents remain observable even when the added slot is nil");
	nativeThread.currentFrame->setTop(2);

	const u32 ram = DYNAMIC_RAM_BASE;
	require(ram + sizeof(u32) <= native.cpu.heapAllocator().floorAddress(), "the oracle probe uses public RAM");
	const u32 saved = native.memory.readU32(ram);
	native.memory.writeU32(ram, saved ^ 1u);
	require(!test::sameLanguageRam(native.cpu, scalar.cpu), "public RAM differences remain exact");
	native.memory.writeU32(ram, saved);
	native.cpu.activeThread()->currentFrame->registers.set(1, valueFromTag(ValueTag::False, 93));
	scalar.cpu.activeThread()->currentFrame->registers.set(1, valueBool(false));
	require(test::sameLanguageRam(native.cpu, scalar.cpu), "false does not publish an unused word");
	native.cpu.activeThread()->currentFrame->registers.set(1, valueFloatBits(0x7fc00001u));
	scalar.cpu.activeThread()->currentFrame->registers.set(1, valueFloatBits(0x7fc00002u));
	require(!test::sameLanguageRam(native.cpu, scalar.cpu), "live raw Float payloads are not normalized");
	native.cpu.activeThread()->currentFrame->registers.set(1, valueInteger(static_cast<i32>(a.address())));
	scalar.cpu.activeThread()->currentFrame->registers.set(1, valueTable(b.address()));
	require(!test::sameLanguageRam(native.cpu, scalar.cpu), "an Integer is never treated as a heap reference");
	for (auto* machine : {&native, &scalar}) machine->cpu.activeThread()->currentFrame->registers.set(1, valueNil());
	a.set(keys[0], valueInteger(12));
	require(!test::sameLanguageRam(native.cpu, scalar.cpu), "reachable table values are checked");
	a.set(keys[0], valueInteger(11));
	// Rebuild the same mappings in opposite insertion orders.
	a.clear(); b.clear();
	a.set(keys[0], valueInteger(11)); a.set(keys[1], valueInteger(22));
	b.set(keys[1], valueInteger(22)); b.set(keys[0], valueInteger(11));
	require(a.get(keys[0]) == b.get(keys[0]) && a.get(keys[1]) == b.get(keys[1]), "both tables retain identical mappings");
	require(test::sameLanguageRam(native.cpu, scalar.cpu), "mapping parity does not require the unspecified pairs/next order");
	b.clear(); b.set(keys[0], valueInteger(11)); b.set(keys[1], valueInteger(22));
	require(test::sameLanguageRam(native.cpu, scalar.cpu), "reinserting the same mappings preserves parity");
	a.clear(); b.clear();
	for (auto table : {a, b}) table.set(valueInteger(-2000000), valueInteger(42));
	for (i32 i = 1; i <= 64; ++i) a.set(valueInteger(-2000000 - i), valueInteger(i));
	for (i32 i = 1; i <= 64; ++i) a.set(valueInteger(-2000000 - i), valueNil());
	require(a.hashSlots() > b.hashSlots(), "real growth and deletion leave different private table capacities");
	require(test::sameLanguageRam(native.cpu, scalar.cpu), "equivalent table contents may use different private backing layouts");
	// Real vararg activations can reserve different caller windows while
	// retaining the same live tuple and relative callee registers.
	auto varargImage = image;
	varargImage.functions[0].isVararg = true;
	CpuMachine varargNative(varargImage), varargScalar(varargImage, true);
	varargNative.cpu.activeThread()->resizeStack(64);
	varargNative.cpu.activeThread()->currentFrame->growRegisterWindow(16);
	ValueSlots arguments(2); arguments.set(0, valueInteger(17)); arguments.set(1, valueBool(false));
	for (auto* machine : {&varargNative, &varargScalar}) {
		auto& cpu = machine->cpu;
		cpu.beginCompletionCall(cpu.activeThread()->currentFrame->closureAddress(), BuiltinArgsView(arguments.view()));
		require(cpu.activeThread()->currentFrame->readWindow(FrameField::VarargCount) == 2,
			"the fixture enters a real two-value vararg activation");
	}
	auto& varargThread = *varargNative.cpu.activeThread();
	auto& varargFrame = *varargThread.currentFrame;
	const u32 varargBase = static_cast<u32>(varargFrame.readWindow(FrameField::VarargBase));
	require(varargBase != static_cast<u32>(varargScalar.cpu.activeThread()->currentFrame->readWindow(FrameField::VarargBase))
		&& test::sameLanguageRam(varargNative.cpu, varargScalar.cpu), "each live vararg window is read from its own physical base");
	varargThread.stack.set(varargBase, valueInteger(18));
	require(!test::sameLanguageRam(varargNative.cpu, varargScalar.cpu), "a live vararg outside the fixed-register Top is compared");
	varargThread.stack.set(varargBase, valueInteger(17));
	varargFrame.writeControl(FrameField::VarargCount, 1);
	require(!test::sameLanguageRam(varargNative.cpu, varargScalar.cpu), "vararg tuple cardinality remains semantic state");
	varargFrame.writeControl(FrameField::VarargCount, 2);
	require(test::sameLanguageRam(varargNative.cpu, varargScalar.cpu), "restoring the tuple restores semantic parity");

	// Identical published registers can still retain different bus operations.
	// Releasing readiness does not erase the decoded target or issue it again.
	test::Blua32TestImage writeImage; writeImage.text.resize(2 * INSTRUCTION_BYTES);
	writeInstruction(writeImage.text, 0, static_cast<u8>(OpCode::STORE_MEM), 0, 1, static_cast<u8>(MemoryAccessKind::Word));
	writeInstruction(writeImage.text, 1, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	writeImage.functions = {{.firstWord = 0, .wordCount = 2, .maxStack = 2}};
	CpuMachine firstWrite(writeImage), secondWrite(writeImage, true);
	struct Endpoint { bool ready = false; u32 address = 0, value = 0, writes = 0; } endpoints[2];
	const std::array writers{&firstWrite, &secondWrite};
	for (size_t i = 0; i < writers.size(); ++i) {
		auto& machine = *writers[i]; auto& cpu = machine.cpu;
		const u32 port = IO_BASE + 0x5000u + static_cast<u32>(i) * sizeof(u32);
		machine.memory.mapIoWrite(port, &endpoints[i], [](void* context, u32 address, u32 value, MappedBusSignals) {
			auto& endpoint = *static_cast<Endpoint*>(context);
			endpoint.address = address; endpoint.value = value; ++endpoint.writes;
		}, IoWriteStorage::Device);
		machine.memory.mapIoWriteReady(port, [](void* context, u32, MappedBusSignals) { return static_cast<Endpoint*>(context)->ready; });
		auto& frame = *cpu.activeThread()->currentFrame;
		frame.registers.set(0, valueInteger(73)); frame.registers.set(1, valueInteger(port)); frame.setTop(2);
		require(cpu.runUntilDepth(0, 1) == RunResult::Halted && cpu.isMemoryWriteBlocked() && endpoints[i].writes == 0,
			"each device keeps its real store pending before producing any effect");
		frame.registers.set(1, valueInteger(0)); // The already decoded target owns the pending write.
		endpoints[i].ready = true; cpu.resumeMemoryWrite(port);
	}
	require(test::sameLanguageRam(firstWrite.cpu, secondWrite.cpu)
		&& !test::samePublishedCpuState(firstWrite.cpu.captureRuntimeState(), secondWrite.cpu.captureRuntimeState()),
		"matching live values do not hide different retained MMIO targets after readiness releases the block");
	const auto readyWrite = firstWrite.cpu.captureRuntimeState();
	firstWrite.cpu.requestYield();
	require(!test::samePublishedCpuState(readyWrite, firstWrite.cpu.captureRuntimeState())
		&& firstWrite.cpu.runUntilDepth(0, 8) == RunResult::Yielded && endpoints[0].writes == 0,
		"a requested yield changes the control observation and precedes the retained bus effect");
	for (size_t i = 0; i < writers.size(); ++i) {
		require(writers[i]->cpu.runUntilDepth(0, 8) == RunResult::Halted && endpoints[i].writes == 1
			&& endpoints[i].address == IO_BASE + 0x5000u + i * sizeof(u32) && endpoints[i].value == 73u,
			"the next funded call performs exactly its own originally decoded write");
	}
	require(test::samePublishedCpuState(firstWrite.cpu.captureRuntimeState(), secondWrite.cpu.captureRuntimeState())
		&& test::sameLanguageRam(firstWrite.cpu, secondWrite.cpu),
		"inactive write metadata does not distinguish the completed CPU observations");
}

void installedImageBanksOracle() {
	test::Blua32TestImage image; image.text.resize(INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 1, .maxStack = 4}};
	image.constants = {11, Blua32FloatConstant{0x80000000u}};
	image.globalNames = {"ordinary-first", "ordinary-second"};
	image.systemGlobalNames = {"system-first", "system-second"};
	const auto cart = test::encodeBlua32TestRom(RomImageDomain::Cartridge, image);
	CpuMachine native(image, false, test::cartridgeSlots(cart.bytes));
	CpuMachine scalar(image, true, test::cartridgeSlots(cart.bytes));
	for (auto* machine : {&native, &scalar}) {
		machine->cpu.writeFrameExecution(0, 0, cart.functionAddresses[0], cart.textAddress);
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID,
			machine->rom.functionAddresses[0], machine->rom.textAddress);
	}
	const auto state = native.cpu.captureRuntimeState();
	require(state.executionResidencyMask == (SYSTEM_EXECUTION_DOMAIN_MASK | executionDomainBit(0))
		&& native.cpu.readFrameExecutionDomain(0) == SYSTEM_EXECUTION_DOMAIN_ID,
		"the oracle probe retains a cartridge image without an active cartridge frame");
	require(test::sameLanguageRam(native.cpu, scalar.cpu), "all installed image banks initially agree");
	for (u32 index : {0u, 1u}) {
		const u32 base = state.constantPoolBases[index];
		ValueSpan constants(native.memory, base, base + 4u * image.constants.size(), image.constants.size());
		const Value saved = constants.get(0);
		for (Value corrupt : {valueInteger(12), valueFloatBits(11)}) {
			constants.set(0, corrupt);
			require(native.cpu.captureRuntimeState() == state,
				"constant corruption leaves the saved CPU bank addresses unchanged");
			require(!test::sameLanguageRam(native.cpu, scalar.cpu),
				"unused constant payloads and tags remain observable in every installed image");
			constants.set(0, saved);
			require(test::sameLanguageRam(native.cpu, scalar.cpu), "restoring the constant restores logical parity");
		}
		for (u32 slot : {0u, static_cast<u32>(image.globalNames.size())}) {
			const u32 address = state.globalMapBases[index] + 4u * slot;
			const u32 savedSlot = native.memory.readRamRecordWord(address);
			const u32 otherSlot = native.memory.readRamRecordWord(address + 4u);
			require(savedSlot != otherSlot, "each name map contains distinct valid destinations");
			native.memory.writeRamRecordWord(address, otherSlot);
			require(native.cpu.captureRuntimeState() == state,
				"name-map corruption leaves the saved CPU bank addresses unchanged");
			require(!test::sameLanguageRam(native.cpu, scalar.cpu),
				"both ordinary and system name-map entries are checked in every installed image");
			native.memory.writeRamRecordWord(address, savedSlot);
			require(test::sameLanguageRam(native.cpu, scalar.cpu), "restoring the name mapping restores logical parity");
		}
	}
	// Relocate through the real owners, then restore their new banks. Ordinals,
	// names, Values and image bindings remain unchanged while storage moves.
	const auto relocateBank = [&](GlobalBankState original) {
		GlobalBank before(native.memory, native.cpu.gcHeap()), after(native.memory, native.cpu.gcHeap());
		before.bind(original);
		for (u32 slot = 0; slot < original.count; ++slot) {
			const Value value = before.readSlot(slot);
			require(after.registerName(before.name(slot), value) == slot, "relocated names preserve their published ordinal");
			after.writeSlot(slot, value);
		}
		const auto moved = after.captureState();
		require(moved.base != original.base && moved.count == original.count, "the real global-bank owner allocates distinct backing");
		return moved;
	};
	auto relocated = native.cpu.captureRuntimeState();
	relocated.globals = relocateBank(relocated.globals);
	relocated.systemGlobals = relocateBank(relocated.systemGlobals);
	const auto relocateBytes = [&](u32 original, u32 bytes) {
		const u32 moved = native.cpu.luaHeap().allocateRecord(bytes, false, 0, 0);
		for (u32 byte = 0; byte < bytes; ++byte)
			native.memory.writeRamRecordByte(moved + byte, native.memory.readRamRecordByte(original + byte));
		require(moved != original, "the image bank moves to a distinct admitted record");
		return moved;
	};
	for (u32 index : {0u, 1u}) {
		relocated.constantPoolBases[index] = relocateBytes(relocated.constantPoolBases[index], image.constants.size() * 5u);
		relocated.globalMapBases[index] = relocateBytes(relocated.globalMapBases[index],
			(image.globalNames.size() + image.systemGlobalNames.size()) * sizeof(u32));
	}
	native.cpu.restoreRuntimeState(relocated);
	require(native.cpu.captureRuntimeState() != scalar.cpu.captureRuntimeState()
		&& test::samePublishedCpuState(native.cpu.captureRuntimeState(), scalar.cpu.captureRuntimeState())
		&& test::sameLanguageRam(native.cpu, scalar.cpu),
		"moved global, constant and image-name banks retain the same published CPU controls and live contents");
	for (auto* machine : {&native, &scalar}) {
		const auto key = *machine->cpu.stringPool().find("ordinary-first");
		machine->cpu.setGlobalByKey(key, valueInteger(73));
		require(machine->cpu.getGlobalByKey(key) == valueInteger(73), "the relocated namespace remains usable by the real CPU owner");
	}
	require(test::samePublishedCpuState(native.cpu.captureRuntimeState(), scalar.cpu.captureRuntimeState())
		&& test::sameLanguageRam(native.cpu, scalar.cpu), "matching writes remain equal through each bank's own storage");
}

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
void fixedHelperContinuation(OpCode operation) {
	test::Blua32TestImage image; image.text.resize(INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 1, .maxStack = 4}};
	CpuMachine native(image), scalar(image, true);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	native.cpu.setNativeCompilationProfiling(true);
#endif
	const u32 sourcePc = DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE - INSTRUCTION_BYTES;
	const u32 targetPc = sourcePc + INSTRUCTION_BYTES;
	std::vector<u8> code(3 * INSTRUCTION_BYTES);
	writeInstruction(code, 0, static_cast<u8>(operation), operation == OpCode::NEWT ? 0 : 2, 0, operation == OpCode::NEWT ? 0 : 1);
	writeInstruction(code, 1, static_cast<u8>(OpCode::KSMI), 1, 0, 7);
	writeInstruction(code, 2, static_cast<u8>(OpCode::JMP), 0, 63, 61, 255);
	for (auto* machine : {&native, &scalar}) {
		machine->memory.writeBytes(sourcePc, code.data(), code.size());
		if (operation == OpCode::GETI) machine->cpu.activeThread()->currentFrame->registers.set(0, valueTable(machine->cpu.createTable().address()));
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], sourcePc);
	}
	for (int pass = 0; pass < 4; ++pass) {
		test::runFixedOffer(native.cpu, scalar.cpu, 4096);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
		test::waitForFixtureWorkerRequests(native.cpu);
#endif
	}
	auto& lookup = *native.cpu.activeThread()->currentFrame->executionImage->nativeCodeLookup;
	auto* sourcePage = lookup.find(sourcePc, 0);
	auto* targetPage = lookup.find(targetPc, 0);
	constexpr u32 sourceWord = MAPPED_PAGE_BYTE_SIZE / INSTRUCTION_BYTES - 1u;
	test::waitForNativeEntry(native.cpu, *sourcePage, sourceWord);
	test::waitForNativeEntry(native.cpu, *targetPage, 0);
	auto* source = sourcePage->nativeBlocks->entry(sourceWord).get();
	const auto& exit = operation == OpCode::NEWT ? source->terminal : source->sideExits.front();
	const auto cell = exit.continuationCells[0];
	require(exit.exit == (operation == OpCode::NEWT ? NativeBlockExit::AllocateTable : NativeBlockExit::ReadInteger) && cell
		&& cell == exit.continuationCells[1] && *cell == (*targetPage->nativeCode->cell(0)),
		"same-frame helper binds the shared RAM successor's image-lifetime cell");
	for (int grant : {128, 1, 2, 3, 4, 5, 6, 7}) test::runFixedOffer(native.cpu, scalar.cpu, grant);
	writeInstruction(code, 1, static_cast<u8>(OpCode::KSMI), 1, 0, 13);
	for (auto* machine : {&native, &scalar}) machine->memory.writeBytes(targetPc, code.data() + INSTRUCTION_BYTES, INSTRUCTION_BYTES);
	require(sourcePage->nativeBlocks->entry(sourceWord).get() == source && *cell == nullptr,
		"rewriting the successor withdraws its cell without retiring the unmodified helper");
	for (int pass = 0; pass < 4; ++pass) {
		test::runFixedOffer(native.cpu, scalar.cpu, 4096);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
		test::waitForFixtureWorkerRequests(native.cpu);
#endif
	}
	test::waitForNativeEntry(native.cpu, *targetPage, 0);
	require(exit.continuationCells[0] == cell && *cell == (*targetPage->nativeCode->cell(0))
		&& native.cpu.readFrameRegister(0, 1) == valueInteger(13), "publication reuses the withdrawn continuation cell");
	// Redirect only the raw code cell, leaving the ordinary target descriptor
	// intact. Generic C++ lookup would execute 13, not the marker's 29.
	// This fixture is disposable and never resumes the redirected cache.
	const u32 markerPc = targetPc + 16u * INSTRUCTION_BYTES;
	std::vector<u8> marker(2 * INSTRUCTION_BYTES);
	writeInstruction(marker, 0, static_cast<u8>(OpCode::KSMI), 1, 0, 29);
	writeInstruction(marker, 1, static_cast<u8>(OpCode::JMP), 0, 63, 45, 255);
	native.memory.writeBytes(markerPc, marker.data(), marker.size());
	for (int visit = 0; visit < NATIVE_BLOCK_COMPILATION_THRESHOLD + 8; ++visit) {
		native.cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, native.rom.functionAddresses[0], markerPc);
		native.cpu.runUntilDepth(0, 2);
	}
	test::waitForNativeEntry(native.cpu, *targetPage, 16u);
	native.cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, native.rom.functionAddresses[0], sourcePc);
	(*targetPage->nativeCode->cell(0)) = (*targetPage->nativeCode->cell(16));
	native.cpu.activeThread()->currentFrame->registers.set(1, valueInteger(0));
	native.cpu.runUntilDepth(0, 64);
	require(native.cpu.readFrameRegister(0, 1) == valueInteger(29), "helper resumes through the raw code cell, not a second descriptor lookup");
}
#endif

void requireParity(CpuMachine& native, CpuMachine& scalar) {
	const auto a = native.cpu.captureRuntimeState(), b = scalar.cpu.captureRuntimeState();
	require(test::samePublishedCpuState(a, b) && test::sameLanguageRam(native.cpu, scalar.cpu),
		"published values and control state agree at the fixture checkpoint");
	require(std::tie(a.statusWord, a.causeWord, a.epcWord, a.badAddressWord, a.luaFaultReasonWord, a.exceptionDomainWord,
		a.nmiReturnCauseWord, a.nmiReturnEpcWord, a.nmiReturnBadAddressWord, a.nmiReturnLuaFaultReasonWord,
		a.nmiReturnExceptionDomainWord, a.nonMaskableInterruptPending, a.hardHalted, a.haltedUntilIrqFrameDepth,
		a.haltedUntilIrqThreadAddress, a.interruptEventPending, a.memoryWriteBlocked, a.memoryWriteBlockedAddress, a.yieldRequested)
		== std::tie(b.statusWord, b.causeWord, b.epcWord, b.badAddressWord, b.luaFaultReasonWord, b.exceptionDomainWord,
		b.nmiReturnCauseWord, b.nmiReturnEpcWord, b.nmiReturnBadAddressWord, b.nmiReturnLuaFaultReasonWord,
		b.nmiReturnExceptionDomainWord, b.nonMaskableInterruptPending, b.hardHalted, b.haltedUntilIrqFrameDepth,
		b.haltedUntilIrqThreadAddress, b.interruptEventPending, b.memoryWriteBlocked, b.memoryWriteBlockedAddress, b.yieldRequested),
		"all control words, interrupt and execution latches agree");
	require(native.cpu.lastPc == scalar.cpu.lastPc && native.cpu.readCurrentInstructionPc() == scalar.cpu.readCurrentInstructionPc(),
		"the physical instruction prefix/body boundary agrees");
	const auto& left = *native.cpu.activeThread(); const auto& right = *scalar.cpu.activeThread();
	const CallFrame* x = left.firstFrame; const CallFrame* y = right.firstFrame;
	require(left.frameDepth() == right.frameDepth(), "frame depths agree");
	for (size_t i = 0; i < left.frameDepth(); ++i, x = x->next, y = y->next)
		require(x->readControl(FrameField::Pc) == y->readControl(FrameField::Pc) && x->readWindow(FrameField::Top) == y->readWindow(FrameField::Top),
			"published frame extents agree");
}

void concatKindsAndAliases(int destination) {
	test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::K1), 8, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CONCAT), destination, 0, 1);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::JMP), 0, 63, 61, 255);
	image.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = 16}};
	CpuMachine native(image), scalar(image, true);
	for (int warm = 0; warm < NATIVE_BLOCK_COMPILATION_THRESHOLD + 8; ++warm) {
		for (auto* m : {&native, &scalar}) {
			m->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
			auto& frame = *m->cpu.activeThread()->frameAtDepth(0); frame.registers.set(0, valueInteger(1)); frame.registers.set(1, valueInteger(2));
		}
		test::runFixedOffer(native.cpu, scalar.cpu, 4);
	}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	const u32 word = (native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	test::waitForNativeEntry(native.cpu, page, word);
	requireParity(native, scalar);
	const auto& block = page.nativeBlocks->entry(word);
	require(block && block->terminal.exit == NativeBlockExit::Concat && block->sourceWords == 2, "the allocating concatenation really terminates a native prefix");
#endif
	const std::array<std::pair<Value, std::string_view>, 10> values{{{valueNil(), "nil"}, {valueBool(false), "false"},
		{valueBool(true), "true"}, {valueInteger(0), "0"}, {valueFloat(-0.f), "-0.0"},
		{valueFloatBits(0xffa12345), "nan"}, {valueFloatBits(0x7f800000), "inf"},
		{valueFloatBits(0xff800000), "-inf"}, {valueFloat(1.234565f), "1.234565"}, {valueBuiltinFunction(BuiltinFunctionId::Type), "function"}}};
	const std::array extra{std::string("λ\0🍻", 7), std::string("table"), std::string("function"), std::string("thread")};
	for (size_t kind = 0; kind < values.size() + extra.size(); ++kind) {
		const std::string expected = std::string(kind < values.size() ? values[kind].second : std::string_view(extra[kind - values.size()])) + "!";
		for (auto* m : {&native, &scalar}) {
			m->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
			auto& frame = *m->cpu.activeThread()->frameAtDepth(0); frame.writeControl(bmsx::FrameField::Top, 0);
			if (kind < values.size()) frame.registers.set(0, values[kind].first);
			else switch (kind - values.size()) {
				case 0: frame.registers.set(0, valueString(m->cpu.stringPool().intern(extra[0]))); break;
				case 1: frame.registers.set(0, valueTable(m->cpu.createTable(0, 0).address())); break;
				case 2: frame.registers.set(0, valueClosure(frame.closureAddress())); break;
				case 3: frame.registers.set(0, valueThread(m->cpu.activeThread()->address)); break;
			}
			frame.registers.set(1, valueString(m->cpu.stringPool().intern("!")));
		}
		test::runFixedOffer(native.cpu, scalar.cpu, 4); requireParity(native, scalar);
		require(native.cpu.stringPool().toString(asStringId(native.cpu.readFrameRegister(0, destination))) == expected, "every language kind uses the specified text conversion");
		require(static_cast<bmsx::i32>(native.cpu.activeThread()->frameAtDepth(0)->readControl(bmsx::FrameField::Top)) == 9, "the numeric prefix top is retained");
	}
}

void concatConstants() {
	test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::K1), 7, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::CONCAT), 0, 63, 62, 63);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::JMP), 0, 63, 61, 255);
	image.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = 8}}; image.constants = {Blua32FloatConstant{0x80000000u}, std::string("🍻")};
	CpuMachine native(image), scalar(image, true);
	const int loopCycles = BASE_CYCLES[static_cast<u8>(OpCode::K1)] + BASE_CYCLES[static_cast<u8>(OpCode::CONCAT)]
		+ 8 + BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	test::runFixedOffer(native.cpu, scalar.cpu, (NATIVE_BLOCK_COMPILATION_THRESHOLD + 8) * loopCycles); requireParity(native, scalar);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	const u32 word = (native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	test::waitForNativeEntry(native.cpu, page, word);
	requireParity(native, scalar);
	const auto& block = page.nativeBlocks->entry(word);
	require(block && block->terminal.exit == NativeBlockExit::Concat && block->terminal.operands.concat.left == -1 && block->terminal.operands.concat.right == -2, "the native terminal retains signed RK constants");
#endif
	require(native.cpu.stringPool().toString(asStringId(native.cpu.readFrameRegister(0, 0))) == "-0.0🍻", "numeric conversion is not u32 conversion");
}

void concatRange(int count) {
	test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::K1), 7, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::WIDE), 2, 1, count >> 9);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::CONCATN), 1, 0, count & 63);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::JMP), 0, 63, 60, 255);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 1025}};
	CpuMachine native(image), scalar(image, true); std::string expected;
	for (int i = 0; i < count; ++i) expected += i == 0 ? "L" : i == 1 ? "false" : std::to_string(i % 10);
	for (int warm = 0; warm < NATIVE_BLOCK_COMPILATION_THRESHOLD + 8; ++warm) {
		for (auto* m : {&native, &scalar}) {
			m->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
			auto registers = m->cpu.activeThread()->frameAtDepth(0)->registers;
			for (int i = 0; i < count; ++i) registers.set(512 + i, i == 0 ? valueString(m->cpu.stringPool().intern("L"))
				: i == 1 ? valueBool(false) : valueInteger(i % 10));
		}
		test::runFixedOffer(native.cpu, scalar.cpu, 5); requireParity(native, scalar);
		if (count == 513) {
			require(native.cpu.readFrameRegister(0, 513) == valueBool(false), "destination remains live during assembly");
			const auto pending = native.cpu.captureRuntimeState().concat;
			require(pending.registersLeft == static_cast<u32>(count) && pending.length == 0u, "a base-only grant has sampled no source registers");
			test::runFixedOffer(native.cpu, scalar.cpu, count); requireParity(native, scalar);
			test::runFixedOffer(native.cpu, scalar.cpu, static_cast<int>(expected.size())); requireParity(native, scalar);
		}
		require(native.cpu.stringPool().toString(asStringId(native.cpu.readFrameRegister(0, 513))) == expected, "every source is read before the overlapping destination is written");
	}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	const u32 word = (native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	test::waitForNativeEntry(native.cpu, page, word);
	requireParity(native, scalar);
	const auto& block = page.nativeBlocks->entry(word);
	require(block && block->terminal.exit == NativeBlockExit::ConcatRange && block->terminal.operands.concatRange.count == count, "the full WIDE count belongs to the native terminal");
#endif
	require(static_cast<bmsx::i32>(native.cpu.activeThread()->frameAtDepth(0)->readControl(bmsx::FrameField::Top)) == 514, "counted sources do not inflate the destination top");
}

void allocationRoots(bool closure) {
	test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::MOV), 7, 9, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::KNIL), 9, 0, 0);
	if (closure) {
		writeInstruction(image.text, 2, static_cast<u8>(OpCode::WIDE), 0, 0, 0); writeInstruction(image.text, 3, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
		writeInstruction(image.text, 4, static_cast<u8>(OpCode::JMPIFNOT), 12, 63, 59, 255);
		writeInstruction(image.text, 5, static_cast<u8>(OpCode::HALT), 0, 0, 0);
		image.closureRelocations = {{3, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	} else {
		writeInstruction(image.text, 2, static_cast<u8>(OpCode::CONCAT), 0, 1, 2);
		writeInstruction(image.text, 3, static_cast<u8>(OpCode::JMPIFNOT), 12, 63, 60, 255);
		writeInstruction(image.text, 4, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	}
	writeInstruction(image.text, 16, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = closure ? 6u : 5u, .maxStack = 16},
		{.firstWord = 16, .wordCount = 1, .staticClosure = false, .upvalues = {{true, 7}}}};
	CpuMachine native(image), scalar(image, true);
	for (auto* m : {&native, &scalar}) {
		auto r = m->cpu.activeThread()->frameAtDepth(0)->registers; r.set(9, valueInteger(1)); r.set(1, valueInteger(2)); r.set(2, valueInteger(3));
	}
	test::runFixedOffer(native.cpu, scalar.cpu, NATIVE_WARM_SCALE * (closure ? 405 : 400));
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	const u32 word = (native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	test::waitForNativeEntry(native.cpu, page, word);
	const auto& block = page.nativeBlocks->entry(word);
	require(block && block->terminal.exit == (closure ? NativeBlockExit::CreateClosure : NativeBlockExit::Concat), "collection is reached from actual native code");
#endif
	for (auto* m : {&native, &scalar}) {
		m->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
		auto& frame = *m->cpu.activeThread()->frameAtDepth(0); auto r = frame.registers;
		TableRecord table = m->cpu.createTable(1024, 1); auto& strings = m->cpu.stringPool();
		table.setStringKey(strings.intern("payload"), valueString(strings.intern("retained")));
		r.set(9, valueTable(table.address())); r.set(1, valueString(strings.intern("fresh-"))); r.set(2, valueString(strings.intern("result")));
		r.set(12, valueBool(true)); frame.writeControl(bmsx::FrameField::Top, 0);
		const auto heap = std::pair{m->cpu.luaHeap().usedBytes(), m->cpu.luaHeap().collectionTarget()};
		m->cpu.luaHeap().setCollectionTarget(heap.first);
	}
	for (auto* m : {&native, &scalar}) {
		require(test::runFixtureSchedule(m->cpu, {516, 516}).result == RunResult::Halted, "the allocation fixture completes independently");
		require(m->cpu.readLuaFaultReasonWord() == 0, "the retained-root allocation succeeds");
		auto& strings = m->cpu.stringPool();
		auto r = m->cpu.activeThread()->frameAtDepth(0)->registers; TableRecord retained = asTable(r.get(7), m->cpu.gcHeap());
		require(m->cpu.collecting() && m->memory.readRamRecordByte(retained.address() + GC_COLOR_OFFSET) == 3, "the allocation assist traced the moved reference before returning");
		m->cpu.collectHeap();
		require(retained.getStringKey(*strings.find("payload")) == valueString(*strings.find("retained")), "a moved reference remains rooted across allocation");
		if (closure) require(m->cpu.readClosureUpvalue(asClosure(r.get(0), m->cpu.gcHeap()), 0) == r.get(7), "capture observes the published reference value");
		else require(strings.toString(asStringId(r.get(0))) == "fresh-result", "allocation commits the entire concatenation result");
	}
}

void canonicalImmediateClosure() {
	test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::K1), 7, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::WIDE), 0, 0, 0); writeInstruction(image.text, 2, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::MOV), 1, 0, 0);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::WIDE), 0, 0, 0); writeInstruction(image.text, 5, static_cast<u8>(OpCode::CLOSURE), 2, 0, 0);
	writeInstruction(image.text, 6, static_cast<u8>(OpCode::JMP), 0, 63, 57, 255); writeInstruction(image.text, 16, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 7, .maxStack = 8}, {.firstWord = 16, .wordCount = 1}};
	image.closureRelocations = {{2, DYNAMIC_RAM_BASE}, {5, DYNAMIC_RAM_BASE}};
	CpuMachine native(image), scalar(image, true);
	for (auto* m : {&native, &scalar}) {
		const u32 offset = m->rom.functionAddresses[1] - SYSTEM_ROM_BASE;
		m->memory.writeBytes(DYNAMIC_RAM_BASE, m->rom.bytes.data() + offset, BLUA32_FUNCTION_RECORD_SIZE);
	}
	test::runFixedOffer(native.cpu, scalar.cpu, NATIVE_WARM_SCALE * 500);
	requireParity(native, scalar);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	const u32 word = (native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	test::waitForNativeEntry(native.cpu, page, word);
	requireParity(native, scalar);
	const auto& block = page.nativeBlocks->entry(word);
	require(block && block->sourceWords == 3 && block->terminal.exit == NativeBlockExit::CreateClosure
		&& block->terminal.operands.closure.address == DYNAMIC_RAM_BASE / BLUA32_FUNCTION_ALIGNMENT && block->terminal.operands.closure.address > 0xffffu, "the native closure exit retains every Bx bit");
#endif
	require(native.cpu.readFrameRegister(0, 0) == native.cpu.readFrameRegister(0, 2), "STATIC creation preserves canonical function identity");
}

void closureBusFault(bool descriptors) {
	test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::K1), 7, 0, 0); writeInstruction(image.text, 1, static_cast<u8>(OpCode::GETGL), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::WIDE), 4, 0, CLOSURE_ADDRESS_REGISTER_WIDE_C);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::JMP), 0, 63, 59, 255); writeInstruction(image.text, 16, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 5, .maxStack = 257},
		{.firstWord = 16, .wordCount = 1, .staticClosure = false, .upvalues = {{true, 7}}}}; image.globalNames = {"target"};
	CpuMachine native(image), scalar(image, true); constexpr u32 bad = 0xdead0000u;
	for (auto* m : {&native, &scalar}) {
		m->cpu.setGlobalByKey(*m->cpu.stringPool().find("target"), valueInteger(m->rom.functionAddresses[1]));
	}
	test::runFixedOffer(native.cpu, scalar.cpu, NATIVE_WARM_SCALE * 504);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	const u32 word = (native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	test::waitForNativeEntry(native.cpu, page, word);
	requireParity(native, scalar);
	const auto& block = page.nativeBlocks->entry(word);
	require(block && block->terminal.exit == NativeBlockExit::CreateClosure && block->terminal.operands.closure.result == 256,
		"the actual hot register-address path retains its WIDE destination");
#endif
	for (auto* m : {&native, &scalar}) {
		m->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
		if (descriptors) {
			const u32 offset = m->rom.functionAddresses[1] - SYSTEM_ROM_BASE;
			m->memory.writeBytes(DYNAMIC_RAM_BASE, m->rom.bytes.data() + offset, BLUA32_FUNCTION_RECORD_SIZE);
			m->memory.writeMappedU32LE(DYNAMIC_RAM_BASE + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET, bad);
		}
		m->cpu.setGlobalByKey(*m->cpu.stringPool().find("target"), valueInteger(descriptors ? DYNAMIC_RAM_BASE : bad));
		auto& frame = *m->cpu.activeThread()->frameAtDepth(0); frame.registers.set(256, valueInteger(73)); frame.writeControl(bmsx::FrameField::Top, 0);
	}
	require(test::runFixedOffer(native.cpu, scalar.cpu, 6) == RunResult::Halted, "a metadata bus fault hard-halts both paths"); requireParity(native, scalar);
	require(native.cpu.captureRuntimeState().hardHalted && native.cpu.readFrameRegister(0, 256) == valueInteger(73)
		&& static_cast<bmsx::i32>(native.cpu.activeThread()->frameAtDepth(0)->readControl(bmsx::FrameField::Top)) == 8, "the failed instruction does not write or extend its destination");
	require(native.cpu.readCurrentInstructionPc() == native.rom.textAddress + 2u * INSTRUCTION_BYTES
		&& native.cpu.lastPc == native.rom.textAddress + 3u * INSTRUCTION_BYTES, "faults retain the WIDE prefix/body boundary");
}

void closureAddressAlias(int source) {
	test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), source >> 6, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::GETGL), source & 63, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::WIDE), source >> 6, 0, CLOSURE_ADDRESS_REGISTER_WIDE_C);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::CLOSURE), source & 63, (source >> 6) & 63, source & 63);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::JMP), 0, 63, 59, 255); writeInstruction(image.text, 16, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 5, .maxStack = static_cast<u32>(source + 1)},
		{.firstWord = 16, .wordCount = 1}, {.firstWord = 16, .wordCount = 1, .staticClosure = false}}; image.globalNames = {"target"};
	CpuMachine native(image), scalar(image, true);
	for (auto* m : {&native, &scalar}) {
		m->cpu.setGlobalByKey(*m->cpu.stringPool().find("target"), valueInteger(m->rom.functionAddresses[1]));
	}
	const int loopCycles = BASE_CYCLES[static_cast<u8>(OpCode::GETGL)] + BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	test::runFixedOffer(native.cpu, scalar.cpu, (NATIVE_BLOCK_COMPILATION_THRESHOLD + 8) * loopCycles);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	const u32 word = (native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	test::waitForNativeEntry(native.cpu, page, word);
	requireParity(native, scalar);
	const auto& block = page.nativeBlocks->entry(word);
	require(block && block->terminal.exit == NativeBlockExit::CreateClosure && block->terminal.operands.closure.result == source
		&& block->terminal.operands.closure.address == static_cast<u32>(source), "the generated body retains the aliasing WIDE register operand");
#endif
	for (int index : {2, 1, 2, 2, 1}) {
		for (auto* m : {&native, &scalar}) {
			m->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
			m->cpu.setGlobalByKey(*m->cpu.stringPool().find("target"), valueInteger(m->rom.functionAddresses[index]));
		}
		test::runFixedOffer(native.cpu, scalar.cpu, 4); requireParity(native, scalar);
		require(native.cpu.readClosureBinding(asClosure(native.cpu.readFrameRegister(0, source), native.cpu.gcHeap())).functionAddress == native.rom.functionAddresses[index], "the full source address is sampled before its slot is replaced");
	}
}

void concatAllocationFault(bool range, int bytes) {
	test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::K1), 8, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(range ? OpCode::CONCATN : OpCode::CONCAT), 0, 1, 2);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::JMP), 0, 63, 61, 255); writeInstruction(image.text, 32, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = 16}, {.firstWord = 32, .wordCount = 1}}; image.exceptionFunctionIndex = 1;
	image.constants = {std::string("12")}; // Loop warmup does not grow the RAM intern index.
	CpuMachine native(image), scalar(image, true);
	for (auto* m : {&native, &scalar}) {
		auto& frame = *m->cpu.activeThread()->frameAtDepth(0); frame.registers.set(1, valueInteger(1)); frame.registers.set(2, valueInteger(2));
	}
	test::runFixedOffer(native.cpu, scalar.cpu, NATIVE_WARM_SCALE * (range ? 396 : 320));
	for (auto* m : {&native, &scalar}) {
		auto& frame = *m->cpu.activeThread()->frameAtDepth(0);
		m->cpu.luaHeap().setCollectionTarget(m->cpu.luaHeap().capacity());
		const StringId id = m->cpu.stringPool().intern(std::string(bytes, 'x'));
		frame.registers.set(1, valueString(id)); frame.registers.set(2, valueString(id)); frame.registers.set(0, valueInteger(73)); frame.writeControl(bmsx::FrameField::Top, 0);
	}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	const u32 word = (native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	test::waitForNativeEntry(native.cpu, page, word);
	requireParity(native, scalar);
	const auto& block = page.nativeBlocks->entry(word);
	require(block && block->terminal.exit == (range ? NativeBlockExit::ConcatRange : NativeBlockExit::Concat), "the allocation fault leaves generated code before throwing");
#endif
	for (auto* m : {&native, &scalar}) {
		const auto lastWorkAt = m->cpu.heapAllocator().managementOffset() + HEAP_GC_CONTROL_OFFSET + GC_LAST_EPOCH_WORK;
		m->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
		const int beforeWork = m->memory.readRamRecordWord(lastWorkAt);
		m->cpu.runUntilDepth(0, range ? 5 : 4);
		if (2 * bytes < static_cast<int>(MAIN_RAM_SIZE)) {
			require(m->cpu.instructionBudgetRemaining == -(range ? 2 : 0), "each issue grant did not assemble payload bytes");
			m->cpu.runUntilDepth(0, 2 * bytes);
		}
		require(m->cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_OUT_OF_MEMORY
			&& m->cpu.readEpcWord() == m->rom.textAddress + INSTRUCTION_BYTES, "each allocation fault uses the completed prefix PC");
		const int afterWork = m->memory.readRamRecordWord(lastWorkAt);
		const bool fitsArena = 2 * bytes + BLUA32_STRING_RECORD_HEADER_SIZE <= m->cpu.luaHeap().capacity();
		const int work = fitsArena ? afterWork : 0;
		require(fitsArena ? work > 0 : afterWork == beforeWork, "only a record that could fit attempts its owner's recovery");
		require(m->cpu.instructionBudgetRemaining == (2 * bytes < static_cast<int>(MAIN_RAM_SIZE) ? 0 : -static_cast<int>(MAIN_RAM_SIZE) - (range ? 2 : 0)) - GC_WORK_WORD_CYCLES * work,
			"each oversized result saturates its byte debit and retains only its own recovery work charge");
		require(m->cpu.readFrameRegister(0, 0) == valueInteger(73) && m->cpu.activeThread()->frameAtDepth(0)->readWindow(FrameField::Top) == 9,
			"each failed allocation preserves its destination and published top");
	}
	requireParity(native, scalar);
}
void concatRangeAtMixedLengthBoundary(bool over) {
	test::Blua32TestImage image;
	image.text.resize(2 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::CONCATN), 0, 1, 32);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 1, .maxStack = 33}, {.firstWord = 1, .wordCount = 1}};
	image.exceptionFunctionIndex = 1;
	CpuMachine m(image);
	auto& frame = *m.cpu.rootThread()->currentFrame;
	// Four bytes remain: nil fits the String representation, false does not.
	const auto repeated = valueString(m.cpu.stringPool().intern(std::string(135300, 'x')));
	for (int i = 1; i <= 31; ++i) frame.registers.set(i, repeated);
	frame.registers.set(32, over ? valueBool(false) : valueNil());
	m.cpu.runUntilDepth(0, BASE_CYCLES[static_cast<u8>(OpCode::CONCATN)]);
	if (!over) { require(m.cpu.instructionBudgetRemaining == -32, "only the source count is charged at issue"); m.cpu.runUntilDepth(0, MAIN_RAM_SIZE - 1); }
	require(m.cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_OUT_OF_MEMORY
		&& m.cpu.instructionBudgetRemaining == (over ? -static_cast<int>(MAIN_RAM_SIZE) - 32 : 0)
		&& isNil(frame.registers.get(0)), "converted non-String bytes participate in the saturated size fault");
}
} // namespace

int main() {
	try {
		publishedFixtureOracle();
		installedImageBanksOracle();
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		fixedHelperContinuation(OpCode::NEWT);
		fixedHelperContinuation(OpCode::GETI);
#endif
		for (int destination : {0, 1, 2}) concatKindsAndAliases(destination);
		concatConstants(); for (int count : {0, 3, 513}) concatRange(count);
		allocationRoots(false); allocationRoots(true); canonicalImmediateClosure(); closureBusFault(false); closureBusFault(true);
		closureAddressAlias(0); closureAddressAlias(513); for (bool over : {false, true}) concatRangeAtMixedLengthBoundary(over);
		for (int bytes : {3 << 19, (2 << 20) - 1, 2 << 20, (2 << 20) + 1}) for (bool range : {false, true}) concatAllocationFault(range, bytes);
		std::cout << "Compiled CPU heap tests passed\n"; return 0;
	} catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
