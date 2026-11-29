#include "support/stock_thread.h"
#include "support/table_key_reference.h"
#include "support/firmware_heap_layout.h"
#include "common/endian.h"
#include "support/string_pool_reference.h"
#include "support/lua_heap_reference.h"
#include "support/heap_allocator_reference.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/errors.h"
#include "machine/cpu/thread_record.h"
#include "support/stock_upvalue.h"
#include "machine/devices/irq/controller.h"
#include "spec/bmsx/model.h"
#include "support/gc_heap_reference.h"
#include "support/blua32_test_rom.h"
#include "support/closure_fixture.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/managed_fixture.h"
#include "support/thread_allocation_reference.h"
#include "support/table_allocation_reference.h"
#include "support/upvalue_store_reference.h"
#include "support/global_bank_reference.h"

#include <array>
#include <iostream>
#include <stdexcept>
#include <string_view>
#include <vector>

using bmsx::test::NativeGlobalBankReference;

namespace {
using namespace bmsx;
void require(bool condition, const char* message) { if (!condition) throw std::runtime_error(message); }

test::Blua32TestImage image(OpCode operation = OpCode::HALT, bool wide = false) {
	test::Blua32TestImage result;
	result.text.resize(MAPPED_PAGE_BYTE_SIZE);
	u32 word = 0;
	if (wide) writeInstruction(result.text, word++, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(result.text, word++, static_cast<u8>(operation), 0,
		1, 1);
	writeInstruction(result.text, word++, static_cast<u8>(OpCode::KSMI), 7, 0, 37);
	writeInstruction(result.text, word++, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	result.functions = {{.firstWord=0, .wordCount=word, .maxStack=8}};
	result.constants = {std::monostate{}, 12, std::string("ROM text does not own guest text bytes")};
	result.systemGlobalNames = {"system", "system"};
	result.globalNames = {"global", "global"};
	return result;
}

struct Machine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	Machine(const test::Blua32TestImage& source, bool scalar = false)
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, source)),
		memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes),
		irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		test::seedManagedFixture(cpu, addresses);
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0});
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		else cpu.prepareSystemNativeCode();
#endif
	}
};

// Thread232 (80-byte header, 40 Value bytes and two 56-byte frame records)
// + a 4-byte String binding, 17 machine Strings charged 697 bytes
// and two registered globals with a 16-byte image map. Both lookup indexes
// are uncharged. The collector visits allocated objects and intern buckets.
constexpr int bootBytes = 232 + 4 + 697 + 16 + 2 * 9;
// Two Thread traces of its header and one active frame, an atomic trace
// that also clears eight Value slots, two remark visits and a sweep visit.
constexpr int bootCollectionWork = 2 * (20 + 14) + (20 + 14 + 10) + 2 + 1 + 6 + 2 * 17 + 32;

void stringMarkWorkSurvivesCheckpoint() {
	Machine machine(image()); auto& cpu = machine.cpu;
	bmsx::test::StringPoolReference strings(cpu);
	const auto first = strings.intern("mark-work-before-checkpoint");
	const auto second = strings.intern("mark-work-after-checkpoint");
	const auto workOffset = bmsx::HeapAllocator(cpu.memory()).managementOffset() + HEAP_STRING_MARK_WORK_OFFSET;

	strings.beginReachabilityEpoch();
	strings.markReachable(first);
	strings.markReachable(first);
	require(machine.memory.readRamRecordWord(workOffset) == 1u, "only a newly reached String contributes work");
	const auto state = cpu.captureRuntimeState();
	const auto ram = machine.memory.captureSaveState();

	require(strings.takeMarkWork() == 1u, "first mark is charged once");
	strings.markReachable(second);
	require(strings.takeMarkWork() == 1u && strings.takeMarkWork() == 0u, "later work is consumed independently");

	machine.memory.restoreSaveState(ram); cpu.restoreRuntimeState(state);
	require(strings.takeMarkWork() == 1u, "restoring the mark also restores unconsumed work");
	strings.markReachable(first);
	require(strings.takeMarkWork() == 0u, "the restored String is already marked");
	strings.markReachable(second);
	require(machine.memory.readRamRecordWord(workOffset) == 1u, "a mark beyond the checkpoint is undone");
	strings.resumeMarkWork(0u);
	require(strings.takeMarkWork() == 0u, "returning zero work replaces a previous latch value");
	strings.resumeMarkWork(1u);
	require(strings.takeMarkWork() == 1u, "borrowed work can be returned and consumed once");
}

void allocationAdmissionUsesLogicalBytes() {
	Machine machine(image()); auto& cpu = machine.cpu;
	const size_t logical = bmsx::LuaHeap(cpu).usedBytes();
	const u32 physical = bmsx::HeapAllocator(cpu.memory()).occupiedBytes();
	constexpr u32 logicalCharge = (32 + 2 * 5 + 4 * 10) + (32 + 512 * 5);
	bmsx::LuaHeap(cpu).setCollectionTarget(static_cast<u32>(logical) + logicalCharge);
	cpu.instructionBudgetRemaining = 23;
	const auto hash = bmsx::test::allocateTableReference(cpu, 2, 3);
	const auto array = bmsx::test::allocateTableReference(cpu, 512, 0);
	require(cpu.instructionBudgetRemaining == 23, "the allocations fit at the exact logical threshold");
	require(bmsx::LuaHeap(cpu).usedBytes() == logical + logicalCharge, "chunk overhead is not charged to the language budget");
	const bmsx::HeapAllocator arena(cpu.memory());
	const auto hashBytes = arena.allocationBytes(hash.address() - bmsx::test::GC_OBJECT_PREFIX) + arena.allocationBytes(hash.hashAddress()) + arena.allocationBytes(hash.arrayAddress());
	const auto arrayBytes = arena.allocationBytes(array.address() - bmsx::test::GC_OBJECT_PREFIX) + arena.allocationBytes(array.arrayAddress());
	require(arena.occupiedBytes() == physical + hashBytes + arrayBytes && hashBytes + arrayBytes > logicalCharge,
		"physical diagnostics add the live chunks, including allocator overhead");
	bmsx::test::GcHeap(cpu).collect();
	require(bmsx::LuaHeap(cpu).usedBytes() == logical && bmsx::HeapAllocator(cpu.memory()).occupiedBytes() == physical,
		"reclamation returns the corresponding charges to both measurements");
}

void tableReplacementAdmitsOnlyItsLogicalIncrease() {
	for (const bool packArrayIntoHash : {false, true}) {
		Machine machine(image()); auto& cpu = machine.cpu;
		auto table = packArrayIntoHash ? bmsx::test::allocateTableReference(cpu, 8, 0) : bmsx::test::allocateTableReference(cpu, 1, 0);
		auto& frame = *cpu.rootThread()->currentFrame;
		frame.registers.set(0, valueTable(table.address())); frame.setTop(1);
		const int residentKey = packArrayIntoHash ? 8 : 1, trigger = packArrayIntoHash ? 9 : 2;
		table.setInteger(residentKey, valueInteger(100 + residentKey));
		const auto logical = bmsx::LuaHeap(cpu).usedBytes();
		bmsx::HeapAllocator arena(cpu.memory());
		const auto physical = arena.occupiedBytes();
		const auto oldStorage = arena.allocationBytes(table.arrayAddress());
		const auto target = logical + (packArrayIntoHash ? 0u : 5u);
		bmsx::LuaHeap(cpu).setCollectionTarget(target);
		table.setInteger(trigger, valueInteger(73));
		require(bmsx::LuaHeap(cpu).collectionTarget() == target && !bmsx::test::GcHeap(cpu).active(),
			"a resize at the exact growth threshold must not assist collection for the outgoing layout");
		require(bmsx::LuaHeap(cpu).usedBytes() == (packArrayIntoHash ? logical - 20u : logical + 5u),
			"the budget commits the resulting capacities only");
		const auto newStorage = arena.allocationBytes(packArrayIntoHash ? table.hashAddress() : table.arrayAddress());
		require(arena.occupiedBytes() == physical - oldStorage + newStorage,
			"the owner physically retires the old layout");
		require(table.getInteger(residentKey) == valueInteger(100 + residentKey), "redistribution preserves the existing mapping");
		require(table.getInteger(trigger) == valueInteger(73), "the triggering mapping is written once");
	}
}

void tableBackingRecoveryRetriesEachEpoch() {
	enum class Pressure { Reclaimable, Floating, Unavailable, Explicit };
	for (const auto pressure : {Pressure::Reclaimable, Pressure::Floating, Pressure::Unavailable, Pressure::Explicit}) {
		Machine machine(image()); auto& cpu = machine.cpu;
		auto gc = bmsx::test::GcHeap(cpu); bmsx::HeapAllocator arena(cpu.memory());
		auto table = bmsx::test::allocateTableReference(cpu, 512, 0);
		auto& frame = *cpu.rootThread()->currentFrame;
		frame.registers.set(0, valueTable(table.address())); frame.setTop(1);
		for (int key = 1; key <= 512; ++key) table.setInteger(key, valueInteger(key));
		const u32 garbage = pressure != Pressure::Unavailable ? bmsx::test::allocateTableReference(cpu, 1024, 0).address() : 0u;
		const u32 spare = arena.allocate(4088u, true);
		require(spare != 0u, "the pressure fixture reserves a live chunk");
		while (arena.allocate(4088u, true) != 0u) {}
		arena.free(spare);
		require(arena.allocate(5 * 1024, true) == 0u && bmsx::LuaHeap(cpu).usedBytes() + 2560u < bmsx::LuaHeap(cpu).capacity(),
			"the replacement is admitted logically but its physical chunk cannot fit");

		const u8 white = gc.white();
		const Value initialRoot = pressure == Pressure::Floating || pressure == Pressure::Explicit ? valueTable(garbage) : valueNil();
		gc.step(initialRoot, valueNil(), valueNil(), 0u, false, 1u);
		require(gc.phase() == bmsx::test::GcPhase::Mark, "recovery begins with an incomplete automatic mark");
		cpu.instructionBudgetRemaining = 41;
		if (pressure == Pressure::Explicit) {
			bmsx::test::GcHeap(cpu).collect();
			require(gc.white() == white && gc.tableRecordAddress(garbage) == 0u,
				"deliberate full collection still runs a fresh epoch to reclaim floating garbage");
		} else if (pressure == Pressure::Unavailable) {
			bool failed = false;
			try { table.setInteger(513, valueInteger(73)); }
			catch (const LuaOutOfMemorySignal&) { failed = true; }
			require(failed && gc.white() == white && table.arrayCapacity() == 512u && isNil(table.getInteger(513)),
				"an impossible reserve gets one fresh retry and faults before publishing the insertion");
		} else {
			table.setInteger(513, valueInteger(73));
			require(gc.white() == (pressure == Pressure::Reclaimable ? white ^ 1u : white),
				"only a request that still misses after the old epoch starts a fresh one");
			require(table.arrayCapacity() == 1024u && table.getInteger(512) == valueInteger(512)
				&& table.getInteger(513) == valueInteger(73), "the actual replacement keeps the old and new entries");
		}
		require(!gc.active() && cpu.instructionBudgetRemaining == 41 && frame.registers.get(0) == valueTable(table.address()),
			"the recovery retains the live original and doesn't debit the guest instruction grant");
	}
}

// Frozen C++ admission reference for kernel/gc_vblank.lua.
void assistPhysicalPressureAtTickReference(Machine& machine) {
	auto& cpu = machine.cpu;
	auto heap = bmsx::test::GcHeap(cpu);
	auto& memory = machine.memory;
	bmsx::HeapAllocator arena(cpu.memory());
	const u32 control = arena.managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	if (heap.fullEpochs()) return;
	const u32 occupied = arena.occupiedBytes();
	const u32 previousOccupied = memory.readRamRecordWord(control + bmsx::test::GC_PHYSICAL_OCCUPIED_AT_TICK);
	if (occupied != previousOccupied) memory.writeRamRecordWord(control + bmsx::test::GC_PHYSICAL_OCCUPIED_AT_TICK, occupied);
	// The existing maintenance boundary owns atomic work.
	const auto current = heap.phase();
	if (current == bmsx::test::GcPhase::Atomic) return;
	if (memory.readRamRecordWord(control + bmsx::test::GC_PHYSICAL_ASSIST) == 0u) {
		if (occupied <= previousOccupied) return;
		const u32 demand = occupied - previousOccupied;
		const u32 completed = heap.epochWork();
		const u32 previous = memory.readRamRecordWord(control + bmsx::test::GC_LAST_EPOCH_WORK);
		const u32 remaining = std::max(previous, completed) - completed;
		// Allow the two phase handoffs at atomic entry and exit, plus the
		// next interval's growth. This is an estimate, not a reservation.
		const u64 quanta = remaining / bmsx::test::GC_STEP_WORDS + (remaining % bmsx::test::GC_STEP_WORDS != 0u) + 3u;
		if (arena.unoccupiedBytes() > demand * quanta) return;
		memory.writeRamRecordWord(control + bmsx::test::GC_PHYSICAL_ASSIST, 1u);
	}
	// The interrupt wait lends bandwidth to an existing mark pass, not a new cycle.
	const bool idleMark = (current == bmsx::test::GcPhase::Mark || current == bmsx::test::GcPhase::MarkAgain) && cpu.isHaltedUntilIrq();
	heap.step(valueNil(), valueNil(), valueNil(), 0u, false, idleMark ? 4u * bmsx::test::GC_STEP_WORDS : bmsx::test::GC_STEP_WORDS);
}

void physicalPressurePacesLargeLiveHeap() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto heap = bmsx::test::GcHeap(cpu); bmsx::HeapAllocator arena(cpu.memory());
	auto owner = bmsx::test::allocateTableReference(cpu, 512, 0);
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(owner.address())); frame.setTop(1);
	for (int key = 1; key <= 512; ++key) owner.setInteger(key, valueInteger(key));
	frame.registers.set(1, valueTable(bmsx::test::allocateTableReference(cpu, 225280, 0).address())); frame.setTop(2);
	const u32 garbage = bmsx::test::allocateTableReference(cpu, 65536, 0).address();
	frame.registers.set(2, valueTable(garbage)); frame.setTop(3);
	// With its header the request occupies 4096 bytes, so the workload
	// consumes headroom without stranding a smaller hole per chunk.
	constexpr u32 initialIntervals = 140u, pressureBytes = 4088u;
	u32 ballast;
	do {
		const u32 before = arena.occupiedBytes();
		ballast = arena.allocate(pressureBytes, true);
		require(ballast != 0u && arena.occupiedBytes() >= before + pressureBytes,
			"reserve actual allocator storage outside the language budget");
	} while (arena.unoccupiedBytes() > initialIntervals * pressureBytes);
	assistPhysicalPressureAtTickReference(machine);
	bmsx::test::GcHeap(cpu).collect(); // calibrate a completed live epoch, then make the large reserve garbage.
	frame.setTop(2);
	const u8 white = heap.white();
	cpu.instructionBudgetRemaining = 89;
	u32 physicalSteps = 0u;
	bool exercisedHalt = false;
	for (u32 tick = 0; tick + 1u < initialIntervals; ++tick) {
		require(arena.allocate(pressureBytes, true) != 0u, "add physical occupancy each interval");
		const u32 control = arena.managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
		const u32 before = machine.memory.readRamRecordWord(control + bmsx::test::GC_EPOCH_WORK);
		const bool wasActive = heap.active();
		const bool halted = !exercisedHalt && heap.phase() == bmsx::test::GcPhase::Mark && physicalSteps >= 2u;
		if (halted) cpu.haltUntilIrq();
		assistPhysicalPressureAtTickReference(machine);
		const auto after = machine.memory.readRamRecordWord(control + (heap.active() ? bmsx::test::GC_EPOCH_WORK : bmsx::test::GC_LAST_EPOCH_WORK));
		if (halted) {
			require(after - before == 4u * bmsx::test::GC_STEP_WORDS && cpu.isHaltedUntilIrq(), "pressure uses idle mark bandwidth without waking the CPU");
			exercisedHalt = true;
			cpu.clearHaltUntilIrq();
		}
		if (wasActive || heap.active()) {
			if (!halted) require(after - before <= bmsx::test::GC_STEP_WORDS, "an awake CPU lends only one quantum");
			++physicalSteps;
		}
		for (u32 steps = 0; heap.finalMarkPending(); ++steps) {
			require(steps < 8u, "atomic work uses its regular deferred scheduler boundary");
			heap.stepFinalMark();
		}
	}
	require(exercisedHalt && physicalSteps >= 50u && !heap.active() && heap.white() == (white ^ 1u)
		&& heap.tableRecordAddress(garbage) == 0u && arena.unoccupiedBytes() > 2u * pressureBytes,
		"the larger epoch completed before the allocator exhausted its byte runway");
	assistPhysicalPressureAtTickReference(machine);
	require(!heap.active(), "without additional occupancy an idle collector does not start again");
	arena.free(ballast);
	assistPhysicalPressureAtTickReference(machine);
	require(!heap.active(), "a net release is not positive allocation pressure");
	const u8 recoveredWhite = heap.white();
	owner.setInteger(513, valueInteger(73));
	require(heap.white() == recoveredWhite && owner.getInteger(512) == valueInteger(512)
		&& owner.getInteger(513) == valueInteger(73) && cpu.instructionBudgetRemaining == 89,
		"the table grow needs no synchronous epoch and leaves the guest charge unchanged");
}

