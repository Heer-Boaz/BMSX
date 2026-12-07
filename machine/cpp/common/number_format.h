#pragma once
#include <charconv>
#include <cstdint>
#include <string>

namespace bmsx {
// At most nine significant digits; includes sign, dot and exponent (no NUL).
inline constexpr unsigned MAX_NUMBER_TEXT_BYTES = 15;
char* writeFloatBits(char* out, uint32_t bits);
inline char* writeInteger(char* out, int32_t value) {
	return std::to_chars(out, out + MAX_NUMBER_TEXT_BYTES, value).ptr;
}
inline std::string formatInteger(int32_t value) {
	char text[MAX_NUMBER_TEXT_BYTES]; return {text, writeInteger(text, value)};
}
inline std::string formatFloatBits(uint32_t bits) {
	char text[MAX_NUMBER_TEXT_BYTES]; return {text, writeFloatBits(text, bits)};
}

inline std::string formatFloatLiteral(uint32_t bits) {
	const uint32_t exp = (bits >> 23) & 255u, fraction = bits & 0x7fffffu;
	const bool negative = bits >> 31;
	if (exp == 255) return fraction ? "(0/0)" : negative ? "-1e9999" : "1e9999";
	char text[24], *p = text;
	if (negative) *p++ = '-';
	*p++ = '0'; *p++ = 'x';
	// The mantissa stops short of the 'p' and the at most four-byte exponent.
	p = std::to_chars(p, text + sizeof(text) - 5, exp ? fraction | 0x800000u : fraction, 16).ptr;
	*p++ = 'p';
	p = std::to_chars(p, text + sizeof(text), exp ? static_cast<int>(exp) - 150 : -149).ptr;
	return {text, p};
}

} // namespace bmsx
