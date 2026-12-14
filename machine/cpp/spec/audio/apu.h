#pragma once

#include "common/primitives.h"

namespace bmsx {

constexpr u32 APU_SAMPLE_RATE_HZ = 44100;
constexpr u32 APU_RATE_STEP_Q16_ONE = 0x10000;
constexpr u32 APU_BADP_MAX_STEP_Q16 = 8 * APU_RATE_STEP_Q16_ONE;
constexpr u32 APU_GAIN_Q12_ONE = 0x1000;
constexpr u32 APU_GAIN_Q12_FRACTION_BITS = 12;
constexpr u32 APU_SAMPLE_RAM_BASE = 0x40000000;
constexpr u32 APU_SAMPLE_RAM_BYTES = 1024 * 1024;
constexpr u32 APU_SAMPLE_RAM_ADDRESS_MASK = APU_SAMPLE_RAM_BYTES - 1;
constexpr u32 APU_SLOT_COUNT = 32;
constexpr u32 APU_MUSIC_CAPACITY = 256;
constexpr u32 APU_LIVE_CAPACITY = 32;
constexpr u32 APU_TRANSFER_FIFO_WORD_CAPACITY = 48;
constexpr u32 APU_FILTER_CONTROL_ENABLE = 1;
constexpr u32 APU_FILTER_COEFFICIENT_FRACTION_BITS = 14;
constexpr u32 APU_FILTER_COEFFICIENT_ONE = 0x4000;
constexpr u32 APU_FAULT_SOURCE_RANGE = 0x102;
constexpr u32 APU_FAULT_NONE = 0;
constexpr u32 APU_STATUS_FAULT = 1;

} // namespace bmsx
