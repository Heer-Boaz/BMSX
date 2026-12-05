#include "common/endian.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/execution_image.h"
#include "machine/runtime/runtime.h"
#include "machine/runtime/save_state/codec.h"
#include "spec/blua32/builtin.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/memory_access_kind.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/memory_map.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"

#include <memory>
#include <utility>
#include <vector>
#include <iostream>
#include <stdexcept>
#include <string_view>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

class Input final : public InputControllerInputSource {
public:
	void sampleInputControllerSnapshot(InputControllerSnapshot&, InputControllerSampleContext) override {}
	bool supervisorRequestLineHigh() const override { return false; }
	void applyInputControllerVibrationEffect(i32, f64, f64) override {}
};

struct Fixture {
	test::Blua32TestRom rom;
	Input input;
	Runtime runtime;
	int reads = 0;

	explicit Fixture(test::Blua32TestRom image)
		: rom(std::move(image)), runtime({rom.bytes, test::cartridgeSlots(), PSX_MACHINE_SPEC}, input) {
		runtime.boot();
		runtime.machine.memory.mapIoRead(IO_IRQ_FLAGS, &reads,
			[](void* context, u32, MappedBusSignals) {
				++*static_cast<int*>(context);
				return 31u;
			});
	}

};

test::Blua32TestImage program() {
	test::Blua32TestImage image;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(3u * MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::LOADK), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::KSMI), 1, 0, 7);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::STORE_MEM), 1, 0, static_cast<u8>(MemoryAccessKind::U32LE));
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::LOADK), 2, 0, 1);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::LOAD_MEM), 3, 2, static_cast<u8>(MemoryAccessKind::U32LE));
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::ADD), 4, 3, 1);
	writeInstruction(image.text, 6, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 7, static_cast<u8>(OpCode::CLOSURE), 5, 0, 0);
	writeInstruction(image.text, 8, static_cast<u8>(OpCode::CALL), 5, 1, 2);
	writeInstruction(image.text, 9, static_cast<u8>(OpCode::ADD), 1, 1, 5);
	writeInstruction(image.text, 10, static_cast<u8>(OpCode::JMP), 0, 63, 55, 255);
	writeInstruction(image.text, 64, static_cast<u8>(OpCode::KSMI), 0, 0, 3);
	writeInstruction(image.text, 65, static_cast<u8>(OpCode::RET), 0, 2, 0);
	writeInstruction(image.text, 128, static_cast<u8>(OpCode::RFE), 0, 0, 0);
	writeInstruction(image.text, 192, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	writeInstruction(image.text, 256, static_cast<u8>(OpCode::KSMI), 0, 0, 9);
	writeInstruction(image.text, 257, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.constants = {static_cast<i32>(DYNAMIC_RAM_BASE + 0x4000u), static_cast<i32>(IO_IRQ_FLAGS)};
	image.functions = {{.firstWord=0, .wordCount=11, .maxStack=8},
		{.firstWord=64, .wordCount=2, .maxStack=1}, {.firstWord=128, .wordCount=1},
		{.firstWord=192, .wordCount=1}, {.firstWord=256, .wordCount=2}};
	image.irqFunctionIndex = 2;
	image.exceptionFunctionIndex = 3;
	image.closureRelocations = {{7, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	return image;
}

const NativeBlock* entryAt(CPU& cpu, u32 pc) {
	const auto& pages = cpu.rootThread()->frameAtDepth(0)->executionImage->decodedPages;
	const auto page = pages.find(pc & ~MAPPED_PAGE_BYTE_MASK);
	if (!page || !page->nativeBlocks) return nullptr;
	return page->nativeBlocks->entry((pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES).get();
}

void replacementAdmitsRetainedCoroutinesAndClosures() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	image.text.resize(12u * INSTRUCTION_BYTES);
	image.systemGlobalNames = {"create", "resume", "yield"};
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.functions = {{.firstWord = 0, .wordCount = 8, .maxStack = 6}, {.firstWord = 8, .wordCount = 4}};
	image.closureRelocations = {{2, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	const auto put = [&](u32 word, OpCode op, u8 a, u8 b, u8 c, u8 ext = 0) {
		writeInstruction(image.text, word, static_cast<u8>(op), a, b, c, ext);
	};
	put(0, OpCode::GETGL, 0, 0, 0, 0x80);
	put(1, OpCode::WIDE, 0, 0, 0);
	put(2, OpCode::CLOSURE, 1, 0, 0);
	put(3, OpCode::CALL, 0, 2, 2);
	put(4, OpCode::GETGL, 4, 0, 1, 0x80);
	put(5, OpCode::MOV, 5, 0, 0);
	put(6, OpCode::CALL, 4, 2, 2);
	put(7, OpCode::JMP, 0, 63, 63, 255);
	put(8, OpCode::GETGL, 0, 0, 2, 0x80);
	put(9, OpCode::CALL, 0, 1, 1);
	put(10, OpCode::K0, 0, 0, 0);
	put(11, OpCode::RET, 0, 2, 0);
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);

	for (const bool unviewed : {false, true}) {
		auto fixture = std::make_unique<Fixture>(rom);
		auto& machine = fixture->runtime.machine;
		auto& cpu = machine.cpu;
		cpu.setSystemGlobalByKey(cpu.stringPool().intern("create"), cpu.createBuiltinFunction(BuiltinFunctionId::CoroutineCreate));
		cpu.setSystemGlobalByKey(cpu.stringPool().intern("resume"), cpu.createBuiltinFunction(BuiltinFunctionId::CoroutineResume));
		cpu.setSystemGlobalByKey(cpu.stringPool().intern("yield"), cpu.createBuiltinFunction(BuiltinFunctionId::CoroutineYield));
		for (u32 step = 0; step < 12 && cpu.activeThread() == cpu.rootThread(); ++step) cpu.runUntilDepth(0, 1);
		require(cpu.activeThread() != cpu.rootThread(), "the coroutine starts in its own frame");
		const u32 thread = cpu.activeThread()->address;
		for (u32 step = 0; step < 4 && cpu.activeThread() != cpu.rootThread(); ++step) cpu.runUntilDepth(0, 1);
		const u32 frame = ThreadRecord::storageLayout(machine.memory, thread).frameAddress(0);
		require(cpu.activeThread() == cpu.rootThread()
			&& ThreadRecord::read(machine.memory, thread, ThreadField::Status) == static_cast<u32>(ThreadStatus::Suspended)
			&& machine.memory.readRamRecordWord(frame + static_cast<u32>(FrameField::Pc)) == rom.textAddress + 10u * INSTRUCTION_BYTES,
			"the coroutine retains a private continuation while the root runs");
		if (unviewed) {
			const auto state = cpu.captureRuntimeState();
			const auto ram = machine.memory.captureSaveState();
			machine.memory.restoreSaveState(ram);
			cpu.restoreRuntimeState(state);
		}
		const auto* previous = cpu.rootThread()->currentFrame->executionImage;
		const u32 floor = cpu.heapAllocator().floorAddress();
		auto replacement = rom.bytes;
		writeInstruction(replacement, rom.textAddress / INSTRUCTION_BYTES + 9u, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
		machine.memory.installSystemRom(replacement);
		auto boot = machine.executionAddressSpace.resolveSystemDomain();
		boot.staticEnd = floor + MAPPED_PAGE_BYTE_SIZE;
		bool rejected = false;
		try {
			cpu.replaceExecutionImage(boot);
		} catch (const std::runtime_error& error) {
			rejected = std::string_view(error.what()) == "Replacement image does not preserve a retained frame continuation.";
		}
		require(rejected && cpu.rootThread()->currentFrame->executionImage == previous && cpu.heapAllocator().floorAddress() == floor,
			"replacement rejects a retained coroutine's WIDE suffix before publication or heap-floor changes");
		machine.memory.installSystemRom(rom.bytes);
		cpu.replaceExecutionImage(machine.executionAddressSpace.resolveSystemDomain());
		cpu.runUntilDepth(0, 30);
	}

	auto fixture = std::make_unique<Fixture>(rom);
	auto& machine = fixture->runtime.machine;
	auto& cpu = machine.cpu;
	cpu.setSystemGlobalByKey(cpu.stringPool().intern("create"), cpu.createBuiltinFunction(BuiltinFunctionId::CoroutineCreate));
	for (u32 step = 0; step < 4 && cpu.readFramePc(0) != rom.textAddress + 4u * INSTRUCTION_BYTES; ++step) cpu.runUntilDepth(0, 1);
	require(cpu.readFramePc(0) == rom.textAddress + 4u * INSTRUCTION_BYTES, "the root reached the continuation of coroutine.create");
	const auto thread = asThread(cpu.readFrameRegister(0, 0), cpu.gcHeap());
	require(ThreadRecord::read(machine.memory, thread, ThreadField::Status) == static_cast<u32>(ThreadStatus::New)
		&& ThreadRecord::count(machine.memory, thread, ThreadField::FrameDepth) == 0u,
		"an unstarted coroutine retains the ROM closure without an activation");
	auto replacement = rom.bytes;
	writeLE32(replacement.data() + test::BLUA32_TEST_IMAGE_OFFSET + BLUA32_IMAGE_FUNCTION_COUNT_OFFSET, 1u);
	machine.memory.installSystemRom(replacement);
	bool rejected = false;
	try {
		cpu.replaceExecutionImage(machine.executionAddressSpace.resolveSystemDomain());
	} catch (const std::runtime_error& error) {
		rejected = std::string_view(error.what()) == "Replacement image does not preserve a retained ROM closure.";
	}
	require(rejected, "replacement cannot remove the published record of a retained ROM closure");
}

void verifiedFunctionControlFlowIsAdmittedBeforeExecution() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(2u * MAPPED_PAGE_BYTE_SIZE);
	image.functions = {{.firstWord = 0u, .wordCount = 4u}, {.firstWord = 4u, .wordCount = 1u}};
	const auto layout = test::encodeBlua32TestRom(RomImageDomain::System, image);
	const u32 boundary = (layout.textAddress + MAPPED_PAGE_BYTE_MASK) & ~MAPPED_PAGE_BYTE_MASK;
	const u32 word = (boundary - layout.textAddress) / INSTRUCTION_BYTES - 2u;
	image.functions[0].firstWord = word;
	image.functions[1].firstWord = word + 4u;
	image.exceptionFunctionIndex = image.irqFunctionIndex = 1u;
	writeInstruction(image.text, word, static_cast<u8>(OpCode::K0), 0, 0, 0);
	writeInstruction(image.text, word + 1u, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, word + 2u, static_cast<u8>(OpCode::KSMI), 0, 0, 7);
	writeInstruction(image.text, word + 3u, static_cast<u8>(OpCode::RET), 0, 2, 0);
	writeInstruction(image.text, word + 4u, static_cast<u8>(OpCode::RFE), 0, 0, 0);
	auto valid = std::make_unique<Fixture>(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& cpu = valid->runtime.machine.cpu;
	const auto& directory = cpu.rootThread()->currentFrame->executionImage->romFunctions;
	require(!directory.mappedCode && directory.instructionHead(boundary - INSTRUCTION_BYTES)
		&& !directory.instructionHead(boundary) && directory.instructionHead(boundary + INSTRUCTION_BYTES),
		"the verified image records the WIDE head across physical pages but not its body");
	require(directory.atPc(boundary) == directory.find(valid->rom.functionAddresses[0])
		&& directory.atPc(boundary + 2u * INSTRUCTION_BYTES) == directory.find(valid->rom.functionAddresses[1]),
		"the code ranges remain independent from the physical page index");
	const auto rejectedPc = boundary;
	const auto firstRecord = valid->rom.functionAddresses[0];
	bool rejectedSuffix = false;
	try {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, firstRecord, rejectedPc);
	} catch (const std::runtime_error& error) {
		rejectedSuffix = std::string_view(error.what()) == "Frame execution must enter an instruction of its published function.";
	}
	require(rejectedSuffix && cpu.readFramePc(0) == directory.find(firstRecord)->entry.codeAddress,
		"explicit placement rejects a WIDE body without changing the active PC");

	auto replacement = valid->rom.bytes;
	writeInstruction(replacement, boundary / INSTRUCTION_BYTES, static_cast<u8>(OpCode::KSMI), 0, 0, 9);
	auto& machine = valid->runtime.machine;
	machine.memory.installSystemRom(replacement);
	bool unpublished = false;
	try {
		cpu.runUntilDepth(0, 30);
	} catch (const std::runtime_error& error) {
		unpublished = std::string_view(error.what()) == "Installed ROM must be published before CPU execution.";
	}
	require(unpublished, "physical ROM installation withdraws the old execution proof");
	cpu.replaceExecutionImage(machine.executionAddressSpace.resolveSystemDomain());
	cpu.prepareSystemNativeCode();
	require(cpu.runUntilDepth(0, 30) == RunResult::Halted && cpu.readCompletionValues().get(0) == valueInteger(9),
		"a published replacement supplies the new verified cross-page WIDE body");

	auto interrupted = std::make_unique<Fixture>(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& target = interrupted->runtime.machine.cpu;
	target.prepareSystemNativeCode();
	target.requestNonMaskableInterrupt();
	require(target.enterPendingInterrupt(), "NMI creates the real exception frame");
	target.writeEpcWord(rejectedPc);
	const auto faultSequence = interrupted->runtime.machine.memory.readBusFaultSequence();
	require(target.runUntilDepth(0, BASE_CYCLES[static_cast<u8>(OpCode::RFE)] + 1) == RunResult::Yielded
		&& target.readCauseWord() == CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR && target.readEpcWord() == rejectedPc
		&& interrupted->runtime.machine.memory.readBusFaultSequence() == faultSequence,
		"RFE faults on an invalid verified continuation without issuing an instruction-bus read");

	const auto rejects = [](test::Blua32TestImage source, std::string_view message) {
		try {
			std::make_unique<Fixture>(test::encodeBlua32TestRom(RomImageDomain::System, source));
		} catch (const std::runtime_error& error) {
			require(std::string_view(error.what()) == message, "mount reports the rejected control-flow rule");
			return;
		}
		throw std::runtime_error("mount admitted invalid function control flow");
	};
	for (const u8 displacement : {1u, 3u}) {
		auto invalid = image;
		writeInstruction(invalid.text, word, static_cast<u8>(OpCode::JMP), 0, 0, displacement);
		rejects(std::move(invalid), "BLua32 branch target is not an instruction in its function.");
	}
	auto invalid = image;
	writeInstruction(invalid.text, word + 2u, static_cast<u8>(OpCode::EQ), 0, 0, 0);
	rejects(std::move(invalid), "BLua32 comparison skips past the end of its function.");
	invalid = image;
	writeInstruction(invalid.text, word + 3u, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	rejects(std::move(invalid), "BLua32 function has an incomplete WIDE instruction.");
	invalid = image;
	writeInstruction(invalid.text, word + 3u, static_cast<u8>(OpCode::K1), 0, 0, 0);
	rejects(std::move(invalid), "BLua32 function falls through the end of its TEXT extent.");
	invalid = image;
	invalid.functions[1].firstWord = word + 3u;
	rejects(std::move(invalid), "BLua32 function TEXT extents overlap.");
}

void preparationHasNoGuestEffects() {
	Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, program()));
	auto& cpu = machine.runtime.machine.cpu;
	cpu.setNativeCompilationProfiling(true);
	cpu.instructionBudgetRemaining = 17;
	const auto before = encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime));
	const auto pc = cpu.readCurrentInstructionPc();
	const auto fault = machine.runtime.machine.memory.readBusFaultSequence();
	cpu.prepareSystemNativeCode();
	require(encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime)) == before && cpu.instructionBudgetRemaining == 17
		&& cpu.readCurrentInstructionPc() == pc && machine.reads == 0
		&& machine.runtime.machine.memory.readBusFaultSequence() == fault,
		"preparation cannot execute instructions, read MMIO, advance time, alter the grant or fault");
	for (const auto word : {0u, 2u, 9u, 64u, 128u, 192u, 256u}) {
		require(entryAt(cpu, machine.rom.textAddress + word * INSTRUCTION_BYTES),
			"preparation publishes BIOS function roots and their branch/helper continuations, not just reset");
	}
	const auto compiled = cpu.readNativeCompilationProfile();
	require(compiled.codeBytes > 0 && compiled.prepareRequests > 0, "preparation installs actual native code");
	cpu.prepareSystemNativeCode();
	const auto repeated = cpu.readNativeCompilationProfile();
	require(encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime)) == before && repeated.codeBytes == compiled.codeBytes
		&& repeated.prepareRequests == compiled.prepareRequests,
		"repeating preparation does not recompile already installed sources or change guest state");

	const u32 observedPc = machine.rom.textAddress + 64u * INSTRUCTION_BYTES;
	InstructionObserverBinding observer;
	observer.points[0].insert(observedPc);
	observer.observe = [](void*, ExecutionDomainId, u32, ConstValueSpan) {};
	cpu.setInstructionObserver(std::move(observer));
	require(!entryAt(cpu, machine.rom.textAddress), "an observer change retires resident native sources");
	cpu.prepareSystemNativeCode();
	require(entryAt(cpu, machine.rom.textAddress) && !entryAt(cpu, observedPc)
		&& encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime)) == before,
		"explicit system preparation can republish missing roots in the same image without compiling an observed PC");
}

