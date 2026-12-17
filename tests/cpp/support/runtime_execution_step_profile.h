#pragma once

#include "machine/runtime/runtime.h"

#include <fstream>
#include <iomanip>
#include <span>
#include <stdexcept>

namespace bmsx::test {

// Benchmark evidence, not machine state. CPU-used includes the owner's charged
// DMA/MMIO waits; it must not be labelled as retired instruction cycles. Preserve
// both boundaries because a host step can finish zero, one or several ticks.
struct RuntimeStepBoundary {
	i64 nowCycles;
	i64 tickSequence;
	i64 lastTickCpuUsedCycles;
	i64 lastTickBudgetGranted;
	i64 lastTickBudgetRemaining;
	i64 activeCpuUsedCycles;
	i64 cycleBudgetGranted;
	i64 cycleBudgetRemaining;
	ExecutionDomainId executionDomain;
	// The running frame's published PC; 0 without a frame.
	u32 pc;
	bool frameActive;
	bool haltedUntilIrq;
	bool memoryWriteBlocked;
	bool dmaBusHeld;
	bool supervisorCpuHeld;
	u64 cpuSliceCount;
	i64 cpuSliceConsumedCycles;
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	DiagnosticGcProfile gc;
	size_t ramBytes;
	u32 heapCapacity;
	u32 occupiedBytes;
	size_t logicalBytes;
	GcPhase phase;
#endif