void physicalReservationsPayMarkWork() {
	Machine machine(image()); auto& cpu = machine.cpu;
	bmsx::LuaHeap heap(cpu); auto gc = bmsx::test::GcHeap(cpu); bmsx::HeapAllocator arena(cpu.memory());
	auto& frame = *cpu.rootThread()->currentFrame;
	const u32 live = bmsx::test::allocateTableReference(cpu, 131072, 0).address();
	frame.registers.set(0, valueTable(live)); frame.setTop(1);
	bmsx::test::GcHeap(cpu).collect(); // calibrate a completed epoch with a long mark.
	// The logical budget stays far below its threshold while physical room
	// is short: only the physical pace may advance marking.
	constexpr u32 slots = 1024, runwayRequests = 96u, ballastBytes = 4088u;
	do require(arena.allocate(ballastBytes, true) != 0u, "reserve storage outside the language budget");
	while (arena.unoccupiedBytes() > runwayRequests * (5u * slots + 64u));
	heap.setCollectionTarget(static_cast<u32>(heap.capacity()));
	const u32 roots[] = {bmsx::test::allocateTableReference(cpu).address(), bmsx::test::allocateTableReference(cpu).address(), bmsx::test::allocateTableReference(cpu).address()};
	const u8 white = gc.white();
	const size_t started = gc.step(valueNil(), valueNil(), valueNil(), 0u, false, 1u);
	require(gc.phase() == bmsx::test::GcPhase::Mark && started != 0u
		&& machine.memory.readRamRecordWord(arena.managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET + bmsx::test::GC_PACE_PAID) == started,
		"a cycle starts marking and its first quantum pays the new pace");
	const auto block = heap.reserveBacking(2048, 0, valueTable(roots[0]), valueTable(roots[1]), valueTable(roots[2]));
	for (const u32 root : roots) require(gc.isAlive(root), "physical reservation traces each temporary root");
	arena.free(block);
	const u32 runway = arena.unoccupiedBytes();
	cpu.instructionBudgetRemaining = 29;
	for (u32 requests = 0; !gc.finalMarkPending(); ++requests) {
		require(requests < runwayRequests && gc.white() == white,
			"reservations reach the final mark before the physical runway is exhausted");
		bmsx::test::allocateTableReference(cpu, slots, 0);
	}
	require(arena.unoccupiedBytes() >= runway / 4u && heap.collectionTarget() == heap.capacity()
		&& cpu.instructionBudgetRemaining == 29 && frame.registers.get(0) == valueTable(live),
		"marking keeps room for the final mark and reclamation without debiting the guest grant");
}

void physicalReservationsPaySweepWork(bmsx::test::GcPhase phase) {
	Machine machine(image()); auto& cpu = machine.cpu;
	bmsx::LuaHeap heap(cpu); auto gc = bmsx::test::GcHeap(cpu);
	constexpr int slots = 8192;
	const auto beforeLive = heap.usedBytes();
	auto live = bmsx::test::allocateTableReference(cpu, slots, 0);
	const auto reservationCharge = heap.usedBytes() - beforeLive;
	live.setInteger(1, valueInteger(73));
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(live.address()));
	frame.setTop(1);

	// Keep enough distinct garbage for more than one reservation assist in
	// each phase, without having to force a physical allocation failure.
	for (int i = 0; i < 8192; ++i) {
		if (phase == bmsx::test::GcPhase::Sweep) bmsx::test::allocateTableReference(cpu);
		else bmsx::test::StringPoolReference(cpu).intern("unrooted-sweep-fixture-" + std::to_string(i));
	}
	for (int steps = 0; gc.phase() != phase; ++steps) {
		require(steps < 128, "reach the requested reclamation phase");
		if (gc.finalMarkPending()) gc.stepFinalMark();
		else gc.step(valueNil(), valueNil(), valueNil(), 0u, false, gc.phase() == bmsx::test::GcPhase::Sweep ? 1u : bmsx::test::GC_STEP_WORDS);
	}
	require(heap.usedBytes() + reservationCharge < heap.capacity(),
		"logical admission alone fits without allocation recovery");
	heap.setCollectionTarget(0u);
	cpu.instructionBudgetRemaining = 43;
	const auto beforeAdmission = machine.memory.captureSaveState();
	const auto beforeAdmissionCpu = cpu.captureRuntimeState();
	heap.admit(reservationCharge);
	require(cpu.captureRuntimeState() == beforeAdmissionCpu
		&& machine.memory.captureSaveState().ram == beforeAdmission.ram,
		"projecting a logical charge does not perform any Sweep or String work");

	const auto reserveUntilReclaimed = [&] {
		for (int requests = 1; requests <= 32; ++requests) {
			const auto before = heap.usedBytes();
			auto table = bmsx::test::allocateTableReference(cpu, slots, 0);
			table.setInteger(1, valueInteger(requests));
			if (heap.usedBytes() < before + reservationCharge)
				return std::pair{requests, table.address()};
		}
		throw std::runtime_error("physical reservations do not advance reclamation");
	};
	const auto white = gc.white();
	reserveUntilReclaimed();
	require(gc.phase() == phase && gc.white() == white,
		"real reservations reclaim garbage without completing or restarting the epoch");
	const auto midRam = machine.memory.captureSaveState();
	const auto midCpu = cpu.captureRuntimeState();
	const auto firstProgress = reserveUntilReclaimed();
	const auto afterRam = machine.memory.captureSaveState();
	const auto afterCpu = cpu.captureRuntimeState();
	machine.memory.restoreSaveState(midRam);
	cpu.restoreRuntimeState(midCpu);
	require(reserveUntilReclaimed() == firstProgress && cpu.captureRuntimeState() == afterCpu
		&& machine.memory.captureSaveState().ram == afterRam.ram,
		"restoring mid-sweep reproduces allocation, reclamation and the next physical progress point");
	require(gc.white() == white && cpu.instructionBudgetRemaining == 43
		&& cpu.readFrameRegister(0, 0) == valueTable(live.address())
		&& live.getInteger(1) == valueInteger(73),
		"allocation assists neither debit the guest grant nor reclaim live Values");
}

void canonicalPoolAndRootRanges() {
	Machine machine(image()); auto& cpu = machine.cpu;
	bmsx::LuaHeap budget(cpu);
	require(budget.usedBytes() == bootBytes, "the admitted pool is the literal canonical allocation sum, not host object sizes");
	cpu.instructionBudgetRemaining = 7;
	require(bmsx::test::GcHeap(cpu).collect() == bootCollectionWork && cpu.instructionBudgetRemaining == 7,
		"physical collection counts object passes, three root passes and String work without a cycle debit");
	require(budget.usedBytes() == bootBytes, "readonly ROM String bytes are not charged as allocated text");
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(bmsx::test::allocateTableReference(cpu, 2, 3).address())); //32+10+40=82 logical bytes.
	frame.registers.set(1, valueString(bmsx::test::StringPoolReference(cpu).intern("é😀"))); //6 UTF8 bytes.
	frame.writeControl(bmsx::FrameField::Top, 2);
	require(budget.usedBytes() == bootBytes + 82 + 22, "canonical reserved table capacity and UTF8 text bytes agree");
	require(bmsx::test::GcHeap(cpu).collect() == bootCollectionWork + (9 + 2 + 8 + 1) + 2 + 2 * 3
		&& cpu.instructionBudgetRemaining == 7 && budget.usedBytes() == bootBytes + 82 + 22,
		"table scans reserved slots; the String is marked and visited without reading its bytes");
	const auto threshold = std::pair{bmsx::LuaHeap(cpu).usedBytes(), bmsx::LuaHeap(cpu).collectionTarget()};
	require(threshold.second == 1048576, "the existing minimum collection threshold is unchanged");
	cpu.instructionBudgetRemaining = 123;
	bmsx::test::GcHeap(cpu).collect();
	require(cpu.instructionBudgetRemaining == 123, "the explicit oracle collects without billing guest work");
	const auto state = cpu.captureRuntimeState();
	cpu.restoreRuntimeState(state);
	require(cpu.instructionBudgetRemaining == 123 && budget.usedBytes() == bootBytes + 82 + 22,
		"snapshot capture/restore does not collect or bill runtime work and preserves canonical accounting");
	const u32 workAddress = bmsx::HeapAllocator(cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET + bmsx::test::GC_LAST_EPOCH_WORK;
	const auto beforeReset = machine.memory.readRamRecordWord(workAddress);
	cpu.reset();
	require(cpu.instructionBudgetRemaining == 123 && budget.usedBytes() == bootBytes + 82 + 22
		&& machine.memory.readRamRecordWord(workAddress) == beforeReset,
		"reset installs the vector without collecting the previous frame's objects");
	// Re-enter the managed reference state explicitly; raw reset has no collector.
	cpu.restoreRuntimeState(state);
	auto& released = *cpu.rootThread()->currentFrame;
	released.registers.set(0, valueNil());
	released.registers.set(1, valueNil());
	released.setTop(0);
	bmsx::test::GcHeap(cpu).collect();
	require(cpu.instructionBudgetRemaining == 123 && budget.usedBytes() == bootBytes,
		"the reference collector reclaims the objects after their roots are gone");
}

void collectorWorkIgnoresInactiveThreadFrames() {
	const auto collect = [](u32 reservedFrames) {
		Machine machine(image()); auto& cpu = machine.cpu; auto heap = bmsx::test::GcHeap(cpu);
		const auto retained = bmsx::test::allocateTableReference(cpu).address();
		auto& thread = *cpu.rootThread();
		const u32 doomed = bmsx::test::allocateThreadRecordReference(cpu, 0u);
		if (reservedFrames != bmsx::test::THREAD_INITIAL_FRAMES) {
			test::reserveReferenceThreadStorage(bmsx::test::GcHeap(cpu), thread.address, 0u, reservedFrames, valueNil());
			thread.bindStack();
			test::reserveReferenceThreadStorage(bmsx::test::GcHeap(cpu), doomed, 0u, reservedFrames, valueThread(doomed));
		}
		auto& frame = *thread.currentFrame;
		frame.registers.set(0, valueTable(retained)); frame.setTop(1);
		cpu.instructionBudgetRemaining = 9;
		std::vector<std::pair<bmsx::test::GcPhase, size_t>> steps;
		do {
			const auto phase = heap.phase();
			const size_t work = heap.finalMarkPending()
				? heap.stepFinalMark() : bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil());
			steps.emplace_back(phase, work);
			require(steps.size() < 32, "the automatic cycle drains in bounded quanta");
		} while (heap.active());
		require(cpu.instructionBudgetRemaining == 9 && heap.tableRecordAddress(retained) == retained
			&& heap.threadRecordAddress(doomed) == 0u, "live roots and reclamation do not depend on inactive frame reserve");
		require(ThreadRecord::storageLayout(machine.memory, thread.address).frameCapacity == reservedFrames,
			"automatic collection must not shrink the live reservation");
		return steps;
	};
	require(collect(bmsx::test::THREAD_INITIAL_FRAMES) == collect(1024u),
		"inactive frame storage must not consume marking, atomic or sweep work");
}

void logicalAdmissionFailure() {
	Machine failure(image()); auto& cpu = failure.cpu;
	const auto doomed = bmsx::test::allocateTableReference(cpu, 16384, 0).address();
	const auto used = bmsx::LuaHeap(cpu).usedBytes();
	cpu.instructionBudgetRemaining = 1;
	for (bool active : {false, true}) {
		if (active) bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil(), 0u, false, 1u);
		bool failed = false;
		try { bmsx::LuaHeap(cpu).admit(bmsx::LuaHeap(cpu).capacity() + 1); }
		catch (const LuaOutOfMemorySignal&) { failed = true; }
		require(failed && bmsx::test::GcHeap(cpu).active() == active && bmsx::LuaHeap(cpu).usedBytes() == used
			&& bmsx::test::GcHeap(cpu).tableRecordAddress(doomed) == doomed, "an impossible charge leaves the current epoch untouched");
	}
	bool failed = false;
	try { bmsx::LuaHeap(cpu).admit(bmsx::LuaHeap(cpu).capacity()); }
	catch (const LuaOutOfMemorySignal&) { failed = true; }
	require(failed && cpu.instructionBudgetRemaining == 1 && bmsx::LuaHeap(cpu).usedBytes() == bootBytes
		&& bmsx::test::GcHeap(cpu).tableRecordAddress(doomed) == 0u, "a capacity-sized request still attempts recovery");
	cpu.runUntilDepth(0, 1);
	require(cpu.instructionBudgetRemaining == -1, "the next grant pays only for HALT");
}