void coldLazyWritesAndRestoreAgree() {
	auto source = program();
	writeInstruction(source.text, 10, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	const auto image = test::encodeBlua32TestRom(RomImageDomain::System, source, 0x4004u);
	Fixture prepared(image), lazy(image);
	prepared.runtime.machine.cpu.prepareSystemNativeCode();
	int charge = 0;
	for (const auto op : {OpCode::LOADK, OpCode::KSMI, OpCode::STORE_MEM, OpCode::LOADK,
		OpCode::LOAD_MEM, OpCode::ADD, OpCode::CLOSURE, OpCode::CALL, OpCode::KSMI,
		OpCode::RET, OpCode::ADD, OpCode::HALT}) charge += BASE_CYCLES[static_cast<u8>(op)];
	const auto run = [&](Fixture& machine, int firstOffer) {
		auto& cpu = machine.runtime.machine.cpu;
		const int readsBefore = machine.reads;
		const auto completed = test::runFixtureSchedule(cpu, {firstOffer, 1000});
		require(completed.result == RunResult::Halted && completed.consumed == charge
			&& cpu.readCauseWord() == 0 && machine.reads == readsBefore + 1,
			"each independently funded execution completes one IO read and pays the full program charge");
		require(cpu.readFrameRegister(0, 1) == valueInteger(10) && cpu.readFrameRegister(0, 3) == valueInteger(31)
			&& cpu.readFrameRegister(0, 4) == valueInteger(38) && cpu.readFrameRegister(0, 5) == valueInteger(3)
			&& machine.runtime.machine.memory.readMappedU32LE(DYNAMIC_RAM_BASE + 0x4000u) == 7u,
			"prepared and lazy execution preserve the actual closure result, arithmetic and public store");
	};
	for (const int grant : {0, 1, 2, 3, 5, 7, 17, 64, 257, 4096}) {
		for (auto* machine : {&prepared, &lazy}) {
			auto& cpu = machine->runtime.machine.cpu;
			cpu.clearHaltUntilIrq();
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], machine->rom.textAddress);
			machine->runtime.machine.memory.writeMappedU32LE(DYNAMIC_RAM_BASE + 0x4000u, 1234u);
			run(*machine, grant);
		}
	}
	for (auto* machine : {&prepared, &lazy}) {
		auto& cpu = machine->runtime.machine.cpu;
		cpu.clearHaltUntilIrq();
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], machine->rom.textAddress);
		const auto checkpoint = captureRuntimeSaveState(machine->runtime);
		// Each backend restores its own captured storage. Repreparation can only
		// recreate host code and cannot change the observable program or replay.
		applyRuntimeSaveState(machine->runtime, checkpoint);
		run(*machine, 3);
		const auto expected = encodeRuntimeSaveState(captureRuntimeSaveState(machine->runtime));
		applyRuntimeSaveState(machine->runtime, checkpoint);
		cpu.prepareSystemNativeCode();
		run(*machine, 3);
		require(encodeRuntimeSaveState(captureRuntimeSaveState(machine->runtime)) == expected,
			"restore and repreparation preserve this backend's exact own replay");
	}
}

