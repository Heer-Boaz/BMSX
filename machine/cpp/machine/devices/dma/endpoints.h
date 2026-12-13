#pragma once

#include "common/primitives.h"

namespace bmsx {
enum class DmaEndpoint : u32 {
	GpuWrite = 0,
	GpuRead = 1,
	ApuWrite = 2,
	ApuRead = 3,
	ImgDecWrite = 4,
	ImgDecRead = 5,
	CartridgeWrite = 6,
	CartridgeRead = 7,
	Memory = 8,
};
} // namespace bmsx
