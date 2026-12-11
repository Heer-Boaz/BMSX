#include "support/cpu_execution_parity.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/execution_image.h"
#include "machine/cpu/table.h"
#include "machine/devices/irq/controller.h"
#include "machine/execution_address_space.h"
#include "machine/memory/memory.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/memory_access_kind.h"
#include "spec/blua32/opcode.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/ram_function.h"
#include "support/bytecode_writer.h"

#include <algorithm>
#include <array>
#include <chrono>
#include <limits>
#include <cstdio>
#include <thread>
#include <stdexcept>
#include <string_view>

namespace {
using namespace bmsx;

struct Machine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	Machine(const test::Blua32TestImage& image, bool scalar, u32 bssByteCount = test::RAM_CODE_FIXTURE_BYTES)
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, image, bssByteCount)),
		  memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes),
		  irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr,
			SYSTEM_EXECUTION_DOMAIN_MASK, 0u});
	}
};

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
const PreparedCode& romCode(Machine& machine, u32 function) {
	auto& functions = machine.cpu.rootThread()->currentFrame->executionImage->romFunctions;
	return *functions.prepared[static_cast<size_t>(functions.versionIndex(machine.rom.functionAddresses[function]))];
}

void waitForNativeEntries(Machine& machine, u32 base, std::initializer_list<u32> offsets) {
	const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(2);
	for (;;) {
		const auto* code = machine.cpu.rootThread()->currentFrame->code;
		bool ready = code != nullptr;
		for (u32 offset : offsets) {
			if (!ready) break;
			ready = code->compiledEntry(base + offset * INSTRUCTION_BYTES) != nullptr;
		}
		if (ready) return;
		require(std::chrono::steady_clock::now() < deadline, "native entries must actually be published");
		machine.cpu.run(4000);
		for (int grants = 100; grants > 0 && machine.cpu.activeThread()->frameDepth() > 1; --grants) machine.cpu.run(1);
		std::this_thread::yield();
	}
}
#endif

void exactGrant(bool store) {
	constexpr u32 address = DYNAMIC_RAM_BASE + 0x20000u;
	constexpr u32 bssByteCount = address - DYNAMIC_RAM_BASE + sizeof(u32);
	// Each grant ends inside the first pass of the five-instruction loop.
	for (int grant : {1, 2, 3, 4}) {
		test::Blua32TestImage image;
		image.text.resize(MAPPED_PAGE_BYTE_SIZE);
		writeAD(image.text, 0, Bc::KSMI, 0, 1);
		writeAD(image.text, 1, Bc::MOV, 1, 0);
		writeAD(image.text, 2, Bc::MOV, 2, 0);
		if (store) writeABC(image.text, 3, Bc::STU32, 5, 4, 0);
		else writeABC(image.text, 3, Bc::NEWT, 3, 0, 0);
		writeAJ(image.text, 4, Bc::JMP, 0, -5);
		writeAD(image.text, 5, Bc::RFE, 0, 0);
		image.functions = {{.firstWord = 0, .wordCount = 5, .maxStack = 6},
			{.firstWord = 5, .wordCount = 1, .maxStack = 1}};
		image.irqFunctionIndex = 1;
		Machine native(image, false, bssByteCount), scalar(image, true, bssByteCount);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		native.cpu.prepareSystemNativeCode();
		require(romCode(native, 0).compiledEntry(native.rom.textAddress),
			"the measured native entry was compiled without advancing the guest");
#endif
		const std::array<int, 5> charges{
			BC_CYCLES[u8(Bc::KSMI)], BC_CYCLES[u8(Bc::MOV)],
			BC_CYCLES[u8(Bc::MOV)], BC_CYCLES[u8(store ? Bc::STU32 : Bc::NEWT)], BC_CYCLES[u8(Bc::JMP)]};
		for (auto* machine : {&native, &scalar}) {
			auto& cpu = machine->cpu;
			auto& frame = *cpu.rootThread()->currentFrame;
			frame.registers.set(4, valueInteger(address));
			frame.registers.set(5, valueInteger(0x12345678));
			frame.setTop(6);
			cpu.luaHeap().setCollectionTarget(cpu.luaHeap().capacity());
			machine->memory.writeMappedU32LE(IO_IRQ_MASK, IRQ_GPU);
			const u32 startCount = test::allocatedObjectRecords(cpu);
			int remaining = grant, completed = 0;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			if (machine == &native) {
				// Allocation publishes here; an ordinary RAM store remains
				// in the source group through its backedge.
				completed = store ? 5 : 4;
				for (int instruction = 0; instruction < completed; ++instruction) remaining -= charges[instruction];
			} else
#endif
				while (remaining > 0) remaining -= charges[completed++];
			require(cpu.run(grant) == RunResult::Yielded
				&& cpu.instructionBudgetRemaining == remaining,
				"each backend retains the complete debit of its own admitted work");
			const u32 expectedPc = machine->rom.textAddress + (completed % 5) * INSTRUCTION_BYTES;
			require(cpu.readFramePc(0) == expectedPc, "each offer publishes its own valid next instruction");
			for (int reg = 0; reg < 3; ++reg)
				require(frame.registers.get(reg) == (completed > reg ? valueInteger(1) : valueNil()),
					"an admitted register write is published exactly once");
			require(test::allocatedObjectRecords(cpu) - startCount == (!store && completed >= 4 ? 1u : 0u),
				"the allocation count follows the instructions admitted by this backend");
			require(machine->memory.readU32(address) == (store && completed >= 4 ? 0x12345678u : 0u),
				"the RAM store follows the instructions admitted by this backend");
			machine->irq.raise(IRQ_GPU);
			require(cpu.enterPendingInterrupt() && cpu.readEpcWord() == expectedPc,
				"IRQ entry captures the backend's published resume PC without executing another group");
		}
	}
}

