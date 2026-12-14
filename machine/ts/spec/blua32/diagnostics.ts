// Source map. All offsets are relative to the directory; PCs are absolute.
export const BLUA32_DIAGNOSTIC_DIRECTORY_HEADER_SIZE = 8;
export const BLUA32_DIAGNOSTIC_DIRECTORY_RANGE_COUNT_OFFSET = 0;
export const BLUA32_DIAGNOSTIC_DIRECTORY_FILE_TABLE_OFFSET = 4;
export const BLUA32_DIAGNOSTIC_RANGE_RECORD_SIZE = 16;
export const BLUA32_DIAGNOSTIC_RANGE_PC_START_OFFSET = 0;
export const BLUA32_DIAGNOSTIC_RANGE_LINE_FILE_OFFSET = 4;
export const BLUA32_DIAGNOSTIC_RANGE_COLUMN_OFFSET = 8;
// Zero or offset to depth followed by (line/file, column) pairs, outermost first.
export const BLUA32_DIAGNOSTIC_RANGE_CHAIN_OFFSET = 12;
export const BLUA32_DIAGNOSTIC_NO_SOURCE = 0xffffffff;
export const BLUA32_DIAGNOSTIC_FILE_RECORD_SIZE = 8;
export const BLUA32_DIAGNOSTIC_FILE_PATH_OFFSET = 0;
export const BLUA32_DIAGNOSTIC_FILE_PATH_BYTE_COUNT_OFFSET = 4;
