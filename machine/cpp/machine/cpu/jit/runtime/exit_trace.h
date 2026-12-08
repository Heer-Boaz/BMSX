#pragma once

#include "common/primitives.h"

namespace bmsx {
enum class NativeStopReason : u8 {
	Semantic, NoPage, NoEntry, Credit, Collector, GuardReplay, HotSide, Device,
	Parked, Signal, Boundary, Halted, NoFrame, NoImage, Unaligned, NoDirectory, Fault,
	EntryWindow, EntryResultWindow, ThreadStack, PendingFrames, HaltedFrame, EntryCaptures, EntryTag, EntryAlignment,
};
}

// No counters, calls, state or generated instructions in an ordinary core.
#ifdef BMSX_NATIVE_EXIT_TRACE
#include "machine/cpu/jit/exit_contract.h"

namespace bmsx {

enum class NativeTraceTier : u8 { Frontier, Scalar, Native };
enum NativeScalarContext : u8 { ScalarRecording = 1, ScalarAtomic = 2, ScalarHook = 4, ScalarRestart = 8 };
enum class NativeExitRoute : u8 { Gate, Transfer, Builtin };
enum class NativeSideStatus : u8 { None, Cold, RecordingRequested, TriesSpent, FamilyFull, RecorderBusy, WorkerPending, Linked, NoCredit };
enum class NativeReturnCheck : u8 { None, Credit, Bank, NoCaller, Image, Protected, Completion, Halted, Window };
struct NativeExitWitness {
	NativeBlockExit kind = NativeBlockExit::Continue;
	NativeExitRoute route = NativeExitRoute::Gate;
	NativeStopReason reason = NativeStopReason::Semantic;
	NativeReturnCheck returnCheck = NativeReturnCheck::None;
	NativeSideStatus side = NativeSideStatus::None;
	u32 site = 0, target = 0, guardRoot = 0;
	int credit = 0;
};

// Diagnostic consumers decide the window, aggregation and destination. The
// collector never controls the VM. Addresses and snapshots are copied while
// their owner is live; no trace pointer escapes publication/eviction.
class NativeTraceObserver {
public:
	virtual void debit(NativeTraceTier, u32 pc, u8 opcode, int cycles, u8 decodedDispatch, u8 context, bool warmEntry, bool emittable) = 0;
	virtual void scalarPath(u32 pc, const char* outcome) = 0;
	virtual void body(u32 root, u32 pc, unsigned words, const char* entry) = 0;
	virtual void stopped(const NativeExitWitness&) = 0;
	virtual void continuation(const char* decision) = 0;
	virtual void recording(const char* event, u32 root, u32 pc, u32 parent, unsigned rows, const char* outcome) = 0;
	virtual ~NativeTraceObserver() = default;
};

class NativeTraceGrant {
	NativeTraceObserver* m_sink;
	int& m_remaining;
	int m_before;
	NativeTraceTier m_tier = NativeTraceTier::Frontier;
	u32 m_pc = 0;
	u8 m_op = 0, m_dispatch = 0;
	u8 m_context = 0;
	bool m_warmEntry = false, m_emittable = false;
public:
	NativeTraceGrant(NativeTraceObserver* sink, int& remaining) : m_sink(sink), m_remaining(remaining), m_before(remaining) {}
	void at(NativeTraceTier tier, u32 pc, u8 op, int remaining, u8 dispatch = 0, u8 context = 0, bool warmEntry = false, bool emittable = false) {
		if (m_sink && m_before != remaining) m_sink->debit(m_tier, m_pc, m_op, m_before - remaining, m_dispatch, m_context, m_warmEntry, m_emittable);
		m_before = remaining; m_tier = tier; m_pc = pc; m_op = op;
		m_dispatch = dispatch; m_context = context; m_warmEntry = warmEntry; m_emittable = emittable;
	}
	~NativeTraceGrant() { at(NativeTraceTier::Frontier, 0, 0, m_remaining); }
};

} // namespace bmsx
#define BMSX_TRACE_ONLY(...) __VA_ARGS__
#else
#define BMSX_TRACE_ONLY(...)
#endif