void unusedOperandsRemainUnobserved() {
	auto image = program();
	writeInstruction(image.text, 256, static_cast<u8>(OpCode::GETGL), 0, 63, 63, 255);
	writeInstruction(image.text, 300, static_cast<u8>(OpCode::LOADK), 0, 0, 2);
	writeInstruction(image.text, 304, static_cast<u8>(OpCode::ADD), 0, 61, 1, 56);
	writeInstruction(image.text, 308, static_cast<u8>(OpCode::GETFIELD), 0, 1, 2);
	for (const u32 word : {300u, 304u, 308u}) image.functions.push_back({.firstWord=word, .wordCount=1});
	Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, image));
	const auto before = encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime));
	const auto fault = machine.runtime.machine.memory.readBusFaultSequence();
	machine.runtime.machine.cpu.prepareSystemNativeCode();
	require(encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime)) == before && machine.reads == 0
		&& machine.runtime.machine.memory.readBusFaultSequence() == fault,
		"unused invalid name/constant operands cannot manufacture early guest faults or reads");
	require(entryAt(machine.runtime.machine.cpu, machine.rom.textAddress),
		"ineligible unused instructions do not prevent supported BIOS roots from compiling");
}

void publishedDirectoryRequiresBackedRomExtents() {
	for (const bool corruptTable : {false, true}) {
		auto rom = test::encodeBlua32TestRom(RomImageDomain::System, program());
		if (corruptTable) {
			writeLE32(rom.bytes.data() + test::BLUA32_TEST_IMAGE_OFFSET + BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET,
				SYSTEM_ROM_BASE + static_cast<u32>(rom.bytes.size()) + MAPPED_PAGE_BYTE_SIZE);
		} else {
			writeLE32(rom.bytes.data() + rom.functionAddresses.back() - SYSTEM_ROM_BASE + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET,
				static_cast<u32>(rom.bytes.size()));
		}
		bool rejected = false;
		try {
			Fixture machine(std::move(rom));
		} catch (const std::runtime_error& e) {
			rejected = std::string_view(e.what()) == (corruptTable
				? "BLua32 function directory is not backed by the image's ROM."
				: "BLua32 published function has an invalid TEXT extent.");
		}
		require(rejected, "boot rejects a published directory or function that leaves its backed ROM section");
	}
	auto rom = test::encodeBlua32TestRom(RomImageDomain::System, program());
	writeLE32(rom.bytes.data() + test::BLUA32_TEST_IMAGE_OFFSET + BLUA32_IMAGE_FUNCTION_COUNT_OFFSET, 0u);
	writeLE32(rom.bytes.data() + test::BLUA32_TEST_IMAGE_OFFSET + BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET, IO_IRQ_FLAGS);
	Fixture machine(std::move(rom));
	auto& cpu = machine.runtime.machine.cpu;
	cpu.setNativeCompilationProfiling(true);
	const auto before = encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime));
	cpu.prepareSystemNativeCode();
	require(encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime)) == before
		&& machine.reads == 0 && cpu.readNativeCompilationProfile().codeBytes == 0,
		"an image without a published directory leaves the address field unused");
}

void preparationPreservesConfiguredObservation() {
	for (const u32 word : {0u, 1u}) {
		Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, program()));
		auto& cpu = machine.runtime.machine.cpu;
		struct Observation { u32 pc; int count = 0; } observation{machine.rom.textAddress + word * INSTRUCTION_BYTES};
		InstructionObserverBinding binding;
		binding.context = &observation;
		binding.points[0].insert(observation.pc);
		binding.observe = [](void* context, ExecutionDomainId domain, u32 pc, ConstValueSpan) {
			auto& observation = *static_cast<Observation*>(context);
			require(domain == SYSTEM_EXECUTION_DOMAIN_ID && pc == observation.pc,
				"the configured observer retains its exact execution domain and physical PC");
			++observation.count;
		};
		cpu.setInstructionObserver(std::move(binding));
		const auto before = encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime));
		cpu.prepareSystemNativeCode();
		require(encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime)) == before && observation.count == 0
			&& !entryAt(cpu, observation.pc), "cold preparation neither observes nor compiles through an observed instruction");
		const int grant = BASE_CYCLES[static_cast<u8>(OpCode::LOADK)]
			+ (word == 1u ? BASE_CYCLES[static_cast<u8>(OpCode::KSMI)] : 0);
		require(cpu.runUntilDepth(0, grant) == RunResult::Yielded && cpu.instructionBudgetRemaining == 0 && observation.count == 1,
			"execution after preparation observes each configured root or interior instruction exactly once at its own grant");
	}
}