	static RuntimeStepBoundary capture(const Runtime& runtime) {
		const auto& scheduler = runtime.frameScheduler;
		const auto& frame = runtime.frameLoop.frameState;
		const auto& deviceScheduler = runtime.machine.scheduler;
		return {deviceScheduler.nowCycles(), scheduler.lastTickSequence,
			scheduler.lastTickCpuUsedCycles, scheduler.lastTickBudgetGranted, scheduler.lastTickBudgetRemaining,
			frame.activeCpuUsedCycles, frame.cycleBudgetGranted, frame.cycleBudgetRemaining,
			runtime.machine.cpu.activeExecutionDomain(),
			runtime.machine.cpu.getFrameDepth() ? runtime.machine.cpu.readFramePc(runtime.machine.cpu.getFrameDepth() - 1) : 0u,
			runtime.frameLoop.frameActive, runtime.machine.cpu.isHaltedUntilIrq(),
			runtime.machine.cpu.isMemoryWriteBlocked(), runtime.machine.dmaController.cpuBusHeld(),
			runtime.machine.systemController.cpuHeld(),
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
			deviceScheduler.diagnosticCpuSliceCount, deviceScheduler.diagnosticCpuSliceConsumedCycles,
			runtime.machine.cpu.diagnosticGcProfile(),
			runtime.machine.memory.ramByteCount(), runtime.machine.cpu.heapAllocator().capacityBytes(),
			runtime.machine.cpu.heapAllocator().occupiedBytes(), runtime.machine.cpu.luaHeap().usedBytes(),
			runtime.machine.cpu.gcHeap().phase(),
#else
			0u, 0,
#endif
			};
	}
};

struct RuntimeStepRecord {
	RuntimeStepBoundary before;
	RuntimeStepBoundary after;
	u64 commands;
	u64 commandWords;
	u64 presentations;
	double schedulerMs;
	double renderMs;
	double totalMs;
};

inline void writeRuntimeStepRecords(const char* path, std::span<const RuntimeStepRecord> records) {
	std::ofstream output(path);
	output << std::setprecision(17) << std::boolalpha;
	const auto writeBoundary = [&](const RuntimeStepBoundary& point) {
		output << "{\"nowCycles\":" << point.nowCycles << ",\"tickSequence\":" << point.tickSequence
			<< ",\"lastTickCpuUsedCycles\":" << point.lastTickCpuUsedCycles
			<< ",\"lastTickBudgetGranted\":" << point.lastTickBudgetGranted
			<< ",\"lastTickBudgetRemaining\":" << point.lastTickBudgetRemaining
			<< ",\"frameActive\":" << point.frameActive
			<< ",\"activeCpuUsedCycles\":" << point.activeCpuUsedCycles
			<< ",\"cycleBudgetGranted\":" << point.cycleBudgetGranted
			<< ",\"cycleBudgetRemaining\":" << point.cycleBudgetRemaining
			<< ",\"executionDomain\":" << point.executionDomain << ",\"pc\":" << point.pc
			<< ",\"haltedUntilIrq\":" << point.haltedUntilIrq
			<< ",\"memoryWriteBlocked\":" << point.memoryWriteBlocked
			<< ",\"dmaBusHeld\":" << point.dmaBusHeld
			<< ",\"supervisorCpuHeld\":" << point.supervisorCpuHeld << '}';
	};
	for (size_t index = 0; index < records.size(); ++index) {
		const auto& record = records[index];
		output << "{\"hostFrame\":" << index + 1u << ",\"before\":";
		writeBoundary(record.before);
		output << ",\"after\":";
		writeBoundary(record.after);
		output << ",\"sequenceDelta\":" << record.after.tickSequence - record.before.tickSequence
			<< ",\"scheduledCyclesDelta\":" << record.after.nowCycles - record.before.nowCycles
			<< ",\"cpuExecution\":";
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
		const i64 cpuConsumed = record.after.cpuSliceConsumedCycles - record.before.cpuSliceConsumedCycles;
		output << "{\"slices\":" << record.after.cpuSliceCount - record.before.cpuSliceCount
			<< ",\"consumedCycles\":" << cpuConsumed
			<< ",\"nonCpuScheduledCycles\":" << record.after.nowCycles - record.before.nowCycles - cpuConsumed << '}';
#else
		output << "null";
#endif
		output << ",\"gc\":";
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
		const auto& gcBefore = record.before.gc;
		const auto& gcAfter = record.after.gc;
		output << "{\"ramBytes\":" << record.after.ramBytes
			<< ",\"heapCapacity\":" << record.after.heapCapacity
			<< ",\"occupiedBytes\":" << record.after.occupiedBytes
			<< ",\"logicalBytes\":" << record.after.logicalBytes
			<< ",\"phase\":" << static_cast<u32>(record.after.phase)
			<< ",\"collections\":" << gcAfter.collections - gcBefore.collections
			<< ",\"fullCollections\":" << gcAfter.fullCollections - gcBefore.fullCollections
			<< ",\"steps\":" << gcAfter.steps - gcBefore.steps
			<< ",\"markAgainNanoseconds\":" << gcAfter.markAgainNanoseconds - gcBefore.markAgainNanoseconds
			<< ",\"atomicNanoseconds\":" << gcAfter.atomicNanoseconds - gcBefore.atomicNanoseconds
			<< ",\"totalNanoseconds\":" << gcAfter.totalNanoseconds - gcBefore.totalNanoseconds
			<< ",\"rootsNanoseconds\":" << gcAfter.rootsNanoseconds - gcBefore.rootsNanoseconds
			<< ",\"traceNanoseconds\":" << gcAfter.traceNanoseconds - gcBefore.traceNanoseconds
			<< ",\"weakNanoseconds\":" << gcAfter.weakNanoseconds - gcBefore.weakNanoseconds
			<< ",\"sweepNanoseconds\":" << gcAfter.sweepNanoseconds - gcBefore.sweepNanoseconds
			<< ",\"stringReclaimNanoseconds\":" << gcAfter.stringReclaimNanoseconds - gcBefore.stringReclaimNanoseconds << '}';
#else
		output << "null";
#endif
		output
			<< ",\"gxCommandsDelta\":" << record.commands << ",\"gxCommandWordsDelta\":" << record.commandWords
			<< ",\"presentationsDelta\":" << record.presentations
			<< ",\"schedulerMs\":" << record.schedulerMs << ",\"renderMs\":" << record.renderMs
			<< ",\"totalMs\":" << record.totalMs << "}\n";
	}
	if (!output) throw std::runtime_error("cannot write host-step profile");
}

} // namespace bmsx::test
