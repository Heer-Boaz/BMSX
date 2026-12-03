#include "machine/cpu/jit/sljit/snapshot.h"

#include <cstring>
#include "machine/cpu/jit/sljit/abi.h"

namespace bmsx {
namespace {
constexpr unsigned laneBits = 17; // 16-bit guest slot + plane
constexpr unsigned operandShift = laneBits + 2;
constexpr u32 extended = ~u32{0} >> operandShift;
}

void NativeSnapshotMap::append(std::vector<u32>& map, u32 lane, Location location, u32 operand) {
	map.push_back(lane | (u32(location) << laneBits) | (std::min(operand, extended) << operandShift));
	if (operand >= extended) map.push_back(operand);
}

void SLJIT_FUNC NativeSnapshotMap::restore(const u32* map, u32* words, u8* tags, const u8* frame) {
	const auto count = *map++;
	const auto* end = map + count;
	while (map != end) {
		const u32 entry = *map++;
		const auto lane = entry & ((1u << laneBits) - 1);
		u32 bits = entry >> operandShift;
		if (bits == extended) bits = *map++;
		switch (Location((entry >> laneBits) & 3)) {
		case Immediate: break;
		case Guest: bits = lane & 1 ? tags[bits] : words[bits]; break;
		case FrameWord: std::memcpy(&bits, frame + bits, sizeof(bits)); break;
		case FrameByte: bits = frame[bits]; break;
		}
		if (lane & 1) tags[lane >> 1] = static_cast<u8>(bits);
		else words[lane >> 1] = bits;
	}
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
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R1, 0, NativeBlockAbi::words, 0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R2, 0, NativeBlockAbi::tags, 0);
	sljit_get_local_base(c, SLJIT_R3, 0, 0);
	sljit_emit_icall(c, SLJIT_CALL, SLJIT_ARGS4V(P, P, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(&NativeSnapshotMap::restore));
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), ret);
	return label;
}

} // namespace bmsx
