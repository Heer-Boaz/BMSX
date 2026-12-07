#include "machine/cpu/jit/sljit/snapshot.h"

#include <cstring>
#include "machine/cpu/jit/sljit/abi.h"

namespace bmsx {
void NativeSnapshotMap::append(std::vector<u32>& map, u32 lane, Location location, u32 operand) {
	map.push_back(lane | (u32(location) << laneBits) | (std::min(operand, extended) << operandShift));
	if (operand >= extended) map.push_back(operand);
}

// A lane is one half of a guest slot's Value: odd lanes the tag, even lanes
// the payload. Writing a lane keeps the other half.
void SLJIT_FUNC NativeSnapshotMap::restore(const u32* map, Value* slots, const u8* frame) {
	each(map, [&](u32 lane, Location location, u32 bits) {
		switch (location) {
		case Immediate: break;
		case Guest: bits = lane & 1 ? static_cast<u32>(valueTag(slots[bits])) : valuePayload(slots[bits]); break;
		case FrameWord: std::memcpy(&bits, frame + bits, sizeof(bits)); break;
		case FrameByte: bits = frame[bits]; break;
		}
		Value& slot = slots[lane >> 1];
		slot = lane & 1 ? valueFromTag(static_cast<ValueTag>(bits), valuePayload(slot)) : valueFromTag(valueTag(slot), bits);
	});
}

// Like vm_exit_handler: save the physical register file once, only on an
// actual exit. The caller selected the map without touching a guest register.
// This helper cannot allocate, call the guest, retire code or change frames.
sljit_label* emitNativeSnapshotRestore(sljit_compiler* c) {
	const auto label = sljit_emit_label(c);
	constexpr auto ret = NativeBlockAbi::helperResultOffset;
	sljit_emit_op_dst(c, SLJIT_FAST_ENTER, SLJIT_MEM1(SLJIT_SP), ret);
	sljit_sw offset = 0;
	for (const auto host : NativeBlockAbi::wordRegisters) {
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), offset, host.reg, 0);
		offset += sizeof(u32);
	}
	for (const auto host : NativeBlockAbi::floatRegisters) {
		sljit_emit_fop1(c, SLJIT_MOV_F32, SLJIT_MEM1(SLJIT_SP), offset, host.reg, 0);
		offset += sizeof(u32);
	}
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::coldExitOffset);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, NativeBlockAbi::slots, 0);
	sljit_get_local_base(c, SLJIT_R2, 0, 0);
	sljit_emit_icall(c, SLJIT_CALL, SLJIT_ARGS3V(P, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(&NativeSnapshotMap::restore));
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), ret);
	return label;
}

} // namespace bmsx