void preparationLeavesFetchFaultsAtExecution() {
	auto image = program();
	const auto initial = test::encodeBlua32TestRom(RomImageDomain::System, image);
	constexpr u32 target = IO_IRQ_FLAGS;
	const u32 displacement = (target - initial.textAddress - 2u * INSTRUCTION_BYTES) / INSTRUCTION_BYTES;
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, displacement >> 20u, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::JMP), 0,
		(displacement >> 6u) & 63u, displacement & 63u, displacement >> 12u);
	image.functions[0].wordCount = 2;
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Fixture prepared(rom), lazy(rom);
	auto& fast = prepared.runtime.machine.cpu;
	auto& reference = lazy.runtime.machine.cpu;
	const auto fault = prepared.runtime.machine.memory.readBusFaultSequence();
	fast.prepareSystemNativeCode();
	test::runFixedOffer(fast, reference, BASE_CYCLES[static_cast<u8>(OpCode::JMP)]);
	require(encodeRuntimeSaveState(captureRuntimeSaveState(prepared.runtime)) == encodeRuntimeSaveState(captureRuntimeSaveState(lazy.runtime))
		&& fast.readFramePc(0) == target && fast.readCauseWord() == 0u
		&& prepared.runtime.machine.memory.readBusFaultSequence() == fault,
		"a compiled branch completes its own exact grant without fetching or faulting its MMIO successor");
	test::runFixedOffer(fast, reference, 1);
	require(encodeRuntimeSaveState(captureRuntimeSaveState(prepared.runtime)) == encodeRuntimeSaveState(captureRuntimeSaveState(lazy.runtime))
		&& fast.readCauseWord() == CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR && fast.readEpcWord() == target
		&& prepared.runtime.machine.memory.readBusFaultSequence() == fault + 1u
		&& prepared.reads == 0 && lazy.reads == 0
		&& prepared.runtime.machine.memory.readIoU32(IO_SYS_BUS_FAULT_ADDR) == target,
		"the following execution grant alone raises the original instruction-bus fault at its exact EPC");
	test::runFixedOffer(fast, reference, BASE_CYCLES[static_cast<u8>(OpCode::HALT)]);
	require(encodeRuntimeSaveState(captureRuntimeSaveState(prepared.runtime)) == encodeRuntimeSaveState(captureRuntimeSaveState(lazy.runtime))
		&& fast.isHaltedUntilIrq(), "the prepared exception root retains its normal handler and HALT lifecycle");
}

void crossPageWideDependenciesRemainOwned() {
	auto image = program();
	const auto initial = test::encodeBlua32TestRom(RomImageDomain::System, image);
	// Boot symbols affect the packed text address. Use a boundary beyond
	// the fixture functions, not one that can overlap their instructions.
	u32 endWord = 0;
	for (const auto& function : image.functions)
		endWord = std::max(endWord, function.firstWord + function.wordCount);
	const u32 end = initial.textAddress + endWord * INSTRUCTION_BYTES;
	const u32 boundary = (end + MAPPED_PAGE_BYTE_SIZE) & ~MAPPED_PAGE_BYTE_MASK;
	const u32 word = (boundary - initial.textAddress) / INSTRUCTION_BYTES - 1u;
	image.functions[4] = {.firstWord=word, .wordCount=7};
	writeInstruction(image.text, word, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, word + 1u, static_cast<u8>(OpCode::KSMI), 0, 0, 11);
	for (u32 next = 2; next < 6; ++next)
		writeInstruction(image.text, word + next, static_cast<u8>(OpCode::MOV), 0, 0, 0);
	writeInstruction(image.text, word + 6u, static_cast<u8>(OpCode::RET), 0, 2, 0);
	Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& cpu = machine.runtime.machine.cpu;
	const auto before = encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime));
	cpu.prepareSystemNativeCode();
	const u32 pc = machine.rom.textAddress + word * INSTRUCTION_BYTES;
	require(encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime)) == before && entryAt(cpu, pc) && entryAt(cpu, pc)->sourceWords >= 2u,
		"a backed WIDE body across the physical ROM page remains a cold native source dependency");
	const auto* second = entryAt(cpu, pc + 2u * INSTRUCTION_BYTES);
	require(second && second->region == entryAt(cpu, pc)->region, "one native region contains both physical pages of the ROM function");
	cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[4]);
	require(cpu.runUntilDepth(1, 32) == RunResult::Halted && cpu.readCompletionValues().get(0) == valueInteger(11),
		"the prepared cross-page function executes its complete raw WIDE operand");
	cpu.invalidateMappedWords(boundary, 5, 6);
	require(!entryAt(cpu, pc) && !entryAt(cpu, pc + 2u * INSTRUCTION_BYTES),
		"retiring a word deep in the second page withdraws every entry into the region");

	Fixture adaptive(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& warmed = adaptive.runtime.machine.cpu;
	for (u32 visit = 0; visit <= NATIVE_BLOCK_COMPILATION_THRESHOLD; ++visit) {
		warmed.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, adaptive.rom.functionAddresses[4]);
		require(warmed.runUntilDepth(1, 32) == RunResult::Halted && warmed.readCompletionValues().get(0) == valueInteger(11),
			"adaptive executions keep the same WIDE and return result");
	}
	warmed.runUntilDepth(0, 0);
	const auto& page = *warmed.rootThread()->frameAtDepth(0)->executionImage->decodedPages.find(pc & ~MAPPED_PAGE_BYTE_MASK);
	test::waitForNativeEntry(warmed, page, (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	const auto* continuation = entryAt(warmed, pc + 2u * INSTRUCTION_BYTES);
	require(continuation && continuation->region == entryAt(warmed, pc)->region,
		"the adaptive compilation worker also publishes both pages in one region");
}

void coldPreparationPublishesBoundedResumeEntries() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(2u * MAPPED_PAGE_BYTE_SIZE);
	image.functions = {{.firstWord=0, .wordCount=1}};
	const auto initial = test::encodeBlua32TestRom(RomImageDomain::System, image);
	const u32 first = DECODED_PAGE_WORDS - (initial.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	const u32 length = 2u * NATIVE_BLOCK_MAX_INSTRUCTIONS + 1u;
	image.functions[0] = {.firstWord=first, .wordCount=length};
	for (u32 word = first; word < first + length - 1u; ++word)
		writeInstruction(image.text, word, static_cast<u8>(OpCode::K1), 0, 0, 0);
	writeInstruction(image.text, first + length - 1u, static_cast<u8>(OpCode::RET), 0, 2, 0);
	Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& cpu = machine.runtime.machine.cpu;
	cpu.prepareSystemNativeCode();
	const u32 pc = machine.rom.textAddress + first * INSTRUCTION_BYTES;
	const auto* head = entryAt(cpu, pc);
	require(head, "cold preparation installs the long straight-line body");
	const auto& page = *cpu.rootThread()->frameAtDepth(0)->executionImage->decodedPages.find(pc & ~MAPPED_PAGE_BYTE_MASK);
	for (u32 word = NATIVE_BLOCK_MAX_INSTRUCTIONS; word < length; word += NATIVE_BLOCK_MAX_INSTRUCTIONS) {
		require(page.nativeBlocks->occupied[word]
			&& page.nativeBlocks->residentEntry(word)->region == head->region,
			"bounded source chunks share the prepared region's source ownership");
		require(entryAt(cpu, pc + word * INSTRUCTION_BYTES) && page.nativeCode->cell(word) && *page.nativeCode->cell(word),
			"each bounded source group has a native resume entry and dispatch cell");
	}
	cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0]);
	require(cpu.runUntilDepth(1, 4096) == RunResult::Halted && cpu.readCompletionValues().get(0) == valueInteger(1),
		"the prepared function executes through its bounded source continuations");
	cpu.invalidateMappedWords(pc, NATIVE_BLOCK_MAX_INSTRUCTIONS + 1u, NATIVE_BLOCK_MAX_INSTRUCTIONS + 2u);
	require(!entryAt(cpu, pc) && (!page.nativeBlocks
		|| (!page.nativeBlocks->occupied[NATIVE_BLOCK_MAX_INSTRUCTIONS]
			&& !page.nativeBlocks->occupied[2u * NATIVE_BLOCK_MAX_INSTRUCTIONS])),
		"invalidating a source group retires every entry in its complete region");
}