void romLiteralsDoNotUseGuestRam() {
	auto source = image();
	writeInstruction(source.text, 0, static_cast<u8>(OpCode::LOADK), 0, 0, 1);
	writeInstruction(source.text, 1, static_cast<u8>(OpCode::ADD), 1, 0, 0);
	writeInstruction(source.text, 2, static_cast<u8>(OpCode::JMP), 0, 63, 61, 255);
	source.functions[0].wordCount = 3;
	source.globalNames.clear();
	source.systemGlobalNames.clear();
	source.constants = {i32{31}, i32{12}, i32{1024}};
	auto bare = source;
	bare.constants.clear();
	for (bool scalar : {false, true}) {
		Machine machine(source, scalar), empty(bare, scalar);
		auto& cpu = machine.cpu;
		const auto occupied = bmsx::HeapAllocator(empty.cpu.memory()).occupiedBytes();
		const u32 installed = executionImageBindingOffset(SYSTEM_EXECUTION_DOMAIN_ID);
		require(cpu.isExecutionDomainResident(SYSTEM_EXECUTION_DOMAIN_ID)
			&& machine.memory.readRamRecordWord(installed + EXECUTION_IMAGE_BINDING_ORDINARY_OFFSET) == 0u
			&& machine.memory.readRamRecordWord(installed + EXECUTION_IMAGE_BINDING_SYSTEM_OFFSET) == 0u
			&& machine.memory.readRamRecordWord(installed + EXECUTION_IMAGE_BINDING_STRINGS_OFFSET) == 0u
			&& bmsx::LuaHeap(cpu).usedBytes() == bmsx::LuaHeap(empty.cpu).usedBytes()
			&& bmsx::HeapAllocator(cpu.memory()).occupiedBytes() == occupied, "numeric ROM literals have no guest binding allocation");
		const auto ram = machine.memory.captureSaveState();
		const auto state = cpu.captureRuntimeState();
		for (int replay = 0; replay < 2; ++replay) {
			cpu.runUntilDepth(0, 1000);
			require(cpu.readFrameRegister(0, 1) == valueInteger(24), "LOADK and ADD use the ROM literal");
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			if (!scalar) {
				const auto* page = cpu.rootThread()->currentFrame->decodedPage;
				const u32 entry = (machine.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
				require(page, "execution has bound a decoded page");
				test::waitForNativeEntry(cpu, *page, entry);
			}
#endif
			machine.memory.restoreSaveState(ram);
			cpu.restoreRuntimeState(state);
			require(machine.memory.captureSaveState().ram == ram.ram && bmsx::HeapAllocator(cpu.memory()).occupiedBytes() == occupied,
				"restoring ROM literals writes no guest RAM and reserves no storage");
		}
		cpu.reset(); cpu.reset();
		require(bmsx::HeapAllocator(cpu.memory()).occupiedBytes() == occupied, "reset still reserves no constant storage");

		// Even re-installing the exact same buffer retires its decoded key.
		auto* media = machine.rom.bytes.data();
		const u32 recordTable = readLE32(media + test::BLUA32_TEST_IMAGE_OFFSET + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET);
		writeLE32(media + recordTable + BLUA32_CONSTANT_RECORD_SIZE + BLUA32_CONSTANT_PAYLOAD_OFFSET, 41u);
		machine.memory.installSystemRom(machine.rom.bytes);
		cpu.runUntilDepth(0, 1000);
		require(cpu.readFrameRegister(0, 1) == valueInteger(24), "the active image still has its latched values");
		machine.memory.restoreSaveState(ram);
		cpu.restoreRuntimeState(state);
		cpu.runUntilDepth(0, 1000);
		require(cpu.readFrameRegister(0, 1) == valueInteger(82), "restore decodes the newly mounted ROM");
	}
}

void directStringOperandsFollowTheRestoredBank() {
	auto source = image();
	source.constants = {std::string("literal before RAM"), i32{37}, std::string("__index"),
		std::string("literal between RAM roots"), std::string("__newindex"), std::string("literal after RAM")};
	source.functions[0].wordCount = 7;
	for (u32 i = 0u; i < source.constants.size(); ++i)
		writeInstruction(source.text, i, static_cast<u8>(OpCode::LOADK), i, 0, i);
	writeInstruction(source.text, 6, static_cast<u8>(OpCode::RET), 0, 7, 0);
	for (bool scalar : {false, true}) {
		Machine machine(source, scalar);
		auto& cpu = machine.cpu;
		auto& memory = machine.memory;
		bmsx::test::StringPoolReference strings(cpu);
		const auto descriptor = executionImageBindingOffset(SYSTEM_EXECUTION_DOMAIN_ID);
		const u32 words = memory.readRamRecordWord(descriptor + EXECUTION_IMAGE_BINDING_STRINGS_OFFSET);
		const std::array literalIds{*strings.find("literal before RAM"), *strings.find("__index"),
			*strings.find("literal between RAM roots"), *strings.find("__newindex"), *strings.find("literal after RAM")};
		require(!isRamStringId(literalIds[0]) && isRamStringId(literalIds[1]) && !isRamStringId(literalIds[2])
			&& isRamStringId(literalIds[3]) && !isRamStringId(literalIds[4]), "the bank interleaves real ROM and RAM String ids");
		for (u32 i = 0; i < literalIds.size(); ++i)
			require(memory.readRamRecordWord(words + 4u * i) == literalIds[i], "every physical word is the literal's exact String id");
		const u32 storage = test::firmwareImageStorageOffset(bmsx::HeapAllocator(cpu.memory()).managementOffset(), SYSTEM_EXECUTION_DOMAIN_ID);
		require(memory.readRamRecordWord(storage + test::FIRMWARE_IMAGE_STORAGE_RAM_STRING_END_OFFSET) == 4u,
			"the stock root frontier ends at the last RAM ordinal, not the RAM root count");
		const auto state = cpu.captureRuntimeState();
		const auto ramA = memory.captureSaveState();
		const StringId replacement = strings.intern("a different published RAM operand");
		memory.writeRamRecordWord(words + 4u, replacement);
		const auto ramB = memory.captureSaveState();
		const auto* decodedWords = cpu.activeThread()->currentFrame->executionImage->decodedConstants.words();
		const auto run = [&](StringId expected) {
			require(cpu.runUntilDepth(0, 4096) == RunResult::Halted, "the literal ROM returns");
			const auto result = cpu.readCompletionValues();
			require(result.size() == 6u && result.get(0) == valueString(literalIds[0]) && result.get(1) == valueInteger(37)
				&& result.get(2) == valueString(expected) && result.get(3) == valueString(literalIds[2])
				&& result.get(4) == valueString(literalIds[3]) && result.get(5) == valueString(literalIds[4]),
				"LOADK preserves the raw String words as well as interleaved numeric constants");
		};
		run(literalIds[1]);
		for (const auto* ram : {&ramB, &ramA}) {
			memory.restoreSaveState(*ram);
			cpu.restoreRuntimeState(state);
			require(cpu.activeThread()->currentFrame->executionImage->decodedConstants.words() == decodedWords
				&& memory.captureSaveState().ram == ram->ram,
				"restore reuses immutable literal decoding and does not rewrite guest RAM");
			run(ram == &ramA ? literalIds[1] : replacement);
		}
	}
}

void replacementUsesIndependentOperandPlanes() {
	auto source = image();
	writeInstruction(source.text, 0, static_cast<u8>(OpCode::KSMI), 0, 1, 9);
	writeInstruction(source.text, 1, static_cast<u8>(OpCode::SETGL), 0, 0, 0);
	writeInstruction(source.text, 2, static_cast<u8>(OpCode::KSMI), 1, 1, 15);
	writeInstruction(source.text, 3, static_cast<u8>(OpCode::SETSYS), 1, 0, 0);
	writeInstruction(source.text, 4, static_cast<u8>(OpCode::GETGL), 0, 0, 0);
	writeInstruction(source.text, 5, static_cast<u8>(OpCode::GETSYS), 1, 0, 0);
	writeInstruction(source.text, 6, static_cast<u8>(OpCode::LOADK), 2, 0, 2);
	writeInstruction(source.text, 7, static_cast<u8>(OpCode::RET), 0, 4, 0);
	source.functions[0].wordCount = 8;
	source.globalNames = {"__index", "__mode"};
	source.systemGlobalNames = {"__newindex", "__len"};
	source.constants = {std::string("replacement A"), std::string("replacement B"), std::string("replacement C")};
	const auto replacement = test::encodeBlua32TestRom(RomImageDomain::System, source);
	auto previousMedia = replacement.bytes;
	writeLE32(previousMedia.data() + test::BLUA32_TEST_IMAGE_OFFSET + BLUA32_IMAGE_CONSTANT_COUNT_OFFSET, 1u);
	Memory memory(MemoryInit{previousMedia, {}}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses);
	test::seedManagedFixture(cpu, addresses);
	const u32 binding = executionImageBindingOffset(SYSTEM_EXECUTION_DOMAIN_ID);
	constexpr std::array offsets{EXECUTION_IMAGE_BINDING_ORDINARY_OFFSET,
		EXECUTION_IMAGE_BINDING_SYSTEM_OFFSET, EXECUTION_IMAGE_BINDING_STRINGS_OFFSET};
	std::array<u32, offsets.size()> installed{};
	for (size_t lane = 0; lane < offsets.size(); ++lane) installed[lane] = memory.readRamRecordWord(binding + offsets[lane]);
	const u32 storage = test::firmwareImageStorageOffset(bmsx::HeapAllocator(cpu.memory()).managementOffset(), SYSTEM_EXECUTION_DOMAIN_ID);
	require(memory.readRamRecordWord(storage + test::FIRMWARE_IMAGE_STORAGE_BASE_OFFSET) == installed[0]
		&& memory.readRamRecordWord(storage + test::FIRMWARE_IMAGE_STORAGE_BYTES_OFFSET) == 20u,
		"the test fixture begins with a single old firmware allocation");

	memory.installSystemRom(replacement.bytes);
	for (size_t lane = 0; lane < offsets.size(); ++lane)
		require(memory.readRamRecordWord(binding + offsets[lane]) == installed[lane], "mounting media does not rebind the operands");
	bmsx::test::StringPoolReference strings(cpu);
	NativeGlobalBankReference::setGlobalByKey(cpu, *strings.find("__index"), valueInteger(3));
	NativeGlobalBankReference::setSystemGlobalByKey(cpu, *strings.find("__newindex"), valueInteger(5));
	const std::array planes{bmsx::LuaHeap(cpu).allocateRecord(8u, false, 0u, 0u),
		bmsx::LuaHeap(cpu).allocateRecord(8u, false, 0u, 0u), bmsx::LuaHeap(cpu).allocateRecord(12u, false, 0u, 0u)};
	require(planes[0] + 8u != planes[1] && planes[1] + 8u != planes[2],
		"the operand tables have independent storage");
	for (size_t lane = 0; lane < 2; ++lane)
		memory.writeRamRecordPair(planes[lane], memory.readRamRecordWord(installed[lane] + 4u), memory.readRamRecordWord(installed[lane]));
	const StringId id = strings.intern("separately published literal");
	for (u32 ordinal = 0; ordinal < 3u; ++ordinal) memory.writeRamRecordWord(planes[2] + ordinal * 4u, id);
	for (size_t lane = 0; lane < offsets.size(); ++lane) memory.writeRamRecordWord(binding + offsets[lane], planes[lane]);

	const auto boot = addresses.resolveSystemDomain();
	const auto* oldImage = cpu.activeThread()->currentFrame->executionImage;
	for (size_t lane = 0; lane < offsets.size(); ++lane) {
		memory.writeRamRecordWord(binding + offsets[lane], 0u);
		bool rejected = false;
		try { cpu.replaceExecutionImage(boot); }
		catch (const std::runtime_error& error) {
			rejected = std::string_view(error.what()) == "Replacement image requires an installed operand binding.";
		}
		require(rejected && cpu.activeThread()->currentFrame->executionImage == oldImage,
			"each required plane must be published before an image can attach");
		memory.writeRamRecordWord(binding + offsets[lane], planes[lane]);
	}
	const auto ram = memory.captureSaveState();
	cpu.replaceExecutionImage(boot);
	require(memory.captureSaveState().ram == ram.ram, "the CPU attaches independent operands without consulting or rewriting backing");
	const auto state = cpu.captureRuntimeState();
	for (int replay = 0; replay < 2; ++replay) {
		require(cpu.runUntilDepth(0, 4096) == RunResult::Halted, "replacement executed its bound operands");
		const auto result = cpu.readCompletionValues();
		require(result.size() == 3u && result.get(0) == valueInteger(73) && result.get(1) == valueInteger(79) && result.get(2) == valueString(id),
			"each opcode consumes the selected map");
		require(NativeGlobalBankReference::getGlobalByKey(cpu, *bmsx::test::StringPoolReference(cpu).find("__index")) == valueInteger(3)
			&& NativeGlobalBankReference::getGlobalByKey(cpu, *bmsx::test::StringPoolReference(cpu).find("__mode")) == valueInteger(73)
			&& NativeGlobalBankReference::getSystemGlobalByKey(cpu, *bmsx::test::StringPoolReference(cpu).find("__newindex")) == valueInteger(5)
			&& NativeGlobalBankReference::getSystemGlobalByKey(cpu, *bmsx::test::StringPoolReference(cpu).find("__len")) == valueInteger(79),
			"stores changed only the two explicitly mapped namespace slots");
		memory.restoreSaveState(ram);
		cpu.restoreRuntimeState(state);
		require(memory.captureSaveState().ram == ram.ram, "rebinding to restored operands does not rewrite guest RAM");
	}
}

void allActivatedImagesAndUniqueGlobals() {
	const auto system = test::encodeBlua32TestRom(RomImageDomain::System, image());
	auto cartSource = image();
	cartSource.constants = {std::monostate{}, 1, 2, std::string("card0")};
	cartSource.globalNames = {"global", "card0", "card0"};
	const auto card0 = test::encodeBlua32TestRom(RomImageDomain::Cartridge, cartSource);
	cartSource.constants = {std::string("card1")};
	cartSource.globalNames = {"global", "card1"};
	const auto card1 = test::encodeBlua32TestRom(RomImageDomain::Cartridge, cartSource);
	Memory memory(MemoryInit{system.bytes, test::cartridgeSlots(card0.bytes, card1.bytes)}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses);
	test::seedManagedFixture(cpu, addresses);
	for (ExecutionDomainId domain : {0, 1}) {
		const auto boot = *addresses.resolveDomain(domain);
		test::installFixtureOperands(cpu, addresses, boot);
		cpu.replaceExecutionImage(boot);
	}
	cpu.writeFrameExecution(0, 0, card0.functionAddresses[0], card0.textAddress);
	cpu.writeFrameExecution(0, 1, card1.functionAddresses[0], card1.textAddress);
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, system.functionAddresses[0], system.textAddress);
	bmsx::test::GcHeap(cpu).collect();
	require(bmsx::LuaHeap(cpu).usedBytes() == bootBytes + (4 + 20) + (4 + 16) + 2 * 9,
		"each card charges its String bindings, name-slot map and new unique global");
	cpu.instructionBudgetRemaining = 5;
	// Only the two new globals add work to the initial root pass.
	const size_t work = bootCollectionWork + 3 * 2;
	require(bmsx::test::GcHeap(cpu).collect() == work && cpu.instructionBudgetRemaining == 5,
		"all resident images omit primitive and ROM-backed constants from the root passes");
	const auto state = cpu.captureRuntimeState();
	cpu.restoreRuntimeState(state);
	require(bmsx::test::GcHeap(cpu).collect() == work && cpu.instructionBudgetRemaining == 5,
		"restored residency and registered ranges reproduce the same physical work");
}

void temporaryRootsAndUnreachablePool() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto table = bmsx::test::allocateTableReference(cpu); //32; retained only by the reserve temporary root.
	const auto id = bmsx::test::StringPoolReference(cpu).intern("é😀"); //6; another temporary root.
	const auto before = std::pair{bmsx::LuaHeap(cpu).usedBytes(), bmsx::LuaHeap(cpu).collectionTarget()};
	require(before.first == bootBytes + 32 + 22, "precollection includes currently unreachable allocations");
	bmsx::LuaHeap(cpu).setCollectionTarget(0);
	cpu.instructionBudgetRemaining = 1;
	bmsx::LuaHeap(cpu).admit(0, valueTable(table.address()), valueString(id));
	require(cpu.instructionBudgetRemaining == 1 && bmsx::LuaHeap(cpu).usedBytes() == bootBytes + 32 + 22
		&& bmsx::test::GcHeap(cpu).isAlive(table.address()) && cpu.stringPool().toString(id) == "é😀",
		"all reserve temporary roots survive the first unbilled incremental pass");
	while (bmsx::test::GcHeap(cpu).active()) bmsx::test::GcHeap(cpu).step(valueTable(table.address()), valueString(id), valueNil());
	require(bmsx::test::GcHeap(cpu).collect() == bootCollectionWork + 2 && cpu.instructionBudgetRemaining == 1
		&& bmsx::LuaHeap(cpu).usedBytes() == bootBytes,
		"dead Table incurs one block visit, not another mark pass; its String incurs one visit, not a scan of its bytes");
}

void incrementalStateAndBarriers() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto roots = bmsx::test::allocateTableReference(cpu, 1024, 0);
	cpu.rootThread()->currentFrame->registers.set(0, valueTable(roots.address()));
	cpu.rootThread()->currentFrame->writeControl(bmsx::FrameField::Top, 1);
	const auto field = bmsx::test::StringPoolReference(cpu).intern("child");
	for (int i = 1; i <= 1000; ++i) {
		auto item = bmsx::test::allocateTableReference(cpu, 1, 1);
		item.setStringKey(field, valueBool(false)); roots.setInteger(i, valueTable(item.address()));
		auto dead = bmsx::test::allocateTableReference(cpu, 1, 0);
		dead.setInteger(1, valueTable(bmsx::test::allocateTableReference(cpu).address()));
	}
	for (int i = 0; i < 4200; ++i) bmsx::test::StringPoolReference(cpu).intern("dead-" + std::to_string(i) + std::string(16, 'x'));
	auto target = bmsx::test::asReferenceTable(roots.getInteger(1000), bmsx::test::GcHeap(cpu));
	require(bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil()) >= bmsx::test::GC_STEP_WORDS
		&& bmsx::test::GcHeap(cpu).phase() == bmsx::test::GcPhase::Mark && (machine.memory.readRamRecordByte(target.address() + bmsx::test::GC_COLOR_OFFSET) & bmsx::test::GC_COLOR_MASK) == 3,
		"mutations target a black allocation while marking is incomplete");
	target.setStringKey(field, valueInteger(1));
	require((machine.memory.readRamRecordByte(target.address() + bmsx::test::GC_COLOR_OFFSET) & bmsx::test::GC_COLOR_MASK) == 3
		&& machine.memory.readRamRecordWord(bmsx::test::GcHeap(cpu).changedHeadOffset()) == 0,
		"scalar replacement does not enqueue a black table");
	auto child = bmsx::test::allocateTableReference(cpu);
	target.setInteger(1, valueTable(child.address()));
	target.setStringKey(field, valueTable(child.address()));
	target.setMetatableAddress(bmsx::test::allocateTableReference(cpu).address());
	const auto childId = child.address();
	u32 phases = 0, bornId = 0;
	for (int step = 0; step < 1000; ++step) {
		auto state = cpu.captureRuntimeState();
		phases |= 1u << static_cast<u32>(bmsx::test::GcHeap(cpu).phase());
		if (bmsx::test::GcHeap(cpu).phase() == bmsx::test::GcPhase::Sweep && bornId == 0) {
			auto born = bmsx::test::allocateTableReference(cpu); bornId = born.address();
			auto* frame = cpu.rootThread()->currentFrame;
			frame->registers.set(1, valueTable(born.address())); frame->writeControl(bmsx::FrameField::Top, 2);
			state = cpu.captureRuntimeState();
		}
		const auto ram = cpu.memory().captureSaveState();
		cpu.memory().restoreSaveState(ram); cpu.restoreRuntimeState(state);
		const auto after = cpu.captureRuntimeState();
		require(state == after,
			"restore preserves collector cursors, queues and dead allocation work, not dead graph pointers");
		require(cpu.memory().captureSaveState().ram == ram.ram, "restoration never rewrites raw mark colors or phase");
		if (!bmsx::test::GcHeap(cpu).active()) break;
		bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil());
	}
	require(phases == 59, "snapshot/restore exercised Mark, Atomic, Sweep, Strings and Pause");
	const TableRecord restoredRoots(cpu.memory(), valuePayload(cpu.rootThread()->currentFrame->registers.get(0)));
	const TableRecord restoredTarget(cpu.memory(), valuePayload(restoredRoots.getInteger(1000)));
	require(valuePayload(restoredTarget.getInteger(1)) == childId
		&& valuePayload(restoredTarget.getStringKey(field)) == childId && restoredTarget.metatableAddress() != 0u,
		"barriers preserve changed array, hash and metatable edges");
	require(TableRecord(cpu.memory(), valuePayload(cpu.rootThread()->currentFrame->registers.get(1))).address() == bornId,
		"an allocation born during sweep is retained");
	require(!bmsx::test::StringPoolReference(cpu).find("dead-0" + std::string(16, 'x')), "incremental String sweep reclaims dead text");
	bmsx::test::GcHeap(cpu).collect();
	require(test::allocatedObjectRecords(cpu) == 1005,
		"full collection retains root Thread, roots Table, 1000 children and three new live Tables");
}

