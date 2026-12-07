#include "machine/cpu/cpu.h"

#if defined(BMSX_NATIVE_COMPILER_WORKER)
#include "machine/cpu/jit/worker.h"
#endif

namespace bmsx {

void CPU::prepareSystemNativeCode() {
	if (m_unpublishedRomMask & SYSTEM_EXECUTION_DOMAIN_MASK)
		throw BMSX_RUNTIME_ERROR("Installed system ROM must be published before native preparation.");
	synchronizeNativeHistoryWrites();
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	// Host-requested warmup is synchronous; normal grants never wait here.
	if (m_nativeCompilerWorker) {
		m_nativeCompilerWorker->wait();
		publishNativeCompilation();
	}
#endif
	auto& image = *m_systemImage;
	const auto& functions = image.romFunctions;
	const i32 startup = functions.versionIndex(m_executionAddressSpace.resolveSystemDomain().startupFunctionAddress);
	u32 remaining = NATIVE_IMAGE_WARMUP_MAX_WORDS;
	const auto prepare = [&](u32 version) {
		const auto& entry = functions.versions[version].entry;
		const u32 limit = std::min({entry.codeByteCount / INSTRUCTION_BYTES, static_cast<u32>(NATIVE_REGION_MAX_INSTRUCTIONS), remaining});
		auto& code = romCode(image, version);
		if (!limit || code.compiledEntry(code.firstPc)) return;
		auto& workspace = m_nativeSourceWorkspace;
		workspace.prepare(limit);
		auto source = discoverNativeSource(image, code, workspace, limit);
		remaining -= limit;
		if (workspace.sources.empty() || workspace.instructions.front().pc != code.firstPc) return;
		std::vector<NativeCodeSource> sources;
		sources.push_back(std::move(source));
		compileNativeSources(image, code, workspace, std::move(sources), code.firstPc, 0, nullptr);
	};
	if (startup >= 0) prepare(static_cast<u32>(startup));
	const u32 count = std::min<u32>(functions.versions.size(), NATIVE_IMAGE_WARMUP_MAX_HINTS);
	for (u32 version = 0; version < count && remaining && !m_nativeCode.full(); ++version)
		if (version != static_cast<u32>(startup)) prepare(version);
}

} // namespace bmsx
