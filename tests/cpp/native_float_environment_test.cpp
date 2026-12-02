#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/compiler.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"
#include "spec/blua32/numeric.h"
#include "support/native_float_environment.h"
#include "support/native_region_fixture.h"
#include "support/value_bank.h"

#include <array>
#include <bit>
#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

#if defined(__arm__) || defined(__aarch64__)
using test::HostFloatEnvironment;
using test::readHostFloatEnvironment;
using test::writeHostFloatEnvironment;
#endif

const NativeBlockExitSite* runInHostEnvironment(const NativeBlock& block, ValueSpan registers,
	NativeBlockRunState& state, unsigned rounding) {
#if defined(__arm__) || defined(__aarch64__)
	const auto original = readHostFloatEnvironment();
	// Each public entry must establish nearest-even, DN and gradual underflow
	// regardless of its caller. Accumulated host exceptions must also survive.
	HostFloatEnvironment host{(original.control & ~((3u << 22u) | (1u << 25u)))
		| (rounding << 22u) | (1u << 24u), 0x95u};
#if defined(__arm__)
	host.control |= 0x90000095u;
#endif
	writeHostFloatEnvironment(host);
	const auto expected = readHostFloatEnvironment();
	const auto* exit = block.run(registers, state);
	const auto actual = readHostFloatEnvironment();
	writeHostFloatEnvironment(original);
	require(actual == expected, "every native exit restores the complete host FP control and status");
	return exit;
#else
	(void)rounding;
	return block.run(registers, state);
#endif
}

void arithmeticKeepsBinary32Results(CPU& cpu, Memory& memory) {
	struct ArithmeticCase { OpCode operation; Value left, right; u32 expected; };
	const std::array cases{
		ArithmeticCase{OpCode::ADD, valueFloatBits(0x7f800123u), valueFloatBits(0x3f800000u), BLUA32_FLOAT_NAN},
		ArithmeticCase{OpCode::ADD, valueFloatBits(0xffc01234u), valueFloatBits(0x3f800000u), BLUA32_FLOAT_NAN},
		ArithmeticCase{OpCode::SUB, valueFloatBits(0x7f800000u), valueFloatBits(0x7f800000u), BLUA32_FLOAT_NAN},
		ArithmeticCase{OpCode::MUL, valueFloatBits(0), valueFloatBits(0xff800000u), BLUA32_FLOAT_NAN},
		ArithmeticCase{OpCode::DIV, valueFloatBits(0), valueFloatBits(0), BLUA32_FLOAT_NAN},
		ArithmeticCase{OpCode::DIV, valueFloatBits(0x00800000u), valueFloatBits(0x40000000u), 0x00400000u},
		ArithmeticCase{OpCode::ADD, valueFloatBits(1), valueFloatBits(1), 2u},
		ArithmeticCase{OpCode::ADD, valueFloatBits(0x80000000u), valueFloatBits(0x80000000u), 0x80000000u},
		ArithmeticCase{OpCode::MUL, valueFloatBits(0x80000000u), valueFloatBits(0x3f800000u), 0x80000000u},
		ArithmeticCase{OpCode::ADD, valueFloatBits(0x3f800000u), valueFloatBits(0x33800000u), 0x3f800000u},
		ArithmeticCase{OpCode::ADD, valueInteger(16777217), valueFloatBits(0), 0x4b800000u},
		ArithmeticCase{OpCode::POW, valueFloatBits(0xbf800000u), valueFloatBits(0x3f000000u), BLUA32_FLOAT_NAN},
	};
	for (const auto& test : cases) {
		DecodedInstruction operation{.a = 2, .b = 0, .c = 1, .op = static_cast<u8>(test.operation), .width = 1,
			.baseCycles = BASE_CYCLES[static_cast<u8>(test.operation)]};
		for (unsigned sample = 0; sample < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++sample)
			operation.observeNativeNumericTypes(test.left, test.right);
		const std::array source{NativeBlockInstruction{&operation, 0x1000u}};
		auto block = test::compileNative(source, memory, cpu.stringPool());
		for (unsigned rounding = 0; rounding < 4; ++rounding) {
			auto registers = test::valueBank(std::array{test.left, test.right, valueNil()});
			NativeBlockRunState state{.remainingCycles = 100};
			require(runInHostEnvironment(*block, registers.view(), state, rounding) == &block->terminal
				&& registers.get(2) == valueFloatBits(test.expected),
				"native arithmetic preserves binary32 NaNs, signed zero, subnormals and nearest-even rounding");
		}
	}
}

