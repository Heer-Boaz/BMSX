#pragma once

#include "machine/cpu/jit/compilation_input.h"
#include "machine/cpu/jit/native_instruction.h"
#include "machine/cpu/jit/trace_hotcount.h"
#include "machine/cpu/jit/runtime/block.h"

namespace bmsx {

struct Blua32ExecutionImage;


struct NativeTracePoint {
	u32 pc;
	u16 frame;
	PreparedCode* code;
	NativeSourceInstruction row;
	NativeTraceObservation observation{};
	u8 width = 1; // A recorded iterator call's check and copies issue nothing before its CALL.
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
	using Dispatch = std::array<Handler, DISPATCH_OP_COUNT>;
	// The scalar loop owns three immutable rows (cpu.cpp runLoop):
	//   ordinary[0]  normal handlers,
	//   ordinary[1]  record: every entry records the word, then executes it,
	//   ordinary[2]  exit: every entry leaves the loop before its word.
	// As lj_dispatch_update derives the dynamic table from its mode bits (an
	// instruction hook overrides recording), the row follows the mode:
	// selectDispatch() is the only place that combines them. The scalar loop
	// jumps through `dispatch` on every instruction and never polls `phase` or
	// `exitRequested` itself; do not add such a test to the dispatch path.
	// exitRequested is transient: the loop clears it when it re-enters at
	// dispatch_fetch.
	const Dispatch* ordinary = nullptr;
	const Dispatch* dispatch = nullptr;
	bool exitRequested = false;
	void selectDispatch() { dispatch = ordinary + (exitRequested ? 2 : phase == Recording ? 1 : 0); }
	void setPhase(Phase next) {
		phase = next;
		selectDispatch();
	}
	void requestExit(bool exit) {
		exitRequested = exit;
		selectDispatch();
	}
	Blua32ExecutionImage* image;
	// rootBase: the root activation's base, which names it on the thread's stack.
	u32 rootPc, prototype, thread, rootBase;
	void cancel() { setPhase(Idle); constants.reset(); origin = {}; }
	std::unique_ptr<NativeTraceConstants> constants;
	NativeSideOrigin origin;
	NativeTraceAnchor anchor; // Only ordinary loop/call roots have a bytecode heat site.
	// LuaJIT loopunroll: all inner loops share this budget. Record end
	// positions to check their actual IR growth when paired jumps are folded.
	std::array<u16, 15> unrollEnds;
	u8 unrollCount;
	u16 inheritedFrames, frame;
	bool lastCall = false;
	PreparedCode* rootCode;
	bool constantCall, extraLoop;
	// KFUNC slots of the virtual stack, not all registers of the guest frame.
	// Needed at recording time: a known function remains exact even at a
	// polymorphic call site. The worker folds the corresponding SSA equality.
	std::vector<u16> functionSlots;
	void recordFunctionSlots(const NativeSourceInstruction&, const NativeTracePoint&);
	void setFunctionRange(u32 first, u32 end, bool constant);
	NativeTraceLink link;
	std::optional<u32> stopPc;
	std::vector<PreparedCode*> functions;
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
