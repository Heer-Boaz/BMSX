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
		  memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes),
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
	auto& functions = machine.cpu.rootThread()->frameAtDepth(0)->executionImage->romFunctions;
	return *functions.prepared[static_cast<size_t>(functions.versionIndex(machine.rom.functionAddresses[function]))];
}

void waitForNativeEntries(Machine& machine, u32 base, std::initializer_list<u32> offsets) {
	const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(2);
	for (;;) {
		const auto* code = machine.cpu.rootThread()->frameAtDepth(0)->code;
		bool ready = code != nullptr;
		for (u32 offset : offsets) {
			if (!ready) break;
			ready = code->compiledEntry(base + offset * INSTRUCTION_BYTES) != nullptr;
		}
		if (ready) return;
		require(std::chrono::steady_clock::now() < deadline, "native entries must actually be published");
		machine.cpu.runUntilDepth(0, 4000);
		if (machine.cpu.activeThread()->frameDepth() > 1) machine.cpu.runUntilDepth(1, 100);
		std::this_thread::yield();
	}
}
#endif

void exactGrant(bool store) {
	constexpr u32 address = DYNAMIC_RAM_BASE + 0x20000u;
	constexpr u32 bssByteCount = address - DYNAMIC_RAM_BASE + sizeof(u32);
	for (int grant : {2, 4, 6, 8}) {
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
			auto& frame = *cpu.rootThread()->frameAtDepth(0);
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
			require(cpu.runUntilDepth(0, grant) == RunResult::Yielded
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

void divisionBudget(bool skip) {
	require(BC_CYCLES[u8(Bc::DIVVV)] == 32 && BC_CYCLES[u8(Bc::IDIVVV)] == 33,
		"division charges include the uniform supply cycle");
	{
		test::Blua32TestImage image;
		image.text.resize(7u * INSTRUCTION_BYTES);
		constexpr int quotient = 0, floor = 1;
		u32 word = 0;
		if (skip) writeABC(image.text, word++, Bc::NEVV, 0, 4, 4);
		else writeAD(image.text, word++, Bc::MOV, 2, 3);
		const u32 divWord = word;
		writeABC(image.text, word++, Bc::DIVVV, 0, 4, 5);
		const u32 second = word;
		if (skip) writeABC(image.text, word++, Bc::NEVV, 0, 4, 4);
		const u32 floorWord = word;
		writeABC(image.text, word++, Bc::IDIVVV, 1, 4, 5);
		const u32 markerWord = word;
		if (!skip) writeAD(image.text, word++, Bc::KBOOL, 2, 1);
		const u32 jumpWord = word;
		writeAJ(image.text, word, Bc::JMP, 0, -static_cast<int>(word + 1u));
		++word;
		image.functions = {{.firstWord = 0, .wordCount = word, .maxStack = 6}};
		Machine native(image, false), scalar(image, true);
		for (auto* machine : {&native, &scalar}) {
			auto* frame = machine->cpu.rootThread()->frameAtDepth(0);
			frame->registers.set(3, valueInteger(9)); frame->registers.set(4, valueInteger(-7)); frame->registers.set(5, valueInteger(3));
			machine->cpu.runUntilDepth(0, skip ? 600 : 7100);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			if (machine == &native) waitForNativeEntries(*machine, machine->rom.textAddress, {0});
#endif
		}
		const std::array<u32, 6> boundaries{0, divWord, floorWord, markerWord, jumpWord, 0};
		const std::array<int, 5> charges{BC_CYCLES[u8(Bc::MOV)], BC_CYCLES[u8(Bc::DIVVV)], BC_CYCLES[u8(Bc::IDIVVV)],
			BC_CYCLES[u8(Bc::KBOOL)], BC_CYCLES[u8(Bc::JMP)]};
		for (int grant = 0; grant <= (skip ? 6 : 71); ++grant) {
			for (auto* machine : {&native, &scalar}) {
				machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID,
					machine->rom.functionAddresses[0], machine->rom.textAddress);
				auto* frame = machine->cpu.rootThread()->frameAtDepth(0);
				frame->registers.set(quotient, valueNil()); frame->registers.set(floor, valueNil()); frame->registers.set(2, valueNil());
				require(machine->cpu.runUntilDepth(0, grant) == RunResult::Yielded, "division loop yields at its next admission boundary");
				if (skip) {
					// NEVV, NEVV, JMP: a skipped division has no execution charge.
					const std::array<int, 3> skippedCharges{BC_CYCLES[u8(Bc::NEVV)], BC_CYCLES[u8(Bc::NEVV)], BC_CYCLES[u8(Bc::JMP)]};
					int remaining = grant, completed = 0;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
					// The native loop is one statically bounded group.
					if (machine == &native) {
						if (grant > 0) for (const int charge : skippedCharges) { remaining -= charge; ++completed; }
					} else
#endif
						while (remaining > 0) remaining -= skippedCharges[completed++];
					const std::array<u32, 4> skippedBoundaries{0, second, jumpWord, 0};
					require(machine->cpu.instructionBudgetRemaining == remaining,
						"a skipped division has no execution charge");
					require(frame->readControl(bmsx::FrameField::Pc) == machine->rom.textAddress + skippedBoundaries[completed] * INSTRUCTION_BYTES,
						"a comparison skips the complete division instruction");
					require(isNil(frame->registers.get(quotient)) && isNil(frame->registers.get(floor)),
						"skipped divisions do not write destinations");
				} else {
					int remaining = grant, completed = 0;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
					if (machine == &native) {
						if (grant > 0) { remaining -= 71; completed = 5; }
					} else
#endif
						while (remaining > 0) remaining -= charges[completed++];
					require(machine->cpu.instructionBudgetRemaining == remaining, "each admitted division keeps its complete fixed charge and debt");
					require(frame->readControl(bmsx::FrameField::Pc) == machine->rom.textAddress + boundaries[completed] * INSTRUCTION_BYTES,
						"division debt stops at the executor's next bounded admission point");
					require(frame->registers.get(quotient) == (completed >= 2 ? valueFloat(-7.0f / 3.0f) : valueNil()), "DIV writes only after admission");
					require(frame->registers.get(floor) == (completed >= 3 ? valueInteger(-3) : valueNil()), "FLOORDIV writes only after admission");
					const auto marker = frame->registers.get(2);
					// KBOOL writes a tag, not a canonicalized copy of the preceding MOV payload.
					require(completed >= 4 ? valueTag(marker) == ValueTag::True
						: completed >= 1 ? marker == valueInteger(9) : isNil(marker),
						"the successor marker is not published early");
				}
			}
		}
		if (skip) return;
		const float inf = std::numeric_limits<float>::infinity(), nan = std::numeric_limits<float>::quiet_NaN();
		const std::array<std::array<float, 4>, 4> cases{{{-0.0, 3.0, -0.0, -0.0}, {1.0, 0.0, inf, inf}, {0.0, 0.0, nan, nan}, {inf, -2.0, -inf, -inf}}};
		for (const auto& values : cases) for (auto* machine : {&native, &scalar}) {
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID,
				machine->rom.functionAddresses[0], machine->rom.textAddress);
			auto* frame = machine->cpu.rootThread()->frameAtDepth(0);
			frame->registers.set(4, valueFloat(values[0])); frame->registers.set(5, valueFloat(values[1]));
			require(machine->cpu.runUntilDepth(0, 71) == RunResult::Yielded && machine->cpu.instructionBudgetRemaining == 0,
				"nonfinite and signed-zero operands keep the same fixed division budget");
			require(frame->readControl(bmsx::FrameField::Pc) == machine->rom.textAddress, "nonfinite results finish the complete generated loop");
			require(frame->registers.get(quotient) == valueFloat(values[2]) && frame->registers.get(floor) == valueFloat(values[3]),
				"division retains NaN, infinity and signed-zero semantics");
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
			auto& frame = *cpu.rootThread()->frameAtDepth(0);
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
			require(cpu.runUntilDepth(0, grant) == RunResult::Yielded
				&& cpu.instructionBudgetRemaining == remaining,
				"the original offer retains its own full opcode charges, including bounded debt");
			const u32 expectedPc = machine->rom.textAddress + (completed % 6) * INSTRUCTION_BYTES;
			require(cpu.readFramePc(0) == expectedPc && frame.readWindow(FrameField::Top) == 6,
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
			auto& frame = *cpu.rootThread()->frameAtDepth(0);
			frame.registers.set(0, valueInteger(19));
			frame.registers.set(1, valueInteger(7));
			frame.registers.set(2, valueInteger(27));
			frame.registers.set(4, valueInteger(IO_IRQ_MASK));
			frame.registers.set(5, valueInteger(IRQ_GPU));
			frame.setTop(6);
			machine->irq.raise(IRQ_GPU);
			const int handlerReturns = (grant - storeCycles + returnCycles - 1) / returnCycles;
			require(cpu.runUntilDepth(0, grant) == RunResult::Yielded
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
			require(cpu.runUntilDepth(0, grant) == RunResult::Yielded, "the original offer publishes a resumable state");
			auto& frame = *cpu.rootThread()->frameAtDepth(0);
			const u32 pc = cpu.readFramePc(0), cause = cpu.readCauseWord(), epc = cpu.readEpcWord();
			const int top = frame.readWindow(FrameField::Top);
			const std::array registers{frame.registers.get(0), frame.registers.get(1), frame.registers.get(2)};
			cpu.requestNonMaskableInterrupt();
			require(cpu.enterPendingInterrupt() && cpu.readEpcWord() == pc && cpu.activeThread()->frameDepth() == 2,
				"NMI captures this backend's published continuation without advancing it");
			require(cpu.runUntilDepth(0, BC_CYCLES[u8(Bc::RFE)]) == RunResult::Yielded
				&& cpu.instructionBudgetRemaining == 0 && cpu.activeThread()->frameDepth() == 1
				&& cpu.readFramePc(0) == pc && frame.readWindow(FrameField::Top) == top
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
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 4}};
	for (const bool restore : {false, true}) {
		Machine native(image, false), scalar(image, true);
		int seenNative = 0, seenScalar = 0;
		for (auto* machine : {&native, &scalar}) {
			test::installRamFunction(machine->memory, image.text, 4, {.maxStack = 4});
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, test::TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
			for (int n = 0; n < 30; ++n) machine->cpu.runUntilDepth(0, 128);
			auto* frame = machine->cpu.activeThread()->frameAtDepth(0);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			if (machine == &native) {
				waitForNativeEntries(*machine, DYNAMIC_RAM_BASE, {0});
				require(frame->code && frame->code->compiledEntry(DYNAMIC_RAM_BASE),
					"short rewrite test begins in published RAM code");
			}
#endif
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, test::TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
		}
		require(test::runFixedOffer(native.cpu, scalar.cpu, 1) == RunResult::Yielded,
			"the first bounded grant publishes a settled frontier");
		for (auto* machine : {&native, &scalar}) {
			if (restore) machine->cpu.restoreRuntimeState(machine->cpu.captureRuntimeState());
			// An explicit restart is a published CPU mutation. Rewriting and
			// adding an observer must see this state regardless of where a
			// previous optimized group ended.
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, test::TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
			std::array<u8, INSTRUCTION_BYTES> replacement{};
			writeAD(replacement, 0, Bc::KSMI, 1, 1);
			machine->memory.writeBytes(DYNAMIC_RAM_BASE + INSTRUCTION_BYTES, replacement.data(), replacement.size());
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			if (machine == &native && !restore) {
				const auto* code = machine->cpu.activeThread()->frameAtDepth(0)->code;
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
		const int loopCycles = 2 * BC_CYCLES[u8(Bc::KSMI)] + BC_CYCLES[u8(Bc::MOV)] + BC_CYCLES[u8(Bc::JMP)];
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
			require(cpu.runUntilDepth(0, BC_CYCLES[u8(Bc::CLOSURE)]) == RunResult::Yielded
				&& cpu.instructionBudgetRemaining == 0 && valueIsClosure(cpu.readFrameRegister(0, 10)),
				"the setup creates exactly one closure and stops before the caller");
			int supplied = 0, remaining = 0;
			RunResult result = RunResult::Yielded;
			while (result == RunResult::Yielded && supplied <= work + grant) {
				supplied += grant;
				remaining += grant;
				if (remaining <= 0) continue;
				result = cpu.runUntilDepth(0, remaining);
				remaining = cpu.instructionBudgetRemaining;
			}
			require(result == RunResult::Halted && supplied - remaining == work,
				"each independent funding schedule completes the same finite work with exact total charges");
			const auto& frame = *cpu.rootThread()->frameAtDepth(0);
			require(cpu.activeThread()->frameDepth() == 1 && cpu.readFramePc(0) == machine->rom.textAddress + 5u * INSTRUCTION_BYTES
				&& frame.readWindow(FrameField::Top) == 1 && frame.registers.get(0) == valueInteger(1),
				"CALL, open VARARG and RET publish the requested result and reset the live extent");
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
		else if (scenario == "division-budget") { divisionBudget(false); divisionBudget(true); }
		else if (scenario == "sweep") exactGrantSweep(false);
		else if (scenario == "sweep-scalar-control") exactGrantSweep(true);
		else if (scenario == "call-vararg-sweep") exactCallVarargSweep();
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
