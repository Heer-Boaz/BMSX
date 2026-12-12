#pragma once

#include <array>
#include "machine/cpu/execution_image.h"

namespace bmsx {

inline constexpr bool nativeLoopBranch(u8 op, u32 word) {
	return (op == u8(Bc::JMP) || op == u8(Bc::JMPIF) || op == u8(Bc::JMPIFNOT) || op == u8(Bc::FORLOOP) || op == u8(Bc::ITERL))
		&& instructionJ(word) < 0;
}

enum class NativeTraceEvent : u8 { Call = 1, Loop = 2 };

struct NativeTraceAnchor {
	PreparedCode* code = nullptr;
	u32 pc = 0;
	NativeTraceEvent event = NativeTraceEvent::Call;
	bool loop() const { return event == NativeTraceEvent::Loop; }
	u32 nextPc() const { return pc + INSTRUCTION_BYTES; }
	// The virtual function header has no encoding: its successor is word zero.
	u32 counterPc() const { return loop() ? nextPc() : pc; }
};

// Like LuaJIT hotcheck/penalty_pc, heat is hashed and only a hot dispatch
// instruction needs to touch it. A penalized site becomes its ordinary op.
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
	bool repeatedlyLeft(const PreparedCode&, u32 pc) const;
private:
	u16& counter(u32 pc) { return m_counts[(pc / INSTRUCTION_BYTES) & (m_counts.size() - 1)]; }
	std::array<u16, 64> m_counts;
	struct Penalty { const PreparedCode* code; u32 pc; u16 value; Abort reason; NativeTraceEvent event; };
	std::array<Penalty, 64> m_penalties{};
	u8 m_next = 0;
	u32 m_random = 1; // Host-only retry jitter; never consume guest random state.
};

} // namespace bmsx