void resumesCompletionRootBank() {
	test::Blua32TestImage source;
	source.text.resize(5 * INSTRUCTION_BYTES);
	writeInstruction(source.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(source.text, 1, static_cast<u8>(OpCode::MOV), 0, 0, 0);
	writeInstruction(source.text, 2, static_cast<u8>(OpCode::RET), 0, 2, 0);
	writeInstruction(source.text, 3, static_cast<u8>(OpCode::VARARG), 0, 0, 0);
	writeInstruction(source.text, 4, static_cast<u8>(OpCode::RET), 0, 0, 0);
	source.functions = {{.firstWord=0, .wordCount=3}, {.firstWord=3, .wordCount=2, .isVararg=true}};

	Machine machine(source, true);
	{
		const auto closure = test::seedTestRomClosure(machine.cpu, machine.rom.functionAddresses[1]);
		machine.cpu.activeThread()->currentFrame->registers.set(0, bmsx::valueClosure(closure));
	}
	auto& cpu = machine.cpu;
	auto heap = bmsx::test::GcHeap(cpu);
	auto& memory = machine.memory;
	require(cpu.runUntilDepth(0, 1000) == RunResult::Halted, "bring back an actual guest vararg closure");
	const auto callee = bmsx::test::asClosure(cpu.readCompletionValues().get(0), heap);
	const auto target = bmsx::test::allocateTableReference(cpu).address();
	std::vector<Value> args(bmsx::test::GC_STEP_WORDS + 64, valueInteger(7));
	args.back() = valueTable(target);
	cpu.beginCompletionCall(callee, ArgumentSpan(args.data(), args.size()));
	require(cpu.runUntilDepth(0, static_cast<int>(4 * args.size() + 1000)) == RunResult::Halted
		&& cpu.getFrameDepth() == 0 && cpu.readCompletionValues().size() == args.size()
		&& cpu.readCompletionValues().get(args.size() - 1) == valueTable(target),
		"VARARG and RET leave the real completion latch as the last table's only root");
	const u32 control = bmsx::HeapAllocator(cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	const auto advance = [&] { return bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil()); };
	const int cycles = cpu.instructionBudgetRemaining;
	require(advance() == bmsx::test::GC_STEP_WORDS && memory.readRamRecordWord(control + bmsx::test::GC_ROOT_CURSOR) != 0u
		&& !heap.isAlive(target) && cpu.instructionBudgetRemaining == cycles,
		"completion slots use the first collector quantum, not guest cycles");
	const auto state = cpu.captureRuntimeState();
	const auto ram = memory.captureSaveState();
	const auto finish = [&] {
		for (int step = 0; heap.active() && step < 60; ++step) advance();
		require(!heap.active() && heap.tableRecordAddress(target) == target, "the resumed completion root retains the table");
		return memory.captureSaveState().ram;
	};
	const auto expected = finish();
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(state);
	require(finish() == expected, "restoring the completion Values and the raw index replays exactly");
}

void resumesRootBanksBeforeTracing() {
	auto program = image();
	for (int slot = 0; slot < 2200; ++slot) program.globalNames.push_back("root-" + std::to_string(slot));
	Machine machine(program, true);
	auto& cpu = machine.cpu;
	auto heap = bmsx::test::GcHeap(cpu);
	auto& memory = machine.memory;
	const auto first = bmsx::test::StringPoolReference(cpu).intern("global");
	const auto weakRoot = bmsx::test::StringPoolReference(cpu).intern("root-0");
	const auto finalRoot = bmsx::test::StringPoolReference(cpu).intern("root-1");
	const auto last = bmsx::test::StringPoolReference(cpu).intern(program.globalNames.back());
	constexpr std::string_view appendedName = "name registered after the global scan";
	const auto appended = bmsx::test::StringPoolReference(cpu).intern(appendedName);
	const u32 lastTarget = bmsx::test::allocateTableReference(cpu, bmsx::test::GC_STEP_WORDS, 0).address();
	NativeGlobalBankReference::setGlobalByKey(cpu, last, valueTable(lastTarget));
	auto weak = bmsx::test::allocateTableReference(cpu, 1, 0), mode = bmsx::test::allocateTableReference(cpu);
	mode.setStringKey(bmsx::test::StringPoolReference(cpu).intern("__mode"), valueString(bmsx::test::StringPoolReference(cpu).intern("v")));
	weak.setMetatableAddress(mode.address());
	auto weakTarget = bmsx::test::allocateTableReference(cpu, 1, 0), child = bmsx::test::allocateTableReference(cpu, 1, 0);
	weakTarget.setInteger(1, valueTable(child.address()));
	child.setInteger(1, valueInteger(73));
	weak.setInteger(1, valueTable(weakTarget.address()));
	NativeGlobalBankReference::setGlobalByKey(cpu, weakRoot, valueTable(weak.address()));
	const u32 control = bmsx::HeapAllocator(cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	const auto advance = [&] { return bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil()); };
	const size_t work = advance();
	require(work >= bmsx::test::GC_STEP_WORDS && work <= bmsx::test::GC_STEP_WORDS + 4 && heap.phase() == bmsx::test::GcPhase::Mark
		&& memory.readRamRecordWord(control + bmsx::test::GC_ROOT_CURSOR) != 0u && !heap.isAlive(lastTarget),
		"initial root admission stops before unvisited entries of a large global bank");
	const auto state = cpu.captureRuntimeState();
	const auto ram = memory.captureSaveState();
	const auto finish = [&] {
		const u32 late = bmsx::test::allocateTableReference(cpu).address();
		NativeGlobalBankReference::setGlobalByKey(cpu, first, valueTable(late));
		advance();
		require(heap.phase() == bmsx::test::GcPhase::Mark && heap.isAlive(lastTarget) && heap.isAlive(late),
			"resuming scans the suffix; the store has already forwarded the amended prefix");
		for (int step = 0; heap.phase() != bmsx::test::GcPhase::Atomic && step < 30; ++step) advance();
		require(heap.phase() == bmsx::test::GcPhase::Atomic && !heap.isAlive(weakTarget.address()) && !heap.isAlive(child.address()),
			"the last weak value is still unmarked just before the final root pass");
		NativeGlobalBankReference::setGlobalByKey(cpu, finalRoot, valueTable(weakTarget.address()));
		NativeGlobalBankReference::setGlobalByKey(cpu, appended, valueInteger(41));
		require(heap.isAlive(weakTarget.address()) && !heap.isAlive(child.address()),
			"publishing a global only enqueues the new edge");
		const auto stoppedState = cpu.captureRuntimeState();
		const auto stoppedRam = memory.captureSaveState();
		const auto finishStopped = [&] {
			for (int step = 0; heap.active() && step < 30; ++step) advance();
			require(!heap.active() && memory.readRamRecordWord(control + bmsx::test::GC_ROOT_CURSOR) == 0u
				&& heap.tableRecordAddress(late) == late && heap.tableRecordAddress(lastTarget) == lastTarget,
				"remark preserves a global written behind the initial root cursor");
			require(heap.tableRecordAddress(weakTarget.address()) == weakTarget.address()
				&& weak.getInteger(1) == valueTable(weakTarget.address()) && heap.tableRecordAddress(child.address()) == child.address()
				&& child.getInteger(1) == valueInteger(73), "the detached gray parent retains its white child before weak cleanup");
			require(bmsx::test::StringPoolReference(cpu).find(appendedName) == appended && NativeGlobalBankReference::getGlobalByKey(cpu, appended) == valueInteger(41),
				"a newly registered name is a String root even with a scalar Value");
			return memory.captureSaveState().ram;
		};
		const auto expected = finishStopped();
		memory.restoreSaveState(stoppedRam);
		cpu.restoreRuntimeState(stoppedState);
		require(finishStopped() == expected, "restoring after a root store preserves the detached work");
		return expected;
	};
	const auto expected = finish();
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(state);
	require(finish() == expected, "restore resumes root scanning and replays later roots exactly");
}

void resumesLargeClosureCaptures() {
	constexpr u32 captures = 9000;
	test::Blua32TestImage program;
	program.text.resize(3 * INSTRUCTION_BYTES);
	writeInstruction(program.text, 0, static_cast<u8>(OpCode::JMP), 1, 0, 0);
	writeInstruction(program.text, 1, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	writeInstruction(program.text, 2, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	program.functions = {{.firstWord=0, .wordCount=2, .maxStack=8},
		{.firstWord=2, .wordCount=1, .upvalues={{true, 0}, {true, 1}}},
		{.firstWord=2, .wordCount=1, .upvalues=std::vector<Blua32UpvalueRecord>(captures, {true, 0})}};
	program.functions.back().upvalues.back().index = 1;
	Machine machine(program, true);
	auto& cpu = machine.cpu;
	auto& memory = machine.memory;
	auto heap = bmsx::test::GcHeap(cpu);
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(bmsx::test::allocateTableReference(cpu).address()));
	const auto lastTarget = bmsx::test::allocateTableReference(cpu).address();
	frame.registers.set(1, valueTable(lastTarget));
	std::array<u32, 2> cells{};
	frame.registers.set(2, valueClosure(test::seedTestCapturedClosure(cpu, machine.rom.functionAddresses[1], cells)));
	std::vector<u32> references(captures, cells[0]);
	references.back() = cells[1];
	frame.registers.set(3, valueClosure(test::seedTestCapturedClosure(cpu, machine.rom.functionAddresses[2], {}, references)));
	test::bindOpenUpvalueFixture(memory, cells[0], frame.thread->address, frame.stackBase(), 0u);
	test::bindOpenUpvalueFixture(memory, cells[1], frame.thread->address, frame.stackBase() + 1, cells[0]);
	frame.controlMemory->writeRamRecordWord(frame.controlOffset + bmsx::STOCK_FRAME_OPEN_HEAD, cells[1]);
	frame.setTop(4);
	require(cpu.runUntilDepth(0, 20000) == RunResult::Halted, "guest closes both capture cells");
	frame.registers.clear(0, 3);
	const u32 closure = valuePayload(frame.registers.get(3));
	const u32 cell = ClosureRecord::captureAddress(memory, closure, 0);
	require(!Upvalue::isOpen(memory, cell), "the test updates a genuinely closed cell");

	const u32 control = bmsx::HeapAllocator(cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	const auto advance = [&] { return bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil()); };
	require(advance() == bmsx::test::GC_STEP_WORDS && heap.phase() == bmsx::test::GcPhase::Mark
		&& memory.readRamRecordWord(control + bmsx::test::GC_TRACE_RECORD) == closure,
		"the first grant stops within the Closure instead of scanning its complete vector");
	const u32 next = memory.readRamRecordWord(control + bmsx::test::GC_TRACE_CURSOR);
	require(next > 0 && next < captures && !heap.isAlive(lastTarget), "the final capture has not been marked");

	const auto state = cpu.captureRuntimeState();
	const auto ram = memory.captureSaveState();
	const auto finish = [&] {
		const auto replacement = bmsx::test::allocateTableReference(cpu).address();
		bmsx::test::storeUpvalueReference(cpu, cell, valueTable(replacement));
		require(advance() == bmsx::test::GC_STEP_WORDS
			&& memory.readRamRecordWord(control + bmsx::test::GC_TRACE_CURSOR) > next,
			"the next grant resumes from the saved capture word");
		for (int step = 0; heap.active() && step < 20; ++step) advance();
		require(!heap.active() && memory.readRamRecordWord(control + bmsx::test::GC_TRACE_RECORD) == 0u,
			"the queue and cursor drain before collection completes");
		require(heap.tableRecordAddress(lastTarget) == lastTarget && heap.tableRecordAddress(replacement) == replacement,
			"both the unscanned suffix and a mutation of a previously scanned cell retain their live targets");
		return memory.captureSaveState().ram;
	};
	const auto expected = finish();
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(state);
	require(finish() == expected, "a RAM save and restore replay the suspended closure exactly");
}

void resumesOpenThreadAfterClosingInstruction() {
	constexpr u32 captures = 3000;
	test::Blua32TestImage program;
	program.text.resize(7 * INSTRUCTION_BYTES);
	writeInstruction(program.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(program.text, 1, static_cast<u8>(OpCode::MOV), 0, 0, 0);
	writeInstruction(program.text, 2, static_cast<u8>(OpCode::CALL), 0, 2, 2);
	writeInstruction(program.text, 3, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	writeInstruction(program.text, 4, static_cast<u8>(OpCode::JMP), 1, 0, 0);
	writeInstruction(program.text, 5, static_cast<u8>(OpCode::RET), 3, 2, 0);
	writeInstruction(program.text, 6, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	program.functions = {{.firstWord=0, .wordCount=4, .maxStack=8},
		{.firstWord=4, .wordCount=2, .numParams=1, .maxStack=8},
		{.firstWord=6, .wordCount=1, .upvalues=std::vector<Blua32UpvalueRecord>(captures, {true, 1})}};
	program.functions.back().upvalues.back().index = 0;

	Machine generated(program), scalar(program, true);
	for (auto* machine : {&generated, &scalar}) {
		{
			const auto closure = test::seedTestRomClosure(machine->cpu, machine->rom.functionAddresses[1]);
			machine->cpu.activeThread()->currentFrame->registers.set(0, bmsx::valueClosure(closure));
		}
	}
	const auto setup = [](Machine& machine) {
		const auto target = bmsx::test::allocateTableReference(machine.cpu).address();
		auto& frame = *machine.cpu.rootThread()->currentFrame;
		frame.registers.set(1, valueTable(target));
		frame.setTop(2);
		return target;
	};
	const u32 target = setup(generated);
	require(setup(scalar) == target, "the test shares the same physical operands across modes");
	constexpr auto cycles = [](OpCode op) { return BASE_CYCLES[static_cast<u8>(op)]; };
	require(test::runCpuParity(generated.cpu, scalar.cpu, cycles(OpCode::MOV) + cycles(OpCode::CALL)) == RunResult::Yielded,
		"both cores stop at the child entry before the closing JMP");
	for (auto* machine : {&generated, &scalar}) {
		auto& frame = *machine->cpu.activeThread()->currentFrame;
		std::vector<u32> cells(captures);
		const auto record = test::seedTestCapturedClosure(machine->cpu, machine->rom.functionAddresses[2], cells);
		test::bindOpenUpvalueFixture(machine->memory, cells.back(), frame.thread->address, frame.stackBase(), 0u);
		u32 head = cells.back();
		for (u32 index = 0; index < captures - 1; ++index) {
			test::bindOpenUpvalueFixture(machine->memory, cells[index], frame.thread->address, frame.stackBase() + 1, head);
			head = cells[index];
		}
		frame.controlMemory->writeRamRecordWord(frame.controlOffset + bmsx::STOCK_FRAME_OPEN_HEAD, head);
		frame.registers.set(3, valueClosure(record));
		frame.setTop(4);
	}
	const u32 control = bmsx::HeapAllocator(generated.cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	const auto step = [](Machine& machine) { return bmsx::test::GcHeap(machine.cpu).step(valueNil(), valueNil(), valueNil()); };
	const auto firstWork = step(generated);
	require(step(scalar) == firstWork && firstWork >= bmsx::test::GC_STEP_WORDS && firstWork <= bmsx::test::GC_STEP_WORDS + 4
		&& generated.memory.readRamRecordWord(control + bmsx::test::GC_TRACE_RECORD) == generated.cpu.rootThread()->address
		&& !bmsx::test::GcHeap(generated.cpu).isAlive(target), "marking stops within the open chain ahead of the distinct live tail");
	const u32 open = generated.memory.readRamRecordWord(control + bmsx::test::GC_THREAD_TRACE_OPEN);
	require(Upvalue::isOpen(generated.memory, open), "the live cursor points to an open capture before guest execution");
	const auto state = generated.cpu.captureRuntimeState();
	const auto ram = generated.memory.captureSaveState();

	require(test::runCpuParity(generated.cpu, scalar.cpu, cycles(OpCode::JMP) + captures) == RunResult::Yielded
		&& !Upvalue::isOpen(generated.memory, open) && generated.cpu.getFrameDepth() == 2,
		"the guest closes the saved cell without replacing the activation");
	require(step(generated) == step(scalar), "resuming a closed cursor is deterministic in both execution modes");
	require(test::runCpuParity(generated.cpu, scalar.cpu, cycles(OpCode::RET) + 1) == RunResult::Yielded
		&& generated.cpu.getFrameDepth() == 1, "RET transfers the real capture owner into the caller's window");
	for (int i = 0; bmsx::test::GcHeap(generated.cpu).active() && i < 30; ++i)
		require(step(generated) == step(scalar), "mark and cleanup work stay paired");
	const u32 returned = valuePayload(generated.cpu.readFrameRegister(0, 0));
	const auto expected = generated.memory.captureSaveState();
	require(!bmsx::test::GcHeap(generated.cpu).active() && test::sameLanguageRam(generated.cpu, scalar.cpu)
		&& bmsx::test::GcHeap(generated.cpu).tableRecordAddress(target) == target
		&& Upvalue::load(generated.memory, ClosureRecord::captureAddress(generated.memory, returned, captures - 1)) == valueTable(target),
		"the returned closed Closure preserves the only path to the originally unvisited capture");

	generated.memory.restoreSaveState(ram);
	generated.cpu.restoreRuntimeState(state);
	generated.cpu.runUntilDepth(0, cycles(OpCode::JMP) + captures);
	step(generated);
	generated.cpu.runUntilDepth(0, cycles(OpCode::RET) + 1);
	for (int i = 0; bmsx::test::GcHeap(generated.cpu).active() && i < 30; ++i) step(generated);
	require(generated.memory.captureSaveState().ram == expected.ram, "save/load resumes a real Thread's open capture frontier");
}

void resumesTableAfterPrimitiveDisplacement() {
	constexpr u32 count = 4096, occupiedTail = 1000;
	std::array<i32, count> keys{};
	i32 victimKey = 0;
	for (i32 key = -1, remaining = count; remaining != 0 || victimKey == 0; --key) {
		const u32 home = hashCanonicalTableKey(valueInteger(key)) & (count - 1u);
		if (keys[home] == 0) { keys[home] = key; --remaining; }
		else if (home == 0 && victimKey == 0) victimKey = key;
	}
	Machine machine(image(), true);
	auto& cpu = machine.cpu;
	auto heap = bmsx::test::GcHeap(cpu);
	auto& memory = machine.memory;
	auto table = bmsx::test::allocateTableReference(cpu, 0, count);
	const u32 victim = bmsx::test::allocateTableReference(cpu).address();
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(table.address()));
	frame.setTop(1);
	table.setInteger(keys[0], valueInteger(0));
	table.setInteger(victimKey, valueTable(victim)); // chained at the last node
	for (u32 home = occupiedTail; home < count - 1; ++home) table.setInteger(keys[home], valueInteger(0));
	Value key, value;
	require(table.loadStoredEntry(count - 1, key, value) && key == valueInteger(victimKey),
		"the real hash insertion placed the live edge at its unvisited high node");
	const u32 control = bmsx::HeapAllocator(cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	const auto advance = [&] { return bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil()); };
	const auto work = advance();
	require(work >= bmsx::test::GC_STEP_WORDS && work <= bmsx::test::GC_STEP_WORDS + 1
		&& memory.readRamRecordWord(control + bmsx::test::GC_TRACE_RECORD) == table.address()
		&& memory.readRamRecordWord(control + bmsx::test::GC_TRACE_CURSOR) > occupiedTail
		&& !heap.isAlive(victim), "the first grant suspends a hash scan ahead of the new spill destination");

	const auto state = cpu.captureRuntimeState();
	const auto ram = memory.captureSaveState();
	const auto finish = [&] {
		table.setInteger(keys.back(), valueInteger(1)); // neither operand is a GC edge
		require(table.loadStoredEntry(occupiedTail - 1, key, value) && key == valueInteger(victimKey)
			&& value == valueTable(victim), "primitive insertion moved the unvisited reference behind the old cursor");
		require(memory.readRamRecordWord(control + bmsx::test::GC_TRACE_RECORD) == 0u, "a physical move withdraws the old scan frontier");
		for (int step = 0; heap.active() && step < 20; ++step) advance();
		require(!heap.active() && heap.tableRecordAddress(victim) == victim, "the next pass retains the displaced live reference");
		return memory.captureSaveState().ram;
	};
	const auto expected = finish();
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(state);
	require(finish() == expected, "restore captures the exact hash scan frontier and replays structural invalidation");
}

void weakKeysTraceStrongValues() {
	Machine machine(image(), true);
	auto& cpu = machine.cpu;
	auto heap = bmsx::test::GcHeap(cpu);
	auto& frame = *cpu.rootThread()->currentFrame;
	const auto modeKey = bmsx::test::StringPoolReference(cpu).intern("__mode");
	auto entries = bmsx::test::allocateTableReference(cpu), both = bmsx::test::allocateTableReference(cpu);
	auto weakKeys = bmsx::test::allocateTableReference(cpu), weakBoth = bmsx::test::allocateTableReference(cpu);
	weakKeys.setStringKey(modeKey, valueString(bmsx::test::StringPoolReference(cpu).intern("k")));
	weakBoth.setStringKey(modeKey, valueString(bmsx::test::StringPoolReference(cpu).intern("kv")));
	entries.setMetatableAddress(weakKeys.address());
	both.setMetatableAddress(weakBoth.address());
	frame.registers.set(0, valueTable(entries.address()));
	frame.registers.set(1, valueTable(both.address()));
	frame.setTop(2);

	auto key = bmsx::test::allocateTableReference(cpu), value = bmsx::test::allocateTableReference(cpu);
	value.setInteger(1, valueTable(key.address()));
	entries.set(valueTable(key.address()), valueTable(value.address()));
	auto dropKey = bmsx::test::allocateTableReference(cpu), dropValue = bmsx::test::allocateTableReference(cpu);
	dropValue.setInteger(1, valueTable(dropKey.address()));
	both.set(valueTable(dropKey.address()), valueTable(dropValue.address()));
	bmsx::test::GcHeap(cpu).collect();
	require(heap.tableRecordAddress(key.address()) == key.address()
		&& entries.get(valueTable(key.address())) == valueTable(value.address()),
		"the strong value in a weak-key entry keeps its own key alive");
	require(heap.tableRecordAddress(dropKey.address()) == 0u && heap.tableRecordAddress(dropValue.address()) == 0u
		&& isNil(both.get(valueTable(dropKey.address()))), "weak-key-and-value entries do not retain the same cycle");

	value.setInteger(1, valueNil());
	bmsx::test::GcHeap(cpu).collect();
	require(heap.tableRecordAddress(key.address()) == 0u && heap.tableRecordAddress(value.address()) == value.address()
		&& isNil(entries.get(valueTable(key.address()))), "the dead key drops its entry after its value was marked");
	bmsx::test::GcHeap(cpu).collect();
	require(heap.tableRecordAddress(value.address()) == 0u, "the dropped entry cannot retain its value in the next cycle");
}

void weakHashClearingOnlyMarksSurvivingStrings() {
	Machine machine(image(), true);
	auto& cpu = machine.cpu;
	bmsx::test::StringPoolReference strings(cpu);
	auto weak = bmsx::test::allocateTableReference(cpu, 0, 8), meta = bmsx::test::allocateTableReference(cpu, 0, 1);
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(weak.address())); frame.setTop(1);
	meta.setStringKey(strings.intern("__mode"), valueString(strings.intern("kv")));
	weak.setMetatableAddress(meta.address());
	weak.setStringKey(strings.intern("orphan key"), valueTable(bmsx::test::allocateTableReference(cpu).address()));
	weak.set(valueTable(bmsx::test::allocateTableReference(cpu).address()), valueString(strings.intern("orphan value")));
	const auto key = strings.intern("retained key"), value = strings.intern("retained value");
	weak.setStringKey(key, valueString(value));
	bmsx::test::GcHeap(cpu).collect();
	require(!strings.find("orphan key") && !strings.find("orphan value"), "dead pairs do not retain either string");
	require(strings.find("retained key") == key && strings.find("retained value") == value
		&& weak.getStringKey(key) == valueString(value), "surviving weak pairs retain both strings");
}

void weakValuesSkipMarkingStorageWithoutStrongEdges() {
	for (bool bothWeak : {false, true}) {
		Machine machine(image(), true);
		auto& cpu = machine.cpu;
		auto heap = bmsx::test::GcHeap(cpu);
		bmsx::test::StringPoolReference strings(cpu);
		constexpr u32 slots = 2 * bmsx::test::GC_STEP_WORDS;
		auto weak = bmsx::test::allocateTableReference(cpu, slots, bothWeak ? slots : 1u);
		auto meta = bmsx::test::allocateTableReference(cpu, 0, 1);
		meta.setStringKey(strings.intern("__mode"), valueString(strings.intern(bothWeak ? "kv" : "v")));
		weak.setMetatableAddress(meta.address());
		auto& frame = *cpu.rootThread()->currentFrame;
		frame.registers.set(0, valueTable(weak.address())); frame.setTop(1);
		const u32 deadValue = bmsx::test::allocateTableReference(cpu).address(), key = bmsx::test::allocateTableReference(cpu).address();
		const auto text = strings.intern("text held only by a surviving weak entry");
		weak.setInteger(1, valueTable(deadValue));
		weak.setInteger(slots, valueString(text));
		weak.set(valueTable(key), valueInteger(17));

		bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil());
		require(heap.finalMarkPending() && !heap.isAlive(deadValue) && heap.isAlive(key) == !bothWeak,
			"one mark quantum skips the weak array, marking only the hash keys when strong");
		require(weak.getInteger(1) == valueTable(deadValue), "marking does not clear weak entries");
		int finalSteps = 0;
		while (heap.finalMarkPending() && finalSteps < 16) { heap.stepFinalMark(); ++finalSteps; }
		require(heap.phase() == bmsx::test::GcPhase::Sweep && finalSteps > 1, "real weak clearing remains resumable");
		while (heap.active()) bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil());
		require(isNil(weak.getInteger(1)) && heap.tableRecordAddress(deadValue) == 0u,
			"the final pass clears dead weak values");
		require(weak.get(valueTable(key)) == (bothWeak ? valueNil() : valueInteger(17))
			&& heap.tableRecordAddress(key) == (bothWeak ? 0u : key), "only the strong hash key survives");
		require(weak.getInteger(slots) == valueString(text)
			&& strings.find("text held only by a surviving weak entry") == text, "the final pass retains weak Strings");
	}
}

void incrementalSharedWeakMode() {
	Machine machine(image());
	auto& cpu = machine.cpu;
	auto roots = bmsx::test::allocateTableReference(cpu, 1024, 0);
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(roots.address()));
	frame.writeControl(bmsx::FrameField::Top, 1);
	for (int i = 1; i <= 1000; ++i) roots.setInteger(i, valueTable(bmsx::test::allocateTableReference(cpu).address()));
	const auto modeKey = bmsx::test::StringPoolReference(cpu).intern("__mode");
	auto metatable = bmsx::test::allocateTableReference(cpu, 0, 1);
	metatable.setStringKey(modeKey, valueString(bmsx::test::StringPoolReference(cpu).intern("v")));
	auto weak = bmsx::test::asReferenceTable(roots.getInteger(1000), bmsx::test::GcHeap(cpu));
	auto following = bmsx::test::asReferenceTable(roots.getInteger(999), bmsx::test::GcHeap(cpu));
	weak.setMetatableAddress(metatable.address());
	following.setMetatableAddress(metatable.address());
	auto child = bmsx::test::allocateTableReference(cpu);
	const Value childValue = valueTable(child.address());
	weak.setInteger(1, childValue);
	bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil());
	const auto index = [](u32 address) { return (address & bmsx::test::GC_RECORD_MASK) >> bmsx::test::GC_RECORD_SHIFT; };
	const u32 control = bmsx::HeapAllocator(cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	require(bmsx::test::GcHeap(cpu).phase() == bmsx::test::GcPhase::Mark && (machine.memory.readRamRecordByte(weak.address() + bmsx::test::GC_COLOR_OFFSET) & bmsx::test::GC_COLOR_MASK) == 3
		&& (machine.memory.readRamRecordByte(child.address() + bmsx::test::GC_COLOR_OFFSET) & bmsx::test::GC_COLOR_MASK) == bmsx::test::GcHeap(cpu).white()
		&& machine.memory.readRamRecordWord(control + bmsx::test::GC_WEAK_VISITS) == index(weak.address())
		&& machine.memory.readRamRecordWord(control + bmsx::test::GC_WEAK_VISITS + bmsx::test::GC_VISIT_TAIL) == index(following.address())
		&& machine.memory.readRamRecordWord(control + bmsx::test::GC_WEAK_VISITS + bmsx::test::GC_VISIT_COUNT) == 2,
		"the weak visit list records the two Tables in discovery order without keeping the weak value alive");
	require(machine.memory.readRamRecordWord(control + bmsx::test::GC_THREAD_VISITS) == index(cpu.rootThread()->address)
		&& machine.memory.readRamRecordWord(control + bmsx::test::GC_THREAD_VISITS + bmsx::test::GC_VISIT_COUNT) == 1,
		"the scanned Thread is pending its next remark");
	const u32 weakAddress = weak.address(), metaAddress = metatable.address();
	const auto saved = cpu.captureRuntimeState();
	const auto ram = machine.memory.captureSaveState();
	machine.memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(saved);
	require(machine.memory.captureSaveState().ram == ram.ram, "RAM restores both pending visit lists without rewriting them");
	require(bmsx::test::GcHeap(cpu).tableRecordAddress(metaAddress) == metatable.address()
		&& bmsx::test::GcHeap(cpu).tableRecordAddress(weakAddress) == weak.address(), "restore preserves both live physical table records");
	metatable.setStringKey(modeKey, valueNil());
	while (bmsx::test::GcHeap(cpu).active()) bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil());
	require(weak.getInteger(1) == childValue && bmsx::test::GcHeap(cpu).tableRecordAddress(valuePayload(childValue)),
		"atomic remark observes the shared metatable change after restore");
	require(machine.memory.readRamRecordWord(control + bmsx::test::GC_WEAK_VISITS + bmsx::test::GC_VISIT_COUNT) == 0
		&& machine.memory.readRamRecordWord(control + bmsx::test::GC_THREAD_VISITS + bmsx::test::GC_VISIT_COUNT) == 0,
		"both physical lists are empty after collection");
	bmsx::test::GcHeap(cpu).collect();
	require(weak.getInteger(1) == childValue, "the newly strong entry retains its child in the next cycle");
}

