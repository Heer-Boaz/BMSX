#pragma once

#include <array>
#include <string>
#include <string_view>
#include "machine/cpu/builtin_values.h"
#include "machine/cpu/gc_heap.h"
#include "machine/cpu/string_pool.h"

namespace bmsx {

// string.format as one host primitive. The BIOS wrapper resumes it after a
// __tostring call; the bytes produced before that call wait in a JoinBuffer.
// Spec parsing, messages and the exact binary32 decimal conversion follow the
// former BIOS implementation (musl fmt_fp: exact digits, one decimal rounding).
class StringFormatter {
public:
	StringFormatter(GcHeap& heap, StringPool& strings, std::string& output)
		: m_heap(heap), m_strings(strings), m_output(output) {}

	// (template, resume position, consumed arguments, buffer, converted, ...values).
	// Returns the string, or (buffer, method, value, position, consumed) when a
	// %s value has a __tostring method; the BIOS calls it and resumes there.
	void run(BuiltinArgsView args, BuiltinResults& out);

private:
	// Width and precision have at most two digits. Exact binary32 digits are at
	// most 112 (subnormals); a fixed text is at most 39 + 1 + 99 bytes.
	static constexpr size_t DigitBytes = 160;

	[[noreturn]] void fail(std::string_view message);
	void reserve(size_t extra);
	void putField(const u8* bytes, size_t count, u8 sign, u8 prefix, int width, bool left, bool zero);
	void putText(std::string_view head, std::string_view tail, int width, int precision, bool left, bool modified);
	void decimal(u32 word);
	void roundTo(int keep);
	void putChars(u8 code, int count);
	void putDigits(int first, int count);
	void fixed(int point, int precision, bool alternate);
	u32 floatText(Value value, u8 specifier, int precision, bool alternate);
	void integerDigits(u32 magnitude, u32 base, bool upper);
	i32 integer(Value value);
	void quoted(Value value);
	Value toStringMethod(Value value) const;
	void presentation(Value value, int width, int precision, bool left, bool modified);
	int field(std::string_view format);

	GcHeap& m_heap;
	StringPool& m_strings;
	std::string& m_output;
	std::array<u8, DigitBytes> m_digits{};
	std::array<u8, DigitBytes> m_text{};
	std::array<i32, 32> m_limbs{};
	int m_digitCount = 0;
	int m_point = 0;
	int m_textLength = 0;
	size_t m_cursor = 0;
};

} // namespace bmsx
