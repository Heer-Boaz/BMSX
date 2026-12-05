#pragma once

#include <array>
#include "machine/cpu/decoded_instruction.h"

namespace bmsx {

// FORLOOP and ordinary backward branches can start a loop trace. Decode selects the branch
// or the first instruction of a verified prototype; heat uses the post-fetch PC.
inline constexpr bool nativeLoopBranch(const DecodedInstruction& row, u32 pc) {
	return (row.op == u8(OpCode::JMP) || row.op == u8(OpCode::JMPIF) || row.op == u8(OpCode::JMPIFNOT) || row.op == u8(OpCode::FORLOOP))
		&& row.bx() <= pc;
}

inline constexpr bool nativeTraceDispatch(u8 op) {
	return op >= u8(DecodedDispatchOp::NativeHotCall) && op <= u8(DecodedDispatchOp::NativeHotCallLoop);
}

enum class NativeTraceEvent : u8 { Call = 1, Loop = 2 };

struct NativeTraceAnchor {
	DecodedInstruction* site = nullptr;
	u32 pc = 0;
	NativeTraceEvent event = NativeTraceEvent::Call;
	bool loop() const { return event == NativeTraceEvent::Loop; }
	u32 nextPc() const { return pc + site->width * INSTRUCTION_BYTES; }
	// The virtual function header has no encoding: its successor is word zero.
	u32 counterPc() const { return loop() ? nextPc() : pc; }
};

class NativeTraceHotCounts {
public:
	static constexpr u16 HotLoop = 56, Initial = HotLoop * u8(NativeTraceEvent::Loop) - 1;
	enum Abort : u8 { Leave, Inner, Limit, Unsupported };
	NativeTraceHotCounts() { m_counts.fill(Initial); }
	bool tick(u32 postfetchPc, NativeTraceEvent event) {
		auto& count = counter(postfetchPc);
		const u8 cost = u8(event);
		const bool hot = count < cost;
		count = hot ? Initial + 1 : count - cost;
		return hot;
	}
	void retry(NativeTraceAnchor anchor) { counter(anchor.counterPc()) = 0; }
	void penalize(NativeTraceAnchor, Abort);
	bool repeatedlyLeft(const DecodedInstruction&) const;
private:
	u16& counter(u32 pc) { return m_counts[(pc / INSTRUCTION_BYTES) & (m_counts.size() - 1)]; }
	std::array<u16, 64> m_counts;
	struct Penalty { DecodedInstruction* site; u16 value; Abort reason; NativeTraceEvent event; };
	std::array<Penalty, 64> m_penalties{};
	u8 m_next = 0;
	u32 m_random = 1; // Host-only retry jitter; never consume guest random state.
};

} // namespace bmsx