void resumesMetatableModeProbe() {
	Machine machine(image(), true);
	auto& cpu = machine.cpu;
	auto heap = bmsx::test::GcHeap(cpu);
	auto& memory = machine.memory;
	constexpr u32 capacity = 2 * bmsx::test::GC_STEP_WORDS;
	const auto mode = bmsx::test::StringPoolReference(cpu).intern("__mode");
	const auto home = hashCanonicalTableKey(valueString(mode)) & (capacity - 1u);
	auto target = bmsx::test::allocateTableReference(cpu, 1, 0), meta = bmsx::test::allocateTableReference(cpu, 0, capacity);
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(target.address()));
	frame.setTop(1);
	target.setMetatableAddress(meta.address());
	for (i32 key = -1, count = 0; count < static_cast<i32>(bmsx::test::GC_STEP_WORDS + 64); --key) {
		if ((hashCanonicalTableKey(valueInteger(key)) & (capacity - 1u)) != home) continue;
		meta.setInteger(key, valueInteger(1));
		if (count++ == 0) meta.setStringKey(mode, valueString(bmsx::test::StringPoolReference(cpu).intern("kv")));
	}
	auto watched = bmsx::test::allocateTableReference(cpu);
	target.setInteger(1, valueTable(watched.address()));
	const u32 control = bmsx::HeapAllocator(cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	const auto read = [&](u32 field) { return memory.readRamRecordWord(control + field); };
	const auto advance = [&] { return bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil()); };
	size_t inspected = 0;
	for (int step = 0; read(bmsx::test::GC_MODE_META) == 0u && step < 20; ++step) inspected = advance();
	require(read(bmsx::test::GC_MODE_META) == meta.address() && read(bmsx::test::GC_TRACE_RECORD) == target.address()
		&& read(bmsx::test::GC_MODE_NODE) != home && !heap.isAlive(watched.address()) && inspected == bmsx::test::GC_STEP_WORDS,
		"a real colliding metatable search spends its quantum before suspending");
	const auto state = cpu.captureRuntimeState();
	const auto ram = memory.captureSaveState();
	const auto finish = [&](bool move) {
		if (move) {
			meta.clear();
			require(read(bmsx::test::GC_MODE_META) == 0u && read(bmsx::test::GC_TRACE_RECORD) == 0u, "an owning metatable shape write cancels its probe");
		}
		for (int step = 0; heap.active() && step < 50; ++step) advance();
		require(!heap.active() && heap.tableRecordAddress(watched.address()) == (move ? watched.address() : 0u),
			"both the completed weak lookup and the withdrawn strong lookup produce exact liveness");
		return memory.captureSaveState().ram;
	};
	const auto expected = finish(false);
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(state);
	require(finish(false) == expected, "rewind resumes the same metatable topology");
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(state);
	finish(true);
}

