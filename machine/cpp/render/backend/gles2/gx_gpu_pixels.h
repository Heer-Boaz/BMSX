#pragma once

#include "common/endian.h"

#if defined(__ARM_NEON)
#include <arm_neon.h>
#endif

namespace bmsx {

// GLES2's GL_UNSIGNED_SHORT_5_5_5_1 puts red in the high five bits and
// alpha in bit zero. GX stores little-endian MBBBBBGGGGGRRRRR words.
// Pack once when publishing an upload, not in every shader sampling it.
template<bool Opaque = false>
inline void gxGpuPackRgb5A1(u16* destination, const void* source, size_t pixels) {
	const auto* bytes = static_cast<const u8*>(source);
	size_t i = 0;
#if defined(__ARM_NEON)
	for (; i + 8 <= pixels; i += 8) {
		const uint16x8_t words = vreinterpretq_u16_u8(vld1q_u8(bytes + i * 2));
		const uint16x8_t alpha = Opaque ? vdupq_n_u16(1) : vshrq_n_u16(words, 15);
		const uint16x8_t ba = vsliq_n_u16(alpha, vshrq_n_u16(words, 10), 1);
		const uint16x8_t gba = vsliq_n_u16(ba, vshrq_n_u16(words, 5), 6);
		vst1q_u16(destination + i, vsliq_n_u16(gba, words, 11));
	}
#endif
	for (; i < pixels; ++i) {
		const u16 word = readLE16(bytes + i * 2);
		destination[i] = static_cast<u16>((word << 11) | ((word & 0x03e0u) << 1)
			| ((word & 0x7c00u) >> 9) | (Opaque ? 1u : word >> 15));
	}
}

#if BMSX_GLES2_MALI_SCANOUT
// Mali fbdev imports 565 but not RGB5_A1. Expand green by repeating its
// high bit. The PCRTC display has no mask channel.
inline void gxGpuPackRgb565(u16* destination, const u16* source, size_t pixels) {
	size_t i = 0;
	for (; i + 8 <= pixels; i += 8) {
		const uint16x8_t w = vld1q_u16(source + i);
		const uint16x8_t g = vsliq_n_u16(vshrq_n_u16(w, 9), vshrq_n_u16(w, 5), 1);
		const uint16x8_t gb = vsliq_n_u16(vshrq_n_u16(w, 10), g, 5);
		vst1q_u16(destination + i, vsliq_n_u16(gb, w, 11));
	}
	for (; i < pixels; ++i) {
		const u16 w = source[i];
		destination[i] = static_cast<u16>((w << 11) | ((w & 0x03e0u) << 1)
			| ((w >> 4) & 32u) | ((w >> 10) & 31u));
	}
}
#endif

} // namespace bmsx
