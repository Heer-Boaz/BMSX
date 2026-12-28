#include "render/backend/software/gx_gpu_vram.h"

#include <bit>
#include <cstring>

namespace bmsx {

static_assert(std::endian::native == std::endian::little);

void loadGxGpuSoftwareVramBytes(
	GxGpuSoftwareState& software,
	std::span<const u8> source) {
	std::memcpy(software.vram.data(), source.data(), source.size());
	software.textureCache.clear();
}

} // namespace bmsx
