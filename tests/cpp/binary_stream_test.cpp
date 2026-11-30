#include "common/serializer/binary_stream.h"

#include <algorithm>
#include <array>
#include <bit>
#include <stdexcept>

namespace {
void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

template<class Sink> void writeFixture(Sink& sink) {
	sink.boolean(true); sink.boolean(false);
	sink.u8(0xfe); sink.u16(0x1234); sink.i16(-2);
	sink.u32(0x89abcdef); sink.i32(-3);
	sink.u64((bmsx::u64{1} << 40) + 9); sink.i64(-((bmsx::i64{1} << 40) + 9));
	sink.f64(-0.0);
	sink.string(std::string_view("\xc3\xb6\xf0\x9f\x98\x80\0", 7));
}

void readFixture(bmsx::BinaryReader& reader) {
	require(reader.boolean() && !reader.boolean(), "boolean bytes round-trip");
	require(reader.u8() == 0xfe && reader.u16() == 0x1234 && reader.i16() == -2, "small integer widths round-trip");
	require(reader.u32() == 0x89abcdef && reader.i32() == -3, "register word bits round-trip");
	require(reader.u64() == (bmsx::u64{1} << 40) + 9 && reader.i64() == -((bmsx::i64{1} << 40) + 9), "wide cycle counts round-trip");
	require(std::bit_cast<bmsx::u64>(reader.f64()) == 0x8000000000000000, "floating negative zero is preserved");
	require(reader.string() == std::string("\xc3\xb6\xf0\x9f\x98\x80\0", 7), "UTF-8 and embedded NUL round-trip");
	reader.finish();
}

template<class Value, size_t N, size_t M, class Write, class Read>
void compactFixture(const std::array<Value, N>& values, const std::array<bmsx::u8, M>& expected, Write write, Read read) {
	bmsx::BinarySize size;
	for (const auto value : values) write(size, value);
	require(size.length == expected.size(), "compact measurement predicts encoded extent");
	std::array<bmsx::u8, M + 2> output;
	output.fill(0xa5);
	bmsx::BinaryWriter writer(std::span<bmsx::u8>(output).subspan(1, M));
	for (const auto value : values) write(writer, value);
	require(writer.length == expected.size(), "compact writer uses measured extent");
	require(std::equal(expected.begin(), expected.end(), output.begin() + 1), "compact primitives share their TS layout");
	require(output.front() == 0xa5 && output.back() == 0xa5, "compact writes stay inside admitted output");
	bmsx::BinaryReader reader(expected);
	for (const auto value : values) require(read(reader) == value, "compact integer bits round-trip");
	reader.finish();
	for (size_t length = 0; length < expected.size(); ++length) {
		bool rejected = false;
		try {
			bmsx::BinaryReader truncated(std::span<const bmsx::u8>(expected).first(length));
			for (size_t index = 0; index < values.size(); ++index) read(truncated);
		} catch (const std::runtime_error&) { rejected = true; }
		require(rejected, "compact reader rejects every truncated field");
	}
}
}

int main() {
	using namespace bmsx;
	// Shared with the TS stream regression: exact widths, little endian, no tags.
	const std::array<u8, 50> expected{
		1, 0, 0xfe, 0x34, 0x12, 0xfe, 0xff, 0xef, 0xcd, 0xab, 0x89, 0xfd, 0xff, 0xff, 0xff,
		9, 0, 0, 0, 0, 1, 0, 0, 0xf7, 0xff, 0xff, 0xff, 0xff, 0xfe, 0xff, 0xff,
		0, 0, 0, 0, 0, 0, 0, 0x80, 7, 0, 0, 0, 0xc3, 0xb6, 0xf0, 0x9f, 0x98, 0x80, 0,
	};
	BinarySize size;
	writeFixture(size);
	require(size.length == expected.size(), "measure exactly predicts the encoded extent");
	std::array<u8, 52> output;
	output.fill(0xa5);
	BinaryWriter writer(std::span<u8>(output).subspan(1, expected.size()));
	writeFixture(writer);
	require(std::equal(expected.begin(), expected.end(), output.begin() + 1), "storage has the declared primitive layout");
	require(output.front() == 0xa5 && output.back() == 0xa5, "writes remain within their admitted output");
	BinaryReader reader(expected);
	readFixture(reader);
	for (size_t length = 0; length < expected.size(); ++length) {
		bool rejected = false;
		try { BinaryReader truncated(std::span<const u8>(expected).first(length)); readFixture(truncated); }
		catch (const std::runtime_error&) { rejected = true; }
		require(rejected, "every truncated field is rejected at the byte boundary");
	}
	const std::array<u32, 3> words{0, 0x12345678, 0xffffffff};
	std::array<u8, 12> bytes;
	BinaryWriter wordWriter(bytes);
	wordWriter.u32s(words);
	BinaryReader wordReader(bytes);
	const auto decoded = wordReader.u32s(words.size());
	require(std::ranges::equal(decoded, words), "bulk word I/O preserves all bits");
	const std::array<u32, 13> compactUnsignedValues{
		0, 1, 127, 128, 255, 16383, 16384, 0x1fffff, 0x200000, 0xfffffff, 0x10000000, 0x80000000, 0xffffffff,
	};
	const std::array<u8, 38> compactUnsignedBytes{
		0, 1, 0x7f, 0x80, 1, 0xff, 1, 0xff, 0x7f, 0x80, 0x80, 1,
		0xff, 0xff, 0x7f, 0x80, 0x80, 0x80, 1, 0xff, 0xff, 0xff, 0x7f,
		0x80, 0x80, 0x80, 0x80, 1, 0x80, 0x80, 0x80, 0x80, 8, 0xff, 0xff, 0xff, 0xff, 0x0f,
	};
	compactFixture(compactUnsignedValues, compactUnsignedBytes,
		[](auto& sink, u32 value) { sink.varu32(value); }, [](auto& input) { return input.varu32(); });
	const std::array<i32, 13> compactSignedValues{
		0, -1, 1, -64, 63, -65, 64, -8192, 8191, -8193, 8192, -2147483647 - 1, 2147483647,
	};
	const std::array<u8, 29> compactSignedBytes{
		0, 1, 2, 0x7f, 0x7e, 0x81, 1, 0x80, 1, 0xff, 0x7f, 0xfe, 0x7f,
		0x81, 0x80, 1, 0x80, 0x80, 1, 0xff, 0xff, 0xff, 0xff, 0x0f, 0xfe, 0xff, 0xff, 0xff, 0x0f,
	};
	compactFixture(compactSignedValues, compactSignedBytes,
		[](auto& sink, i32 value) { sink.vari32(value); }, [](auto& input) { return input.vari32(); });
	for (const auto& malformed : {
		std::vector<u8>{0xff, 0xff, 0xff, 0xff, 0x10},
		std::vector<u8>{0x80, 0x80, 0x80, 0x80, 0x80},
		std::vector<u8>{0x80, 0x80, 0x80, 0x80, 0x80, 0},
	}) {
		bool unsignedRejected = false, signedRejected = false;
		try { BinaryReader input(malformed); input.varu32(); }
		catch (const std::runtime_error&) { unsignedRejected = true; }
		try { BinaryReader input(malformed); input.vari32(); }
		catch (const std::runtime_error&) { signedRejected = true; }
		require(unsignedRejected && signedRejected, "compact readers reject oversized or unterminated words");
	}
}