void resumesFinalWeakCleanup() {
	Machine machine(image(), true);
	auto& cpu = machine.cpu;
	auto heap = bmsx::test::GcHeap(cpu);
	auto& memory = machine.memory;
	constexpr u32 slots = 3 * bmsx::test::GC_STEP_WORDS;
	auto weak = bmsx::test::allocateTableReference(cpu, slots, 0), strong = bmsx::test::allocateTableReference(cpu, 1, 0);
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(weak.address()));
	frame.registers.set(1, valueTable(strong.address()));
	frame.setTop(2);
	const auto mode = bmsx::test::StringPoolReference(cpu).intern("__mode");
	auto weakMeta = bmsx::test::allocateTableReference(cpu, 0, 1), strongMeta = bmsx::test::allocateTableReference(cpu, 0, 1);
	weakMeta.setStringKey(mode, valueString(bmsx::test::StringPoolReference(cpu).intern("v")));
	strongMeta.setStringKey(mode, valueString(bmsx::test::StringPoolReference(cpu).intern("very")));
	weak.setMetatableAddress(weakMeta.address());
	strong.setMetatableAddress(strongMeta.address());
	auto onlyStrong = bmsx::test::allocateTableReference(cpu), first = bmsx::test::allocateTableReference(cpu), last = bmsx::test::allocateTableReference(cpu);
	strong.setInteger(1, valueTable(onlyStrong.address()));
	weak.setInteger(1, valueTable(first.address()));
	weak.setInteger(slots, valueTable(last.address()));
	const auto advance = [&] { return bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil()); };
	for (int step = 0; heap.phase() != bmsx::test::GcPhase::Atomic && step < 30; ++step) advance();
	require(heap.phase() == bmsx::test::GcPhase::Atomic, "the last mark pass is ready");
	size_t cleared = 0;
	for (int step = 0; !isNil(weak.getInteger(1)) && step < 30; ++step) cleared = heap.stepFinalMark();
	require(heap.phase() == bmsx::test::GcPhase::Atomic && isNil(weak.getInteger(1))
		&& weak.getInteger(slots) == valueTable(last.address())
		&& heap.tableRecordAddress(first.address()) == first.address() && cleared == bmsx::test::GC_STEP_WORDS,
		"the final pass spends its reported quantum clearing only a prefix before object reclamation");
	const u32 control = bmsx::HeapAllocator(cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	require(memory.readRamRecordWord(control + bmsx::test::GC_TRACE_RECORD) == weak.address(), "a weak slot frontier is present in RAM");
	const auto state = cpu.captureRuntimeState();
	const auto ram = memory.captureSaveState();
	const auto finish = [&] {
		for (int step = 0; heap.phase() == bmsx::test::GcPhase::Atomic && step < 30; ++step) heap.stepFinalMark();
		require(heap.phase() == bmsx::test::GcPhase::Sweep && isNil(weak.getInteger(slots)), "all weak entries are resolved before sweep starts");
		for (int step = 0; heap.active() && step < 40; ++step) advance();
		require(!heap.active() && heap.tableRecordAddress(first.address()) == 0u && heap.tableRecordAddress(last.address()) == 0u
			&& heap.tableRecordAddress(onlyStrong.address()) == onlyStrong.address(),
			"the two weak values die; a String merely containing v selects strong entries");
		return memory.captureSaveState().ram;
	};
	const auto expected = finish();
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(state);
	require(finish() == expected, "partly cleared weak entries replay to identical RAM");
}

void resumesWeakTableRemark() {
	Machine machine(image(), true);
	auto& cpu = machine.cpu;
	auto heap = bmsx::test::GcHeap(cpu);
	auto& memory = machine.memory;
	constexpr u32 count = bmsx::test::GC_STEP_WORDS + 256;
	const auto globalKey = bmsx::test::StringPoolReference(cpu).intern("late remark global");
	NativeGlobalBankReference::setGlobalByKey(cpu, globalKey, valueNil());
	auto roots = bmsx::test::allocateTableReference(cpu, count, 0), changed = bmsx::test::allocateTableReference(cpu);
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(roots.address()));
	frame.registers.set(1, valueTable(changed.address()));
	frame.setTop(2);
	const auto modeKey = bmsx::test::StringPoolReference(cpu).intern("__mode");
	auto meta = bmsx::test::allocateTableReference(cpu, 0, 1);
	meta.setStringKey(modeKey, valueString(bmsx::test::StringPoolReference(cpu).intern("v")));
	auto watcher = bmsx::test::allocateTableReference(cpu, 1, 0);
	watcher.setMetatableAddress(meta.address());
	roots.setInteger(count, valueTable(watcher.address()));
	for (u32 slot = 1; slot < count; ++slot) {
		auto child = bmsx::test::allocateTableReference(cpu);
		child.setMetatableAddress(meta.address());
		roots.setInteger(slot, valueTable(child.address()));
	}
	auto watched = bmsx::test::allocateTableReference(cpu);
	watcher.setInteger(1, valueTable(watched.address()));
	const u32 control = bmsx::HeapAllocator(cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	const auto read = [&](u32 field) { return memory.readRamRecordWord(control + field); };
	const auto advance = [&] { return bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil()); };
	const u32 head = (watcher.address() & bmsx::test::GC_RECORD_MASK) >> bmsx::test::GC_RECORD_SHIFT;
	size_t visited = 0;
	for (int step = 0; read(bmsx::test::GC_REMARK_VISIT_INDEX) == 0u && step < 100; ++step) visited = advance();
	const auto cursor = read(bmsx::test::GC_REMARK_VISIT_INDEX);
	require(cursor != 0u && cursor != head && read(bmsx::test::GC_REMARK_VISIT_STATE) != 0u
		&& read(bmsx::test::GC_WEAK_VISITS) == head && read(bmsx::test::GC_WEAK_VISITS + bmsx::test::GC_VISIT_COUNT) == count
		&& heap.phase() == bmsx::test::GcPhase::Mark && !heap.isAlive(watched.address()) && visited == bmsx::test::GC_STEP_WORDS,
		"a partially clocked weak-table remark spends its quantum and retains the original list");
	const auto state = cpu.captureRuntimeState();
	const auto ram = memory.captureSaveState();
	const auto finish = [&] {
		require(read(bmsx::test::GC_REMARK_VISIT_INDEX) == cursor, "remark resumes from the saved visit");
		auto late = bmsx::test::allocateTableReference(cpu);
		changed.setInteger(1, valueTable(late.address()));
		meta.setStringKey(modeKey, valueNil());
		require(!heap.isAlive(late.address()), "the intervening write is not marked eagerly");
		auto global = bmsx::test::allocateTableReference(cpu, 1, 0), child = bmsx::test::allocateTableReference(cpu);
		global.setInteger(1, valueTable(child.address()));
		NativeGlobalBankReference::setGlobalByKey(cpu, globalKey, valueTable(global.address()));
		require(heap.isAlive(global.address()) && !heap.isAlive(child.address()), "the global queues its new parent during visits");
		for (int step = 0; heap.active() && step < 100; ++step) advance();
		require(!heap.active() && read(bmsx::test::GC_REMARK_VISIT_STATE) == 0u
			&& heap.tableRecordAddress(watched.address()) == watched.address()
			&& heap.tableRecordAddress(late.address()) == late.address()
			&& heap.tableRecordAddress(child.address()) == child.address(),
			"remark uses the current weak mode and retains intervening writes");
		return memory.captureSaveState().ram;
	};
	const auto expected = finish();
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(state);
	require(finish() == expected, "partially visited weak list replays to identical RAM");
}

void consumesSelfLinkedGrayEdge() {
	Machine machine(image()); auto& cpu = machine.cpu; auto gc = bmsx::test::GcHeap(cpu);
	auto rooted = bmsx::test::allocateTableReference(cpu);
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(rooted.address()));
	frame.writeControl(FrameField::Top, 1);
	const u32 index = (rooted.address() & bmsx::test::GC_RECORD_MASK) >> bmsx::test::GC_RECORD_SHIFT;
	machine.memory.writeRamRecordByte(rooted.address() + bmsx::test::GC_COLOR_OFFSET, 2);
	machine.memory.writeRamRecordWord(rooted.address() + bmsx::test::GC_RECORD_LINK, index);
	machine.memory.writeRamRecordWord(gc.changedHeadOffset(), index);
	gc.step(valueNil(), valueNil(), valueNil());
	require(gc.phase() == bmsx::test::GcPhase::Atomic && (machine.memory.readRamRecordByte(rooted.address() + bmsx::test::GC_COLOR_OFFSET) & bmsx::test::GC_COLOR_MASK) == 3
		&& machine.memory.readRamRecordWord(rooted.address() + bmsx::test::GC_RECORD_LINK) == 0,
		"consuming the mark and link terminates a circular physical queue");
	while (gc.active()) gc.step(valueNil(), valueNil(), valueNil());
	require(gc.tableRecordAddress(rooted.address()) == rooted.address(), "the already visited Table remains reachable");
}

void secondMarkPassAndCredit() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(bmsx::test::allocateTableReference(cpu, 8192, 0).address()));
	frame.registers.set(1, valueTable(bmsx::test::allocateTableReference(cpu).address()));
	frame.registers.set(2, valueTable(bmsx::test::allocateTableReference(cpu).address()));
	frame.writeControl(bmsx::FrameField::Top, 3);
	const auto before = bmsx::LuaHeap(cpu).usedBytes();
	bmsx::LuaHeap(cpu).setCollectionTarget(before); cpu.instructionBudgetRemaining = 0;
	bmsx::test::allocateTableReference(cpu);
	const u32 control = bmsx::HeapAllocator(cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	require(cpu.instructionBudgetRemaining == 0 && bmsx::LuaHeap(cpu).collectionTarget() == before + 1024
		&& cpu.memory().readRamRecordWord(control + bmsx::test::GC_TRACE_RECORD) == valuePayload(frame.registers.get(0)),
		"a small admission earns one baseline quantum of credit and does not debit the guest");
	const auto firstCursor = cpu.memory().readRamRecordWord(control + bmsx::test::GC_TRACE_CURSOR);
	bmsx::test::allocateTableReference(cpu, 3200, 0);
	require(bmsx::LuaHeap(cpu).collectionTarget() == before + 1024 + 2 * bmsx::test::GC_STEP_WORDS
		&& bmsx::LuaHeap(cpu).collectionTarget() < bmsx::LuaHeap(cpu).usedBytes()
		&& cpu.memory().readRamRecordWord(control + bmsx::test::GC_TRACE_CURSOR) == firstCursor + bmsx::test::GC_STEP_WORDS,
		"a large admission spends at most one quantum and carries its unpaid debt");
	u32 phases = 0;
	for (int i = 0; i < 12; ++i) {
		auto target = bmsx::test::asReferenceTable(cpu.rootThread()->currentFrame->registers.get(0), bmsx::test::GcHeap(cpu));
		target.setInteger(1, cpu.rootThread()->currentFrame->registers.get(1 + (i & 1)));
		bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil());
		const auto state = cpu.captureRuntimeState(); phases |= 1u << static_cast<u32>(bmsx::test::GcHeap(cpu).phase());
		const auto ram = cpu.memory().captureSaveState();
		cpu.memory().restoreSaveState(ram); cpu.restoreRuntimeState(state);
		require(cpu.memory().captureSaveState().ram == ram.ram,
			"restore leaves both physical gray queues in RAM unchanged");
		if (bmsx::test::GcHeap(cpu).phase() == bmsx::test::GcPhase::Atomic) break;
	}
	require((phases & 12u) == 12u, "continuous stores do not restart either incremental mark pass indefinitely");
	auto target = bmsx::test::asReferenceTable(cpu.rootThread()->currentFrame->registers.get(0), bmsx::test::GcHeap(cpu));
	auto late = bmsx::test::allocateTableReference(cpu); target.setInteger(2, valueTable(late.address()));
	while (bmsx::test::GcHeap(cpu).active()) bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil());
	require(target.getInteger(2) == valueTable(late.address()), "final remark retains writes after the second pass");
}

void strongWritesLeaveLargeTablesOutOfFinalRemark(bool grows) {
	Machine machine(image());
	auto& cpu = machine.cpu;
	auto heap = bmsx::test::GcHeap(cpu);
	auto& memory = machine.memory;
	constexpr u32 slots = 2 * bmsx::test::GC_STEP_WORDS;
	auto table = bmsx::test::allocateTableReference(cpu, slots, grows ? 0 : 16);
	auto pending = bmsx::test::allocateTableReference(cpu, slots);
	const u32 key = bmsx::test::allocateTableReference(cpu).address(), value = bmsx::test::allocateTableReference(cpu).address();
	const auto text = bmsx::test::StringPoolReference(cpu).intern("forward mark across a checkpoint");
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(table.address()));
	frame.registers.set(1, valueTable(pending.address()));
	frame.setTop(2);
	const u32 control = bmsx::HeapAllocator(cpu.memory()).managementOffset() + bmsx::test::HEAP_GC_CONTROL_OFFSET;
	const auto phase = [&](u32 offset) { return memory.readRamRecordWord(control + offset); };
	const auto color = [&](u32 record) { return memory.readRamRecordByte(record + bmsx::test::GC_COLOR_OFFSET) & bmsx::test::GC_COLOR_MASK; };
	const auto step = [&] { return heap.step(valueNil(), valueNil(), valueNil(), 0u, false, 256u); };
	// Revisit one large table in the second pass so that there is a live
	// mutator interval with another large table already completely scanned.
	for (unsigned i = 0; i < 256
		&& (color(pending.address()) != 3u || phase(bmsx::test::GC_TRACE_RECORD) == pending.address()); ++i) step();
	require(heap.phase() == bmsx::test::GcPhase::Mark && color(pending.address()) == 3u, "first scan leaves a black pending table");
	pending.setInteger(1, valueTable(table.address()));
	for (unsigned i = 0; i < 256 && heap.phase() == bmsx::test::GcPhase::Mark; ++i) step();
	require(heap.phase() == bmsx::test::GcPhase::MarkAgain && color(table.address()) == 3u
		&& !heap.isAlive(key) && !heap.isAlive(value), "isolated writes start in the live second pass");

	const u32 changed = phase(bmsx::test::GC_CHANGED_HEAD), work = phase(bmsx::test::GC_EPOCH_WORK);
	const u32 backing = table.hashAddress();
	table.set(valueTable(key), valueTable(value));
	require((table.hashAddress() != backing) == grows,
		"the insertion exercises the intended storage placement path");
	table.setInteger(1, valueString(text));
	require(color(table.address()) == 3u && phase(bmsx::test::GC_CHANGED_HEAD) == changed
		&& heap.isAlive(key) && heap.isAlive(value), "both inserted hash edges go to the live trace, not a table rescan");
	require(phase(bmsx::test::GC_EPOCH_WORK) == work + 1u && bmsx::test::StringPoolReference(cpu).takeMarkWork() == 0u,
		"a new String mark is credited before the host can take a checkpoint");
	const auto snapshot = memory.captureSaveState();
	const auto state = cpu.captureRuntimeState();
	const auto finish = [&] {
		while (heap.phase() == bmsx::test::GcPhase::MarkAgain) step();
		const auto stoppedWork = heap.finishFinalMark();
		require(stoppedWork < slots, "the stopped pass does not revisit the large table");
		while (heap.active()) step();
		require(heap.tableRecordAddress(key) == key && heap.tableRecordAddress(value) == value
			&& table.get(valueTable(key)) == valueTable(value) && bmsx::test::StringPoolReference(cpu).find("forward mark across a checkpoint") == text,
			"all newly reached objects are retained");
		return memory.captureSaveState().ram;
	};
	const auto expected = finish();
	memory.restoreSaveState(snapshot);
	cpu.restoreRuntimeState(state);
	require(finish() == expected, "late forward marking and accounting replay exactly");
}

