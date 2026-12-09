#include "machine/cpu/string_format.h"

#include <algorithm>
#include <charconv>
#include <cstring>
#include "common/float32.h"
#include "common/number_format.h"
#include "machine/cpu/errors.h"
#include "machine/cpu/join_buffer.h"
#include "machine/cpu/numeral.h"
#include "machine/cpu/string_library.h"
#include "machine/cpu/table.h"

namespace bmsx {
namespace {

constexpr u8 Percent = 37;
constexpr u8 Zero = 48;
constexpr std::array<i32, 8> PowersFive{1, 5, 25, 125, 625, 3125, 15625, 78125};
// (template, resume position, consumed arguments, buffer, converted, ...values)
constexpr size_t ValueArguments = 5;

} // namespace

void StringFormatter::fail(std::string_view message) {
	throw LuaThrownValueError(valueString(m_strings.intern(message)));
}

void StringFormatter::reserve(size_t extra) {
	if (m_output.size() + extra >= MAIN_RAM_SIZE) throw LuaOutOfMemorySignal{};
}

// apply_padding: sign and prefix are byte codes (0 = none); prefix is the
// letter after a '0'. The content is a byte range.
void StringFormatter::putField(const u8* bytes, size_t count, u8 sign, u8 prefix, int width, bool left, bool zero) {
	const size_t total = (sign ? 1u : 0u) + (prefix ? 2u : 0u) + count;
	const size_t padding = width > 0 && static_cast<size_t>(width) > total ? static_cast<size_t>(width) - total : 0u;
	reserve(total + padding);
	auto& out = m_output;
	if (padding && !left && !zero) out.append(padding, ' ');
	if (sign) out.push_back(static_cast<char>(sign));
	if (prefix) { out.push_back('0'); out.push_back(static_cast<char>(prefix)); }
	if (padding && zero && !left) out.append(padding, '0');
	out.append(reinterpret_cast<const char*>(bytes), count);
	if (padding && left) out.append(padding, ' ');
}

// A text in two parts (a user __name is unbounded), with the %s zero check
// and precision truncation over the whole.
void StringFormatter::putText(std::string_view head, std::string_view tail, int width, int precision, bool left, bool modified) {
	if (modified && (head.find('\0') != std::string_view::npos || tail.find('\0') != std::string_view::npos)) fail("string contains zeros");
	if (precision >= 0 && static_cast<size_t>(precision) < head.size() + tail.size()) {
		const size_t keep = static_cast<size_t>(precision);
		if (keep < head.size()) { head = head.substr(0, keep); tail = {}; }
		else tail = tail.substr(0, keep - head.size());
	}
	const size_t n = head.size() + tail.size();
	const size_t padding = width > 0 && static_cast<size_t>(width) > n ? static_cast<size_t>(width) - n : 0u;
	reserve(n + padding);
	auto& out = m_output;
	if (padding && !left) out.append(padding, ' ');
	out.append(head);
	out.append(tail);
	if (padding && left) out.append(padding, ' ');
}

// Exact decimal digits of a positive binary32 magnitude and the position
// of the decimal point within them. Base-10000 limbs and bounded factors
// keep every product inside a signed word, as in the BIOS original.
void StringFormatter::decimal(u32 word) {
	auto& d = m_digits;
	if (word == 0) { d[0] = Zero; m_digitCount = 1; m_point = 1; return; }
	const u32 exponent = word >> 23;
	u32 coefficient = word & 0x7fffffu;
	int shift = -149;
	if (exponent != 0) { coefficient |= 0x800000u; shift = static_cast<int>(exponent) - 150; }
	if ((coefficient & 0xffffu) == 0) { coefficient >>= 16; shift += 16; }
	if ((coefficient & 0xffu) == 0) { coefficient >>= 8; shift += 8; }
	if ((coefficient & 15u) == 0) { coefficient >>= 4; shift += 4; }
	if ((coefficient & 3u) == 0) { coefficient >>= 2; shift += 2; }
	if ((coefficient & 1u) == 0) { coefficient >>= 1; shift += 1; }
	int places = 0, remaining = shift;
	if (shift < 0) {
		places = -shift;
		remaining = places;
		while (remaining > 0 && coefficient <= 429496729u) { coefficient *= 5u; remaining -= 1; }
	} else if (shift < 31 && coefficient <= (0x7fffffffu >> shift)) {
		coefficient <<= shift;
		remaining = 0;
	}
	if (remaining == 0) {
		int n = 0;
		for (u32 v = coefficient; v != 0; v /= 10u) n += 1;
		u32 v = coefficient;
		for (int i = n - 1; i >= 0; --i, v /= 10u) d[static_cast<size_t>(i)] = static_cast<u8>(Zero + v % 10u);
		m_digitCount = n;
		m_point = n - places;
		return;
	}
	auto& limbs = m_limbs;
	limbs[0] = static_cast<i32>(coefficient % 10000u);
	limbs[1] = static_cast<i32>(coefficient / 10000u % 10000u);
	limbs[2] = static_cast<i32>(coefficient / 100000000u);
	size_t count = limbs[2] != 0 ? 3 : limbs[1] != 0 ? 2 : 1;
	while (remaining > 0) {
		int step = remaining;
		i32 factor;
		if (shift < 0) {
			if (step > 7) step = 7;
			factor = PowersFive[static_cast<size_t>(step)];
		} else {
			if (step > 17) step = 17;
			factor = 1 << step;
		}
		i32 carry = 0;
		for (size_t i = 0; i < count; ++i) {
			const i32 product = limbs[i] * factor + carry;
			limbs[i] = product % 10000;
			carry = product / 10000;
		}
		while (carry != 0) {
			limbs[count++] = carry % 10000;
			carry /= 10000;
		}
		remaining -= step;
	}
	i32 top = limbs[count - 1];
	const int head = top >= 1000 ? 4 : top >= 100 ? 3 : top >= 10 ? 2 : 1;
	for (int i = head - 1; i >= 0; --i, top /= 10) d[static_cast<size_t>(i)] = static_cast<u8>(Zero + top % 10);
	int n = head;
	for (size_t index = count - 1; index-- > 0; n += 4) {
		i32 limb = limbs[index];
		for (int i = 3; i >= 0; --i, limb /= 10) d[static_cast<size_t>(n + i)] = static_cast<u8>(Zero + limb % 10);
	}
	m_digitCount = n;
	m_point = n - places;
}

// rounded_prefix: keep `keep` digits, half to even on the exact digits.
void StringFormatter::roundTo(int keep) {
	auto& d = m_digits;
	const int n = m_digitCount;
	if (keep >= n) return;
	if (keep < 0) { d[0] = Zero; m_digitCount = 1; return; }
	const u8 next = d[static_cast<size_t>(keep)];
	bool up = next > 53;
	if (next == 53) {
		up = keep > 0 && (d[static_cast<size_t>(keep - 1)] & 1u) != 0;
		if (!up) for (int i = keep + 1; i < n; ++i) if (d[static_cast<size_t>(i)] != Zero) { up = true; break; }
	}
	if (!up) {
		if (keep == 0) { d[0] = Zero; m_digitCount = 1; } else m_digitCount = keep;
		return;
	}
	int index = keep;
	while (index > 0 && d[static_cast<size_t>(index - 1)] == 57) index -= 1;
	if (index == 0) {
		d[0] = 49;
		std::fill(d.begin() + 1, d.begin() + keep + 1, Zero);
		m_digitCount = keep + 1;
		return;
	}
	d[static_cast<size_t>(index - 1)] += 1;
	std::fill(d.begin() + index, d.begin() + keep, Zero);
	m_digitCount = keep;
}

void StringFormatter::putChars(u8 code, int count) {
	if (count <= 0) return;
	std::fill_n(m_text.begin() + m_textLength, count, code);
	m_textLength += count;
}

void StringFormatter::putDigits(int first, int count) {
	if (count <= 0) return;
	std::copy_n(m_digits.begin() + first, count, m_text.begin() + m_textLength);
	m_textLength += count;
}

void StringFormatter::fixed(int point, int precision, bool alternate) {
	const int n = m_digitCount;
	const bool dot = precision > 0 || alternate;
	int fraction = 0;
	if (point <= 0) {
		putChars(Zero, 1);
		if (dot) putChars(46, 1);
		if (precision > 0) { fraction = n - point; putChars(Zero, -point); putDigits(0, n); }
	} else if (point >= n) {
		putDigits(0, n);
		putChars(Zero, point - n);
		if (dot) putChars(46, 1);
	} else {
		putDigits(0, point);
		if (dot) putChars(46, 1);
		if (precision > 0) { fraction = n - point; putDigits(point, fraction); }
	}
	if (precision > 0) putChars(Zero, precision - fraction);
}

// The unsigned text of a number goes to `m_text`. Bit 0 of the result is
// the sign bit, bit 1 marks inf and nan.
u32 StringFormatter::floatText(Value value, u8 specifier, int precision, bool alternate) {
	u32 bits;
	if (valueIsInteger(value)) bits = numberToF32Bits(static_cast<float>(static_cast<i32>(valuePayload(value))));
	else if (valueIsFloat(value)) bits = valuePayload(value);
	else throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const u32 sign = bits >> 31, magnitude = bits & 0x7fffffffu;
	const bool upper = specifier == 69 || specifier == 71;
	m_textLength = 0;
	if (magnitude >= 0x7f800000u) {
		const char* name = magnitude > 0x7f800000u ? (upper ? "NAN" : "nan") : (upper ? "INF" : "inf");
		std::memcpy(m_text.data(), name, 3);
		m_textLength = 3;
		return sign | 2u;
	}
	decimal(magnitude);
	if (specifier == 102) {
		const int keep = m_point + precision;
		if (keep < m_digitCount) {
			roundTo(keep);
			m_point = m_digitCount - precision;
		}
		fixed(m_point, precision, alternate);
		return sign;
	}
	const bool general = specifier == 103 || specifier == 71;
	int significant = general ? (precision == 0 ? 1 : precision) : precision + 1;
	roundTo(significant);
	if (m_digitCount > significant) {
		m_point += 1;
		m_digitCount = significant;
	}
	const int requested = significant;
	if (general && !alternate) {
		int last = m_digitCount;
		while (last > 1 && m_digits[static_cast<size_t>(last - 1)] == Zero) last -= 1;
		m_digitCount = last;
		significant = last;
	}
	int exponent = m_point - 1;
	if (general && exponent >= -4 && exponent < requested) {
		const int places = significant - m_point;
		fixed(m_point, places < 0 ? 0 : places, alternate);
		return sign;
	}
	fixed(1, significant - 1, alternate);
	putChars(upper ? 69 : 101, 1);
	putChars(exponent < 0 ? 45 : 43, 1);
	if (exponent < 0) exponent = -exponent;
	// A binary32 decimal exponent has at most two digits.
	putChars(static_cast<u8>(Zero + exponent / 10), 1);
	putChars(static_cast<u8>(Zero + exponent % 10), 1);
	return sign;
}

// unsigned_to_base into the digit scratch.
void StringFormatter::integerDigits(u32 magnitude, u32 base, bool upper) {
	auto& d = m_digits;
	if (magnitude == 0) { d[0] = Zero; m_digitCount = 1; return; }
	int n = 0;
	for (u32 v = magnitude; v != 0; v /= base) n += 1;
	u32 v = magnitude;
	for (int i = n - 1; i >= 0; --i, v /= base) {
		const u32 digit = v % base;
		d[static_cast<size_t>(i)] = static_cast<u8>(digit < 10 ? Zero + digit : (upper ? 55u : 87u) + digit);
	}
	m_digitCount = n;
}

i32 StringFormatter::integer(Value value) {
	i32 n;
	if (!libraryToInteger(value, m_strings, n)) fail("integer expected");
	return n;
}

void StringFormatter::quoted(Value value) {
	if (!valueIsString(value)) {
		if (valueTag(value) > ValueTag::String) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const std::string text = valueIsFloat(value) ? formatFloatLiteral(valuePayload(value))
			: valueIsInteger(value) && valuePayload(value) == 0x80000000u ? "0x80000000" : valueToString(value, m_strings);
		putText(text, {}, 0, -1, false, false);
		return;
	}
	const std::string_view raw = m_strings.bytes(asStringId(value));
	const size_t n = raw.size();
	reserve(2 + 4 * n);
	auto& out = m_output;
	out.push_back('"');
	for (size_t i = 0; i < n; ++i) {
		const u8 code = static_cast<u8>(raw[i]);
		if (code >= 32 && code != 127 && code != 92 && code != 34) { out.push_back(static_cast<char>(code)); continue; }
		out.push_back('\\');
		if (code == 10 || code == 92 || code == 34) { out.push_back(static_cast<char>(code)); continue; }
		const int next = i + 1 < n ? static_cast<u8>(raw[i + 1]) : -1;
		const bool padded = next >= Zero && next <= 57;
		if (padded || code >= 100) out.push_back(static_cast<char>(Zero + code / 100));
		if (padded || code >= 10) out.push_back(static_cast<char>(Zero + code / 10 % 10));
		out.push_back(static_cast<char>(Zero + code % 10));
	}
	out.push_back('"');
}

// A table whose metatable has __tostring is shown by calling it.
Value StringFormatter::toStringMethod(Value value) const {
	if (!valueIsTable(value)) return valueNil();
	const u32 meta = TableRecord(m_heap, valuePayload(value)).metatableAddress();
	return meta ? TableRecord(m_heap, meta).getStringKey(m_heap.toStringKey) : valueNil();
}

// tostring without a method, then %s checks, precision and padding.
void StringFormatter::presentation(Value value, int width, int precision, bool left, bool modified) {
	if (valueIsString(value)) {
		const std::string_view text = m_strings.bytes(asStringId(value));
		size_t n = text.size();
		if (modified && text.find('\0') != std::string_view::npos) fail("string contains zeros");
		if (precision >= 0 && static_cast<size_t>(precision) < n) n = static_cast<size_t>(precision);
		putField(reinterpret_cast<const u8*>(text.data()), n, 0, 0, width, left, false);
		return;
	}
	if (valueTag(value) < ValueTag::String) {
		if (valueIsNumber(value)) {
			char number[MAX_NUMBER_TEXT_BYTES];
			putText(writeNumberText(number, value), {}, width, precision, left, modified);
		} else putText(valueToString(value, m_strings), {}, width, precision, left, modified);
		return;
	}
	Value name = valueNil();
	if (valueIsTable(value)) {
		const u32 meta = TableRecord(m_heap, valuePayload(value)).metatableAddress();
		if (meta) name = TableRecord(m_heap, meta).getStringKey(m_heap.nameKey);
	}
	char address[16] = {':', ' ', '0', 'x'};
	const auto end = std::to_chars(address + 4, address + sizeof(address), valuePayload(value), 16).ptr;
	const std::string_view identity(address, static_cast<size_t>(end - address));
	putText(valueIsString(name) ? m_strings.bytes(asStringId(name)) : std::string_view(valueTypeNameForLua(value)),
		identity, width, precision, left, modified);
}

// A width or precision field of at most two digits at the cursor; -1 if none.
int StringFormatter::field(std::string_view format) {
	size_t cursor = m_cursor;
	const size_t size = format.size();
	const int first = cursor < size ? static_cast<u8>(format[cursor]) - Zero : -1;
	if (first < 0 || first > 9) return -1;
	cursor += 1;
	const int second = cursor < size ? static_cast<u8>(format[cursor]) - Zero : -1;
	if (second < 0 || second > 9) { m_cursor = cursor; return first; }
	m_cursor = cursor + 1;
	return first * 10 + second;
}

void StringFormatter::run(BuiltinArgsView args, BuiltinResults& out) {
	auto& strings = m_strings;
	const StringId templateId = libraryString(args[0], strings);
	const Value resume = args[1];
	const bool resumed = !isNil(resume);
	size_t index = resumed ? static_cast<size_t>(libraryInteger(resume, strings) - 1) : 0u;
	size_t argumentIndex = resumed ? static_cast<size_t>(libraryInteger(args[2], strings)) : 0u;
	const Value buffer = args[3];
	if (!isNil(buffer) && valueTag(buffer) != ValueTag::Buffer) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	u32 box = isNil(buffer) ? 0u : valuePayload(buffer);
	Value converted = resumed ? valueString(libraryString(args[4], strings)) : valueNil();
	const size_t argCount = args.size() > ValueArguments ? args.size() - ValueArguments : 0u;
	// This view is used only while no guest code or guest allocation runs.
	const std::string_view format = strings.bytes(templateId);
	const u8* bytes = reinterpret_cast<const u8*>(format.data());
	const size_t size = format.size();
	m_output.clear();
	while (index < size) {
		if (bytes[index] != Percent) {
			size_t end = index + 1;
			while (end < size && bytes[end] != Percent) end += 1;
			putField(bytes + index, end - index, 0, 0, -1, false, false);
			index = end;
			continue;
		}
		if (index == size - 1) fail("string.format incomplete format specifier.");
		if (bytes[index + 1] == Percent) {
			putField(bytes + index, 1, 0, 0, -1, false, false);
			index += 2;
			continue;
		}
		size_t cursor = index + 1;
		bool left = false, plus = false, space = false, zero = false, alternate = false;
		for (; cursor < size; ++cursor) {
			const u8 flag = bytes[cursor];
			if (flag == 45) left = true;
			else if (flag == 43) plus = true;
			else if (flag == 32) space = true;
			else if (flag == Zero) zero = true;
			else if (flag == 35) alternate = true;
			else break;
		}
		m_cursor = cursor;
		const int width = field(format);
		int precision = -1;
		if (m_cursor < size && bytes[m_cursor] == 46) {
			m_cursor += 1;
			precision = field(format);
			if (precision < 0) precision = 0;
		}
		cursor = m_cursor;
		if (cursor >= size) fail("string.format incomplete format specifier.");
		const u8 specifier = bytes[cursor];
		argumentIndex += 1;
		if (argumentIndex > argCount) fail("string.format: missing value");
		const Value value = args[ValueArguments + argumentIndex - 1];
		const bool modified = cursor != index + 1;
		if (specifier == 115) { // s
			Value shown = value;
			if (!isNil(converted)) { shown = converted; converted = valueNil(); }
			else {
				const Value method = toStringMethod(value);
				if (!isNil(method)) {
					box = JoinBuffer::append(m_heap, box, m_output, method, value);
					out.push_back(box ? valueFromTag(ValueTag::Buffer, box) : valueNil());
					out.push_back(method);
					out.push_back(value);
					out.push_back(valueInteger(static_cast<i32>(index + 1)));
					out.push_back(valueInteger(static_cast<i32>(argumentIndex - 1)));
					return;
				}
			}
			if (plus || space || zero || alternate) fail("invalid string format");
			presentation(shown, width, precision, left, modified);
		} else if (specifier == 99) { // c
			if (plus || space || zero || alternate || precision >= 0) fail("invalid character format");
			m_text[0] = static_cast<u8>(integer(value) & 255);
			putField(m_text.data(), 1, 0, 0, width, left, false);
		} else if (specifier == 100 || specifier == 105 || specifier == 117 || specifier == 111 || specifier == 120 || specifier == 88) {
			const bool isUnsigned = specifier == 117 || specifier == 111 || specifier == 120 || specifier == 88;
			if ((isUnsigned && (plus || space)) || (alternate && (!isUnsigned || specifier == 117))) fail("invalid integer format");
			const i32 n = integer(value);
			const bool negative = !isUnsigned && n < 0;
			const u8 sign = specifier == 100 || specifier == 105 ? (negative ? 45 : plus ? 43 : space ? 32 : 0) : 0;
			const u32 magnitude = negative ? 0u - static_cast<u32>(n) : static_cast<u32>(n);
			integerDigits(magnitude, specifier == 111 ? 8u : specifier == 120 || specifier == 88 ? 16u : 10u, specifier == 88);
			auto& d = m_digits;
			int count = m_digitCount;
			if (precision >= 0) {
				if (count < precision) {
					std::copy_backward(d.begin(), d.begin() + count, d.begin() + precision);
					std::fill(d.begin(), d.begin() + (precision - count), Zero);
					count = precision;
				}
				if (precision == 0 && magnitude == 0) count = 0;
			}
			u8 prefix = 0;
			if (alternate) {
				if (specifier != 111) { if (magnitude != 0) prefix = specifier; }
				else if (count == 0 || d[0] != Zero) {
					std::copy_backward(d.begin(), d.begin() + count, d.begin() + count + 1);
					d[0] = Zero;
					count += 1;
				}
			}
			putField(d.data(), static_cast<size_t>(count), sign, prefix, width, left, zero && precision < 0);
		} else if (specifier == 102 || specifier == 101 || specifier == 69 || specifier == 103 || specifier == 71) {
			const Value number = valueIsString(value) ? scanNumeral(strings.bytes(asStringId(value))) : value;
			const u32 flags = floatText(number, specifier, precision < 0 ? 6 : precision, alternate);
			const u8 sign = (flags & 1u) != 0 ? 45 : plus ? 43 : space ? 32 : 0;
			putField(m_text.data(), static_cast<size_t>(m_textLength), sign, 0, width, left, zero && (flags & 2u) == 0);
		} else if (specifier == 113) { // q
			if (modified) fail("%q cannot have modifiers");
			quoted(value);
		} else {
			char message[] = "string.format unsupported format specifier '%?'.";
			*std::strchr(message, '?') = static_cast<char>(specifier);
			fail(std::string_view(message, sizeof(message) - 1));
		}
		index = cursor + 1;
	}
	out.push_back(valueString(box ? JoinBuffer::finish(m_heap, strings, box, m_output) : strings.intern(m_output)));
}

} // namespace bmsx
