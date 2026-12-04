#include "machine/cpu/numeral.h"

#include <charconv>

namespace bmsx {
// Read the actual string record. from_chars(float) rounds directly to binary32,
// is locale-independent and takes an end pointer (guest strings may contain NUL).
Value scanNumeral(std::string_view text) {
	const auto space = [](unsigned char c) { return c == 32 || (c >= 9 && c <= 13); };
	while (!text.empty() && space(text.front())) text.remove_prefix(1);
	while (!text.empty() && space(text.back())) text.remove_suffix(1);
	const bool negative = text.starts_with('-');
	if (negative || text.starts_with('+')) text.remove_prefix(1);
	const bool hex = text.starts_with("0x") || text.starts_with("0X");
	if (hex) text.remove_prefix(2);
	if (text.empty()) return valueNil();

	const char* first = text.data();
	const char* end = first + text.size();
	const unsigned base = hex ? 16 : 10;
	const u32 max = negative ? 0x80000000u : 0x7fffffffu;
	const char* p = first;
	u32 word = 0;
	for (; p != end; ++p) {
		const unsigned c = static_cast<unsigned char>(*p);
		const unsigned digit = c >= '0' && c <= '9' ? c - '0' : (c | 32) >= 'a' && (c | 32) <= 'f' ? (c | 32) - 'a' + 10 : 16;
		if (digit >= base || (!hex && (word > max / 10 || (word == max / 10 && digit > max % 10)))) break;
		word = word * base + digit;
	}
	if (p == end) return valueInteger(static_cast<i32>(negative ? 0u - word : word));
	// Do not admit the host spellings inf/nan, or a second sign.
	if (p == first && *p != '.') return valueNil();
	float f;
	const auto result = std::from_chars(first, end, f, hex ? std::chars_format::hex : std::chars_format::general);
	if (result.ptr != end || result.ec == std::errc::invalid_argument) return valueNil();
	if (result.ec == std::errc::result_out_of_range) {
		// from_chars reports overflow and underflow alike. The order of the
		// leading nonzero digit distinguishes them, even for long exponents.
		const auto marker = text.find_first_of(hex ? "pP" : "eE");
		const auto digits = text.substr(0, marker);
		const auto nz = digits.find_first_not_of("0.");
		const auto dot = digits.find('.');
		i64 order = i64(dot == std::string_view::npos ? digits.size() : dot) - i64(nz) - (nz < dot);
		if (hex) order *= 4;
		if (marker != std::string_view::npos) {
			p = first + marker + 1;
			const bool minus = *p == '-';
			if (minus || *p == '+') ++p;
			i64 e = 0;
			while (p < end && e <= 4 * i64(text.size()) + 150) e = e * 10 + *p++ - '0';
			order += minus ? -e : e;
		}
		return valueFloatBits((negative ? 0x80000000u : 0u) | (order > 0 ? 0x7f800000u : 0u));
	}
	return valueFloat(negative ? -f : f);
}
} // namespace bmsx
