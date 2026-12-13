#include "machine/cpu/values/numeral.h"

#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <string>
#include <string_view>

namespace {
using namespace bmsx;

void expect(std::string_view text, Value expected) {
	const Value actual = scanNumeral(text);
	if (actual != expected) {
		std::cerr << "scanNumeral(" << text << "): expected " << std::hex << expected
			<< ", got " << actual << '\n';
		std::exit(1);
	}
}
} // namespace

int main() {
	using namespace bmsx;
	expect(" -2147483648\t", valueInteger(-2147483647 - 1));
	expect("+2147483648", valueFloatBits(0x4f000000));
	expect("-0x100000001", valueInteger(-1));
	expect("0xdeadBEEF", valueInteger(static_cast<i32>(0xdeadbeefu)));
	expect("-0", valueInteger(0));
	expect("-0.0", valueFloatBits(0x80000000));
	expect("0X.a", valueFloatBits(0x3f200000));
	expect("-0xA.P-2", valueFloatBits(0xc0200000));
	expect("+.125e1", valueFloatBits(0x3fa00000));
	const char bounded[] = {'3', '.', '5', '9'};
	expect({bounded, 3}, valueFloatBits(0x40600000));
	expect(std::string_view("1.2\0x", 5), valueNil());
	for (const char* s : {"", ".", "--1", "+-1", "inf", "NaN", "1,5", "1e", "0x",
			"0x.p1", "0x1..f", "0x1p+", "0x.5p2z", "0x1p999999999x"}) expect(s, valueNil());

	// Exact ties, and a digit beyond both binary64 precision and the
	// retained significand. All must round just once, to binary32.
	const std::string tie = "1.000000059604644775390625";
	expect(tie, valueFloatBits(0x3f800000));
	expect(tie + std::string(200, '0') + "1", valueFloatBits(0x3f800001));
	expect("1.000000178813934326171875", valueFloatBits(0x3f800002));
	expect("0x1.000001p0", valueFloatBits(0x3f800000));
	expect("0x1.000001" + std::string(200, '0') + "1", valueFloatBits(0x3f800001));
	expect("0x1.000003p0", valueFloatBits(0x3f800002));
	expect("-0x1p-150", valueFloatBits(0x80000000));
	expect("0x1.0000000000000001p-150", valueFloatBits(1));
	expect("0x3p-150", valueFloatBits(2));
	expect("0x0.ffffffp-126", valueFloatBits(0x00800000));
	expect("0x1.fffffep127", valueFloatBits(0x7f7fffff));
	expect("0x1.ffffffp127", valueFloatBits(0x7f800000));
	expect("-1e9999", valueFloatBits(0xff800000));
	expect("-1e-9999", valueFloatBits(0x80000000));
	expect("0x1p99999999999999999999", valueFloatBits(0x7f800000));
	expect("-0x0p99999999999999999999", valueFloatBits(0x80000000));
	expect("0x0." + std::string(300, '0') + "1p1204", valueFloatBits(0x3f800000));
	expect("0x1" + std::string(2048, '0') + "p-8192", valueFloatBits(0x3f800000));
	expect("1" + std::string(2048, '0') + "e-2048", valueFloatBits(0x3f800000));

	for (u32 exp = 0; exp < 255; ++exp) {
		for (u32 mantissa : {0u, 1u, 0x123456u, 0x7ffffeu, 0x7fffffu}) {
			for (u32 sign : {0u, 0x80000000u}) {
				const u32 bits = sign | (exp << 23) | mantissa;
				const u32 significand = mantissa | (exp == 0 ? 0u : 0x800000u);
				const int scale = exp == 0 ? -149 : static_cast<int>(exp) - 150;
				char literal[32];
				std::snprintf(literal, sizeof(literal), "%s0x%xp%d", sign ? "-" : "", significand, scale);
				expect(literal, valueFloatBits(bits));
			}
		}
	}
	std::cout << "Lua numeral tests passed\n";
}
