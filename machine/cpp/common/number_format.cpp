#include "common/number_format.h"
#include "common/uint32.h"
#include <algorithm>

namespace bmsx {
namespace {
// Binary32 Schubfach conversion adapted from Drachennest, src/schubfach_32.cc.
// Copyright 2020 Alexander Bolz. See third_party/Drachennest.LICENSE (Boost 1.0).
// ceil(10^k * 2^(63 - floor(log2(10^k)))), k=-31..45.
constexpr uint64_t powers[] = {
	0x81ceb32c4b43fcf5ULL, 0xa2425ff75e14fc32ULL, 0xcad2f7f5359a3b3fULL, 0xfd87b5f28300ca0eULL,
	0x9e74d1b791e07e49ULL, 0xc612062576589ddbULL, 0xf79687aed3eec552ULL, 0x9abe14cd44753b53ULL,
	0xc16d9a0095928a28ULL, 0xf1c90080baf72cb2ULL, 0x971da05074da7befULL, 0xbce5086492111aebULL,
	0xec1e4a7db69561a6ULL, 0x9392ee8e921d5d08ULL, 0xb877aa3236a4b44aULL, 0xe69594bec44de15cULL,
	0x901d7cf73ab0acdaULL, 0xb424dc35095cd810ULL, 0xe12e13424bb40e14ULL, 0x8cbccc096f5088ccULL,
	0xafebff0bcb24aaffULL, 0xdbe6fecebdedd5bfULL, 0x89705f4136b4a598ULL, 0xabcc77118461cefdULL,
	0xd6bf94d5e57a42bdULL, 0x8637bd05af6c69b6ULL, 0xa7c5ac471b478424ULL, 0xd1b71758e219652cULL,
	0x83126e978d4fdf3cULL, 0xa3d70a3d70a3d70bULL, 0xcccccccccccccccdULL, 0x8000000000000000ULL,
	0xa000000000000000ULL, 0xc800000000000000ULL, 0xfa00000000000000ULL, 0x9c40000000000000ULL,
	0xc350000000000000ULL, 0xf424000000000000ULL, 0x9896800000000000ULL, 0xbebc200000000000ULL,
	0xee6b280000000000ULL, 0x9502f90000000000ULL, 0xba43b74000000000ULL, 0xe8d4a51000000000ULL,
	0x9184e72a00000000ULL, 0xb5e620f480000000ULL, 0xe35fa931a0000000ULL, 0x8e1bc9bf04000000ULL,
	0xb1a2bc2ec5000000ULL, 0xde0b6b3a76400000ULL, 0x8ac7230489e80000ULL, 0xad78ebc5ac620000ULL,
	0xd8d726b7177a8000ULL, 0x878678326eac9000ULL, 0xa968163f0a57b400ULL, 0xd3c21bcecceda100ULL,
	0x84595161401484a0ULL, 0xa56fa5b99019a5c8ULL, 0xcecb8f27f4200f3aULL, 0x813f3978f8940985ULL,
	0xa18f07d736b90be6ULL, 0xc9f2c9cd04674edfULL, 0xfc6f7c4045812297ULL, 0x9dc5ada82b70b59eULL,
	0xc5371912364ce306ULL, 0xf684df56c3e01bc7ULL, 0x9a130b963a6c115dULL, 0xc097ce7bc90715b4ULL,
	0xf0bdc21abb48db21ULL, 0x96769950b50d88f5ULL, 0xbc143fa4e250eb32ULL, 0xeb194f8e1ae525feULL,
	0x92efd1b8d0cf37bfULL, 0xb7abc627050305aeULL, 0xe596b7b0c643c71aULL, 0x8f7e32ce7bea5c70ULL,
	0xb35dbf821ae4f38cULL,
};

uint32_t roundToOdd(uint64_t g, uint32_t c) {
	const uint64_t upper = uint64_t(uint32_t(g >> 32)) * c + multiplyHighU32(uint32_t(g), c);
	return uint32_t(upper >> 32) | (uint32_t(upper) > 1);
}

char* decimalText(char* out, uint32_t digits, int exponent) {
	// Nonzero significand. Write its digits once, into the caller's buffer.
	while (digits % 10 == 0) { digits /= 10; ++exponent; }
	char* end = std::to_chars(out, out + 9, digits).ptr;
	const int count = static_cast<int>(end - out);
	const int point = count + exponent;
	if (point >= -3 && point <= 9) {
		if (point <= 0) {
			std::copy_backward(out, end, end + 2 - point);
			*out++ = '0'; *out++ = '.';
			std::fill_n(out, -point, '0'); return end + 2 - point;
		}
		if (point < count) {
			std::copy_backward(out + point, end, end + 1);
			out[point] = '.'; return end + 1;
		}
		end = std::fill_n(end, point - count, '0'); *end++ = '.'; *end++ = '0';
	} else {
		if (count > 1) {
			std::copy_backward(out + 1, end, end + 1); out[1] = '.'; ++end;
		}
		const int e = point - 1, abs = e < 0 ? -e : e;
		*end++ = 'e'; *end++ = e < 0 ? '-' : '+';
		*end++ = char('0' + abs / 10); *end++ = char('0' + abs % 10);
	}
	return end;
}
} // namespace

char* writeFloatBits(char* out, uint32_t bits) {
	const uint32_t mag = bits & 0x7fffffffu;
	if (mag > 0x7f800000u) return std::copy_n("nan", 3, out);
	if (bits >> 31) *out++ = '-';
	if (mag == 0x7f800000u) return std::copy_n("inf", 3, out);
	if (mag == 0) return std::copy_n("0.0", 3, out);
	const int exp = int(mag >> 23);
	const uint32_t frac = mag & 0x7fffffu, c = exp ? frac | 0x800000u : frac;
	const int q = exp ? exp - 150 : -149;
	if (q <= 0 && q > -24 && (c & ((1u << -q) - 1u)) == 0) {
		out = std::to_chars(out, out + 8, c >> -q).ptr;  // 24-bit significand
		*out++ = '.'; *out++ = '0'; return out;
	}

	const bool closer = (frac == 0 && exp > 1);
	const int k = (q * 1262611 - int(closer) * 524031) >> 22;
	const int h = q + ((-k * 1741647) >> 19) + 1;
	const uint64_t g = powers[31 - k];
	const uint32_t center = 4 * c, odd = c & 1u;
	const uint32_t lower = roundToOdd(g, (center - 2 + closer) << h) + odd;
	const uint32_t v = roundToOdd(g, center << h);
	const uint32_t upper = roundToOdd(g, (center + 2) << h) - odd;
	const uint32_t s = v >> 2;
	if (s >= 10) {
		const uint32_t shorter = s / 10;
		const bool down = lower <= 40 * shorter, up = 40 * shorter + 40 <= upper;
		if (down != up) return decimalText(out, shorter + up, k + 1);
	}
	const bool down = lower <= 4 * s, up = 4 * s + 4 <= upper;
	const uint32_t mid = 4 * s + 2;
	return decimalText(out, s + (down != up ? up : v > mid || (v == mid && (s & 1u))), k);
}
} // namespace bmsx
