#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/source_policy.h"

namespace bmsx {

// Private frames reuse physical argument slots. Other slots in the new
// window do not name caller SSA values, even when their bits still exist.
int nativeFrameSlotLimit(const NativeOperation& op) {
	if (const auto* enter = std::get_if<NativeInlineEnter>(&op))
		return enter->call.callee + 1 + enter->copied;
	if (const auto* ret = std::get_if<NativeInlineReturn>(&op))
		return ret->result + ret->requested;
	return std::numeric_limits<int>::max();
}

// BLua's fixed argument window aliases the caller's slots after the callee.
// Name those same slots in region SSA. Constant RK selectors, capture indices
// and field keys are not slots. Operations needing a physical activation
// resume at their own PC, not at the CALL which may precede heap effects.
NativeOperation translateInlineOperation(const NativeBlockInstruction& row, u16 frame, std::span<const NativeInlineFramePlan> frames, u16 child) {
	const auto& d = *row.decoded;
	const u16 base = frame ? frames[frame - 1].base : 0;
	if (frame && (d.dispatchOp == static_cast<u8>(DecodedDispatchOp::Observe)
		|| d.requiredSlots > frames[frame - 1].target.capacity)) return NativeReplay{};
	auto op = translateNativeOperation(d);
	if (child) {
		const auto& callee = frames[child - 1];
		const auto& call = std::get<NativeCallSite>(op);
		return NativeInlineEnter{.child = child,
			.call = {static_cast<u16>(base + call.callee), call.supplied, call.requested},
			.copied = static_cast<u16>(callee.target.copied), .closure = callee.closure.address};
	}
	if (!frame) return op;
	const auto& activation = frames[frame - 1];
	const auto ref = [base](i16& r) { if (r >= 0) r += base; };
	return std::visit([&](auto o) -> NativeOperation {
		using T = decltype(o);
		if constexpr (std::is_same_v<T, NativeReturnSite>) {
			if (o.produced < 0 || (activation.requested && o.produced && o.first >= activation.target.capacity)) return NativeReplay{};
			return NativeInlineReturn{static_cast<u16>(base - 1), static_cast<u16>(base + o.first), static_cast<u16>(o.produced), activation.requested};
		} else if constexpr (std::is_same_v<T, NativeLiteral> || std::is_same_v<T, NativeConstantLoad> || std::is_same_v<T, NativeTableAllocation>) o.result += base;
		else if constexpr (std::is_same_v<T, NativeMove> || std::is_same_v<T, NativeNot>) { o.result += base; ref(o.source); }
		else if constexpr (std::is_same_v<T, NativeArithmetic>) { o.result += base; ref(o.left); ref(o.right); }
		else if constexpr (std::is_same_v<T, NativeComparison>) { ref(o.left); ref(o.right); }
		else if constexpr (std::is_same_v<T, NativeMemoryAccess>) {
			// A mapped load/store uses the same bus aperture in a virtual
			// callee. Only its slot names move. A bus exit materializes
			// this activation before the CPU issues the actual transaction.
			if (o.mode == NativeMemoryMode::StoreWords && o.slot + o.wordCount > activation.target.capacity)
				return NativeReplay{}; // The bus owns a short window's partial store.
			o.slot += base; ref(o.address);
		} else if constexpr (std::is_same_v<T, NativeLength>) { o.result += base; o.source += base; }
		else if constexpr (std::is_same_v<T, NativePoolRead>) { o.result += base; o.index += base; }
		else if constexpr (std::is_same_v<T, NativeGlobalAccess>) o.slot += base;
		else if constexpr (std::is_same_v<T, NativeForControl> || std::is_same_v<T, NativeForLoop> || std::is_same_v<T, NativeIsNext>) o.base += base;
		else if constexpr (std::is_same_v<T, NativeTruthBranch>) ref(o.condition);
		else if constexpr (std::is_same_v<T, NativeTableAccess>) {
			ref(o.value); ref(o.receiver); if (o.keyKind == NativeTableKey::Value) ref(o.key);
		} else if constexpr (std::is_same_v<T, NativeUpvalueAccess>) {
			if (o.access != NativeAccess::Read && !row.observation.openSlot()) return NativeReplay{};
			o.slot += base;
		} else if constexpr (std::is_same_v<T, NativeClearSlots>) o.first += base;
		else if constexpr (std::is_same_v<T, NativeClosingSlot>) o.slot += base;
		else if constexpr (std::is_same_v<T, NativeJump>) { if (o.close) o.close += base; }
		else if constexpr (!std::is_same_v<T, NativeMachineTrap>) return NativeReplay{};
		return o;
	}, op);
}

} // namespace bmsx
