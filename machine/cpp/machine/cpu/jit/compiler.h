#pragma once

#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/jit/compilation_input.h"

namespace bmsx {

class Memory;
class StringPool;

// Captured on the CPU owner thread. Code emission consumes these bindings,
// not mutable Memory/controller state. The pointed-to owners are used only by
// the generated code after it has been published on the CPU thread.
struct NativeCodeBindings {
	NativeCodeBindings() = default;
	NativeCodeBindings(Memory& memory, StringPool& strings, CPU* cpu = nullptr,
		bool historyWriteWatches = true);
	u32 ramBytes = 0;
	u8* ram = nullptr;
	const u32* ramBusEnd = nullptr;
	const u32* ramWriteGroups = nullptr;
	const u32* ramCodeWatchWords = nullptr;
	const u8* gcPhase = nullptr;
	const Span<const u8>* systemRom = nullptr;
	const Span<const u8>* cartridgeRom = nullptr;
	std::array<const Span<const u8>*, 2> socketRom{};
	StringPool* strings = nullptr;
	// Only CPU-owned emission may call completion owners. Standalone blocks
	// retain the base run-state ABI and ordinary CALL exits.
	CPU* cpu = nullptr;
	// Standalone blocks have no owner to retire them when history is armed.
	bool historyWriteWatches = true;
};

class NativeCompiler {
public:
	NativeCompiler();
	~NativeCompiler();
	NativeCompiler(const NativeCompiler&) = delete;
	NativeCompiler& operator=(const NativeCompiler&) = delete;

	// Each source run has at most NATIVE_BLOCK_MAX_INSTRUCTIONS rows.
	// Admission precedes proportional compilation storage. The source words
	// can come from more than one function only after a recorded call.
	std::vector<std::unique_ptr<NativeBlock>> compile(
		std::span<const NativeBlockSource> sources,
		const NativeCodeBindings& bindings, NativeCompilationOptions options = {}, NativeCompileSpecializations specializations = {});

private:
	struct Workspace;
	std::unique_ptr<Workspace> m_workspace;
};

} // namespace bmsx