// Each offer is exercised independently. Native initialization completes
// through NEWT; the ordinary RAM store and backedge form the next group.
// The scalar executor admits one source instruction at a time.
void exactGrantSweep(bool scalarControl) {
	constexpr u32 address = DYNAMIC_RAM_BASE + 0x20000u;
	constexpr u32 bssByteCount = address - DYNAMIC_RAM_BASE + sizeof(u32);
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeAD(image.text, 0, Bc::KSMI, 0, 1);
	writeAD(image.text, 1, Bc::MOV, 1, 0);
	writeAD(image.text, 2, Bc::MOV, 2, 0);
	writeABC(image.text, 3, Bc::NEWT, 3, 4, 3);
	writeABC(image.text, 4, Bc::STU32, 5, 4, 0);
	writeAJ(image.text, 5, Bc::JMP, 0, -6);
	writeAD(image.text, 6, Bc::RFE, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 6, .maxStack = 6},
		{.firstWord = 6, .wordCount = 1, .maxStack = 1}};
	image.irqFunctionIndex = 1;
	const std::array<int, 6> charges{
		BC_CYCLES[u8(Bc::KSMI)], BC_CYCLES[u8(Bc::MOV)], BC_CYCLES[u8(Bc::MOV)],
		BC_CYCLES[u8(Bc::NEWT)], BC_CYCLES[u8(Bc::STU32)], BC_CYCLES[u8(Bc::JMP)]};
	for (int grant = 1; grant <= 64; ++grant) {
		Machine native(image, scalarControl, bssByteCount), scalar(image, true, bssByteCount);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		if (!scalarControl) {
			native.cpu.prepareSystemNativeCode();
			// Warmup compiles one region from the function entry.
			require(romCode(native, 0).compiledEntry(native.rom.textAddress),
				"the native entry is published before the first guest instruction");
		}
#endif
		for (auto* machine : {&native, &scalar}) {
			auto& cpu = machine->cpu;
			auto& frame = *cpu.rootThread()->currentFrame;
			frame.registers.set(4, valueInteger(address));
			frame.registers.set(5, valueInteger(0x12345678));
			frame.setTop(6);
			cpu.luaHeap().setCollectionTarget(cpu.luaHeap().capacity());
			machine->memory.writeMappedU32LE(IO_IRQ_MASK, IRQ_GPU);
			const u32 startCount = test::allocatedObjectRecords(cpu);
			int remaining = grant, completed = 0;
			while (remaining > 0) {
				int instructions = 1;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				if (machine == &native && !scalarControl) instructions = completed % 6 == 0 ? 4 : 2;
#endif
				for (int n = 0; n < instructions; ++n) remaining -= charges[completed++ % 6];
			}
			require(cpu.run(grant) == RunResult::Yielded
				&& cpu.instructionBudgetRemaining == remaining,
				"the original offer retains its own full opcode charges, including bounded debt");
			const u32 expectedPc = machine->rom.textAddress + (completed % 6) * INSTRUCTION_BYTES;
			require(cpu.readFramePc(0) == expectedPc && frame.top() == 6,
				"the published continuation and live register extent belong to the completed group");
			for (int reg = 0; reg < 3; ++reg)
				require(frame.registers.get(reg) == (completed > reg ? valueInteger(1) : valueNil()),
					"the initialization prefix writes only admitted registers");
			const unsigned allocations = (completed + 2) / 6;
			require(test::allocatedObjectRecords(cpu) - startCount == allocations,
				"each completed NEWT creates one table");
			const auto table = frame.registers.get(3);
			require(allocations == 0 ? isNil(table) : valueIsTable(table),
				"the latest admitted allocation is a table");
			if (allocations != 0) asTable(table, cpu.gcHeap()).forEachEntry([](Value, Value) {
				throw std::runtime_error("a new table must have no mappings");
			});
			require(machine->memory.readU32(address) == (completed >= 5 ? 0x12345678u : 0u),
				"a completed store is visible before yielding");
			machine->irq.raise(IRQ_GPU);
			require(cpu.enterPendingInterrupt() && cpu.readEpcWord() == expectedPc,
				"IRQ captures this execution's own frontier after the original offer");
		}
	}
}

