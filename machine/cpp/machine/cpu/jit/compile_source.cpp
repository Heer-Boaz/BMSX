#include "machine/cpu/cpu.h"

#include <algorithm>
#include <array>
#include <chrono>

#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/jit/source.h"
#include "machine/cpu/jit/compiler.h"
#include "machine/cpu/jit/source_policy.h"
#if defined(BMSX_NATIVE_COMPILER_WORKER)
#include "machine/cpu/jit/worker.h"
#endif
#include "machine/memory/memory.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {

namespace {
void captureImageConstants(std::span<const NativeBlockSource> sources, size_t rowCount, ConstValueSpan pool, const StringPool& strings,
	std::vector<NativeImageConstant>& constants) {
	constexpr i16 captureByte = -2;
	const auto add = [&](u32 index, bool byte = false) {
		if (constants.empty()) constants.reserve(rowCount);
		constants.emplace_back(index, Value{}, byte ? captureByte : -1);
	};
	for (const auto& source : sources) for (const auto& instruction : source.instructions) {
		const auto& decoded = *instruction.decoded;
		const bool byte = source.stringRange && &instruction > &source.instructions[source.stringRange - 1];
		if (decoded.op >= OPCODE_COUNT) continue;
		if (decoded.b < 0) add(-1 - decoded.b, byte);
		if (decoded.c < 0) add(-1 - decoded.c, byte);
		switch (static_cast<OpCode>(decoded.op)) {
		case OpCode::LOADK: add(decoded.operand, byte); break;
		case OpCode::GETFIELD: case OpCode::SELF: add(decoded.c); break;
		case OpCode::SETFIELD: add(decoded.b); break;
		default: break;
		}
	}
	// Merge repeated K operands; keep a request for its byte ahead of ordinary uses.
	std::ranges::sort(constants, {}, [](const auto& k) { return std::pair{k.index, k.byte}; });
	constants.erase(std::ranges::unique(constants, {}, &NativeImageConstant::index).begin(), constants.end());
	for (auto& constant : constants) {
		constant.value = pool.get(constant.index);
		if (constant.byte == captureByte) {
			const auto id = asStringId(constant.value);
			constant.byte = valueIsString(constant.value) && strings.byteLength(id) == 1 ? i16(strings.byteAt(id, 0)) : -1;
		}
	}
}

// Compilation may return early or raise while decoding/generating. This scope
// measures the complete owning operation, including its unfinished phase.
class NativeCompilationMeasurement {
public:
	NativeCompilationMeasurement(NativeCompilationProfile* profile, i32 domain, u32 slot, u32 rootPc)
		: m_profile(profile), m_domain(domain), m_slot(slot), m_rootPc(rootPc) {
		if (m_profile) {
			++m_profile->prepareRequests;
			m_start = m_phaseStart = Clock::now();
		}
	}
	~NativeCompilationMeasurement() { finish(); }
	void finish() {
		if (!m_profile) return;
		const auto now = Clock::now();
		m_profile->*m_phase += static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(now - m_phaseStart).count());
		const u64 elapsed = static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(now - m_start).count());
		m_profile->prepareNanoseconds += elapsed;
		if (elapsed > m_profile->maxPrepareNanoseconds) {
			m_profile->maxPrepareNanoseconds = elapsed;
			m_profile->maxPrepareDomain = m_domain;
			m_profile->maxPrepareCartridgeSlot = m_slot;
			m_profile->maxPrepareRootPc = m_rootPc;
			m_profile->maxPreparePagePc = m_rootPc & ~MAPPED_PAGE_BYTE_MASK;
		}
		m_profile = nullptr;
	}
	void phase(u64 NativeCompilationProfile::* next) {
		if (!m_profile) return;
		const auto now = Clock::now();
		m_profile->*m_phase += static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(now - m_phaseStart).count());
		m_phaseStart = now;
		m_phase = next;
	}
private:
	using Clock = std::chrono::steady_clock;
	NativeCompilationProfile* m_profile;
	i32 m_domain;
	u32 m_slot, m_rootPc;
	Clock::time_point m_start, m_phaseStart;
	u64 NativeCompilationProfile::* m_phase = &NativeCompilationProfile::discoveryNanoseconds;
};
}

