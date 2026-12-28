#include "render/backend/software/gx_gpu_vram.h"

#include "common/endian.h"
#include "render/backend/software/gx_gpu_block_lanes.h"

#include <bit>
#include <cstring>

namespace bmsx {

static_assert(std::endian::native == std::endian::little);

// Source is either raw GP0 payload bytes or an overlapping VRAM run.
// Like DuckStation's WriteVRAMImpl and CopyVRAMImpl, load the entire
// vector before selecting protected lanes. The last vector may be partial.
void gxGpuSoftwareTransferRun(u16* target, const u8* source, u32 count, u16 check, u16 mask, bool reverse) {
	if (!(check | mask)) {
		std::memmove(target, source, count * sizeof(u16));
		return;
	}
	const auto transfer = [&]<bool Reverse, bool Check>() {
		constexpr u16 protect = Check ? 0x8000u : 0u;
		u32 remaining = count;
#if defined(__ARM_NEON) || defined(__SSE2__)
		using namespace gx_gpu_block_detail;
		const auto set = splatWord(mask);
		while (remaining >= GX_GPU_BLOCK_PIXELS) {
			const u32 x = Reverse ? remaining - GX_GPU_BLOCK_PIXELS : count - remaining;
			// A byte load also covers odd-width GP0 rows without bouncing
			// the source words through the integer registers and stack.
			const auto* bytes = source + x * sizeof(u16);
#if defined(__ARM_NEON)
			const auto pixels = vreinterpretq_u16_u8(vld1q_u8(bytes));
#else
			const auto pixels = _mm_loadu_si128(reinterpret_cast<const __m128i*>(bytes));
#endif
			writeBlock<false, false, 0>(target + x, pixels, PixelLanes{}, protect, set, 0u);
			remaining -= GX_GPU_BLOCK_PIXELS;
		}
#endif
		while (remaining) {
			const u32 x = Reverse ? remaining - 1u : count - remaining;
			gxGpuSoftwareWriteRgb555(target[x], readLE16(source + x * sizeof(u16)), false, 0u, protect, mask);
			--remaining;
		}
	};
	if (reverse) {
		if (check) transfer.template operator()<true, true>();
		else transfer.template operator()<true, false>();
	} else {
		if (check) transfer.template operator()<false, true>();
		else transfer.template operator()<false, false>();
	}
}

} // namespace bmsx