void movesNegationAndBitObservationStayRaw(CPU& cpu, Memory& memory) {
	std::array decoded{
		DecodedInstruction{.a = 1, .b = 0, .op = static_cast<u8>(OpCode::MOV)},
		DecodedInstruction{.a = 2, .b = 1, .op = static_cast<u8>(OpCode::UNM)},
		DecodedInstruction{.a = 3, .b = 1, .c = static_cast<i16>(ValueMoveKind::FloatBits), .op = static_cast<u8>(OpCode::MOV)},
		DecodedInstruction{.a = 4, .b = 3, .c = static_cast<i16>(ValueMoveKind::FloatFromBits), .op = static_cast<u8>(OpCode::MOV)},
	};
	std::array<NativeBlockInstruction, decoded.size()> source;
	for (size_t row = 0; row < decoded.size(); ++row) {
		decoded[row].width = 1;
		decoded[row].baseCycles = BASE_CYCLES[decoded[row].op];
		source[row] = {&decoded[row], 0x2000u + static_cast<u32>(row) * INSTRUCTION_BYTES};
	}
	for (unsigned sample = 0; sample < NATIVE_BLOCK_COMPILATION_THRESHOLD; ++sample)
		decoded[1].observeNativeNumericTypes(valueFloatBits(0), valueFloatBits(0));
	auto block = test::compileNative(source, memory, cpu.stringPool());
	for (const u32 bits : {0x7f800123u, 0xff800123u, 0x7fc01234u, 0xffc01234u, 0u, 0x80000000u, 1u}) {
		ValueSlots registers(5);
		registers.set(0, valueFloatBits(bits));
		NativeBlockRunState state{.remainingCycles = 100};
		require(runInHostEnvironment(*block, registers.view(), state, 1) == &block->terminal
			&& registers.get(1) == valueFloatBits(bits) && registers.get(2) == valueFloatBits(bits ^ 0x80000000u)
			&& registers.get(3) == valueInteger(toSignedWord(bits)) && registers.get(4) == valueFloatBits(bits),
			"DN preserves copied NaN payloads, unary sign changes and explicit Float bit observations");
	}
}

void narrowingAndFaultsRestoreHostState(CPU& cpu, Memory& memory) {
	constexpr u32 address = DYNAMIC_RAM_BASE + 0x1000u;
	DecodedInstruction load{.a = 1, .b = 0, .c = static_cast<i16>(MemoryAccessKind::F64LE),
		.op = static_cast<u8>(OpCode::LOAD_MEM), .width = 1,
		.baseCycles = BASE_CYCLES[static_cast<u8>(OpCode::LOAD_MEM)]};
	const std::array source{NativeBlockInstruction{&load, 0x3000u}};
	auto block = test::compileNative(source, memory, cpu.stringPool());
	for (const auto [input, expected] : std::array<std::pair<u64, u32>, 3>{
		{{0xfff0000000000123ull, BLUA32_FLOAT_NAN}, {0x3ff0000010000000ull, 0x3f800000u}, {0x36a0000000000000ull, 1u}}}) {
		memory.writeMappedF64LE(address, std::bit_cast<double>(input));
		auto registers = test::valueBank(std::array{valueInteger(address), valueNil()});
		NativeBlockRunState state{.remainingCycles = 100};
		require(runInHostEnvironment(*block, registers.view(), state, 1) == &block->terminal
			&& registers.get(1) == valueFloatBits(expected), "binary64 loads keep canonical binary32 narrowing under host FP changes");
	}
	for (const auto operation : {OpCode::ADD, OpCode::MOD}) {
		DecodedInstruction arithmetic{.a = 2, .b = 0, .c = 1, .op = static_cast<u8>(operation), .width = 1,
			.baseCycles = BASE_CYCLES[static_cast<u8>(operation)]};
		const std::array faultSource{NativeBlockInstruction{&arithmetic, 0x4000u}};
		auto faultBlock = test::compileNative(faultSource, memory, cpu.stringPool());
		auto registers = test::valueBank(std::array{valueBool(false), valueFloatBits(0x7f800123u), valueInteger(73)});
		NativeBlockRunState state{.remainingCycles = 100};
		const auto* exit = runInHostEnvironment(*faultBlock, registers.view(), state, 2);
		require(exit->exit == NativeBlockExit::InvalidOperand && exit->currentPc == 0x4000u
			&& registers.get(2) == valueInteger(73), "inline guard and caught numeric-helper faults restore the host FP environment");
	}
}

} // namespace

int main() {
	try {
		Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory); ExecutionAddressSpace addresses(memory); CPU cpu(memory, irq, addresses);
		require(cpu.heapAllocator().setFloor(DYNAMIC_RAM_BASE + 0x10000u), "Float memory fixture is public static RAM");
		arithmeticKeepsBinary32Results(cpu, memory);
		movesNegationAndBitObservationStayRaw(cpu, memory);
		narrowingAndFaultsRestoreHostState(cpu, memory);
		std::cout << "Native Float environment tests passed\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
