#pragma once

#include <vector>

#include "machine/cpu/jit/compilation_input.h"
#include "machine/cpu/jit/native_instruction.h"

namespace bmsx {

// One bounded compiler lane. A worker owns these captured semantic rows
// until delivery, and never reads the live PreparedCode dispatch words.
struct NativeSourceWorkspace {
	std::vector<NativeSourceInstruction> rows;
	std::vector<NativeBlockInstruction> instructions;
	std::vector<NativeBlockSource> sources;
	NativeCompileSpecializationBuffer specializations;

	void prepare(size_t bound) {
		rows.clear(); rows.reserve(2 * bound);
		instructions.clear(); instructions.reserve(bound);
		sources.clear(); sources.reserve(bound);
		specializations.clear();
	}

	const NativeSourceInstruction* capture(NativeSourceInstruction row) { return &rows.emplace_back(row); }
};

} // namespace bmsx
