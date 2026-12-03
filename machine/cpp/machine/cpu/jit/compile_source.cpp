#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"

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
void captureImageConstants(std::span<const NativeBlockSource> sources, size_t rowCount, ConstValueSpan pool,
	std::vector<NativeImageConstant>& constants) {
	const auto add = [&](u32 index) {
		if (constants.empty()) constants.reserve(rowCount);
		constants.push_back({index, {}});
	};
	for (const auto& source : sources) for (const auto& instruction : source.instructions) {
		const auto& decoded = *instruction.decoded;
		const u8 rk = OPCODE_RK_OPERANDS[decoded.op];
		if ((rk & RK_OPERAND_B) && decoded.b < 0) add(-1 - decoded.b);
		if ((rk & RK_OPERAND_C) && decoded.c < 0) add(-1 - decoded.c);
		switch (static_cast<OpCode>(decoded.op)) {
		case OpCode::LOADK: add(decoded.bx()); break;
		case OpCode::GETFIELD: case OpCode::SELF: add(decoded.c); break;
		case OpCode::SETFIELD: add(decoded.b); break;
		default: break;
		}
	}
	std::ranges::sort(constants, {}, &NativeImageConstant::index);
	constants.erase(std::ranges::unique(constants, {}, &NativeImageConstant::index).begin(), constants.end());
	for (auto& constant : constants) constant.value = pool.get(constant.index);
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

void CPU::prepareNativeBlock(CallFrame& frame, DecodedInstructionPage& page,
	u32 pc, MappedBusSignals busSignals) {
	if (m_nativeTrace.phase == NativeTraceRecording::Recording) return;
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	publishNativeCompilation();
	if (m_nativeTrace.phase == NativeTraceRecording::Ready) submitNativeRecording();
	const u32 word = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	if (page.nativeBlocks && page.nativeBlocks->entry(word)) return;
	if (!m_nativeCompilerWorker) m_nativeCompilerWorker = std::make_unique<NativeCompilerWorker>();
	const auto& pending = m_pendingNativeCompilation;
	if (pending.pageCount && !pending.invalidated && pending.image == frame.executionImage && pending.rootPc == pc
		&& pending.slot == m_memory.cartridgeController().selectedSlot(busSignals)) return;
#endif
	auto& image = *frame.executionImage;
	const auto prototype = frame.readControl(FrameField::Function);
	const auto& functions = image.romFunctions;
	if (!functions.mappedCode && !page.mapping.writeWatch.groups) {
		const auto* version = functions.find(prototype);
		const auto slot = m_memory.cartridgeController().selectedSlot(busSignals);
		if (version && version->contains(pc)
			&& (image.executionDomainId == SYSTEM_EXECUTION_DOMAIN_ID || slot == static_cast<u32>(image.executionDomainId))) {
			auto& trace = m_nativeTrace;
			if (trace.phase != NativeTraceRecording::Idle) return;
			startNativeRecording(frame, page, pc, slot);
			return;
		}
	}
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (!m_nativeDemand.empty() || !m_nativeCompilerWorker->idle()) {
		m_nativeDemand.enqueue({&image, &page, prototype, pc, m_memory.cartridgeController().selectedSlot(busSignals)});
		serviceNativeDemand();
		return;
	}
#endif
	compileNativeRoot(image, prototype, page, pc, busSignals);
}

void CPU::compileNativeRoot(Blua32ExecutionImage& image, u32 functionAddress, DecodedInstructionPage& page,
	u32 pc, MappedBusSignals busSignals) {
	const auto* version = image.romFunctions.find(functionAddress);
	const bool verified = version && !image.romFunctions.mappedCode;
	const u32 pagePc = pc & ~MAPPED_PAGE_BYTE_MASK;
	if (version) {
		if (verified && !version->contains(pc)) return;
		const bool singlePage = verified && version->entry.codeAddress >= pagePc
			&& version->endPc - pagePc <= MAPPED_PAGE_BYTE_SIZE;
		if (!singlePage) {
			if (version->contains(pc) && prepareNativeFunction(image, *version, pc, busSignals)) return;
			// A verified prototype never supplies an unbounded page source.
			if (verified) return;
		}
	}
	NativeCompilationSource source(page, pagePc, busSignals,
		m_memory.cartridgeController().selectedSlot(busSignals), verified);
	if (verified) {
		source.firstPc = version->entry.codeAddress;
		source.lastPc = version->endPc - INSTRUCTION_BYTES;
	}
	source.enqueue(pc, true, nullptr, true);
	NativeCompilationSource* pages[] = {&source};
	prepareNativeSources(image, pages, pc);
}

void CPU::prepareNativeSources(Blua32ExecutionImage& image, std::span<NativeCompilationSource* const> pages, u32 rootPc, NativeWarmupPages* warmup) {
	const bool coldImage = warmup != nullptr;
	// Discovery uses fixed page bitmaps. Keep that admission ahead of the
	// worker snapshot and all source/IR vectors; ROM is subject to it too.
	if (pages.empty() || pages.size() > NATIVE_VERSION_REGION_MAX_PAGES
		|| (coldImage && m_nativeCode.full())) return;
	const auto& first = *pages.front();
	auto* profile = m_nativeCompilationProfiling ? &m_nativeCompilationProfile : nullptr;
	NativeCompilationMeasurement measurement(profile, image.executionDomainId, first.slot, rootPc);
	const bool recorded = !coldImage && m_nativeTrace.phase == NativeTraceRecording::Ready && m_nativeTrace.image == &image
		&& m_nativeTrace.rootPc == rootPc && m_nativeTrace.slot == first.slot;
	const bool side = recorded && m_nativeTrace.origin.exit;
	if (!side && !coldImage && !pages.front()->discoveredCount) discoverNativeSource(image, *pages.front(), nullptr);

	size_t pendingCount = 0;
	for (auto* source : pages) {
		if (source->pendingCount > DECODED_PAGE_WORDS) return;
		pendingCount += source->pendingCount;
	}
	if (side) pendingCount = m_nativeTrace.steps.size();
	if (pendingCount > NATIVE_REGION_MAX_INSTRUCTIONS) return;
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	auto* pending = coldImage ? nullptr : &m_pendingNativeCompilation;
	auto& workspace = pending ? m_nativeCompilerWorker->beginCapture(side ? 0u : pendingCount) : m_nativeSourceWorkspace;
#else
	auto& workspace = m_nativeSourceWorkspace;
#endif
	if (!side && workspace.instructions.size() < pendingCount) workspace.instructions.resize(pendingCount);
	const auto instructions = std::span(workspace.instructions);
	auto& sources = workspace.sources;
	sources.clear();
	sources.reserve(pendingCount);
	std::array<NativeCodeSourcePage, NATIVE_VERSION_REGION_MAX_PAGES> codePages;
	size_t codePageCount = 0, instructionCount = 0;
	bool immutableSource = true;
	auto& specializations = workspace.specializations;
	specializations.clear();
	if (!side) for (auto* source : pages) {
		auto& page = source->page;
		const auto& binding = page.mapping;
		const u32 pagePc = source->pagePc;
		const auto& available = source->available;
		auto& leaders = source->leaders;
		const bool immutable = source->verifiedRom || (binding.readBytes && !binding.writeWatch.groups);
		if (immutable) {
			leaders |= page.nativeSourceLeaders;
			page.nativeSourceLeaders = leaders;
		}
		source->roots.forEach([&](u32 word) {
			if (!available[word]
				&& isNativeWarmDispatch(page.words[word].dispatchOp))
				page.words[word].dispatchOp = page.words[word].op;
		});
		const auto firstInstruction = instructionCount;
		NativeSourceFootprint footprint;
		// Length splits bound the compiler workspace and the execution group.
		// Keep source leaders intact while adding resumable group boundaries.
		auto runs = leaders;
		static_assert(NATIVE_BLOCK_MAX_INSTRUCTIONS >= NativePageWords::GROUP_BITS);
		available.forEachCommon(runs, [&](u32 entry) {
			const size_t start = instructionCount;
			u32 cursor = entry;
			for (;;) {
				const auto& instruction = page.words[cursor];
				const u32 pc = pagePc + cursor * INSTRUCTION_BYTES;
				const DecodedInstruction* row = &instruction;
#if defined(BMSX_NATIVE_COMPILER_WORKER)
				if (pending) row = m_nativeCompilerWorker->captureInstruction(instruction);
#endif
				instructions[instructionCount++] = {row, pc};
				if (instruction.op == static_cast<u8>(OpCode::SETFIELD)) {
					const u8 extraHashSlots = instructionFieldExtraHashSlots(page.sourceWords[cursor], instruction.width);
					if (extraHashSlots) specializations.fieldGrowth.push_back({pc, extraHashSlots});
				}
				footprint.include(cursor, instruction.width);
				const u32 successor = cursor + instruction.width;
				if (nativeBlockEndsBlock(instruction.op, instruction.b) || successor >= DECODED_PAGE_WORDS
					|| !available[successor] || runs[successor]) break;
				if (instructionCount - start == NATIVE_BLOCK_MAX_INSTRUCTIONS) { runs.set(successor); break; }
				cursor = successor;
			}
			const DecodedInstruction* skippedInstruction = nullptr;
			if ((source->verifiedRom || binding.readBytes) && nativeBlockCanSkip(page.words[cursor].op)) {
				const u32 successor = cursor + page.words[cursor].width;
				if (successor < DECODED_PAGE_WORDS && (page.refreshState[successor] & DECODED_REFRESH_DECODE) == 0u
					&& successor + page.words[successor].width <= DECODED_PAGE_WORDS
					&& pagePc + (successor + page.words[successor].width - 1u) * INSTRUCTION_BYTES <= source->lastPc) {
					skippedInstruction = &page.words[successor];
					footprint.include(successor, skippedInstruction->width);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
					if (pending) skippedInstruction = m_nativeCompilerWorker->captureInstruction(*skippedInstruction);
#endif
				}
			}
			sources.push_back({instructions.subspan(start, instructionCount - start), skippedInstruction});
		});
		if (instructionCount != firstInstruction) {
			codePages[codePageCount++] = {pagePc, &page, binding.key, immutable, footprint};
			immutableSource &= immutable;
		}
	}
	const NativeCompilationOptions options{.observesArithmetic = true, .immutableSource = immutableSource};
	// Capture on the CPU thread. Save-state restore does not modify job inputs.
	if (recorded) {
		specializations.trace.swap(m_nativeTrace.steps);
		specializations.hashSlots.swap(m_nativeTrace.hashSlots);
		specializations.closedCells.swap(m_nativeTrace.closedCells);
		specializations.literals.swap(m_nativeTrace.literals);
		specializations.rootClosure = m_nativeTrace.rootClosure;
		specializations.link = m_nativeTrace.link;
		specializations.stopPc = m_nativeTrace.stopPc;
		if (side) specializations.parentSnapshot = &m_nativeTrace.origin.exit->snapshot;
		specializations.inheritedFrames = m_nativeTrace.inheritedFrames;
		captureNativeTraceRuns(image, workspace, codePages, codePageCount, first.busSignals);
	}
	if (sources.empty()) return;
	for (const auto& source : std::span(codePages).first(codePageCount))
		source.page->fieldProofFeedback.appendSnapshot(source.pc, specializations.rejectedFieldProofs);
	const size_t privateRows = side || !specializations.inlineFrames.empty() ? workspace.inlineRows.size() : 0u;
	captureImageConstants(sources, instructionCount + privateRows, image.constPool, specializations.imageConstants);
	auto& growth = specializations.fieldGrowth;
	std::ranges::sort(growth, {}, &NativeFieldGrowth::pc);
	if (privateRows) growth.erase(std::ranges::unique(growth, {}, &NativeFieldGrowth::pc).begin(), growth.end());
	const auto bindingsPages = std::span(codePages).first(codePageCount);
	const NativeCodeBindings bindings(m_memory, m_stringPool, this, bindingsPages, m_nativeHistoryWrites);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (pending) {
		pending->origin = side ? m_nativeTrace.origin : NativeSideOrigin{};
		if (recorded) pending->constants = std::move(m_nativeTrace.constants);
		pending->image = &image;
		pending->rootPc = rootPc;
		std::ranges::copy(bindingsPages, pending->pages.begin());
		pending->pageCount = static_cast<u32>(codePageCount);
		pending->slot = first.slot;
		pending->invalidated = false;
		m_nativeCompilerWorker->submit(bindings, options, profile != nullptr);
		return;
	}
#endif
	measurement.phase(&NativeCompilationProfile::compilationNanoseconds);
	auto blocks = m_nativeCompiler.compile(sources, bindings, options, specializations.view());
	if (blocks.empty()) return;
	if (recorded) blocks.front()->region->m_constants = std::move(m_nativeTrace.constants);
	measurement.finish();
	if (!warmup) {
		installNativeRegion(image, bindingsPages, first.slot, std::move(blocks), NativeCodeAdmission::Adaptive, side ? m_nativeTrace.origin : NativeSideOrigin{});
		return;
	}
	// Charge the finalized source spans, including a crossing WIDE body even
	// when no entry was emitted on its second physical page.
	auto admitted = *warmup;
	for (const auto& block : blocks) {
		const u32 end = (block->firstPc + (block->sourceWords - 1u) * INSTRUCTION_BYTES) & ~MAPPED_PAGE_BYTE_MASK;
		for (u32 pagePc = block->firstPc & ~MAPPED_PAGE_BYTE_MASK; pagePc <= end; pagePc += MAPPED_PAGE_BYTE_SIZE)
			if (!admitted.include(pagePc)) return;
	}
	if (installNativeRegion(image, bindingsPages, first.slot, std::move(blocks), NativeCodeAdmission::Warmup)) *warmup = admitted;
}

} // namespace bmsx
