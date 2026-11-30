#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

#include "machine/common/numeric.h"
#include "machine/memory/mapped_page.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/opcode.h"

namespace bmsx {

constexpr size_t DECODED_PAGE_WORDS = MAPPED_PAGE_BYTE_SIZE / INSTRUCTION_BYTES;
inline constexpr u8 DECODED_REFRESH_DECODE = 1u;
inline constexpr u8 DECODED_REFRESH_FUSION = 2u;
// A fused dispatch can inspect two instructions, each with one WIDE prefix.
inline constexpr u32 DECODED_DEPENDENCY_PREDECESSOR_WORDS = 3u;

enum class DecodedDispatchOp : uint8_t {
	LastGuestOpcode = OPCODE_COUNT - 1u,
#define OP(name) name,
#define TIER(name) name,
#include "machine/cpu/decoded_dispatch_list.inl"
#undef TIER
#undef OP
	Count
};
inline constexpr size_t DECODED_DISPATCH_OP_COUNT = static_cast<size_t>(DecodedDispatchOp::Count);

inline constexpr bool decodedDispatchCanFuse(uint8_t op) {
	return op == static_cast<uint8_t>(OpCode::SHL)
		|| op == static_cast<uint8_t>(OpCode::ADD)
		|| op == static_cast<uint8_t>(OpCode::SHR);
}

inline constexpr uint8_t decodedDispatchOp(uint8_t first, uint8_t second) {
	switch (static_cast<OpCode>(first)) {
		case OpCode::SHL:
			return second == static_cast<uint8_t>(OpCode::BXOR)
				? static_cast<uint8_t>(DecodedDispatchOp::FusedShlBxor)
				: first;
		case OpCode::ADD:
			return second == static_cast<uint8_t>(OpCode::SHL)
				? static_cast<uint8_t>(DecodedDispatchOp::FusedAddShl)
				: first;
		case OpCode::SHR:
			return second == static_cast<uint8_t>(OpCode::BXOR)
				? static_cast<uint8_t>(DecodedDispatchOp::FusedShrBxor)
				: first;
		default:
			return first;
	}
}

struct DecodedInstruction {
	class Payload {
	public:
		constexpr Payload() = default;
		static constexpr Payload bx(u32 value) { return Payload(toSignedWord(value)); }
		static constexpr Payload sbx(i32 value) { return Payload(value); }

	private:
		friend struct DecodedInstruction;
		constexpr explicit Payload(i32 word) : m_word(word) {}
		i32 m_word = 0;
	};
	Payload payload{};
	uint16_t a = 0;
	// Raw fields are nonnegative; RK consumers receive sign-extended selectors.
	int16_t b = 0;
	int16_t c = 0;
	uint8_t op = 0;
	uint8_t dispatchOp = 0;
	uint8_t width : 2 = 0;
	uint8_t refresh : 2 = DECODED_REFRESH_DECODE;
	uint8_t baseCycles = 0;
	uint16_t requiredSlots = 0;

	constexpr u32 bx() const { return static_cast<u32>(payload.m_word); }
	constexpr void setBx(u32 value) { payload = Payload::bx(value); }
	constexpr i32 sbx() const { return payload.m_word; }
	constexpr void setSbx(i32 value) { payload = Payload::sbx(value); }

};

static_assert(MAX_EXT_REGISTER_BC <= INT16_MAX);
static_assert(sizeof(DecodedInstruction) == 16u);

} // namespace bmsx
