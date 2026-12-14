#pragma once

#include <cstdint>

namespace bmsx {

// Source map. All offsets are relative to the directory; PCs are absolute.
constexpr uint32_t BLUA32_DIAGNOSTIC_DIRECTORY_HEADER_SIZE = 8u;
constexpr uint32_t BLUA32_DIAGNOSTIC_DIRECTORY_RANGE_COUNT_OFFSET = 0u;
constexpr uint32_t BLUA32_DIAGNOSTIC_DIRECTORY_FILE_TABLE_OFFSET = 4u;
constexpr uint32_t BLUA32_DIAGNOSTIC_RANGE_RECORD_SIZE = 16u;
constexpr uint32_t BLUA32_DIAGNOSTIC_RANGE_PC_START_OFFSET = 0u;
constexpr uint32_t BLUA32_DIAGNOSTIC_RANGE_LINE_FILE_OFFSET = 4u;
constexpr uint32_t BLUA32_DIAGNOSTIC_RANGE_COLUMN_OFFSET = 8u;
// Zero or offset to depth followed by (line/file, column) pairs, outermost first.
constexpr uint32_t BLUA32_DIAGNOSTIC_RANGE_CHAIN_OFFSET = 12u;
constexpr uint32_t BLUA32_DIAGNOSTIC_NO_SOURCE = 0xffffffffu;
constexpr uint32_t BLUA32_DIAGNOSTIC_FILE_RECORD_SIZE = 8u;
constexpr uint32_t BLUA32_DIAGNOSTIC_FILE_PATH_OFFSET = 0u;
constexpr uint32_t BLUA32_DIAGNOSTIC_FILE_PATH_BYTE_COUNT_OFFSET = 4u;
} // namespace bmsx