void verifiedSinglePagePreparationSharesTheColdBatch() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(4u * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::K0), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::RET), 0, 2, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::K1), 0, 0, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord=0, .wordCount=2}, {.firstWord=2, .wordCount=2}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Fixture cold(rom), adaptive(rom);
	const u32 root = rom.textAddress, sibling = root + 2u * INSTRUCTION_BYTES;
	auto& prepared = cold.runtime.machine.cpu;
	prepared.prepareSystemNativeCode();
	const auto* first = entryAt(prepared, root);
	const auto* second = entryAt(prepared, sibling);
	require(first && second && first->region == second->region,
		"same-page verified functions compile in one cold batch, even on a partially backed page");
	auto& warmed = adaptive.runtime.machine.cpu;
	for (u32 visit = 0; visit <= NativeTraceHotCounts::Initial; ++visit) {
		warmed.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0]);
		require(warmed.runUntilDepth(1, 32) == RunResult::Halted && warmed.readCompletionValues().get(0) == valueInteger(0),
			"adaptive preparation preserves the completed function's result as its body becomes warm");
	}
	warmed.runUntilDepth(0, 0);
	const auto& page = *warmed.rootThread()->currentFrame->executionImage->decodedPages.find(root & ~MAPPED_PAGE_BYTE_MASK);
	test::waitForNativeEntry(warmed, page, (root & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	require(!entryAt(warmed, sibling), "adaptive preparation does not absorb the neighboring function");
}

void repeatedReturnsWarmTheirActualCaller() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(14 * INSTRUCTION_BYTES);
	for (u32 base : {0u, 6u}) {
		writeInstruction(image.text, base, u8(OpCode::WIDE), 0, 0, 0);
		writeInstruction(image.text, base + 1, u8(OpCode::CLOSURE), 0, 0, 0);
		writeInstruction(image.text, base + 2, u8(OpCode::CALL), 0, 1, 2);
		writeInstruction(image.text, base + 3, u8(base ? OpCode::K0 : OpCode::K1), 1, 0, 0);
		writeInstruction(image.text, base + 4, u8(OpCode::ADD), 0, 0, 1);
		writeInstruction(image.text, base + 5, u8(OpCode::RET), 0, 2, 0);
		image.closureRelocations.push_back({base + 1, test::blua32TestFunctionAddress(RomImageDomain::System, 2)});
	}
	writeInstruction(image.text, 12, u8(OpCode::K1), 0, 0, 0);
	writeInstruction(image.text, 13, u8(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord=0,.wordCount=6,.maxStack=2},{.firstWord=6,.wordCount=6,.maxStack=2},
		{.firstWord=12,.wordCount=2}};
	Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& cpu = machine.runtime.machine.cpu;
	const auto call = [&](u32 func, int expected) {
		cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[func]);
		require(cpu.runUntilDepth(1, 256) == RunResult::Halted && cpu.readCompletionValues().get(0) == valueInteger(expected),
			"a native RET must place its value before continuing in the selected caller");
	};
	const auto published = [&](u32 word) {
		const u32 pc = machine.rom.textAddress + word * INSTRUCTION_BYTES;
		auto* page = cpu.rootThread()->firstFrame->executionImage->decodedPages.find(pc & ~MAPPED_PAGE_BYTE_MASK);
		cpu.runUntilDepth(0, 0);
		test::waitForNativeEntry(cpu, *page, (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	};
	for (u32 visit = 0; visit <= NativeTraceHotCounts::Initial; ++visit) call(2, 1);
	published(12);
	call(0, 2);
	require(!entryAt(cpu, machine.rom.textAddress + 3 * INSTRUCTION_BYTES), "one cold return must not start a compilation");
	for (u32 i = 1; i < NATIVE_SIDE_EXIT_THRESHOLD; ++i) call(0, 2);
	published(3);
	require(!entryAt(cpu, machine.rom.textAddress + 9 * INSTRUCTION_BYTES), "an untaken return PC has no heat");
	for (u32 i = 0; i < NATIVE_SIDE_EXIT_THRESHOLD; ++i) call(1, 1);
	published(9);
	call(0, 2);
}

void recordedResultPlacement() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(8 * INSTRUCTION_BYTES);
	// A factory keeps the same callee identity across all shapes; the two
	// callers choose MULTRES and a nil-padded four-result window respectively.
	writeInstruction(image.text, 0, u8(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, u8(OpCode::CLOSURE), 0, 0, 0);
	writeInstruction(image.text, 2, u8(OpCode::RET), 0, 2, 0);
	writeInstruction(image.text, 3, u8(OpCode::CALL), 0, 0, 0);
	writeInstruction(image.text, 4, u8(OpCode::RET), 0, 0, 0);
	writeInstruction(image.text, 5, u8(OpCode::CALL), 0, 0, 5);
	writeInstruction(image.text, 6, u8(OpCode::RET), 0, 0, 0);
	writeInstruction(image.text, 7, u8(OpCode::RET), 0, 0, 0);
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 3)}};
	image.functions = {{.firstWord=0,.wordCount=3},{.firstWord=3,.wordCount=2,.maxStack=7},
		{.firstWord=5,.wordCount=2,.maxStack=7},{.firstWord=7,.wordCount=1,.numParams=3,.maxStack=5}};
	Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& cpu = machine.runtime.machine.cpu;
	cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0]);
	require(cpu.runUntilDepth(1, 200) == RunResult::Halted, "factory returns closure");
	auto* root = cpu.rootThread()->firstFrame;
	const Value closure = cpu.readCompletionValues().get(0);
	root->registers.set(0, closure); root->setTop(1);
	const auto call = [&](u32 func, int supplied, int offer) {
		cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[func]);
		auto& frame = *cpu.activeThread()->currentFrame;
		frame.registers.set(0, closure);
		for (int i = 0; i < 6; ++i) frame.registers.set(i + 1, valueInteger(17 + i));
		frame.setTop(1 + supplied);
		int work = 0;
		RunResult stop{};
		for (int i = 0; i < 4; ++i) {
			stop = cpu.runUntilDepth(1, offer);
			work += offer - cpu.instructionBudgetRemaining;
			if (stop == RunResult::Halted) break;
		}
		require(stop == RunResult::Halted && work == BASE_CYCLES[u8(OpCode::CALL)] + 2 * BASE_CYCLES[u8(OpCode::RET)],
			"argument and result placement have no independent tariff or repeated CALL");
		const auto result = cpu.readCompletionValues();
		require(result.size() == (func == 1 ? 3u : 4u), "RET restores the selected top, not the argument count");
		for (size_t i = 0; i < result.size(); ++i)
			require(i < 3 && int(i) < supplied ? result.get(i) == valueInteger(17 + i) : isNil(result.get(i)),
				"overlapping returns preserve all results and pad absent arguments/results with nil");
	};
	for (u32 func : {1u,2u}) {
		for (u32 visit = 0; visit <= NativeTraceHotCounts::Initial * 2; ++visit) call(func, 2, 256);
		const u32 pc = machine.rom.textAddress + (func == 1 ? 3 : 5) * INSTRUCTION_BYTES;
		auto* page = root->executionImage->decodedPages.find(pc & ~MAPPED_PAGE_BYTE_MASK);
		cpu.runUntilDepth(0, 0);
		test::waitForNativeEntry(cpu, *page, (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
		for (int supplied : {0, 1, 2, 3, 5}) for (int grant : {1, 256}) call(func, supplied, grant);
	}
}

void adaptiveBranchSelectsExecutedDestinations(bool bothArms) {
	test::Blua32TestImage image;
	image.mappedCode = false;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(5u * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::JMPIF), 0, 0, 2);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::K0), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::RET), 0, 2, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::K1), 0, 0, 0);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord=0, .wordCount=5, .maxStack=1}};
	Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& cpu = machine.runtime.machine.cpu;
	cpu.setNativeCompilationProfiling(true);
	const auto call = [&](bool flag) {
		cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0]);
		cpu.activeThread()->currentFrame->registers.set(0, valueBool(flag));
		require(cpu.runUntilDepth(1, 32) == RunResult::Halted
			&& cpu.readCompletionValues().get(0) == valueInteger(flag ? 1 : 0),
			"the native branch and its scalar exit return the selected value");
	};
	const u32 pc = machine.rom.textAddress, side = pc + INSTRUCTION_BYTES;
	const auto wait = [&](u32 address) {
		cpu.runUntilDepth(0, 0);
		const auto& page = *cpu.rootThread()->currentFrame->executionImage->decodedPages.find(address & ~MAPPED_PAGE_BYTE_MASK);
		test::waitForNativeEntry(cpu, page, (address & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	};
	for (int visit = 0; visit <= NativeTraceHotCounts::Initial; ++visit) call(!bothArms || (visit & 1));
	wait(pc);
	// The hot invocation records the true edge. Even when both arms had prior heat,
	// the false edge belongs to a different dynamic traversal.

	const auto root = entryAt(cpu, pc)->region;
	const auto& page = *cpu.rootThread()->currentFrame->executionImage->decodedPages.find(pc & ~MAPPED_PAGE_BYTE_MASK);
	const auto word = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	auto* use = page.nativeUsers;
	while (use && use->region != root.get()) use = use->next;
	require(!entryAt(cpu, pc + 3u * INSTRUCTION_BYTES) && !entryAt(cpu, side) && use
		&& use->footprint.heads[word + 3] && !use->footprint.heads[word + 1],
		"only the head is callable: the true arm is private code and the unrecorded arm is not a source dependency");
	for (int visit = 1; visit < NATIVE_SIDE_EXIT_THRESHOLD; ++visit) call(false);
	require(!entryAt(cpu, side), "an infrequent native exit stays scalar");
	call(false);
	cpu.runUntilDepth(0, 0);
	test::waitForNativePublication(cpu, [&] { return !root->sideTraces().empty(); });
	require(!entryAt(cpu, side) && root->sideTraces().front()->firstPc == side,
		"a hot guard owns a private side, not a second public entry at the resume PC");
	call(false); call(true);
	if (bothArms) {
		root->retire(NativeRetirement::Feedback);
		require(!entryAt(cpu, pc) && root->sideTraces().empty(), "retirement withdraws the whole attached trace tree");
		for (u32 visit = 0; visit <= NativeTraceHotCounts::Initial + 1u; ++visit) call(true);
		wait(pc);
		const auto replacement = entryAt(cpu, pc)->region;
		for (u32 visit = 0; visit < NATIVE_SIDE_EXIT_THRESHOLD; ++visit) call(false);
		// In the worker build the completed recording may still be in the
		// emission lane. Keeping the C++ owner alive must not keep it resident.
		replacement->retire(NativeRetirement::Capacity);
		cpu.runUntilDepth(0, 0);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
		test::waitForFixtureWorkerRequests(cpu);
#endif
		require(!entryAt(cpu, pc) && !entryAt(cpu, side) && replacement->sideTraces().empty(),
			"neither delivery nor a retained parent allocation can resurrect a withdrawn guard");
	}
}

void recordedCallDoesNotCloneAnAvailableCallee() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	constexpr u32 caller = 8, callee = DECODED_PAGE_WORDS, hot = callee + 2 * DECODED_PAGE_WORDS;
	image.text.resize((hot + 2) * INSTRUCTION_BYTES);
	const auto put = [&](u32 word, OpCode op, u32 a = 0, u32 b = 0, u32 c = 0) {
		writeInstruction(image.text, word, u8(op), a, b, c);
	};
	put(0, OpCode::WIDE); put(1, OpCode::CLOSURE); put(2, OpCode::RET, 0, 2);
	put(caller, OpCode::CALL, 0, 2, 2); put(caller + 1, OpCode::RET, 0, 2);
	constexpr u32 jump = hot - callee - 1;
	writeInstruction(image.text, callee, u8(OpCode::JMPIF), 0, (jump >> 6) & 63, jump & 63, jump >> 12);
	put(callee + 1, OpCode::K0); put(callee + 2, OpCode::RET, 0, 2);
	for (u32 word = callee + 3; word < hot; ++word) put(word, OpCode::K0);
	put(hot, OpCode::K1); put(hot + 1, OpCode::RET, 0, 2);
	image.functions = {{.firstWord=0, .wordCount=3, .maxStack=1},
		{.firstWord=caller, .wordCount=2, .maxStack=2},
		{.firstWord=callee, .wordCount=hot + 2 - callee, .numParams=1, .maxStack=1}};
	image.closureRelocations = {{1, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}};
	Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& cpu = machine.runtime.machine.cpu;
	cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0]);
	require(cpu.runUntilDepth(1, 100) == RunResult::Halted, "construct the actual guest closure");
	const auto closure = cpu.readCompletionValues().get(0);
	// An independently hot function remains callable; its false arm is private.
	const u32 independentPc = machine.rom.textAddress + callee * INSTRUCTION_BYTES;
	for (int i = 0; i <= NativeTraceHotCounts::Initial; ++i) {
		cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[2]);
		cpu.activeThread()->currentFrame->registers.set(0, valueBool(false));
		require(cpu.runUntilDepth(1, 100) == RunResult::Halted && cpu.readCompletionValues().get(0) == valueInteger(0),
			"an independent callee executes its own false path");
	}
	cpu.runUntilDepth(0, 0);
	const auto& independentPage = *cpu.rootThread()->currentFrame->executionImage->decodedPages.find(independentPc & ~MAPPED_PAGE_BYTE_MASK);
	test::waitForNativeEntry(cpu, independentPage, (independentPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	const auto* independent = entryAt(cpu, independentPc);
	const auto call = [&](bool flag) {
		cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[1]);
		auto& slots = cpu.activeThread()->currentFrame->registers;
		slots.set(0, closure); slots.set(1, valueBool(flag));
		require(cpu.runUntilDepth(1, 100) == RunResult::Halted
			&& cpu.readCompletionValues().get(0) == valueInteger(flag), "both callee arms return through the actual caller");
	};
	const auto& pages = cpu.rootThread()->currentFrame->executionImage->decodedPages;
	const auto pc = [&](u32 word) { return machine.rom.textAddress + word * INSTRUCTION_BYTES; };
	const auto page = [&](u32 word) { return pages.find(pc(word) & ~MAPPED_PAGE_BYTE_MASK); };
	// Publish the independently reached RET continuation and callee side
	// before warming the caller. Worker speed is not a guest input.
	for (u32 i = 0; i < NATIVE_SIDE_EXIT_THRESHOLD; ++i) call(false);
	cpu.runUntilDepth(0, 0);
	test::waitForNativeEntry(cpu, *page(caller + 1), (pc(caller + 1) & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	for (u32 i = 0; i < NATIVE_SIDE_EXIT_THRESHOLD; ++i) call(true);
	cpu.runUntilDepth(0, 0);
	test::waitForNativePublication(cpu, [&] { return !independent->region->sideTraces().empty(); });
	for (int i = 0; i <= NativeTraceHotCounts::Initial; ++i) call(true);
	cpu.runUntilDepth(0, 0);
	test::waitForNativeEntry(cpu, *page(caller), (pc(caller) & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	const auto* root = entryAt(cpu, pc(caller));
	require(root->terminal.activation && root->terminal.activation->target.prototype == machine.rom.functionAddresses[2],
		"a short recorded path in a large prototype admits the actual Lua call");
	const auto owns = [&](u32 word) {
		for (auto* use = page(word)->nativeUsers; use; use = use->next)
			if (use->region == root->region.get()) return use->footprint.heads[(pc(word) & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES];
		return false;
	};
	require(owns(callee) && owns(hot) && !owns(callee + 1) && !page(callee + DECODED_PAGE_WORDS),
		"the caller owns only the taken path, even though both arms executed before recording");
	for (u32 i = 0; i < NATIVE_SIDE_EXIT_THRESHOLD; ++i) call(false);
	cpu.runUntilDepth(0, 0);
	test::waitForNativePublication(cpu, [&] { return !root->region->sideTraces().empty(); });
	call(false); call(true);
	const auto& side = *root->region->sideTraces().front();
	require(entryAt(cpu, independentPc) == independent && side.firstPc == pc(callee + 1)
		&& !side.terminal.activation && side.terminal.currentPc == pc(callee + 2) && side.terminal.nextPc == pc(caller + 1),
		"the alternate callee path returns into its inherited caller without a second public call");
	const auto off = (pc(callee + 1) & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	cpu.invalidateMappedWords(pc(callee + 1) & ~MAPPED_PAGE_BYTE_MASK, off, off + 1);
	require(!entryAt(cpu, pc(caller)), "a private side source invalidates the root and all its patched branches");
	call(false);
}

void verifiedSinglePageHotLoopLeavesItsFunctionEntryScalar() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(6u * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::K0), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::K1), 1, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::ADD), 0, 0, 1);
	const u32 toLoop = (0u - 3u) & MAX_BASE_BX;
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::JMP), 0,
		(toLoop >> 6u) & 63u, toLoop & 63u, toLoop >> 12u);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::K1), 0, 0, 0);
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord=0, .wordCount=4, .maxStack=2}, {.firstWord=4, .wordCount=2}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Fixture machine(rom), scalar(rom);
	auto& cpu = machine.runtime.machine.cpu;
	auto& reference = scalar.runtime.machine.cpu;
	reference.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0});
	cpu.setNativeCompilationProfiling(true);
	const u32 root = rom.textAddress;
	const u32 loop = root + INSTRUCTION_BYTES;
	const auto cycles = [](OpCode op) { return BASE_CYCLES[static_cast<u8>(op)]; };
	// The first iteration is sequential fallthrough, not an incoming loop edge.
	const int iterations = 1 + NativeTraceHotCounts::HotLoop;
	const int grant = cycles(OpCode::K0) + iterations * (cycles(OpCode::K1) + cycles(OpCode::ADD) + cycles(OpCode::JMP));
	require(test::runFixedOffer(cpu, reference, grant) == RunResult::Yielded
		&& cpu.readFramePc(0) == loop && cpu.readFrameRegister(0, 0) == valueInteger(iterations),
		"the function head runs once while its loop becomes hot");
	const auto& page = *cpu.rootThread()->currentFrame->executionImage->decodedPages.find(root & ~MAPPED_PAGE_BYTE_MASK);
	test::waitForNativeEntry(cpu, page, (loop & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	const auto* functionEntry = entryAt(cpu, root);
	require(!functionEntry && entryAt(cpu, loop)
		&& cpu.readNativeCompilationProfile().regionsPublished == 1
		&& !entryAt(cpu, root + 4u * INSTRUCTION_BYTES),
		"one adaptive publication covers the loop, not its cold function head or a same-page sibling");
	for (auto* run : {&cpu, &reference})
		run->writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], root);
	require(test::runFixedOffer(cpu, reference, cycles(OpCode::K0)) == RunResult::Yielded
		&& cpu.readFramePc(0) == loop && cpu.readFrameRegister(0, 0) == valueInteger(0),
		"the scalar head entering native code retains the exact scalar cycle boundary");
}