void automaticAssistDefersScopedRoots() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto& memory = machine.memory;
	bmsx::test::StringPoolReference strings(cpu);
	auto heap = bmsx::test::GcHeap(cpu, &strings.localRoots());
	bmsx::LuaHeap budget(cpu, &strings.localRoots());
	auto& frame = *cpu.rootThread()->currentFrame;
	u32 published = 0u, temporary = 0u;
	StringId publishedText = 0u, temporaryText = 0u;
	std::string deadName;
	{
		strings.beginLocalRoots();
		for (u32 index = 0; index < bmsx::test::GC_STEP_WORDS + 64u; ++index) {
			temporary = published;
			temporaryText = publishedText;
			published = bmsx::test::allocateTableReference(cpu, 0, 0, &strings.localRoots()).address();
			publishedText = strings.intern("scoped-root-" + std::to_string(index));
		}
		const u8 oldEpoch = memory.readRamRecordByte(publishedText + 1u);
		const auto assist = [&] {
			budget.setCollectionTarget(0);
			budget.admit(0);
			require(heap.finalMarkPending() && !heap.isAlive(published),
				"one assist reaches the safepoint without traversing the host Value scope");
		};
		assist();
		require(memory.readRamRecordByte(publishedText + 1u) == oldEpoch, "the assist did not traverse the String scope");
		budget.collectRuntime(valueTable(published), valueTable(temporary));
		deadName = strings.toString(temporaryText);
		require(heap.tableRecordAddress(temporary) == temporary && strings.find(deadName) == temporaryText,
			"a synchronous collection visits the active host scope");

		assist();
		frame.registers.set(0, valueTable(published));
		frame.registers.set(1, valueString(publishedText));
		frame.setTop(2);
		strings.endLocalRoots();
	}
	for (int step = 0; heap.finalMarkPending() && step < 20; ++step) heap.stepFinalMark();
	for (int step = 0; heap.active() && step < 20; ++step) heap.step(valueNil(), valueNil(), valueNil());
	require(!heap.active() && heap.tableRecordAddress(published) == published
		&& strings.find(strings.toString(publishedText)) == publishedText,
		"final guest roots include the late publication");
	require(heap.tableRecordAddress(temporary) == 0u && !strings.find(deadName),
		"a preliminary assist does not keep released host roots alive");
}

void referenceExplicitAtomicOwnsOnePass() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto heap = bmsx::test::GcHeap(cpu);
	auto weak = bmsx::test::allocateTableReference(cpu, 2 * bmsx::test::GC_STEP_WORDS, 0), meta = bmsx::test::allocateTableReference(cpu, 0, 1);
	meta.setStringKey(bmsx::test::StringPoolReference(cpu).intern("__mode"), valueString(bmsx::test::StringPoolReference(cpu).intern("v")));
	weak.setMetatableAddress(meta.address());
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(weak.address())); frame.setTop(1);
	for (int i = 0; !heap.finalMarkPending() && i < 20; ++i) bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil());
	require(heap.finalMarkPending(), "the final pass is ready");
	const auto state = cpu.captureRuntimeState();
	const auto ram = machine.memory.captureSaveState();
	const auto work = heap.finishFinalMark();
	require(work > bmsx::test::GC_STEP_WORDS, "the synchronous final step spans several physical quanta");
	machine.memory.restoreSaveState(ram); cpu.restoreRuntimeState(state);
	require(heap.step(valueNil(), valueNil(), valueNil()) == work && heap.phase() == bmsx::test::GcPhase::Sweep,
		"explicit Step's Atomic admission is a whole final pass, not a single atomic quantum");
}

void collectUnattachedThreadRecord() {
	Machine machine(image()); auto& cpu = machine.cpu; auto gc = bmsx::test::GcHeap(cpu); auto& memory = machine.memory;
	const size_t baselineWork = gc.collect();
	const size_t baselineBytes = bmsx::HeapAllocator(cpu.memory()).occupiedBytes();
	const u32 address = bmsx::test::allocateThreadRecordReference(cpu, 0u);
	constexpr u32 capacity = 64u;
	test::reserveReferenceThreadStorage(bmsx::test::GcHeap(cpu), address, capacity, 0, valueNil());
	const u32 block = ThreadRecord::read(memory, address, ThreadField::StackBlock);
	memory.writeRamRecordWord(address + bmsx::test::THREAD_STATUS, static_cast<u32>(bmsx::test::ThreadStatus::Suspended));
	memory.writeRamRecordWord(address + static_cast<u32>(ThreadField::FrameDepth), 1u);
	memory.writeRamRecordWord(address + static_cast<u32>(ThreadField::StackTop), 1u);
	const auto layout = ThreadRecord::storageLayout(memory, address);
	const u32 frame = layout.frameAddress(0);
	memory.writeRamRecordWord(frame + static_cast<u32>(FrameField::StackCapacity), bmsx::test::THREAD_INITIAL_VALUES);
	memory.writeRamRecordWord(frame + static_cast<u32>(FrameField::Top), 1u);
	const u32 child = bmsx::test::allocateTableReference(cpu).address();
	memory.writeRamRecordWord(block, child);
	memory.writeRamRecordByte(block + capacity * sizeof(u32), static_cast<u8>(ValueTag::Table));
	const bmsx::HeapAllocator arena(cpu.memory());
	const size_t stackBytes = arena.allocationBytes(block);
	const size_t bytes = stackBytes + arena.allocationBytes(address - bmsx::test::GC_OBJECT_PREFIX) + arena.allocationBytes(layout.frameBlock);
	const size_t childBytes = arena.allocationBytes(child - bmsx::test::GC_OBJECT_PREFIX);
	require(layout.block == block && gc.threadRecordAddress(address) == address && gc.allocationBytes(address) == bytes,
		"an issued raw Thread has its physical header and backing without an execution view");
	require(arena.occupiedBytes() == baselineBytes + bytes + childBytes,
		"the raw Thread and its sole table edge own only their guest allocations");
	const size_t liveWork = gc.collect(valueThread(address), valueNil(), valueNil(), address);
	const size_t threadWork = 3 * (20 + 14) + 2 * 2 + capacity * THREAD_STACK_SLOT_BYTES / sizeof(u32) + 2 + 1;
	require(liveWork == baselineWork + threadWork + TableRecord::HEADER_BYTES / sizeof(u32) + 1,
		"trace the active frame and live Value, clear the final tail, and sweep each record once");
	require(gc.threadRecordAddress(address) == address && gc.tableRecordAddress(child) == child
		&& memory.readRamRecordWord(block) == child,
		"a raw Thread root retains its unviewed frame's table slot");
	require(gc.collect(valueThread(address), valueNil(), valueNil(), address) == liveWork,
		"repeated collection follows the same RAM frame and charges no host attachment work");
	const size_t shrinkWork = gc.collect(valueThread(address));
	const auto reduced = ThreadRecord::storageLayout(memory, address);
	const size_t reducedBytes = bytes - stackBytes + arena.allocationBytes(reduced.block);
	require(reduced.valueCapacity == capacity / 2 && reduced.block == block && reduced.frameBlock == layout.frameBlock
		&& reduced.slots(memory).get(0) == valueTable(child)
		&& memory.readRamRecordWord(reduced.frameAddress(0) + static_cast<u32>(FrameField::Top)) == 1u,
		"shrinking retains the payload and frame addresses and moves the live tag");
	require(shrinkWork == liveWork + 2 * (reduced.valueBytes() / sizeof(u32))
		&& arena.occupiedBytes() == baselineBytes + reducedBytes + childBytes,
		"compaction charges the retained extent and releases the unused suffix");
	size_t deadWork = 0;
	while (gc.phase() != bmsx::test::GcPhase::Sweep) deadWork += gc.step(valueNil(), valueNil(), valueNil());
	const auto state = cpu.captureRuntimeState();
	const auto ram = memory.captureSaveState();
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(state);
	require(gc.threadRecordAddress(address) == address
		&& ThreadRecord::storageLayout(memory, address).block == reduced.block,
		"restore preserves the sweep victim's issued RAM record and owned backing");
	while (gc.active()) deadWork += gc.step(valueNil(), valueNil(), valueNil());
	require(deadWork == baselineWork + 2,
		"removing the raw Thread root leaves a sweep visit for the Thread and for its table");
	require(gc.threadRecordAddress(address) == 0u && gc.tableRecordAddress(child) == 0u
		&& memory.readRamRecordByte(address) == 0u && bmsx::HeapAllocator(cpu.memory()).occupiedBytes() == baselineBytes,
		"reclamation releases the unviewed Thread header, its owned backing and its sole child");
}

void sweepCoroutineRecord() {
	test::Blua32TestImage program;
	program.text.resize(2 * INSTRUCTION_BYTES);
	writeInstruction(program.text, 0, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	writeInstruction(program.text, 1, static_cast<u8>(OpCode::RET), 0, 1, 0);
	program.functions = {{.firstWord=0, .wordCount=1, .maxStack=8}, {.firstWord=1, .wordCount=1, .maxStack=2}};
	Machine machine(program); auto& cpu = machine.cpu; auto gc = bmsx::test::GcHeap(cpu);
	const u32 entry = test::seedTestRomClosure(cpu, machine.rom.functionAddresses[1]);
	const u32 address = bmsx::test::allocateThreadRecordReference(cpu, entry);
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueThread(address));
	require(gc.threadRecordAddress(address) == address, "fixture published a physical Thread reference");
	const auto bytes = gc.allocationBytes(address);
	frame.registers.set(1, valueClosure(cpu.memory().readRamRecordWord(address + bmsx::test::THREAD_ENTRY)));
	frame.writeControl(FrameField::Top, 2);
	const auto sweep = [&] {
		while (gc.phase() != bmsx::test::GcPhase::Sweep) gc.step(valueNil(), valueNil(), valueNil());
		size_t work = 0;
		while (gc.active()) work += gc.step(valueNil(), valueNil(), valueNil());
		return work;
	};
	const auto liveWork = sweep();
	const auto occupied = bmsx::HeapAllocator(cpu.memory()).occupiedBytes();
	require(gc.threadRecordAddress(address) == address, "reachable coroutine survives collection");
	frame.registers.set(0, valueNil());
	require(sweep() == liveWork, "a Thread has the same visit charge whether retained or released");
	require(gc.threadRecordAddress(address) == 0u && cpu.memory().readRamRecordByte(address) == 0
		&& bmsx::HeapAllocator(cpu.memory()).occupiedBytes() == occupied - bytes, "sweep frees both the coroutine slot and its owned stack");
	require(sweep() + 1 == liveWork, "only the surviving Thread is visited at the next collection");
}

void sweepUnselectsSuspendedTransferFrames() {
	constexpr u32 depth = 8u, width = 2u;
	test::Blua32TestImage program;
	program.text.resize(5u * INSTRUCTION_BYTES);
	writeInstruction(program.text, 0, static_cast<u8>(OpCode::MTC0), 1, COP0_CURRENT, 0);
	writeInstruction(program.text, 1, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	writeInstruction(program.text, 2, static_cast<u8>(OpCode::KSMI), 1, 0, 37);
	writeInstruction(program.text, 3, static_cast<u8>(OpCode::MTC0), 0, COP0_CURRENT, 0);
	writeInstruction(program.text, 4, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	program.functions = {{.firstWord=0, .wordCount=2, .maxStack=width}, {.firstWord=2, .wordCount=3, .maxStack=width}};
	Machine machine(program); auto& cpu = machine.cpu; auto& memory = cpu.memory();
	struct Observation { CPU& cpu; Thread* bank = nullptr; CallFrame* head = nullptr; size_t maxDepth = 0; bool rebound = false; } observation{cpu};
	cpu.setExecutionHook({+[](void* context, ExecutionDomainId, u32) {
		auto& out = *static_cast<Observation*>(context);
		auto* thread = out.cpu.activeThread();
		if (thread == out.cpu.rootThread()) return false;
		if (!out.bank) { out.bank = thread; out.head = thread->firstFrame; }
		if (out.rebound && thread->frameDepth() == 1u) {
			size_t attached = 0;
			for (auto* frame = thread->firstFrame; frame; frame = frame->next) ++attached;
			const u32 reserve = ThreadRecord::count(out.cpu.memory(), thread->address, ThreadField::FrameCapacity);
			require(thread == out.bank && thread->firstFrame == out.head && attached <= reserve && attached < depth,
				"a shallow selection reuses the head without attaching the retired deep tail");
		}
		out.maxDepth = std::max(out.maxDepth, thread->frameDepth());
		return false;
	}, &observation, ALL_EXECUTION_DOMAINS_MASK, 0u});
	const auto run = [&](u32 count) {
		const u32 entry = test::seedTestRomClosure(cpu, machine.rom.functionAddresses[1]);
		const u32 address = bmsx::test::allocateThreadRecordReference(cpu, entry);
		if (count > 1u) test::reserveReferenceThreadStorage(bmsx::test::GcHeap(cpu), address, count * width, count + 1u, valueThread(address));
		const auto backing = ThreadRecord::storageLayout(memory, address);
		const u32 pc = machine.rom.textAddress + 2u * INSTRUCTION_BYTES;
		for (u32 index = 0; index < count; ++index) {
			const i32 base = static_cast<i32>(index * width);
			const FrameEntryControl entryFrame{machine.rom.functionAddresses[1], pc, pc,
				frameBankWord(SYSTEM_EXECUTION_DOMAIN_ID), base, 0, {}, 1, entry, base, width};
			entryFrame.writeWords([&](FrameField field, u32 word) {
				memory.writeRamRecordWord(backing.frameAddress(index) + static_cast<u32>(field), word);
			});
		}
		memory.writeRamRecordWord(address + static_cast<u32>(ThreadField::FrameDepth), count);
		memory.writeRamRecordWord(address + static_cast<u32>(ThreadField::StackTop), count * width);
		memory.writeRamRecordWord(address + bmsx::test::THREAD_STATUS, static_cast<u32>(bmsx::test::ThreadStatus::Suspended));
		backing.slots(memory).set((count - 1u) * width, valueInteger(cpu.rootThread()->address));
		auto& root = *cpu.rootThread()->currentFrame;
		root.registers.set(0, valueThread(address));
		root.registers.set(1, valueInteger(address));
		root.setTop(2);
		require(cpu.runUntilDepth(0, 1000) == RunResult::Halted && cpu.activeThread() == cpu.rootThread(),
			"CURRENT runs the authored inactive frame chain and switches back");
		require(observation.maxDepth == count && observation.bank->address == address
			&& backing.slots(memory).get(count * width - 1u) == valueInteger(37),
			"the CPU used the selected context's physical frame window");
		return address;
	};
	const auto address = run(depth);
	cpu.rootThread()->currentFrame->registers.set(0, valueNil());
	do { bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil()); } while (bmsx::test::GcHeap(cpu).active());
	require(bmsx::test::GcHeap(cpu).threadRecordAddress(address) == 0u && observation.bank->address == 0u
		&& !observation.bank->firstFrame && !observation.bank->currentFrame && observation.bank->stack.size() == 0u,
		"automatic sweeping withdraws the entire borrowed frame view before freeing the record");
	observation.rebound = true;
	observation.maxDepth = 0u;
	cpu.clearHaltUntilIrq();
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0], machine.rom.textAddress);
	run(1u);
	cpu.reset();
	require(observation.bank->address == 0u && !observation.bank->firstFrame, "reset also withdraws cached transfers before replacing images");
}

