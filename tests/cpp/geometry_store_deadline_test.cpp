#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/execution_image.h"
#include "machine/devices/geometry/contracts.h"
#include "machine/runtime/cpu_executor.h"
#include "machine/runtime/runtime.h"
#include "spec/blua32/builtin.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/memory_access_kind.h"
#include "spec/blua32/opcode.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/memory_map.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/bytecode_writer.h"
#include "support/ram_function.h"

#include <array>
#include <cstdio>
#include <stdexcept>

using namespace bmsx;
namespace {
void require(bool condition, const char* message) { if (!condition) throw std::runtime_error(message); }
class IdleInput final : public InputControllerInputSource {
public:
	void sampleInputControllerSnapshot(InputControllerSnapshot&, InputControllerSampleContext) override {}
	bool supervisorRequestLineHigh() const override { return false; }
	void applyInputControllerVibrationEffect(i32, f64, f64) override {}
};
struct Result {
	u32 sample, memory, pc, processed, phase;
	i64 now, used, remaining;
};
Result runCase(bool native, bool crossing, bool doorbell = false) {
	constexpr u32 record = (DYNAMIC_RAM_BASE + 0x10000u) + 0x1000u, vertex = (DYNAMIC_RAM_BASE + 0x10000u) + 0x2000u, matrix = (DYNAMIC_RAM_BASE + 0x10000u) + 0x3000u, output = (DYNAMIC_RAM_BASE + 0x10000u) + 0x4000u;
	test::Blua32TestImage image;
	image.text.resize(2u * INSTRUCTION_BYTES);
	writeABC(image.text, 0, Bc::STU32, 1, 0, 0);
	writeAJ(image.text, 1, Bc::JMP, 0, -2);
	image.functions = {{.firstWord = 0u, .wordCount = 2u, .maxStack = 2u}};
	for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image, output + GEO_OVERLAP2D_SUMMARY_BYTES - DYNAMIC_RAM_BASE);
	const u32 function = DYNAMIC_RAM_BASE + 0x8000u, entryPc = function + 0x40u;
	IdleInput input;
	Runtime runtime({rom.bytes, test::cartridgeSlots(), PSX_MACHINE_SPEC}, input);
	runtime.boot();
	auto& machine = runtime.machine;
	auto& cpu = machine.cpu;
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (native) cpu.setNativeCompilationProfiling(true);
#endif
	if (!native) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, SYSTEM_EXECUTION_DOMAIN_MASK, 0u});
	auto& frame = *cpu.activeThread()->currentFrame;
	auto& memory = machine.memory;
	test::writeRamFunction(memory, function, entryPc, image.text, {.maxStack = 2});
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, function, entryPc);
	frame.registers.set(0, valueInteger(DYNAMIC_RAM_BASE + 0x4000u));
	frame.registers.set(1, valueInteger(0u));
	for (int i = 0; i < 30; ++i) cpu.run(128);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (native) test::waitForFixtureWorkerRequests(cpu);
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (native) {
		test::waitForNativeEntry(cpu, *frame.code, entryPc);
		require(frame.code->compiledEntry(entryPc), "the watched RAM loop ran with native code");
	}