void coincidentFunctionAndLoopEvents() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(2 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, u8(OpCode::JMPIF), 0, 63, 63, 255);
	writeInstruction(image.text, 1, u8(OpCode::RET), 0, 2, 0);
	image.functions = {{.firstWord=0, .wordCount=2, .numParams=1, .maxStack=1}};
	Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& cpu = machine.runtime.machine.cpu;
	const u32 pc = machine.rom.textAddress;
	const auto enter = [&](bool spin) {
		cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0]);
		cpu.activeThread()->currentFrame->registers.set(0, valueBool(spin));
	};
	for (u32 i = 0; i <= NativeTraceHotCounts::Initial; ++i) {
		enter(false);
		require(cpu.runUntilDepth(1, 100) == RunResult::Halted && valueTag(cpu.readCompletionValues().get(0)) == ValueTag::False,
			"a function with an untaken self-loop returns normally");
	}
	cpu.runUntilDepth(0, 0);
	auto& page = *cpu.rootThread()->currentFrame->executionImage->decodedPages.find(pc & ~MAPPED_PAGE_BYTE_MASK);
	test::waitForNativeEntry(cpu, page, (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	require(entryAt(cpu, pc)->region->traceLink == NativeTraceLink::Return, "failed loop recordings do not penalize the call header at the same address");
	enter(true);
	require(cpu.runUntilDepth(1, 7) == RunResult::Yielded && cpu.readFramePc(1) == pc, "the taken guard spins in the same activation");
	cpu.activeThread()->currentFrame->registers.set(0, valueBool(false));
	require(cpu.runUntilDepth(1, 100) == RunResult::Halted && valueTag(cpu.readCompletionValues().get(0)) == ValueTag::False,
		"the conditional latch can leave on resumption");
}

void hotLoopsRequireACompleteLap(bool shortInner, u32 extra = 0) {
	test::Blua32TestImage image;
	image.mappedCode = false;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(43 * INSTRUCTION_BYTES);
	const auto put = [&](u32 word, OpCode op, u8 a = 0, u8 b = 0, u8 c = 0) {
		writeInstruction(image.text, word, u8(op), a, b, c);
	};
	put(0, OpCode::K0, 2);
	put(1, OpCode::LT, 0, 2, 0); put(2, OpCode::JMP, 0, 0, 4 + extra);
	put(3, OpCode::MOV, 4, 1); put(4, OpCode::CALL, 4, 1, 2);
	put(5, OpCode::ADD, 2, 2, 4);
	for (u32 i = 0; i < extra; ++i) put(6 + i, OpCode::SETI, 3, 1 + i, 2);
	writeInstruction(image.text, 6 + extra, u8(OpCode::JMP), 0, 63, 58 - extra, 255);
	put(7 + extra, OpCode::RET, 2, 2);
	put(32, OpCode::K1); put(33, OpCode::RET, 0, 2);
	put(40, OpCode::WIDE); put(41, OpCode::CLOSURE); put(42, OpCode::RET, 0, 2);
	image.functions = {{.firstWord=0, .wordCount=8 + extra, .numParams=2, .maxStack=5},
		{.firstWord=32, .wordCount=2, .maxStack=1}, {.firstWord=40, .wordCount=3, .maxStack=1}};
	image.closureRelocations = {{41, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& cpu = machine.runtime.machine.cpu;
	cpu.setNativeCompilationProfiling(true);
	cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[2]);
	require(cpu.runUntilDepth(1, 100) == RunResult::Halted, "obtain the actual loop callee");
	const auto one = cpu.readCompletionValues().get(0);
	const Value table = extra ? valueTable(cpu.createTable(extra, 0).address()) : valueNil();
	cpu.rootThread()->currentFrame->registers.set(3, table);
	cpu.rootThread()->currentFrame->setTop(4);
	const auto call = [&](int n) {
		cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0]);
		auto& regs = cpu.activeThread()->currentFrame->registers;
		regs.set(0, valueInteger(n)); regs.set(1, one); regs.set(3, table);
		require(cpu.runUntilDepth(1, 100000) == RunResult::Halted && cpu.readCompletionValues().get(0) == valueInteger(n),
			"each loop iteration calls the Lua function, places its result and adds it exactly once");
		if (extra && n) require(asTable(table, cpu.gcHeap()).get(valueInteger(extra)) == valueInteger(n),
			"the separately observable stores in a long inner loop are not discarded");
	};
	const u32 root = machine.rom.textAddress, loop = root + INSTRUCTION_BYTES;
	const u32 hotLoop = NativeTraceHotCounts::HotLoop;
	if (shortInner) {
		call(hotLoop);
		call(72 / u8(NativeTraceEvent::Loop) + 1); // First retry, again on the final iteration.
		require(!cpu.readNativeCompilationProfile().prepareRequests,
			"a root leaving its bytecode range submits neither an exit prefix nor the enclosing function");
		for (u32 i = 2; i < NativeTraceHotCounts::Initial; ++i) call(0);
		call(3); // Repeated LLEAVE admits unrolling, subject to actual IR growth.
		if (extra) {
			cpu.runUntilDepth(0, 0);
			require(!entryAt(cpu, root) && !cpu.readNativeCompilationProfile().regionsPublished
				&& !cpu.readNativeCompilationProfile().backgroundCompleted,
				"an oversized unrolled root is discarded before emission");
			call(140); // The inner loop can still close as its own root.
		}
	} else {
		for (u32 i = 0; i < NativeTraceHotCounts::Initial; ++i) call(0);
		call(3); // The hot call encounters an untraced inner loop.
		require(!cpu.readNativeCompilationProfile().prepareRequests, "an outer root yields to an untraced inner loop");
		call(hotLoop + 5);
	}
	cpu.runUntilDepth(0, 0);
	const bool unrolled = shortInner && !extra;
	const u32 pc = unrolled ? root : loop;
	auto& page = *cpu.rootThread()->currentFrame->executionImage->decodedPages.find(pc & ~MAPPED_PAGE_BYTE_MASK);
	test::waitForNativeEntry(cpu, page, (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	const auto& region = *entryAt(cpu, pc)->region;
	require(region.traceLink == (unrolled ? NativeTraceLink::Return : NativeTraceLink::Loop)
		&& !entryAt(cpu, unrolled ? loop : root), "only the completed root is public");
	if (unrolled) require(region.sourceInstructions > 3 * 6, "the returning trace includes the unrolled callees");
	call(3); call(1); call(6);
}

void wideFunctionUsesDemandedBoundedRegions() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(5u * MAPPED_PAGE_BYTE_SIZE);
	image.functions = {{.firstWord=0, .wordCount=2}};
	const auto initial = test::encodeBlua32TestRom(RomImageDomain::System, image);
	const u32 boundary = (initial.textAddress & ~MAPPED_PAGE_BYTE_MASK) + NATIVE_VERSION_REGION_MAX_PAGES * MAPPED_PAGE_BYTE_SIZE;
	const u32 prefix = (boundary - initial.textAddress) / INSTRUCTION_BYTES - 1u;
	image.functions[0].wordCount = prefix + 3u;
	image.text.resize((prefix + 3u) * INSTRUCTION_BYTES);
	for (u32 word = 1; word < prefix; ++word) writeInstruction(image.text, word, static_cast<u8>(OpCode::K0), 0, 0, 0);
	const u32 forward = prefix - 1u;
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::JMP), 0,
		(forward >> 6u) & 63u, forward & 63u, forward >> 12u);
	writeInstruction(image.text, prefix, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, prefix + 1u, static_cast<u8>(OpCode::KSMI), 0, 1, 13);
	const u32 backward = (0u - (prefix + 3u)) & MAX_BASE_BX;
	writeInstruction(image.text, prefix + 2u, static_cast<u8>(OpCode::JMP), 0,
		(backward >> 6u) & 63u, backward & 63u, backward >> 12u);
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	require(rom.textAddress == initial.textAddress, "the WIDE prefix belongs at the selected window edge");
	Fixture machine(rom), scalar(rom);
	auto& cpu = machine.runtime.machine.cpu;
	auto& reference = scalar.runtime.machine.cpu;
	reference.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0});
	const u32 root = rom.textAddress, wide = boundary - INSTRUCTION_BYTES, tail = boundary + INSTRUCTION_BYTES;
	MappedPageBinding binding;
	machine.runtime.machine.memory.bindMappedPage(boundary, MAPPED_BUS_INSTRUCTION_FETCH, binding);
	require(binding.cacheable && !binding.readBytes, "the code tail does not physically back the whole final page");
	// Only the backward branch is a loop event. The repeated WIDE prefix
	// and tail are private occurrences, not additional entry points.
	const int lap = 2 * BASE_CYCLES[u8(OpCode::JMP)] + BASE_CYCLES[u8(OpCode::KSMI)];
	const int laps = NativeTraceHotCounts::HotLoop + 2;
	require(test::runFixedOffer(cpu, reference, lap * laps) == RunResult::Yielded && cpu.readFramePc(0) == root
		&& cpu.readFrameRegister(0, 0) == valueInteger(77), "whole laps execute the cross-page WIDE once apiece");
	const auto& decoded = cpu.rootThread()->currentFrame->executionImage->decodedPages;
	const auto& page = *decoded.find(root & ~MAPPED_PAGE_BYTE_MASK);
	test::waitForNativeEntry(cpu, page, (root & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	const auto* start = entryAt(cpu, root);
	require(start->region->traceLink == NativeTraceLink::Loop && !entryAt(cpu, wide) && !entryAt(cpu, boundary) && !entryAt(cpu, tail),
		"one public loop head covers the complete lap, including the partially backed WIDE and its latch");
	require(!decoded.find((root & ~MAPPED_PAGE_BYTE_MASK) + MAPPED_PAGE_BYTE_SIZE),
		"a page wholly bypassed by the root jump acquires no decoded workspace");
	cpu.invalidateMappedWords(boundary, 0, 1);
	require(!entryAt(cpu, root), "the cross-page WIDE body retires the loop that consumed it");
}

void verifiedStartupReachabilityOutranksDescriptiveHints() {
	test::Blua32TestImage image;
	image.mappedCode = false;
	image.textAlignment = MAPPED_PAGE_BYTE_SIZE;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	const u32 tailWord = NATIVE_VERSION_REGION_MAX_PAGES * DECODED_PAGE_WORDS;
	const u32 lastHintWord = (NATIVE_VERSION_REGION_MAX_PAGES + NATIVE_IMAGE_WARMUP_MAX_PAGES) * DECODED_PAGE_WORDS;
	image.text.resize((lastHintWord + 1u) * INSTRUCTION_BYTES);
	image.functions.push_back({.firstWord = 0, .wordCount = tailWord + 2u});
	const u32 forward = tailWord - 1u;
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::JMP), 0,
		(forward >> 6u) & 63u, forward & 63u, forward >> 12u);
	for (u32 word = 1; word < tailWord; ++word)
		writeInstruction(image.text, word, static_cast<u8>(OpCode::K0), 0, 0, 0);
	writeInstruction(image.text, tailWord, static_cast<u8>(OpCode::KSMI), 0, 0, 9);
	writeInstruction(image.text, tailWord + 1u, static_cast<u8>(OpCode::JMP), 0, 63, 63, 255);
	for (u32 word = tailWord + DECODED_PAGE_WORDS; word <= lastHintWord; word += DECODED_PAGE_WORDS) {
		image.functions.push_back({.firstWord = word, .wordCount = 1});
		writeInstruction(image.text, word, static_cast<u8>(OpCode::RET), 0, 1, 0);
	}

	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Fixture machine(rom), scalar(rom);
	auto& cpu = machine.runtime.machine.cpu;
	auto& reference = scalar.runtime.machine.cpu;
	reference.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0});
	const u32 root = rom.textAddress, tail = root + tailWord * INSTRUCTION_BYTES;
	const auto before = encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime));
	cpu.prepareSystemNativeCode();
	require(entryAt(cpu, root) && entryAt(cpu, tail),
		"the verified startup and its reachable fifth page are prepared before unrelated one-page hints");
	const auto& decoded = cpu.rootThread()->currentFrame->executionImage->decodedPages;
	require(!decoded.find(root + lastHintWord * INSTRUCTION_BYTES),
		"unrelated hints do not expand the cold source-page budget");
	require(encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime)) == before,
		"prioritizing reachable startup code does not execute it");
	test::runFixedOffer(cpu, reference, BASE_CYCLES[static_cast<u8>(OpCode::JMP)]);
	require(cpu.readFramePc(0) == tail, "the startup jump reaches the prepared fifth-page entry exactly");
	test::runFixedOffer(cpu, reference, BASE_CYCLES[static_cast<u8>(OpCode::KSMI)]);
	require(cpu.readFramePc(0) == tail + INSTRUCTION_BYTES && cpu.readFrameRegister(0, 0) == valueInteger(9),
		"the first instruction reached on the fifth page retains exact grant semantics");
}

