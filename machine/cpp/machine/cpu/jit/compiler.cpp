#include "machine/cpu/jit/compiler.h"

#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/execution_image.h"
#if defined(BMSX_NATIVE_IR_TRACE)
#include "machine/cpu/jit/ir/dump.h"
#include <cstdlib>
#endif
#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/ir/liveness.h"
#include "machine/cpu/jit/sljit/lowering.h"

namespace bmsx {

namespace {

NativeBlockExitSite materializeExit(const NativeIrExit& exit) {
	NativeBlockExitSite site{
		.exit = exit.exit, .lastWordOffset = static_cast<u8>(exit.lastPc - exit.currentPc), .operands = exit.operands,
		.cycles = exit.cycles,
		.nextPc = exit.nextPc, .currentPc = exit.currentPc,
		.link = {},
	};
	return site;
}

} // namespace

struct NativeCompiler::Workspace {
	NativeRegisterUses uses;
	NativeIrRegion ir;
	NativeLowering::Workspace lowering;
};

NativeCompiler::NativeCompiler() = default;
NativeCompiler::~NativeCompiler() = default;

std::vector<std::unique_ptr<NativeBlock>> NativeCompiler::compile(
	std::span<const NativeBlockSource> sources,
	const NativeCodeBindings& bindings, NativeCompilationOptions options, std::span<const NativeImageConstant> imageConstants
) {
	if (!m_workspace) m_workspace = std::make_unique<Workspace>();
	auto& [uses, ir, lowering] = *m_workspace;
	ir.build(sources, uses, bindings.cpu != nullptr, options, imageConstants);
	const auto plans = ir.blocks();
	if (plans.empty()) return {};
#if defined(BMSX_NATIVE_IR_TRACE)
	traceNativeIr(ir);
#endif

	auto region = std::make_shared<NativeCodeRegion>();
	region->ram = bindings.ram;
	region->sourceInstructions = static_cast<u32>(ir.instructionCount());
	// Generated code embeds exit addresses. Finalize the region's contiguous
	// storage before binding any block view or passing addresses to SLJIT.
	const auto sideExits = ir.sideExits(), replays = ir.admissionReplays();
	auto& sites = region->m_exitSites;
	sites.reserve(sideExits.size() + replays.size());
	for (const auto& exit : sideExits) sites.push_back(materializeExit(exit));
	for (const auto& replay : replays) sites.push_back(materializeExit(replay));
	const auto published = std::span(sites);
	std::vector<std::unique_ptr<NativeBlock>> entries;
	entries.reserve(plans.size());
	auto& indirectTargets = region->m_indirectTargets;
	if (bindings.cpu) {
		size_t registerJumps = 0;
		for (const auto& plan : plans) registerJumps += plan.terminal.exit == NativeBlockExit::RegisterJump;
		indirectTargets.reserve(registerJumps);
	}
	for (const auto& plan : plans) {
		auto block = std::unique_ptr<NativeBlock>(new NativeBlock());
		block->region = region;
		block->firstPc = plan.firstPc;
		block->admissionCycles = plan.admissionCycles;
		block->sourceWords = plan.sourceWords;
		block->hasFusedJump = plan.hasFusedJump;
		block->terminal = materializeExit(plan.terminal);
		if (bindings.cpu && plan.terminal.exit == NativeBlockExit::RegisterJump)
			block->terminal.indirectTarget = &indirectTargets.emplace_back();
		block->sideExits = published.subspan(plan.firstSideExit, plan.sideExitCount);
		entries.push_back(std::move(block));
	}
	lowering.prepare(entries);
	NativeLowering compiler(lowering, entries, bindings, plans, published.subspan(sideExits.size()), uses, imageConstants);
#if defined(BMSX_NATIVE_IR_TRACE)
	if (nativeIrSelected(ir, std::getenv("BMSX_NATIVE_LOWERING"))) compiler.traceLowering();
#endif
	for (size_t index = 0; index < plans.size(); ++index) {
		compiler.beginBlock(index);
		for (const auto& instruction : plans[index].instructions)
			compiler.lower(instruction);
		compiler.endBlock();
	}
	region->m_code = compiler.finish(region->codeBytes);
	return entries;
}

} // namespace bmsx
