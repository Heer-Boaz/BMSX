#include "machine/cpu/upvalue.h"
#include "support/cpu_execution_parity.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/value_storage.h"
#include "machine/devices/irq/controller.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/bytecode_writer.h"

#include <algorithm>
#include <iostream>
#include <stdexcept>
#include <unordered_set>

namespace {
using namespace bmsx;
void require(bool condition, const char* message) { if (!condition) throw std::runtime_error(message); }

test::Blua32TestImage program() {
	test::Blua32TestImage image;
	image.text.resize(5 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::CLOSURE, 1, 0);
	writeAD(image.text, 1, Bc::HALT, 0, 0);
	// Resumed, the function leaves the scope of r0 (closing its capture, LuaJIT UCLO) and returns.
	writeAJ(image.text, 2, Bc::JMP, 1, 0);
	writeAD(image.text, 3, Bc::RET, 0, 1);
	writeAD(image.text, 4, Bc::RET, 0, 1);
	image.functions = {{.firstWord=0, .wordCount=4, .maxStack=8},
		{.firstWord=4, .wordCount=1, .maxStack=1, .staticClosure=false, .upvalues={{true, 0}}}};
	image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	return image;
}
struct Machine {
	test::Blua32TestRom rom{test::encodeBlua32TestRom(RomImageDomain::System, program())};
	Memory memory{MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes};
	IrqController irq{memory};
	ExecutionAddressSpace addresses{memory};
	CPU cpu{memory, irq, addresses};
	Machine() { cpu.reset(); require(cpu.run(1000) == RunResult::Halted, "fixture reaches HALT"); }
};

void checkReferences(CPU& cpu) {
	cpu.gcHeap().visitObjectRecords(&cpu, [](void* context, u32 address) {
		auto& cpu = *static_cast<CPU*>(context);
		auto& heap = cpu.gcHeap();
		switch (cpu.memory().readRamRecordByte(address)) {
			case static_cast<u8>(ValueTag::Table):
				require(heap.tableRecordAddress(address) == address, "an issued table is decoded by its RAM header");
				break;
			case static_cast<u8>(ValueTag::Closure):
				require(heap.closureRecordAddress(address) == address, "an issued closure is decoded by its RAM header");
				break;
			case UPVALUE_RECORD_KIND:
				require(heap.cellRecordAddress(address) == address, "an issued cell is decoded by its RAM header");
				break;
			case THREAD_RECORD_KIND:
				require(heap.threadRecordAddress(address) == address, "an issued Thread is decoded by its RAM header");
				break;
		}
	});
}

void liveReferencesAndReclamation() {
	Machine machine; auto& cpu = machine.cpu; auto& frame = *cpu.rootThread()->currentFrame;
	static_assert(sizeof(decltype(cpu.rootThread()->address)) == sizeof(u32));
	const Value captured = frame.registers.get(1);
	auto closure = asClosure(captured);
	const u32 cell = ClosureRecord::captureAddress(cpu.memory(), closure, 0);
	require(valuePayload(captured) == closure, "the register contains the raw closure address");
	require(cpu.gcHeap().closureRecordAddress(cell) == 0u, "a cell address cannot resolve to a closure");
	checkReferences(cpu);
	auto roots = cpu.createTable(512);
	frame.registers.set(0,valueTable(roots.address())); frame.setTop(static_cast<bmsx::i32>(2));
	ValueStorage slots(400);
	for (size_t i = 0; i < slots.capacity(); ++i) {
		auto table = cpu.createTable(); roots.setInteger(static_cast<int>(i + 1), valueTable(table.address()));
		slots.slots()[i] = valueTable(table.address());
	}
	cpu.collectHeap();
	for (size_t i = 0; i < slots.capacity(); ++i)
		require(cpu.gcHeap().tableRecordAddress(valuePayload(slots.slots()[i])) == valuePayload(roots.getInteger(static_cast<int>(i + 1))), "32-bit payloads survive allocation growth and collection");
	checkReferences(cpu);
	const auto dead = cpu.createTable().address();
	const auto occupied = cpu.heapAllocator().occupiedBytes();
	cpu.collectHeap();
	require(cpu.gcHeap().tableRecordAddress(dead) == 0u && cpu.heapAllocator().occupiedBytes() < occupied,
		"an unrooted table is reclaimed and releases heap space");
}

void restoreRebindsWithoutRetainingDiscardedFutures() {
	Machine machine; auto& cpu = machine.cpu;
	auto& frame = *cpu.rootThread()->currentFrame;
	auto roots = cpu.createTable(4); frame.registers.set(0,valueTable(roots.address())); frame.setTop(static_cast<bmsx::i32>(2));
	for (int i = 1; i <= 4; ++i) roots.setInteger(i, valueTable(cpu.createTable().address()));
	// Leave holes before saving, then consume them on a discarded timeline.
	cpu.createTable();
	cpu.createTable();
	cpu.collectHeap();
	const auto saved = cpu.captureRuntimeState();
	const auto ram = cpu.memory().captureSaveState();
	const u32 rootsRef = roots.address();
	const Value fourth = roots.getInteger(4);
	for (int iteration = 0; iteration < 64; ++iteration) {
		std::array<u32, 12> future{};
		for (auto& address : future) address = cpu.createTable().address();
		cpu.memory().restoreSaveState(ram);
		cpu.restoreRuntimeState(saved);
		const Value restoredRoots = cpu.rootThread()->currentFrame->registers.get(0);
		require(valuePayload(restoredRoots) == rootsRef &&
			asTable(restoredRoots, cpu.gcHeap()).getInteger(4) == fourth,
			"raw reference words still bind the restored table and its entries");
		for (const u32 address : future) require(cpu.gcHeap().tableRecordAddress(address) == 0u, "discarded addresses have no issued Table header");
		checkReferences(cpu);
		const auto restored = cpu.captureRuntimeState();
		require(saved == restored,
			"restore preserves physical record identities");
		auto first = cpu.createTable();
		auto second = cpu.createTable();
		require(first.address() == future[0] && second.address() == future[1],
			"the allocator resumes its physical free chain from the RAM image");
		cpu.memory().restoreSaveState(ram);
		cpu.restoreRuntimeState(saved);
	}
}

void incrementalRestore() {
	Machine machine; auto& cpu = machine.cpu; auto& frame = *cpu.rootThread()->currentFrame;
	auto roots = cpu.createTable(1024); frame.registers.set(0,valueTable(roots.address())); frame.setTop(static_cast<bmsx::i32>(2));
	for (int i = 1; i <= 1000; ++i) {
		roots.setInteger(i, valueTable(cpu.createTable(1, 1).address()));
		auto dead = cpu.createTable(1); dead.setInteger(1, valueTable(cpu.createTable().address()));
	}
	std::unordered_set<GcPhase> phases;
	for (int step = 0; step < 1000; ++step) {
		cpu.gcHeap().step(valueNil(), valueNil(), valueNil()); checkReferences(cpu);
		const auto saved = cpu.captureRuntimeState(); phases.insert(cpu.gcHeap().phase());
		cpu.restoreRuntimeState(saved); checkReferences(cpu);
		const auto restored = cpu.captureRuntimeState();
		require(saved == restored,
			"restoring a partial collection preserves CPU latches");
		if (!cpu.gcHeap().active()) break;
	}
	for (auto phase : {GcPhase::Mark, GcPhase::Atomic, GcPhase::Sweep, GcPhase::Pause})
		require(phases.contains(phase), "reference test traverses marking and retirement");
}

void builtinIdentitiesStayOutsideTheGcHeap() {
	Machine machine; auto& cpu = machine.cpu; auto& frame = *cpu.rootThread()->currentFrame;
	auto functions = cpu.createTable(BUILTIN_FUNCTION_COUNT);
	frame.registers.set(0,valueTable(functions.address())); frame.setTop(static_cast<bmsx::i32>(2));
	const auto before = test::allocatedObjectRecords(cpu);
	for (size_t i = 0; i < BUILTIN_FUNCTION_COUNT; ++i)
		functions.setInteger(static_cast<int>(i + 1), cpu.createBuiltinFunction(static_cast<BuiltinFunctionId>(i)));
	const auto after = test::allocatedObjectRecords(cpu);
	require(before == after, "builtin functions have CPU-owned ids, not GC registrations");
	cpu.restoreRuntimeState(cpu.captureRuntimeState());
	functions = asTable(cpu.rootThread()->currentFrame->registers.get(0),cpu.gcHeap());
	for (size_t i = 0; i < BUILTIN_FUNCTION_COUNT; ++i)
		require(asBuiltinFunctionId(functions.getInteger(static_cast<int>(i + 1))) == static_cast<BuiltinFunctionId>(i),
			"builtin ids survive restore including zero");
}

void escapedCaptureFollowsStackAndRewind() {
	Machine machine; auto& cpu = machine.cpu; auto& heap = cpu.gcHeap();
	auto& frame = *cpu.rootThread()->currentFrame;
	auto closure = asClosure(frame.registers.get(1));
	const u32 key = cpu.stringPool().intern("saved_capture");
	cpu.setGlobalByKey(key, frame.registers.get(1));
	const u32 address = ClosureRecord::captureAddress(cpu.memory(), closure, 0);
	auto& memory = machine.memory;
	const auto openSnapshot = cpu.captureRuntimeState();
	const auto openRam = memory.captureSaveState();
	const size_t oldCapacity = frame.thread->stackCapacity;
	frame.thread->resizeStack(80);
	frame.registers.set(0, valueFloatBits(0xffa12345u));
	require(cpu.readClosureUpvalue(closure, 0) == valueFloatBits(0xffa12345u),
		"the open capture reads its local after growth");
	frame.thread->resizeStack(oldCapacity);
	Upvalue::store(heap, address, valueFloatBits(0x80000000u));
	require(frame.registers.get(0) == valueFloatBits(0x80000000u), "after shrinking the stack, writing the capture changes the local");
	frame.registers.set(0, valueFloatBits(0xffa12345u));
	cpu.clearHaltUntilIrq();
	require(cpu.run(100) == RunResult::Halted && cpu.getFrameDepth() == 0, "the resumed function returns");
	require(cpu.readClosureUpvalue(closure, 0) == valueFloatBits(0xffa12345u),
		"the escaped variable keeps the exact Float bits after its scope closes");
	const auto saved = cpu.captureRuntimeState();
	const auto ram = memory.captureSaveState();
	Upvalue::store(heap, address, valueFloatBits(0x80000000u));
	require(cpu.readClosureUpvalue(closure, 0) == valueFloatBits(0x80000000u), "closed capture reads the physical word");
	// Restoring the closed checkpoint must not close the discarded frame
	// into the same cell of the already-installed RAM image.
	memory.restoreSaveState(openRam);
	cpu.restoreRuntimeState(openSnapshot);
	cpu.rootThread()->currentFrame->registers.set(0, valueInteger(44));
	require(cpu.readClosureUpvalue(closure, 0) == valueInteger(44), "own rewind reinstates the live alias");
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(saved);
	closure = asClosure(cpu.getGlobalByKey(key));
	require(cpu.readClosureUpvalue(closure, 0) == valueFloatBits(0xffa12345u),
		"restore retains the captured Lua value");
	cpu.collectHeap();
	const auto occupied = cpu.heapAllocator().occupiedBytes();
	cpu.setGlobalByKey(key, valueNil());
	cpu.collectHeap();
	require(cpu.heapAllocator().occupiedBytes() < occupied, "dropping the last owner releases storage");
}

void droppingClosurePreservesLiveLocal() {
	Machine machine;
	auto& cpu = machine.cpu;
	auto& frame = *cpu.rootThread()->currentFrame;
	auto local = cpu.createTable(); local.setInteger(1, valueInteger(73));
	frame.registers.set(0, valueTable(local.address())); frame.registers.set(1, valueNil());
	cpu.collectHeap();
	require(asTable(frame.registers.get(0), cpu.gcHeap()).getInteger(1) == valueInteger(73), "a still-live local outlives the discarded closure");
	frame.registers.set(0, valueNil()); cpu.collectHeap();
	require(!cpu.gcHeap().tableRecordAddress(local.address()), "the released local can be collected");
}

void sweepResumesAfterPublishingAndRestoring() {
	Machine machine;
	auto& cpu = machine.cpu;
	auto& gc = cpu.gcHeap();
	// Older garbage keeps the sweep in progress past one allocation's assist.
	for (int i = 0; i < 64; ++i) cpu.createTable();
	const u32 dead = cpu.createTable().address();
	auto keep = cpu.createTable();
	cpu.rootThread()->currentFrame->registers.set(0, valueTable(keep.address()));
	while (gc.phase() != GcPhase::Sweep) gc.step(valueNil(), valueNil(), valueNil());

	require(gc.step(valueNil(), valueNil(), valueNil(), 0, false, 1) == 1
		&& gc.tableRecordAddress(dead) == dead, "one step stops after the newest retained record");

	const auto oldRam = cpu.memory().captureSaveState();
	const auto oldState = cpu.captureRuntimeState();
	const auto finish = [&] {
		const auto fresh = cpu.createTable().address();
		require(gc.step(valueNil(), valueNil(), valueNil(), 0, false, 1) == 1
			&& gc.tableRecordAddress(dead) == 0u, "a new head does not disturb the suspended sweep cursor");
		while (gc.active()) gc.step(valueNil(), valueNil(), valueNil());
		require(gc.tableRecordAddress(fresh) == fresh && gc.tableRecordAddress(keep.address()) == keep.address(),
			"a surviving predecessor and a new allocation both remain in the inventory");
		return fresh;
	};
	const u32 fresh = finish();
	const auto finishedRam = cpu.memory().captureSaveState();
	cpu.memory().restoreSaveState(oldRam);
	cpu.restoreRuntimeState(oldState);
	require(finish() == fresh && cpu.memory().captureSaveState().ram == finishedRam.ram,
		"restoring RAM resumes reclamation with the same allocation order and result");
}

void isolatedHeaps() {
	Machine first, second;
	auto a = first.cpu.createTable(); auto b = second.cpu.createTable();
	a.setInteger(1, valueInteger(73));
	b.setInteger(1, valueInteger(85));
	require(a.getInteger(1) == valueInteger(73) && b.getInteger(1) == valueInteger(85),
		"each CPU sees only its own table writes");
}
}
int main() {
	try {
		liveReferencesAndReclamation(); restoreRebindsWithoutRetainingDiscardedFutures(); incrementalRestore();
		builtinIdentitiesStayOutsideTheGcHeap(); escapedCaptureFollowsStackAndRewind(); droppingClosurePreservesLiveLocal();
		sweepResumesAfterPublishingAndRestoring(); isolatedHeaps();
		std::cout << "heap reference tests passed\n";
		return 0;
	} catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