void descriptiveHintsAreBudgetedBeforeDiscovery() {
	test::Blua32TestImage image;
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	image.text.resize(2u * MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::ADD), 0, 0, 1);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	writeInstruction(image.text, DECODED_PAGE_WORDS, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions.resize(NATIVE_IMAGE_WARMUP_MAX_HINTS, {.firstWord = 0, .wordCount = 2, .maxStack = 2});
	image.functions.push_back({.firstWord = DECODED_PAGE_WORDS, .wordCount = 1});
	Fixture machine(test::encodeBlua32TestRom(RomImageDomain::System, image));
	auto& cpu = machine.runtime.machine.cpu;
	auto& registers = cpu.rootThread()->frameAtDepth(0)->registers;
	registers.set(0, valueInteger(0));
	registers.set(1, valueInteger(1));
	cpu.setNativeCompilationProfiling(true);
	const auto before = encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime));
	cpu.prepareSystemNativeCode();
	const auto profile = cpu.readNativeCompilationProfile();
	const u32 root = machine.rom.textAddress;
	require(encodeRuntimeSaveState(captureRuntimeSaveState(machine.runtime)) == before && profile.codeBytes > 0 && profile.capacityEvictedRegions == 0
		&& entryAt(cpu, root) && !entryAt(cpu, root + MAPPED_PAGE_BYTE_SIZE),
		"descriptive records outside the startup budget do not become eager native roots");
	const int groupCharge = BASE_CYCLES[static_cast<u8>(OpCode::ADD)] + BASE_CYCLES[static_cast<u8>(OpCode::HALT)];
	require(cpu.runUntilDepth(0, 1) == RunResult::Halted && cpu.instructionBudgetRemaining == 1 - groupCharge
		&& cpu.readFrameRegister(0, 0) == valueInteger(1) && cpu.readFramePc(0) == root + 2 * INSTRUCTION_BYTES,
		"the selected bounded group completes ADD/HALT once and retains its full charge");
}
} // namespace