// TDUP with the string-key stores after it (lj_opt_mem.c: HREFK of TDUP).
// The native group copies the template and stores into its nodes; a key the
// template lacks ends the record. Without allocation credit the native copy
// takes the TDUP exit and the interpreter issues the stores. Each backend
// completes the same laps, charges and mappings.
void templateRecordGrant(bool assist) {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	image.constants = {i32{0}, std::string("x"), std::string("y"), std::string("w"), std::string("v")};
	image.tableTemplates = {{.entries = {{std::string("x"), std::monostate{}}, {std::string("y"), std::monostate{}},
		{std::string("z"), i32{5}}, {std::string("w"), std::monostate{}}}, .keyedFields = 5}};
	writeAD(image.text, 0, Bc::KSMI, 1, 7);
	writeAD(image.text, 1, Bc::KSMI, 4, 9);
	writeAD(image.text, 2, Bc::TDUP, 0, 0);
	writeABC(image.text, 3, Bc::SETFIELD, 0, 1, 1); // x = 7
	writeABC(image.text, 4, Bc::SETFIELD, 0, 2, 2); // y = nil
	writeABC(image.text, 5, Bc::SETFIELD, 0, 3, 1); // w = 7
	writeABC(image.text, 6, Bc::SETFIELD, 0, 1, 4); // x = 9: the later store wins
	writeABC(image.text, 7, Bc::SETFIELD, 0, 4, 1); // v = 7: a new key
	writeAJ(image.text, 8, Bc::JMP, 0, -9);
	writeAD(image.text, 9, Bc::RFE, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 9, .maxStack = 5},
		{.firstWord = 9, .wordCount = 1, .maxStack = 1}};
	image.irqFunctionIndex = 1;
	const int lap = 2 * BC_CYCLES[u8(Bc::KSMI)] + BC_CYCLES[u8(Bc::TDUP)] + 5 * BC_CYCLES[u8(Bc::SETFIELD)]
		+ BC_CYCLES[u8(Bc::JMP)];
	Machine native(image, false), scalar(image, true);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	native.cpu.prepareSystemNativeCode();
	require(romCode(native, 0).compiledEntry(native.rom.textAddress), "the constructor loop is compiled before it runs");
#endif
	for (auto* machine : {&native, &scalar}) {
		auto& cpu = machine->cpu;
		auto& frame = *cpu.rootThread()->currentFrame;
		frame.setTop(5);
		cpu.luaHeap().setCollectionTarget(assist ? 0u : cpu.luaHeap().capacity());
		require(cpu.run(3 * lap) == RunResult::Yielded && cpu.instructionBudgetRemaining == 0,
			"every backend charges TDUP and each of its stores");
		require(cpu.readFramePc(0) == machine->rom.textAddress, "each lap ends at the loop head");
		const auto table = asTable(frame.registers.get(0), cpu.gcHeap());
		const auto field = [&](const char* name) { return table.get(valueString(cpu.stringPool().intern(name))); };
		require(field("x") == valueInteger(9) && isNil(field("y")) && field("z") == valueInteger(5)
			&& field("w") == valueInteger(7) && field("v") == valueInteger(7), "the copy holds the template and every store");
		size_t mappings = 0;
		table.forEachEntry([&](Value, Value) { ++mappings; });
		require(mappings == 4, "a nil store leaves no mapping");
	}
}