#endif
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, function, entryPc);
	frame.registers.set(0, valueInteger(vertex)); frame.registers.set(1, valueInteger(0x10000u));
	memory.writeU32(vertex, 0u); memory.writeU32(vertex + 4u, 0u);
	for (u32 i = 0; i < 12u; ++i) memory.writeU32(record + i * 4u, 0u);
	memory.writeU32(record + GEO_XFORM2_RECORD_BYTES + GEO_XFORM2_RECORD_VERTEX_COUNT_OFFSET, 1u);
	memory.writeU32(record + GEO_XFORM2_RECORD_BYTES + GEO_XFORM2_RECORD_DST1_INDEX_OFFSET, GEO_INDEX_NONE);
	for (const auto [i, word] : std::array<std::pair<u32, u32>, 6>{{{0, 0x10000u}, {1, 0}, {2, 0}, {3, 0}, {4, 0x10000u}, {5, 0}}}) memory.writeU32(matrix + i * 4u, word);
	machine.scheduler.reset();
	machine.geometryController.setTiming(PSX_CPU_FREQ_HZ, PSX_GEO_WORK_UNITS_PER_SEC);
	for (const auto [addr, word] : std::array<std::pair<u32, u32>, 9>{{
		{IO_GEO_SRC0, record}, {IO_GEO_SRC1, vertex}, {IO_GEO_SRC2, matrix}, {IO_GEO_DST0, output}, {IO_GEO_DST1, 0},
		{IO_GEO_COUNT, 2}, {IO_GEO_STRIDE0, GEO_XFORM2_RECORD_BYTES}, {IO_GEO_STRIDE1, GEO_VERTEX2_BYTES}, {IO_GEO_STRIDE2, GEO_XFORM2_MATRIX_BYTES},
	}}) memory.writeMappedWord(addr, word);
	if (doorbell) {
		memory.writeU32(output, 0xdeadbeefu);
		memory.writeMappedWord(IO_GEO_DST1, output);
		memory.writeMappedWord(IO_GEO_COUNT, 0u);
		memory.writeMappedWord(IO_GEO_PARAM0, GEO_OVERLAP2D_MODE_FULL_PASS);
		frame.registers.set(0, valueInteger(IO_GEO_CMD));
		frame.registers.set(1, valueInteger(IO_CMD_GEO_OVERLAP2D_PASS));
		FrameState budget; budget.cycleBudgetRemaining = 100;
		require(runtime.cpuExecution.runInstruction(runtime, budget) == InstructionStepResult::Executed, "CPU actually rings GEO's doorbell");
		require(machine.scheduler.nowCycles() == BASE_CYCLES[static_cast<size_t>(OpCode::STORE_MEM_D)], "STORE completes at its charged edge");
		require(machine.geometryController.captureState().pendingCycles == 4, "GEO charge begins at the doorbell, not the start of the CPU grant");
		advanceRuntimeTime(runtime, 3);
		require(memory.readU32(output) == 0xdeadbeefu && memory.readIoU32(IO_GEO_STATUS) == GEO_STATUS_BUSY,
			"the summary is not published one cycle before the full write charge");
		advanceRuntimeTime(runtime, 1);
		require(memory.readU32(output) == 0u && memory.readIoU32(IO_GEO_STATUS) == GEO_STATUS_DONE
			&& (memory.readIoU32(IO_IRQ_FLAGS) & IRQ_GEO_DONE) != 0u, "the exact paid edge publishes the summary and IRQ");
		return {memory.readU32(output), memory.readIoU32(IO_GEO_STATUS), frame.pc(),
			memory.readIoU32(IO_GEO_PROCESSED), machine.geometryController.captureState().overlap.phase,
			machine.scheduler.nowCycles(), budget.activeCpuUsedCycles, budget.cycleBudgetRemaining};
	}
	memory.writeMappedWord(IO_GEO_CMD, IO_CMD_GEO_XFORM2_BATCH);
	runDueRuntimeTimers(runtime);
	require(machine.geometryController.captureState().pendingCycles == 6, "first empty record pays six reads");
	advanceRuntimeTime(runtime, crossing ? 5 : 6);
	if (!crossing) require(machine.geometryController.captureState().xform.vertices[0] == 0u, "control samples old input before CPU store");
	FrameState budget; budget.cycleBudgetRemaining = 100;
	require(runtime.cpuExecution.runInstruction(runtime, budget) == InstructionStepResult::Executed, "runtime executes STORE");
	// The native tier may also retire the backedge in this grant. Observe
	// both device runs at the same chosen cycle, not at a backend's PC.
	constexpr i64 observationCycle = 12;
	require(machine.scheduler.nowCycles() <= observationCycle, "the CPU grant stays within the observation window");
	advanceRuntimeTime(runtime, observationCycle - machine.scheduler.nowCycles());
	const auto state = machine.geometryController.captureState();
	require(state.pendingCycles == 13, "GEO second record started at its actual deadline");
	return {state.xform.vertices[0], memory.readU32(vertex), frame.pc(), memory.readIoU32(IO_GEO_PROCESSED), state.xform.phase,
		machine.scheduler.nowCycles(), budget.activeCpuUsedCycles, budget.cycleBudgetRemaining};
}
}
int main() {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	std::puts("native-enabled=1");
#else
	std::puts("native-enabled=0 (both routes are scalar)");
#endif
	for (const bool native : {false, true}) require(runCase(native, false, true).now == BASE_CYCLES[static_cast<size_t>(OpCode::STORE_MEM_D)] + 4, "MMIO launch ends after four paid cycles");
	for (const bool crossing : {false, true}) {
		const auto scalar = runCase(false, crossing), native = runCase(true, crossing);
		std::printf("case=%s scalar=%08x native=%08x memory=%08x cycles=%lld/%lld remaining=%lld/%lld geo_phase=%u/%u processed=%u/%u pc=%08x/%08x now=%lld/%lld\n",
			crossing ? "deadline-inside-store" : "sample-before-store", scalar.sample, native.sample, scalar.memory,
			static_cast<long long>(scalar.used), static_cast<long long>(native.used), static_cast<long long>(scalar.remaining), static_cast<long long>(native.remaining),
			scalar.phase, native.phase, scalar.processed, native.processed, scalar.pc, native.pc, static_cast<long long>(scalar.now), static_cast<long long>(native.now));
		require(scalar.sample == native.sample && scalar.memory == native.memory && scalar.processed == native.processed
			&& scalar.phase == native.phase && scalar.now == native.now,
			"scalar and native agree on device effects and shared memory at the fixed observation");
		require(scalar.memory == 0x10000u && scalar.used == BASE_CYCLES[static_cast<size_t>(OpCode::STORE_MEM_D)] && scalar.remaining == 100 - scalar.used, "the scalar grant admits the STORE and consumes its price");
		if (!crossing) require(scalar.sample == 0u, "GEO already sampled the old value");
	}
}
