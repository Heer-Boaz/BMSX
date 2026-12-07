#include "machine/cpu/cpu.h"

#include <algorithm>
#include <utility>

#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/compiler.h"
#include "machine/cpu/jit/source_policy.h"
#include "machine/memory/memory.h"
#include "machine/cpu/jit/runtime/block.h"
#if defined(BMSX_NATIVE_COMPILER_WORKER)
#include "machine/cpu/jit/worker.h"
#endif

namespace bmsx {

NativeCodeBindings::NativeCodeBindings(Memory& memory, StringPool& pool, CPU* cpu, bool historyWriteWatches)
	: ramBytes(memory.ramByteCount()), ram(memory.ramData()), ramBusEnd(memory.ramBusEndAddress()),
	  ramWriteGroups(memory.ramWriteWatches().groupData()),
	  ramCodeWatchWords(memory.ramWriteWatches().codeWordMasks()),
	  gcPhase(cpu ? cpu->gcHeap().phaseAddress() : nullptr),
	  systemRom(&memory.systemRomStorage()),
	  cartridgeRom(&memory.cartridgeController().cpuRomStorage()),
	  socketRom{memory.cartridgeController().romStorage(0), memory.cartridgeController().romStorage(1)},
	  strings(&pool), cpu(cpu), historyWriteWatches(historyWriteWatches) {}

void CPU::synchronizeNativeHistoryWrites() {
	const bool armed = m_memory.ramWriteWatches().historyWritesArmed();
	if (armed == m_nativeHistoryWrites) return;
	// History arms/disarms outside CPU execution. Re-arming pages at a
	// checkpoint changes their epoch, not the session's compilation mode.
	// Withdraw every entry cell before another grant can enter native code.
	m_nativeCode.clear();
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	m_pendingNativeCompilation.invalidated = true;
#endif
	m_nativeHistoryWrites = armed;
}

NativeFunctionCode::~NativeFunctionCode() {
	while (users) users->region->retire(NativeRetirement::SourceChanged);
}

NativeBlock* NativeFunctionCode::entry(u32 word) const {
	const auto at = m_entries.find(word);
	return at == m_entries.end() ? nullptr : at->second.block.get();
}

void* const* NativeFunctionCode::cell(u32 word) const {
	const auto at = m_entries.find(word);
	return at == m_entries.end() ? nullptr : &at->second.address;
}

void NativeFunctionCode::publish(PreparedCode& code, u32 word, std::unique_ptr<NativeBlock> block) {
	auto& cell = m_entries[word];
	cell.scalarDispatch = instructionOp(code.words[word]);
	cell.address = block->entryAddress();
	cell.block = std::move(block);
	code.setDispatchOp(word, dispatchByte(DispatchOp::Compiled));
}

void NativeFunctionCode::withdraw(PreparedCode& code, u32 word) {
	auto& cell = m_entries.find(word)->second;
	cell.address = nullptr;
	code.setDispatchOp(word, cell.scalarDispatch);
	cell.block.reset();
}

void NativeCodeRegion::retire(NativeRetirement reason) {
	if (m_root != this) { m_root->retire(reason); return; }
	// Like trace_flushroot: detach private side entries before their parent.
	const auto retiring = shared_from_this();
	while (!m_sideTraces.empty()) {
		auto& side = *m_sideTraces.back()->region;
		side.withdrawFromCache();
		side.m_root = &side;
		m_sideTraces.pop_back();
	}
	if (m_entryCode) {
		auto* code = std::exchange(m_entryCode, nullptr);
		code->native->withdraw(*code, m_entryWord);
	}
	withdrawFromCache();
}

void NativeFunctionCode::retire(u32 first, u32 end, NativeRetirement reason) {
	for (auto* use = users; use;) {
		if (use->footprint.intersects(first, end)) {
			use->region->retire(reason);
			use = users;
		} else use = use->next;
	}
	if (reason == NativeRetirement::SourceChanged)
		fieldProofFeedback.forget(first, end);
}

void CPU::retireNativeInstructionUsers(PreparedCode& code, u32 first, u32 end, NativeRetirement reason) {
	if (code.native) code.native->retire(first, end, reason);
	if (reason == NativeRetirement::SourceChanged && m_nativeTrace.phase != NativeTraceRecording::Idle
		&& (m_nativeTrace.anchor.code == &code || std::ranges::find(m_nativeTrace.functions, &code) != m_nativeTrace.functions.end()))
		m_nativeTrace.cancel();
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	auto& pending = m_pendingNativeCompilation;
	const auto source = std::ranges::find(pending.sources, &code, &NativeCodeSource::code);
	if (source != pending.sources.end() && source->footprint.intersects(first, end)) pending.invalidated = true;
#endif
}

#if defined(BMSX_NATIVE_COMPILER_WORKER)
void CPU::publishNativeCompilation() {
	if (!m_nativeCompilerWorker || !m_nativeCompilerWorker->ready()) return;
	auto blocks = m_nativeCompilerWorker->take();
	auto& job = m_pendingNativeCompilation;
	if (m_nativeCompilationProfiling) {
		++m_nativeCompilationProfile.backgroundCompleted;
		m_nativeCompilationProfile.backgroundNanoseconds += m_nativeCompilerWorker->compilationNanoseconds();
		m_nativeCompilationProfile.backgroundCancelled += job.invalidated;
	}
	if (!job.invalidated && !blocks.empty()) {
		blocks.front()->region->m_constants = std::move(job.constants);
		installNativeRegion(*job.image, *job.root, job.sources, job.slot, std::move(blocks), NativeCodeAdmission::Adaptive, job.origin);
	}
	job.constants.reset();
	job.origin = {};
	job.sources.clear();
	job.root = nullptr;
}

void CPU::discardNativeCompilation() {
	if (!m_nativeCompilerWorker || m_nativeCompilerWorker->idle()) return;
	m_nativeCompilerWorker->wait();
	m_nativeCompilerWorker->take();
	m_pendingNativeCompilation.constants.reset();
	m_pendingNativeCompilation.origin = {};
	m_pendingNativeCompilation.sources.clear();
	m_pendingNativeCompilation.root = nullptr;
	if (m_nativeCompilationProfiling) {
		++m_nativeCompilationProfile.backgroundCompleted;
		++m_nativeCompilationProfile.backgroundCancelled;
		m_nativeCompilationProfile.backgroundNanoseconds += m_nativeCompilerWorker->compilationNanoseconds();
	}
}
#endif

bool CPU::installNativeRegion(Blua32ExecutionImage& image, PreparedCode& root, std::span<const NativeCodeSource> sources, u32 slot,
	std::vector<std::unique_ptr<NativeBlock>> blocks, NativeCodeAdmission admission, const NativeSideOrigin& origin) {
	auto& region = *blocks.front()->region;
	const u32 pc = blocks.front()->firstPc;
	if (origin.exit) {
		if (!origin.parent->m_cache) return false;
		region.m_root = origin.parent->m_root;
	} else if (const auto* prior = root.compiledEntry(pc)) {
		prior->region->retire(NativeRetirement::SourceChanged);
	}
	if (!m_nativeCode.tryInstall(region, sources, admission,
		m_nativeCompilationProfiling ? &m_nativeCompilationProfile : nullptr)) return false;
#if defined(BMSX_NATIVE_PERF_MAP)
	region.recordPerfMap(image.executionDomainId, slot, pc);
#else
	(void)slot;
#endif
	const auto bindContinuation = [&](NativeBlockExitSite& exit) {
		if (exit.exit != NativeBlockExit::Call && !nativeBlockExitResumesFrame(exit.exit)) return;
		const u32 function = exit.activation ? exit.activation->target.prototype : root.functionAddress;
		const auto at = std::ranges::find_if(sources, [=](const NativeCodeSource& source) {
			return source.code->functionAddress == function && source.code->admits(exit.nextPc);
		});
		if (at != sources.end()) exit.continuationCell = at->code->entryCell(exit.nextPc);
	};
	for (auto& call : region.m_inheritedCalls) bindContinuation(call);
	const auto bindBlock = [&](NativeBlock& block) {
		auto& exit = block.terminal;
		bindContinuation(exit);
		if (admission == NativeCodeAdmission::Warmup && exit.exit == NativeBlockExit::Call && exit.operands.call.supplied >= 0)
			exit.callStrategy = NativeCallStrategy::Observe;
		for (auto& side : block.sideExits) bindContinuation(side);
	};
	BMSX_TRACE_ONLY(if (m_traceObserver) {
		for (const auto& block : region.m_privateBlocks) m_traceObserver->body(pc, block->firstPc, block->sourceWords, "private");
		m_traceObserver->body(pc, pc, blocks.front()->sourceWords, origin.exit ? "side" : "public");
	})
	for (const auto& block : region.m_privateBlocks) bindBlock(*block);
	bindBlock(*blocks.front());
	if (origin.exit) {
		auto& owned = region.m_root->m_sideTraces.emplace_back(std::move(blocks.front()));
		owned->linkFrom(*origin.exit->site);
	} else {
		region.m_entryCode = &root;
		region.m_entryWord = root.index(pc);
		root.native->publish(root, region.m_entryWord, std::move(blocks.front()));
	}
	if (m_nativeCompilationProfiling) {
		auto& profile = m_nativeCompilationProfile;
		++profile.regionsPublished;
		profile.entriesPublished += !origin.exit;
		profile.sourceInstructions += region.sourceInstructions;
		profile.emittedCodeBytes += region.codeBytes;
		profile.peakCodeBytes = std::max(profile.peakCodeBytes, static_cast<u64>(m_nativeCode.codeBytes()));
	}
	(void)image;
	return true;
}

void CPU::clearNativeContinuationBindings() {
	m_nativeTrace.cancel();
	m_nativeHotCounts = {};
	// Include suspended coroutines, exception activations and pooled nodes;
	// clearing only the running resumer chain would leave borrowed entry cells.
	visitThreadViews([](Thread& thread) {
		for (auto* frame = thread.firstFrame; frame; frame = frame->next)
			frame->nativeContinuationCell = {};
	});
}

} // namespace bmsx