void CPU::setNativeCompilationProfiling(bool enabled) {
	m_nativeCompilationProfiling = enabled;
	if (enabled) m_nativeCompilationProfile.peakCodeBytes = std::max(m_nativeCompilationProfile.peakCodeBytes,
		static_cast<u64>(m_nativeCode.codeBytes()));
}

NativeCompilationProfile CPU::readNativeCompilationProfile() const {
	auto profile = m_nativeCompilationProfile;
	profile.codeBytes = m_nativeCode.codeBytes();
	return profile;
}

void CPU::hotNativeRoot(CallFrame& frame, NativeTraceAnchor anchor) {
	auto& code = *frame.code;
	const u32 head = anchor.loop() ? instructionJumpTarget(anchor.pc, code.base[code.index(anchor.pc)]) : anchor.pc;
	if (code.compiledEntry(head)) return;
	const u32 slot = m_memory.cartridgeController().selectedSlot(m_executionBusSignals);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	publishNativeCompilation();
	if (m_nativeTrace.phase == NativeTraceRecording::Ready) submitNativeRecording();
	const auto& job = m_pendingNativeCompilation;
	if (job.root == &code && !job.invalidated && job.rootPc == head) return;
#endif
	if (m_nativeTrace.phase != NativeTraceRecording::Idle) {
		if (m_nativeTrace.phase == NativeTraceRecording::Ready) m_nativeHotCounts.retry(anchor);
		return;
	}
	startNativeRecording(frame, head, slot, {}, anchor);
}

void CPU::compileNativeSources(Blua32ExecutionImage& image, PreparedCode& root, NativeSourceWorkspace& workspace,
	std::vector<NativeCodeSource> sources, u32 rootPc, u32 slot, NativeTraceRecording* recording) {
	if (sources.empty() || workspace.sources.empty()) return;
	auto* profile = m_nativeCompilationProfiling ? &m_nativeCompilationProfile : nullptr;
	NativeCompilationMeasurement measurement(profile, image.executionDomainId, slot, rootPc);
	bool immutable = true;
	for (auto& source : sources) {
		source.footprint.finish();
		immutable &= source.code->version >= 0;
		if (source.code->native) source.code->native->fieldProofFeedback.appendSnapshot(source.code->firstPc,
			workspace.specializations.rejectedFieldProofs);
	}
	std::ranges::sort(workspace.specializations.rejectedFieldProofs, {}, &NativeRejectedFieldProof::pc);
	captureImageConstants(workspace.sources, workspace.instructions.size(), image.constPool, m_stringPool,
		workspace.specializations.imageConstants);
	workspace.specializations.indexKey = m_heap.indexKey;
	workspace.specializations.newIndexKey = m_heap.newIndexKey;
	workspace.specializations.tableTemplates = image.tableTemplates;
	const NativeCompilationOptions options{.immutableSource = immutable, .entryOnly = !recording};
	const NativeCodeBindings bindings(m_memory, m_stringPool, this, m_nativeHistoryWrites);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (recording) {
		auto& job = m_pendingNativeCompilation;
		job.image = &image; job.root = &root; job.rootPc = rootPc; job.slot = slot;
		job.sources = std::move(sources);
		job.origin = recording->origin;
		job.constants = std::move(recording->constants);
		job.invalidated = false;
		m_nativeCompilerWorker->submit(bindings, options, profile != nullptr);
		return;
	}
#endif
	measurement.phase(&NativeCompilationProfile::compilationNanoseconds);
	auto blocks = m_nativeCompiler.compile(workspace.sources, bindings, options, workspace.specializations.view());
	if (blocks.empty()) return;
	if (recording) blocks.front()->region->m_constants = std::move(recording->constants);
	measurement.finish();
	installNativeRegion(image, root, sources, slot, std::move(blocks),
		recording ? NativeCodeAdmission::Adaptive : NativeCodeAdmission::Warmup, recording ? recording->origin : NativeSideOrigin{});
}

} // namespace bmsx
