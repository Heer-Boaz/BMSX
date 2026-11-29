#pragma once

#include <cstdint>

namespace bmsx {
// Expected diagnostic words in the stock BIOS fault report, not COP0 causes.
inline constexpr std::uint32_t BIOS_FAULT_UNKNOWN = 0;
inline constexpr std::uint32_t BIOS_FAULT_CALL_NON_FUNCTION = 1;
inline constexpr std::uint32_t BIOS_FAULT_INDEX_NON_TABLE = 2;
inline constexpr std::uint32_t BIOS_FAULT_ASSIGN_NON_TABLE = 3;
inline constexpr std::uint32_t BIOS_FAULT_INDEX_NIL = 4;
inline constexpr std::uint32_t BIOS_FAULT_METATABLE_LOOP = 5;
inline constexpr std::uint32_t BIOS_FAULT_ITERATE_NON_TABLE = 6;
inline constexpr std::uint32_t BIOS_FAULT_XPCALL_HANDLER_NOT_FUNCTION = 7;
inline constexpr std::uint32_t BIOS_FAULT_EXPLICIT_ERROR = 8;
inline constexpr std::uint32_t BIOS_FAULT_OUT_OF_MEMORY = 9;
inline constexpr std::uint32_t BIOS_FAULT_INVALID_ARGUMENT = 10;
inline constexpr std::uint32_t BIOS_FAULT_INVALID_NEXT_KEY = 11;
inline constexpr std::uint32_t BIOS_FAULT_INDEX_NAN = 12;
} // namespace bmsx
