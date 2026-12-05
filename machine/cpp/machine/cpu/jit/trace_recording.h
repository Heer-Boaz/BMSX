#pragma once

#include "machine/cpu/jit/compilation_input.h"
#include "machine/cpu/jit/trace_hotcount.h"
#include "machine/cpu/jit/runtime/block.h"

namespace bmsx {

struct Blua32ExecutionImage;
struct DecodedInstructionPage;

struct NativeTracePoint {
	u32 pc;
	u16 frame;
	NativeTraceObservation observation{};
};

// One dynamic traversal, owned by the executing CPU. A frame index denotes
// this occurrence of a call, not the callee prototype or a sampled branch PC.
struct NativeTraceRecording {
	enum Phase : u8 { Idle, Recording, Ready } phase = Idle;
#if defined(__GNUC__) && !defined(_MSC_VER)
	using Handler = const void*;
#else
	using Handler = u8;
#endif
	using Dispatch = std::array<Handler, DECODED_DISPATCH_OP_COUNT>;
	// The scalar loop owns two immutable rows: normal selectors, then record.
	// Mode changes select a row; ordinary instructions never poll the recorder.
	const Dispatch* ordinary = nullptr;
	const Dispatch* dispatch = nullptr;
	void setPhase(Phase next) {
		phase = next;
		dispatch = next == Recording ? ordinary + 1 : ordinary;
	}
	Blua32ExecutionImage* image;
	u32 rootPc, prototype, thread, depth, slot;
	void cancel() { setPhase(Idle); constants.reset(); origin = {}; }
	std::unique_ptr<NativeTraceConstants> constants;
	NativeSideOrigin origin;
	NativeTraceAnchor anchor; // Only ordinary loop/call roots have a bytecode heat site.
	// LuaJIT loopunroll: all inner loops share this budget. Record end
	// positions to check their actual IR growth when paired jumps are folded.
	std::array<u16, 15> unrollEnds;
	u8 unrollCount;
	u16 inheritedFrames, frame;
	const DecodedInstruction* lastCall;
	bool constantCall, extraLoop;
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
	};
	std::vector<Page> pages; // Only pages actually entered while recording.
	std::vector<NativeInlineFramePlan> frames;
	std::vector<NativeTracePoint> steps;
	std::vector<NativeRecordedHashSlot> hashSlots;
	std::vector<NativePrototypeProbe> prototypeProbes;
	std::vector<NativeRecordedArray> arrays;
	std::vector<NativeRecordedFor> numericFors;
	std::vector<u32> closedCells;
	std::vector<Value> literals;
	NativeClosureIdentity rootClosure;
	size_t privateWords;
};

} // namespace bmsx
