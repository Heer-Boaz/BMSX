#pragma once

#include "machine/cpu/jit/compilation_input.h"
#include "machine/cpu/jit/page_words.h"
#include "machine/cpu/jit/runtime/block.h"

namespace bmsx {

struct Blua32ExecutionImage;
struct DecodedInstructionPage;

// One dynamic traversal, owned by the executing CPU. A frame index denotes
// this occurrence of a call, not the callee prototype or a sampled branch PC.
struct NativeTraceRecording {
	enum Phase : u8 { Idle, Recording, Ready } phase = Idle;
	Blua32ExecutionImage* image;
	DecodedInstructionPage* rootPage;
	u32 rootPc, prototype, thread, depth, slot;
	void cancel() { phase = Idle; constants.reset(); origin = {}; }
	std::unique_ptr<NativeTraceConstants> constants;
	NativeSideOrigin origin;
	u16 inheritedFrames, frame;
	const DecodedInstruction* lastCall;
	bool constantCall;
	// KFUNC slots of the virtual stack, not all registers of the guest frame.
	// Needed at recording time: a known function remains exact even at a
	// polymorphic call site. The worker folds the corresponding SSA equality.
	std::vector<u16> functionSlots;
	void recordFunctionSlots(const DecodedInstruction&, const NativeTracePoint&);
	void setFunctionRange(u32 first, u32 end, bool constant);
	NativeTraceLink link;
	std::optional<u32> stopPc;
	struct Page {
		u32 pc;
		DecodedInstructionPage* decoded;
		NativePageWords heads;
		struct Visit { u16 frame; NativePageWords heads; };
		std::array<Visit, NATIVE_INLINE_DEPTH> nested;
	};
	std::vector<Page> pages; // Only pages actually entered while recording.
	struct Frame { NativeInlineFramePlan plan; u16 first, last; };
	std::vector<Frame> frames;
	std::vector<NativeTracePoint> steps;
	std::vector<NativeRecordedHashSlot> hashSlots;
	std::vector<u32> closedCells;
	std::vector<Value> literals;
	NativeClosureIdentity rootClosure;
	std::vector<u16> nextInFrame;
	size_t privateWords;
};

} // namespace bmsx