void stackShrinkAndAdmission() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto* thread = cpu.rootThread(); auto& frame = *thread->currentFrame;
	test::resizeReferenceThreadStack(bmsx::test::GcHeap(cpu), *thread, 1024);
	frame.registers.set(0, valueInteger(123)); frame.writeControl(bmsx::FrameField::Top, 1);
	const u32 values = thread->stackOffset();
	do { bmsx::test::GcHeap(cpu).step(valueNil(), valueNil(), valueNil()); } while (bmsx::test::GcHeap(cpu).active());
	require(thread->stackCapacity == 1024 && thread->stackOffset() == values,
		"incremental collection reclaims objects without relocating a surviving stack");
	const size_t before = bmsx::LuaHeap(cpu).usedBytes();
	bmsx::test::GcHeap(cpu).collect();
	require(thread->stackCapacity == 512 && bmsx::LuaHeap(cpu).usedBytes() == before - 512 * THREAD_STACK_SLOT_BYTES,
		"sweep halves the cold stack and releases 512 logical Value slots");
	frame.registers.set(0, valueInteger(456));
	require(thread->stack.get(frame.stackBase()) == valueInteger(456), "frame register view is rebound by the Thread owner");
	frame.writeControl(bmsx::FrameField::StackCapacity, 200);
	test::reserveReferenceThreadFrame(bmsx::test::GcHeap(cpu), *thread, thread->stackCapacity);
	auto* child = thread->acquireFrame();
	child->writeControl(bmsx::FrameField::StackBase, 2); child->writeControl(bmsx::FrameField::StackCapacity, 8); child->writeControl(bmsx::FrameField::Top, 0);
	child->writeControl(bmsx::FrameField::Closure, frame.readControl(bmsx::FrameField::Closure)); child->executionImage = frame.executionImage;
	child->registers = thread->stack.subspan(2, 8);
	thread->enterFrame(child); thread->setStackTop(10);
	bmsx::test::GcHeap(cpu).collect();
	require(thread->stackCapacity == 512, "all caller windows participate in the shrink hysteresis");
	thread->leaveFrame(); frame.writeControl(bmsx::FrameField::StackCapacity, 8); thread->setStackTop(8);
	bmsx::LuaHeap(cpu).collectRuntime(valueNil(), valueNil(), valueNil(), thread->address);
	require(thread->stackCapacity == 512, "growth admission keeps the allocation being grown stable");
	bmsx::LuaHeap(cpu).setCollectionTarget(0);
	test::resizeReferenceThreadStack(bmsx::test::GcHeap(cpu), *thread, 2048);
	require(frame.registers.get(0) == valueInteger(456), "growth preserves values after prior shrink");
	const auto state = cpu.captureRuntimeState(); cpu.restoreRuntimeState(state);
	require(state == cpu.captureRuntimeState(),
		"shrunken and regrown stack storage survives snapshot replay");
}

void weakTableAdmissionReplansAfterCollection() {
	for (const bool reuseHome : {false, true}) {
		Machine machine(image()); auto& cpu = machine.cpu; bmsx::LuaHeap heap(cpu);
		constexpr u32 hash = 8;
		auto weak = bmsx::test::allocateTableReference(cpu, 0, hash), meta = bmsx::test::allocateTableReference(cpu, 0, 1);
		meta.setStringKey(bmsx::test::StringPoolReference(cpu).intern("__mode"), valueString(bmsx::test::StringPoolReference(cpu).intern("v")));
		weak.setMetatableAddress(meta.address());
		auto& frame = *cpu.rootThread()->currentFrame;
		frame.registers.set(0, valueTable(weak.address()));
		frame.setTop(1);
		bmsx::test::GcHeap(cpu).collect();
		const i32 weakKey = reuseHome ? 3 : 2, strongKey = reuseHome ? 2 : 3, incoming = 4;
		const auto home = [](i32 key) { return hashCanonicalTableKey(valueInteger(key)) & (hash - 1u); };
		require((home(weakKey) == home(incoming)) == reuseHome, "the fixture controls the vacancy at the incoming home");
		const u32 occupant = bmsx::test::allocateTableReference(cpu).address();
		weak.setInteger(weakKey, valueTable(occupant));
		weak.setInteger(strongKey, valueInteger(strongKey));
		u32 occupiedHomes = (1u << home(weakKey)) | (1u << home(strongKey));
		for (i32 key = -1; occupiedHomes != 0xffu; --key) {
			const u32 bit = 1u << home(key);
			if ((occupiedHomes & bit) != 0u) continue;
			weak.setInteger(key, valueInteger(key));
			occupiedHomes |= bit;
		}
		require(weak.arrayCapacity() == 0 && weak.hashSlots() == hash, "distinct homes fill the existing reservation");
		const auto storage = weak.hashAddress();
		// The three positive keys would require four array slots as well as
		// the present hash; the budget has no room for that projection.
		cpu.memory().writeRamRecordWord(bmsx::HeapAllocator(cpu.memory()).managementOffset() + HEAP_LOGICAL_OCCUPIED_OFFSET, static_cast<u32>(heap.capacity()));
		weak.setInteger(incoming, valueInteger(incoming));
		require(weak.arrayCapacity() == 0 && weak.hashSlots() == hash
			&& (weak.hashAddress() == storage) == reuseHome,
			"retry reuses the incoming home or rebuilds after replanning the surviving entries");
		require(bmsx::test::GcHeap(cpu).tableRecordAddress(occupant) == 0u && isNil(weak.getInteger(weakKey))
			&& weak.getInteger(strongKey) == valueInteger(strongKey) && weak.getInteger(incoming) == valueInteger(incoming)
			&& heap.usedBytes() == heap.capacity() - bmsx::test::NativeTableReference::HEADER_CHARGE,
			"retry charges no stale capacity and releases only the collected referent");
	}
}

void threadReplacementAdmitsOnlyItsLogicalIncrease() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto& thread = *cpu.rootThread(); auto& frame = *thread.currentFrame;
	bmsx::LuaHeap heap(cpu); auto& memory = cpu.memory();
	const auto before = ThreadRecord::storageLayout(memory, thread.address);
	const u32 pc = frame.readControl(FrameField::Pc);
	frame.registers.set(0, valueInteger(73)); frame.setTop(1);
	const u32 valueIncrease = (64u - before.valueCapacity) * THREAD_STACK_SLOT_BYTES;
	const u32 frameIncrease = before.frameBytes();
	u32 target = static_cast<u32>(heap.usedBytes()) + valueIncrease + frameIncrease;
	heap.setCollectionTarget(target);
	test::reserveReferenceThreadFrame(bmsx::test::GcHeap(cpu), thread, 64);
	const auto after = ThreadRecord::storageLayout(memory, thread.address);
	require(after.block != before.block && after.frameBlock != before.frameBlock
		&& after.valueCapacity == 64u && after.frameCapacity == 2u * before.frameCapacity,
		"the entering call reserves both new lanes");
	require(heap.usedBytes() == target && heap.collectionTarget() == target && !bmsx::test::GcHeap(cpu).active(),
		"the combined Value/frame replacement fits its exact logical increase without assisting collection");
	require(frame.readControl(FrameField::Pc) == pc && frame.registers.get(0) == valueInteger(73),
		"growth preserves the published caller and its Values");

	heap.setCollectionTarget(target += (128u - 64u) * THREAD_STACK_SLOT_BYTES);
	test::resizeReferenceThreadStack(bmsx::test::GcHeap(cpu), thread, 128);
	require(heap.usedBytes() == target && heap.collectionTarget() == target && !bmsx::test::GcHeap(cpu).active(),
		"standalone Value-window growth admits just the additional slots");
}

void fullCollectionTrimsWithoutFreeBacking() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto& thread = *cpu.rootThread(); bmsx::HeapAllocator arena(cpu.memory());
	auto& memory = cpu.memory(); auto& frame = *thread.currentFrame;
	test::reserveReferenceThreadStorage(bmsx::test::GcHeap(cpu), thread.address, 64, 8, valueNil());
	thread.bindStack();
	frame.registers.set(0, valueInteger(73)); frame.setTop(1);
	const auto before = ThreadRecord::storageLayout(memory, thread.address);
	const auto pc = frame.readControl(FrameField::Pc);
	while (arena.allocate(4088, true)) {}
	while (arena.allocate(24u, true)) {}
	bmsx::test::GcHeap(cpu).collect();
	const auto after = ThreadRecord::storageLayout(memory, thread.address);
	require(after.block == before.block && after.frameBlock == before.frameBlock
		&& after.valueCapacity == 32 && after.frameCapacity == 4,
		"full collection halves the Value and frame reservations without a replacement chunk");
	require(frame.registers.get(0) == valueInteger(73) && frame.readControl(FrameField::Pc) == pc,
		"the live Value and frame survive trimming");
	test::reserveReferenceThreadStorage(bmsx::test::GcHeap(cpu), thread.address, 0, 8, valueNil());
	thread.bindStack();
	const auto grown = ThreadRecord::storageLayout(memory, thread.address);
	require(grown.frameBlock == before.frameBlock && grown.frameCapacity == 8 && frame.readControl(FrameField::Pc) == pc,
		"frame controls reuse their released suffix and preserve the active prefix");
}

void valueStackGrowsWithOnlyTheIncrementFree() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto& thread = *cpu.rootThread(); bmsx::HeapAllocator arena(cpu.memory());
	test::resizeReferenceThreadStack(bmsx::test::GcHeap(cpu), thread, 1536);
	const auto base = ThreadRecord::read(cpu.memory(), thread.address, ThreadField::StackBlock);
	while (arena.allocate(4096, true)) {}
	test::resizeReferenceThreadStack(bmsx::test::GcHeap(cpu), thread, 1024);
	require(!arena.allocate(1536 * THREAD_STACK_SLOT_BYTES, true), "no full replacement fits");
	const auto raw = valueFloatBits(0xffa12345);
	thread.stack.set(1023, raw);
	test::resizeReferenceThreadStack(bmsx::test::GcHeap(cpu), thread, 1536);
	require(ThreadRecord::read(cpu.memory(), thread.address, ThreadField::StackBlock) == base
		&& thread.stack.get(1023) == raw && thread.stack.get(1024) == valueNil() && thread.stack.get(1535) == valueNil(),
		"growth consumes only adjacent space, moves retained tags, and clears the extension");
}

void failedThreadReplacementLeavesBothOwnedLanes() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto& thread = *cpu.rootThread(); auto& frame = *thread.currentFrame;
	bmsx::HeapAllocator arena(cpu.memory()); auto& memory = cpu.memory();
	frame.registers.set(0, valueInteger(73)); frame.setTop(1);
	bmsx::test::GcHeap(cpu).collect();
	const auto before = ThreadRecord::storageLayout(memory, thread.address);
	const auto used = bmsx::LuaHeap(cpu).usedBytes();
	constexpr u32 newValues = 128u, valueBytes = newValues * THREAD_STACK_SLOT_BYTES;
	const u32 frameBytes = 2u * before.frameBytes();
	const u32 available = arena.allocate(frameBytes, true);
	require(available != 0u && arena.allocate(frameBytes, true) != 0u, "guard one control-sized chunk from coalescing");
	while (arena.allocate(4088u, true) != 0u) {}
	while (arena.allocate(frameBytes, true) != 0u) {}
	arena.free(available);
	const u32 retry = arena.allocate(frameBytes, true);
	require(retry != 0u && arena.allocate(valueBytes, true) == 0u,
		"physical pressure admits the control reservation but not the new Value stack");
	arena.free(retry);
	const auto occupied = arena.occupiedBytes();
	bool failed = false;
	try { test::reserveReferenceThreadFrame(bmsx::test::GcHeap(cpu), thread, newValues); }
	catch (const LuaOutOfMemorySignal&) { failed = true; }
	const auto after = ThreadRecord::storageLayout(memory, thread.address);
	require(failed && after.block == before.block && after.frameBlock == before.frameBlock
		&& after.valueCapacity == before.valueCapacity && after.frameCapacity == before.frameCapacity
		&& frame.registers.get(0) == valueInteger(73), "neither lane publishes if the second physical reservation fails");
	require(bmsx::LuaHeap(cpu).usedBytes() == used && arena.occupiedBytes() == occupied,
		"the failed request commits no charge and leaves no allocated destination");
}

void highRetainedPacing() {
	Machine machine(image()); auto& cpu = machine.cpu;
	auto retained = bmsx::test::allocateTableReference(cpu, 419430, 0);
	auto& frame = *cpu.rootThread()->currentFrame;
	frame.registers.set(0, valueTable(retained.address())); frame.writeControl(bmsx::FrameField::Top, 1);
	bmsx::test::GcHeap(cpu).collect();
		int pauses = 0;
	for (int i = 0; i < 2400; ++i) {
		const auto before = cpu.instructionBudgetRemaining;
		bmsx::test::allocateTableReference(cpu, 384, 0);
		require(before == cpu.instructionBudgetRemaining, "ordinary allocation advances collection without debiting the guest grant");
		if (!bmsx::test::GcHeap(cpu).finalMarkPending()) continue;
		++pauses;
		for (int step = 0; bmsx::test::GcHeap(cpu).finalMarkPending() && step < 256; ++step) bmsx::test::GcHeap(cpu).stepFinalMark();
		require(!bmsx::test::GcHeap(cpu).finalMarkPending(), "the stopped final pass drains in bounded quanta");
	}
	require(pauses >= 2, "retained data survives repeated automatically paced cycles");
	require(bmsx::LuaHeap(cpu).usedBytes() <= bmsx::LuaHeap(cpu).capacity() && frame.registers.get(0) == valueTable(retained.address()),
		"retained pool and transient allocation coexist inside the physical capacity");
}

}

int main(int argc, char** argv) {
	try {
		if (argc > 1 && std::string_view(argv[1]) == "--raw-thread-only") {
			collectUnattachedThreadRecord();
			std::cout << "raw Thread GC work test passed\n";
			return 0;
		}
		if (argc > 1 && std::string_view(argv[1]) == "--operand-map-only") {
			romLiteralsDoNotUseGuestRam();
			directStringOperandsFollowTheRestoredBank();
			replacementUsesIndependentOperandPlanes();
			std::cout << "raw operand map tests passed\n";
			return 0;
		}
		directStringOperandsFollowTheRestoredBank();
		canonicalPoolAndRootRanges();
		stringMarkWorkSurvivesCheckpoint();
		collectorWorkIgnoresInactiveThreadFrames();
		allocationAdmissionUsesLogicalBytes(); tableReplacementAdmitsOnlyItsLogicalIncrease();
		tableBackingRecoveryRetriesEachEpoch();
		physicalPressurePacesLargeLiveHeap();
		physicalReservationsPayMarkWork();
		physicalReservationsPaySweepWork(bmsx::test::GcPhase::Sweep);
		physicalReservationsPaySweepWork(bmsx::test::GcPhase::Strings);
		weakTableAdmissionReplansAfterCollection();
		threadReplacementAdmitsOnlyItsLogicalIncrease(); fullCollectionTrimsWithoutFreeBacking(); valueStackGrowsWithOnlyTheIncrementFree(); failedThreadReplacementLeavesBothOwnedLanes();
		logicalAdmissionFailure();
		romLiteralsDoNotUseGuestRam(); replacementUsesIndependentOperandPlanes(); allActivatedImagesAndUniqueGlobals(); temporaryRootsAndUnreachablePool();
		incrementalStateAndBarriers();
		resumesRootBanksBeforeTracing(); resumesCompletionRootBank(); resumesLargeClosureCaptures(); resumesOpenThreadAfterClosingInstruction();
		resumesTableAfterPrimitiveDisplacement(); weakKeysTraceStrongValues();
		weakHashClearingOnlyMarksSurvivingStrings(); weakValuesSkipMarkingStorageWithoutStrongEdges(); incrementalSharedWeakMode();
		resumesFinalWeakCleanup(); resumesMetatableModeProbe(); resumesWeakTableRemark(); consumesSelfLinkedGrayEdge();
		secondMarkPassAndCredit(); strongWritesLeaveLargeTablesOutOfFinalRemark(false); strongWritesLeaveLargeTablesOutOfFinalRemark(true);
		automaticAssistDefersScopedRoots(); referenceExplicitAtomicOwnsOnePass();
		collectUnattachedThreadRecord(); sweepCoroutineRecord(); sweepUnselectsSuspendedTransferFrames(); stackShrinkAndAdmission(); highRetainedPacing();
		std::cout << "guest GC work tests passed\n";
		return 0;
	} catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
}