void irqAfterNativeMmioBeforeShortSuccessor() {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeABC(image.text, 0, Bc::STU32, 5, 4, 0);
	writeAD(image.text, 1, Bc::MOV, 0, 1);
	writeAD(image.text, 2, Bc::MOV, 2, 1);
	writeAJ(image.text, 3, Bc::JMP, 0, -4);
	writeAD(image.text, 4, Bc::RFE, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 6},
		{.firstWord = 4, .wordCount = 1}};
	image.irqFunctionIndex = 1;
	const int storeCycles = BC_CYCLES[u8(Bc::STU32)];
	const int returnCycles = BC_CYCLES[u8(Bc::RFE)];
	for (int grant = storeCycles; grant <= 16; ++grant) {
		Machine native(image, false), scalar(image, true);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		native.cpu.prepareSystemNativeCode();
#endif
		for (auto* machine : {&native, &scalar}) {
			auto& cpu = machine->cpu;
			auto& frame = *cpu.rootThread()->currentFrame;
			frame.registers.set(0, valueInteger(19));
			frame.registers.set(1, valueInteger(7));
			frame.registers.set(2, valueInteger(27));
			frame.registers.set(4, valueInteger(IO_IRQ_MASK));
			frame.registers.set(5, valueInteger(IRQ_GPU));
			frame.setTop(6);
			machine->irq.raise(IRQ_GPU);
			const int handlerReturns = (grant - storeCycles + returnCycles - 1) / returnCycles;
			require(cpu.run(grant) == RunResult::Yielded
				&& cpu.instructionBudgetRemaining == grant - storeCycles - handlerReturns * returnCycles,
				"MMIO and each completed RFE retain their original charges");
			const u32 successor = machine->rom.textAddress + INSTRUCTION_BYTES;
			require(cpu.activeThread()->frameDepth() == 1 && cpu.readFramePc(0) == successor
				&& frame.registers.get(0) == valueInteger(19) && frame.registers.get(2) == valueInteger(27),
				"enabling a pending IRQ prevents both successor MOVs from executing");
			// The line remains asserted, including when the store used the
			// whole offer. Admission at this settled boundary must use the
			// instruction after MMIO, never a later native group frontier.
			require(cpu.enterPendingInterrupt() && cpu.readEpcWord() == successor,
				"IRQ entry after MMIO uses the exact semantic checkpoint");
		}
	}
}

void nmiAfterShortGrant() {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeAD(image.text, 0, Bc::KSMI, 0, 1);
	writeAD(image.text, 1, Bc::MOV, 1, 0);
	writeAD(image.text, 2, Bc::MOV, 2, 1);
	writeAJ(image.text, 3, Bc::JMP, 0, -4);
	writeAD(image.text, 4, Bc::RFE, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 4},
		{.firstWord = 4, .wordCount = 1}};
	image.exceptionFunctionIndex = 1;
	for (int grant = 1; grant <= 16; ++grant) {
		Machine native(image, false), scalar(image, true);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		native.cpu.prepareSystemNativeCode();
#endif
		for (auto* machine : {&native, &scalar}) {
			auto& cpu = machine->cpu;
			require(cpu.run(grant) == RunResult::Yielded, "the original offer publishes a resumable state");
			auto& frame = *cpu.rootThread()->currentFrame;
			const u32 pc = cpu.readFramePc(0), cause = cpu.readCauseWord(), epc = cpu.readEpcWord();
			const int top = frame.top();
			const std::array registers{frame.registers.get(0), frame.registers.get(1), frame.registers.get(2)};
			cpu.requestNonMaskableInterrupt();
			require(cpu.enterPendingInterrupt() && cpu.readEpcWord() == pc && cpu.activeThread()->frameDepth() == 2,
				"NMI captures this backend's published continuation without advancing it");
			require(cpu.run(BC_CYCLES[u8(Bc::RFE)]) == RunResult::Yielded
				&& cpu.instructionBudgetRemaining == 0 && cpu.activeThread()->frameDepth() == 1
				&& cpu.readFramePc(0) == pc && frame.top() == top
				&& cpu.readCauseWord() == cause && cpu.readEpcWord() == epc,
				"RFE restores the interrupted activation and exception words exactly");
			for (int reg = 0; reg < 3; ++reg)
				require(frame.registers.get(reg) == registers[reg], "NMI and RFE preserve live register values");
		}
	}
}