int main() {
	try {
		verifiedFunctionControlFlowIsAdmittedBeforeExecution();
		replacementAdmitsRetainedCoroutinesAndClosures();
		preparationHasNoGuestEffects();
		coldLazyWritesAndRestoreAgree();
		unusedOperandsRemainUnobserved();
		publishedDirectoryRequiresBackedRomExtents();
		preparationPreservesConfiguredObservation();
		preparationLeavesFetchFaultsAtExecution();
		crossPageWideDependenciesRemainOwned();
		coldPreparationPublishesBoundedResumeEntries();
		verifiedSinglePagePreparationSharesTheColdBatch();
		repeatedReturnsWarmTheirActualCaller();
		recordedResultPlacement();
		adaptiveBranchSelectsExecutedDestinations(false);
		adaptiveBranchSelectsExecutedDestinations(true);
		recordedCallDoesNotCloneAnAvailableCallee();
		verifiedSinglePageHotLoopLeavesItsFunctionEntryScalar();
		coincidentFunctionAndLoopEvents();
		hotLoopsRequireACompleteLap(false);
		hotLoopsRequireACompleteLap(true);
		hotLoopsRequireACompleteLap(true, 24);
		wideFunctionUsesDemandedBoundedRegions();
		verifiedStartupReachabilityOutranksDescriptiveHints();
		descriptiveHintsAreBudgetedBeforeDiscovery();
		std::cout << "NATIVE-PRECOMPILE:PASS\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
