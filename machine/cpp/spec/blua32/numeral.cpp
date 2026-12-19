#include "spec/blua32/numeral.h"

#include <algorithm>
#include <bit>
#include <fast_float/fast_float.h>
#include "common/primitives.h"
#include "spec/blua32/numeric.h"

namespace bmsx {
namespace {
unsigned digitValue(unsigned char c) {
	if (c >= '0' && c <= '9') return c - '0';
	const unsigned lower = c | 32;
	return lower >= 'a' && lower <= 'z' ? lower - 'a' + 10 : 36;
}

// As in LuaJIT's strscan_hex: retain the leading word and whether any
// discarded digit was nonzero. Eight hex digits leave a round bit even
// when the first digit is 1 and the result needs all 24 binary32 bits.
Value scanHexFloat(std::string_view text, bool negative) {
	const char* p = text.data();
	const char* end = p + text.size();
	u32 head = 0;
	i64 scale = 0;
	bool point = false, hasDigit = false, sticky = false;
	for (; p != end; ++p) {
		if (*p == '.' && !point) { point = true; continue; }
		const unsigned d = digitValue(*p);
		if (d >= 16) break;
		hasDigit = true;
		if (point) scale -= 4;
		if (head < 0x10000000u) head = (head << 4) | d;
		else { scale += 4; sticky |= d != 0; }
	}
	if (!hasDigit) return valueFromTag(ValueTag::Nil);
	if (p != end) {
		if ((*p++ | 32) != 'p') return valueFromTag(ValueTag::Nil);
		const bool minus = p != end && *p == '-';
		if (p != end && (minus || *p == '+')) ++p;
		if (p == end) return valueFromTag(ValueTag::Nil);
		// Once larger than every possible compensating mantissa shift, the
		// exponent already decides zero/infinity. Still consume all digits.
		const i64 limit = 4 * static_cast<i64>(text.size()) + 150;
		i64 exponent = 0;
		for (; p != end; ++p) {
			const unsigned d = static_cast<unsigned char>(*p) - static_cast<unsigned>('0');
			if (d > 9) return valueFromTag(ValueTag::Nil);
			if (exponent <= limit) exponent = exponent * 10 + d;
		}
		scale += minus ? -exponent : exponent;
	}
	const u32 sign = negative ? 0x80000000u : 0u;
	if (head == 0) return valueFromTag(ValueTag::Float, sign);
	const i64 exponent = scale + static_cast<int>(std::bit_width(head)) - 1;
	if (exponent < -150) return valueFromTag(ValueTag::Float, sign);
	if (exponent > 127) return valueFromTag(ValueTag::Float, sign | 0x7f800000u);

	// Subnormal and normal numbers round once, at their final quantum.
	const int discard = static_cast<int>(std::max<i64>(exponent - 23, -149) - scale);
	u32 significand;
	if (discard > 0) {
		const u32 half = 1u << (discard - 1);
		const u32 atHalf = head >> (discard - 1);
		significand = atHalf >> 1;
		if ((atHalf & 1) && ((head & (half - 1)) || sticky || (significand & 1))) ++significand;
	} else {
		significand = head << -discard;
	}
	const u32 base = exponent < -126 ? 0u : static_cast<u32>(exponent + 126) << 23;
	return valueFromTag(ValueTag::Float, sign | (base + significand));
}
} // namespace

Value scanNumeral(std::string_view text, unsigned radix) {
	const auto space = [](unsigned char c) { return c == 32 || (c >= 9 && c <= 13); };
	while (!text.empty() && space(text.front())) text.remove_prefix(1);
	while (!text.empty() && space(text.back())) text.remove_suffix(1);
	const bool negative = text.starts_with('-');
	if (negative || text.starts_with('+')) text.remove_prefix(1);
	const bool hex = !radix && (text.starts_with("0x") || text.starts_with("0X"));
	if (hex) text.remove_prefix(2);
	if (text.empty()) return valueFromTag(ValueTag::Nil);

	const char* first = text.data();
	const char* end = first + text.size();
	const unsigned base = radix ? radix : hex ? 16 : 10;
	const u32 max = negative ? 0x80000000u : 0x7fffffffu;
	const char* p = first;
	u32 word = 0;
	for (; p != end; ++p) {
		const unsigned digit = digitValue(*p);
		if (digit >= base || (!radix && !hex && (word > max / 10 || (word == max / 10 && digit > max % 10)))) break;
		word = word * base + digit;
	}
	if (p == end) return valueFromTag(ValueTag::Integer, negative ? 0u - word : word);
	// Do not admit the host spellings inf/nan, or a second sign.
	if (radix || (p == first && *p != '.')) return valueFromTag(ValueTag::Nil);
	if (hex) return scanHexFloat(text, negative);

	// fast_float rounds directly to binary32 from a byte range. On range
	// errors it supplies the rounded infinity or zero as well.
	float f;
	const auto result = fast_float::from_chars(first, end, f);
	if (result.ptr != end || result.ec == std::errc::invalid_argument) return valueFromTag(ValueTag::Nil);
	return valueFromTag(ValueTag::Float, luaFloatResultBits(negative ? -f : f));
}
} // namespace bmsx