void rewriteAndObserveAfterShortGrant() {
	test::Blua32TestImage image;
	image.text.resize(4u * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::KSMI, 0, 1);
	writeAD(image.text, 1, Bc::MOV, 1, 0);
	writeAD(image.text, 2, Bc::MOV, 2, 1);
	writeAJ(image.text, 3, Bc::JMP, 0, -4);
	const int loopCycles = 2 * BC_CYCLES[u8(Bc::KSMI)] + BC_CYCLES[u8(Bc::MOV)] + BC_CYCLES[u8(Bc::JMP)];
	const auto host = test::ramFunctionHostImage();
	for (const bool restore : {false, true}) {
		Machine native(host, false), scalar(host, true);
		int seenNative = 0, seenScalar = 0;
		for (auto* machine : {&native, &scalar}) {
			test::installRamFunction(machine->memory, image.text, 4, {.maxStack = 4});
			test::enterFunction(machine->cpu);
			for (int n = 0; n < 30; ++n) machine->cpu.run(25 * loopCycles);
			[[maybe_unused]] auto* frame = machine->cpu.activeThread()->currentFrame;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			if (machine == &native) {
				waitForNativeEntries(*machine, DYNAMIC_RAM_BASE, {0});
				require(frame->code && frame->code->compiledEntry(DYNAMIC_RAM_BASE),
					"short rewrite test begins in published RAM code");
			}
#endif
			require(machine->cpu.readFramePc(0) == DYNAMIC_RAM_BASE, "whole loop iterations end at the loop head");
		}
		require(test::runFixedOffer(native.cpu, scalar.cpu, 1) == RunResult::Yielded,
			"the first bounded grant publishes a settled frontier");
		for (auto* machine : {&native, &scalar}) {
			if (restore) machine->cpu.restoreRuntimeState(machine->cpu.captureRuntimeState());
			// A short grant ends wherever its optimized group ended; one-cycle grants finish that
			// iteration. Rewriting and adding an observer must then see this state.
			for (int grants = 8; grants > 0 && machine->cpu.readFramePc(0) != DYNAMIC_RAM_BASE; --grants) machine->cpu.run(1);
			require(machine->cpu.readFramePc(0) == DYNAMIC_RAM_BASE, "the rest of the iteration returns to the loop head");
			std::array<u8, INSTRUCTION_BYTES> replacement{};
			writeAD(replacement, 0, Bc::KSMI, 1, 1);
			machine->memory.writeBytes(DYNAMIC_RAM_BASE + INSTRUCTION_BYTES, replacement.data(), replacement.size());
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			if (machine == &native && !restore) {
				const auto* code = machine->cpu.activeThread()->currentFrame->code;
				require(!code || !code->compiledEntry(DYNAMIC_RAM_BASE),
					"rewriting a dependent word retires the published native predecessor");
			}
#endif
			InstructionObserverBinding observer;
			observer.points[0].insert(DYNAMIC_RAM_BASE + INSTRUCTION_BYTES);
			observer.context = machine == &native ? &seenNative : &seenScalar;
			observer.observe = [](void* context, ExecutionDomainId domain, u32 pc, ConstValueSpan registers) {
				++*static_cast<int*>(context);
				require(domain == SYSTEM_EXECUTION_DOMAIN_ID && pc == DYNAMIC_RAM_BASE + INSTRUCTION_BYTES
					&& registers.get(0) == valueInteger(1), "late observer sees the admitted prefix");
			};
			machine->cpu.setInstructionObserver(std::move(observer));
		}
		const auto result = test::runFixedOffer(native.cpu, scalar.cpu, loopCycles);
		const auto left = native.cpu.captureRuntimeState(), right = scalar.cpu.captureRuntimeState();
		require(result == RunResult::Yielded && native.cpu.instructionBudgetRemaining == scalar.cpu.instructionBudgetRemaining
			&& left.lastPc == right.lastPc && (test::samePublishedCpuState(left, right) && test::sameLanguageRam(native.cpu, scalar.cpu)),
			"source rewrite and late observation after a short grant preserve the complete guest state");
		require(seenNative == 1 && seenScalar == 1
			&& native.cpu.readFrameRegister(0, 1) == valueInteger(1),
			"both routes observe and execute the replacement exactly once");
	}
}

