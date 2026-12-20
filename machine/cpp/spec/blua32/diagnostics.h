#pragma once

#include <cstdint>

namespace bmsx {

// Directory-relative offsets. Sorted (absolute PC, byte offset) pairs end
// with an exclusive text/stream bound. Each block starts with a u16 offset
// to the mappings, preceded by local inline stack nodes (depth, distance to
// parent, file, line, column). Node zero is the empty stack.
// Short mapping 0cccccdd: column += c-16, advance d+1 instructions.
// Long 1dddGSFL: d+1 instructions (7 extends by varuint), gap, stack change,
// file and line changes. Stack offset is unsigned, position deltas ZigZag;
// mapped long rows always carry the column delta. All integers use LEB128
// except the block header, index and file table. First row starts at block PC; 0xff ends it.
constexpr uint32_t BLUA32_DIAGNOSTIC_DIRECTORY_HEADER_SIZE = 8u;
constexpr uint32_t BLUA32_DIAGNOSTIC_DIRECTORY_BLOCK_COUNT_OFFSET = 0u;
constexpr uint32_t BLUA32_DIAGNOSTIC_DIRECTORY_FILE_TABLE_OFFSET = 4u;
constexpr uint32_t BLUA32_DIAGNOSTIC_BLOCK_RECORD_SIZE = 8u;
constexpr uint32_t BLUA32_DIAGNOSTIC_BLOCK_PC_START_OFFSET = 0u;
constexpr uint32_t BLUA32_DIAGNOSTIC_BLOCK_STREAM_OFFSET = 4u;
constexpr uint32_t BLUA32_DIAGNOSTIC_BLOCK_BYTES = 8192u;
constexpr uint32_t BLUA32_DIAGNOSTIC_GAP = 8u;
constexpr uint32_t BLUA32_DIAGNOSTIC_STACK = 4u;
constexpr uint32_t BLUA32_DIAGNOSTIC_FILE = 2u;
constexpr uint32_t BLUA32_DIAGNOSTIC_LINE = 1u;
constexpr uint32_t BLUA32_DIAGNOSTIC_FILE_RECORD_SIZE = 8u;
constexpr uint32_t BLUA32_DIAGNOSTIC_FILE_PATH_OFFSET = 0u;
constexpr uint32_t BLUA32_DIAGNOSTIC_FILE_PATH_BYTE_COUNT_OFFSET = 4u;
} // namespace bmsx
