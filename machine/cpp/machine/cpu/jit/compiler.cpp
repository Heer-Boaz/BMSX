#include "machine/cpu/jit/compiler.h"

#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/execution_image.h"
#if defined(BMSX_NATIVE_IR_TRACE)
#include "machine/cpu/jit/ir/dump.h"
#endif
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/ir/liveness.h"
#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/parent_snapshot.h"
#include "machine/cpu/jit/record_recipe.h"

namespace bmsx {

DecodedInstruction* NativeCodeBindings::decodedInstructionAt(u32 pc) const {
	if (sourcePages.empty()) return nullptr; // Standalone compilation.
	const u32 pagePc = pc & ~MAPPED_PAGE_BYTE_MASK;
	auto* page = std::ranges::lower_bound(sourcePages, pagePc, {}, &NativeCodeSourcePage::pc)->page;
	return &page->words[(pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES];
}

namespace {

NativeBlockExitSite materializeExit(const NativeIrExit& exit, std::span<const NativeInlineActivation> frames) {
	NativeBlockExitSite site{
		.exit = exit.exit, .operands = exit.operands,
		.cycles = exit.cycles, .top = exit.top,
		.nextPc = exit.nextPc, .currentPc = exit.currentPc, .lastPc = exit.lastPc,
		.link = {},
	};
	if (exit.frame) {
		site.activation = &frames[exit.frame - 1];
		const u16 base = site.activation->base;
		auto local = [base](i16& r) { if (r >= 0) r -= base; };
		auto& op = site.operands;
		switch (site.exit) {
		case NativeBlockExit::ReadField: case NativeBlockExit::WriteField:
		case NativeBlockExit::ReadInteger: case NativeBlockExit::WriteInteger:
		case NativeBlockExit::ReadIndex: case NativeBlockExit::WriteIndex:
			local(op.table.value); local(op.table.receiver);
			if (site.exit == NativeBlockExit::ReadIndex || site.exit == NativeBlockExit::WriteIndex) local(op.table.key);
			break;
		case NativeBlockExit::RegisterClosingSlot: case NativeBlockExit::CloseJump: op.scope.slot -= base; break;
		case NativeBlockExit::PrepareFor: op.numericFor.base -= base; break;
		case NativeBlockExit::AllocateTable: op.allocation.result -= base; break;
		case NativeBlockExit::Call: op.call.callee -= base; break;
		case NativeBlockExit::Concat: op.concat.result -= base; local(op.concat.left); local(op.concat.right); break;
		case NativeBlockExit::ConcatRange: op.concatRange.result -= base; op.concatRange.first -= base; break;
		case NativeBlockExit::SetList: op.setList.table -= base; break;
		case NativeBlockExit::CreateClosure:
			op.closure.result -= base;
			if (op.closure.flags & CLOSURE_ADDRESS_REGISTER_FLAG) op.closure.address -= base;
			break;
		case NativeBlockExit::Return: op.returned.first -= base; break;
		case NativeBlockExit::ReadUpvalue: op.upvalue.slot -= base; break;
		case NativeBlockExit::ReadMemory: case NativeBlockExit::WriteMemory: case NativeBlockExit::WriteWords:
			op.memory.slot -= base; local(op.memory.address); break;
		case NativeBlockExit::Length: op.length.result -= base; op.length.source -= base; break;
		default: break;
		}
	}
	return site;
}

} // namespace

struct NativeCompiler::Workspace {
	NativeRegisterUses uses;
	NativeIrRegion ir;
	NativeLowering::Workspace lowering;
	NativeParentSnapshot parent;
};

NativeCompiler::NativeCompiler() = default;
NativeCompiler::~NativeCompiler() = default;

std::vector<std::unique_ptr<NativeBlock>> NativeCompiler::compile(
	std::span<const NativeBlockSource> sources,
	const NativeCodeBindings& bindings, NativeCompilationOptions options, NativeCompileSpecializations specializations
) {
	// A source run feeds fixed per-run proof and register scratch. Admit the
	// complete region before constructing IR or reserving any proportional
	// storage, including standalone/worker callers of this owner.
	if (sources.size() > NATIVE_REGION_MAX_INSTRUCTIONS
		|| bindings.sourcePages.size() > NATIVE_VERSION_REGION_MAX_PAGES) return {};
	size_t instructionCount = 0;
	for (const auto& source : sources) {
		if (source.instructions.empty() || source.instructions.size() > NATIVE_BLOCK_MAX_INSTRUCTIONS
			|| source.instructions.size() > NATIVE_REGION_MAX_INSTRUCTIONS - instructionCount) return {};
		instructionCount += source.instructions.size();
	}
	if (instructionCount == 0) return {};
	if (!m_workspace) m_workspace = std::make_unique<Workspace>();
	auto& [uses, ir, lowering, parent] = *m_workspace;
	const bool side = specializations.parentSnapshot != nullptr;
	if (side) parent.replay(*specializations.parentSnapshot, lowering.recipes);
	ir.build(sources, uses, bindings.cpu != nullptr, options, specializations,
		side ? std::span(parent.values) : std::span<const NativeInheritedValue>{});
	specializations.inlineFrames = ir.inlineFrames();
	const auto plans = ir.blocks();
	if (plans.empty()) return {};
#if defined(BMSX_NATIVE_IR_TRACE)
	traceNativeIr(ir);
#endif

	auto region = std::make_shared<NativeCodeRegion>();
	region->ram = bindings.ram;
	region->sourceInstructions = static_cast<u32>(instructionCount);
	// Generated code embeds exit addresses. Finalize the region's contiguous
	// storage before binding any block view or passing addresses to SLJIT.
	const auto sideExits = ir.sideExits(), replays = ir.admissionReplays();
	region->traceLink = specializations.link;
	const bool recorded = specializations.link != NativeTraceLink::NotRecorded;
	if (recorded) region->traceStartPc = plans.front().firstPc;
	auto& frames = region->m_inlineFrames;
	frames.reserve(specializations.inlineFrames.size());
	for (const auto& f : specializations.inlineFrames)
		frames.push_back({f.parent ? &frames[f.parent - 1] : nullptr, nullptr, f.target, f.depth, f.base, f.closure});
	auto& sites = region->m_exitSites;
	sites.reserve(sideExits.size() + replays.size() + specializations.inheritedFrames);
	for (const auto& exit : sideExits) sites.push_back(materializeExit(exit, frames));
	for (const auto& replay : replays) sites.push_back(materializeExit(replay, frames));
	// Inherited virtual frames have no CALL row on this trace. Own their
	// cold continuation metadata so worker emission need not read a live
	// parent descriptor. Only the closure and unresolved top inputs are live.
	for (u16 i = 0; i < specializations.inheritedFrames; ++i) {
		const auto& f = specializations.inlineFrames[i];
		auto& call = sites.emplace_back();
		call.exit = NativeBlockExit::Call;
		call.top = f.callerTop;
		call.currentPc = f.callPc; call.lastPc = f.nextPc - INSTRUCTION_BYTES; call.nextPc = f.nextPc;
		call.operands.call = {static_cast<u16>(f.base - (f.parent ? frames[f.parent - 1].base : 0u) - 1u),
			static_cast<i16>(f.target.copied), static_cast<i16>(f.requested)};
		frames[i].call = &call;
	}
	region->m_inheritedCalls = std::span(sites).last(specializations.inheritedFrames);
	const auto published = std::span(sites);
	size_t guardCount = std::ranges::count(sideExits, true, &NativeIrExit::hot);
	for (const auto& plan : plans) {
		const auto& last = plan.instructions.back();
		guardCount += plan.closureReplay.has_value() + (plan.traceExit ||
			(last.replay && std::holds_alternative<NativeInlineEnter>(last.operation)));
	}
	region->m_guards.reserve(guardCount);
	region->m_constructors.reserve(ir.recordPlans().size());
	for (const auto& record : ir.recordPlans()) region->m_constructors.push_back(record);
	const auto& gate = nativeBlockGate();
	std::vector<std::unique_ptr<NativeBlock>> entries;
	entries.reserve(plans.size());
	for (const auto& plan : plans) {
		auto block = std::unique_ptr<NativeBlock>(new NativeBlock());
		if (plan.entry != NativeIrBlock::Local) block->region = region;
		block->m_gate = &gate;
		block->firstPc = plan.firstPc;
		block->sourceWords = plan.sourceWords;
		block->hasFusedJump = plan.hasFusedJump;
		block->terminal = materializeExit(plan.terminal, frames);
		block->sideExits = published.subspan(plan.firstSideExit, plan.sideExitCount);
		const auto& last = plan.instructions.back();
		const auto* enter = std::get_if<NativeInlineEnter>(&last.operation);
		NativeBlockExitSite* guard = nullptr;
		auto checked = plan.checkedStack;
		if (!plan.frame) checked.slots = std::max(checked.slots, plan.requiredSlots);
		const auto attachGuard = [&](NativeBlockExitSite& site, bool completed) {
			site.link.guard = &region->m_guards.emplace_back(NativeTraceExit{region.get(), &site,
				{site.currentPc, site.lastPc, plan.requiredSlots, site.top, plan.requiredCaptures,
					completed, checked, specializations.rootClosure}});
		};
		for (u16 i = 0; i < plan.sideExitCount; ++i) {
			auto& site = block->sideExits[i];
			if (sideExits[plan.firstSideExit + i].hot) attachGuard(site, site.operands.replay.hasCompletedInstruction);
		}
		if (plan.closureReplay) {
			auto& miss = sites[sideExits.size() + *plan.closureReplay];
			NativeTraceSnapshot prior = side ? *specializations.parentSnapshot : NativeTraceSnapshot{};
			prior.currentPc = miss.currentPc; prior.lastPc = miss.lastPc; prior.top = miss.top;
			prior.hasCompletedInstruction = miss.operands.replay.hasCompletedInstruction;
			// The cold stub freezes the actual parent lanes after reserving its scratch.
			prior.map = nullptr; prior.registerHints = nullptr;
			miss.link.guard = &region->m_guards.emplace_back(NativeTraceExit{region.get(), &miss, prior});
		}
		if (enter && last.replay) guard = &block->sideExits[*last.replay];
		else if (plan.traceExit) guard = *plan.traceExit ? &block->sideExits[*plan.taken] : &block->terminal;
		if (guard) attachGuard(*guard, !enter || guard->operands.replay.hasCompletedInstruction);
		if (enter) frames[enter->child - 1].call = &block->sideExits[*last.slow];
		entries.push_back(std::move(block));
	}
	lowering.prepare(entries);
	NativeLowering compiler(lowering, entries, bindings, ir, region->m_constructors, published.subspan(sideExits.size()), uses, specializations, side ? &parent.state : nullptr);
	region->m_code = compiler.generate(region->codeBytes, region->m_snapshotMaps);
	const size_t firstPrivate = recorded ? 1 : plans.size();
	region->m_privateBlocks.reserve(entries.size() - firstPrivate);
	for (size_t i = firstPrivate; i < entries.size(); ++i) region->m_privateBlocks.push_back(std::move(entries[i]));
	entries.resize(firstPrivate);
	return entries;
}

} // namespace bmsx