void exactCallVarargSweep() {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeAD(image.text, 0, Bc::CLOSURE, 10, 0);
	writeAD(image.text, 1, Bc::MOV, 0, 10);
	writeAD(image.text, 2, Bc::KSMI, 1, 1);
	writeABC(image.text, 3, Bc::CALL, 0, 2, 2);
	writeAD(image.text, 4, Bc::HALT, 0, 0);
	// HALT resumes at its successor: the function ends with a transfer.
	writeAJ(image.text, 5, Bc::JMP, 0, -2);
	writeAD(image.text, 16, Bc::VARARG, 0, 0);
	writeAD(image.text, 17, Bc::RET, 0, 2);
	image.functions = {{.firstWord = 0, .wordCount = 6, .maxStack = 16},
		{.firstWord = 16, .wordCount = 2, .maxStack = 4, .isVararg = true}};
	image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	// CALL, VARARG and RET select and place one value without a slot surcharge.
	const int work = BC_CYCLES[u8(Bc::MOV)] + BC_CYCLES[u8(Bc::KSMI)] + BC_CYCLES[u8(Bc::CALL)]
		+ BC_CYCLES[u8(Bc::VARARG)] + BC_CYCLES[u8(Bc::RET)] + BC_CYCLES[u8(Bc::HALT)];
	for (int grant = 1; grant <= 64; ++grant) {
		Machine native(image, false), scalar(image, true);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		native.cpu.prepareSystemNativeCode();
		require(romCode(native, 0).compiledEntry(native.rom.textAddress)
			&& romCode(native, 1).compiledEntry(native.rom.textAddress + 16u * INSTRUCTION_BYTES),
			"caller and VARARG callee entries are compiled before the fixture runs");
#endif
		for (auto* machine : {&native, &scalar}) {
			auto& cpu = machine->cpu;
			cpu.luaHeap().setCollectionTarget(cpu.luaHeap().capacity());
			require(cpu.run(BC_CYCLES[u8(Bc::CLOSURE)]) == RunResult::Yielded
				&& cpu.instructionBudgetRemaining == 0 && valueTagIsLuaFunction(valueTag(cpu.readFrameRegister(0, 10))),
				"the setup makes the function and stops before the caller");
			int supplied = 0, remaining = 0;
			RunResult result = RunResult::Yielded;
			while (result == RunResult::Yielded && supplied <= work + grant) {
				supplied += grant;
				remaining += grant;
				if (remaining <= 0) continue;
				result = cpu.run(remaining);
				remaining = cpu.instructionBudgetRemaining;
			}
			require(result == RunResult::Halted && supplied - remaining == work,
				"each independent funding schedule completes the same finite work with exact total charges");
			const auto& frame = *cpu.rootThread()->currentFrame;
			require(cpu.activeThread()->frameDepth() == 1 && cpu.readFramePc(0) == machine->rom.textAddress + 5u * INSTRUCTION_BYTES
				&& frame.registers.get(0) == valueInteger(1),
				"CALL, open VARARG and RET publish the requested result");
		}
	}
}

}

int main(int argc, char** argv) {
	try {
		if (argc != 2) throw std::runtime_error("expected a scenario");
		const std::string_view scenario(argv[1]);
		if (scenario == "allocate") exactGrant(false);
		else if (scenario == "store") exactGrant(true);
		else if (scenario == "sweep") exactGrantSweep(false);
		else if (scenario == "sweep-scalar-control") exactGrantSweep(true);
		else if (scenario == "call-vararg-sweep") exactCallVarargSweep();
		else if (scenario == "template-record") templateRecordGrant(false);
		else if (scenario == "template-record-assist") templateRecordGrant(true);
		else if (scenario == "irq-short") irqAfterNativeMmioBeforeShortSuccessor();
		else if (scenario == "nmi-short") nmiAfterShortGrant();
		else if (scenario == "rewrite-short") rewriteAndObserveAfterShortGrant();
		else throw std::runtime_error("unknown scenario");
		return 0;
	} catch (const std::exception& error) {
		std::fprintf(stderr, "FAIL: %s\n", error.what());
		return 1;
	}
}
