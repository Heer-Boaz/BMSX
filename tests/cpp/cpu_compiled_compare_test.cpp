#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "spec/blua32/numeric.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/bytecode_writer.h"

#include <array>
#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

struct CpuMachine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	CpuMachine(const test::Blua32TestImage& image, bool scalar,
		const CartridgeSocketMediaPair& slots = test::cartridgeSlots())
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, image)),
		  memory(MemoryInit{rom.bytes, slots}, PSX_MACHINE_SPEC.ramBytes),
		  irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; },
			nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		else cpu.prepareSystemNativeCode();
#endif
	}
};

// Native and scalar code use the same fixed grant and an independent truth
// table. The asserted result and debit do not depend on region or jump layout.
void comparisonResults(bool scalar, OpCode operation, size_t predicate, bool expected) {
	test::Blua32TestImage image;
	image.text.resize(4 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::KBOOL, 2, 0);
	writeABC(image.text, 1, comparisonBc(BC_COMPARE_FIRST_VV, operation, expected), 0, 0, 1);
	writeAD(image.text, 2, Bc::KBOOL, 2, 1);
	writeAD(image.text, 3, Bc::RET, 2, 2);
	image.functions = {{.firstWord=0, .wordCount=4, .numParams=2, .maxStack=3}};
	CpuMachine m(image, scalar);
	const auto closure = m.cpu.activeThread()->currentFrame->closureAddress();
	const auto a = valueString(m.cpu.stringPool().intern("aa"));
	const auto b = valueString(m.cpu.stringPool().intern("aaa"));
	struct Comparison { Value left, right; std::array<bool, 3> results; };
	const std::array cases{
		Comparison{valueInteger(16777216), valueFloat(16777216.0f), {true, false, true}},
		Comparison{valueFloat(16777216.0f), valueInteger(16777217), {false, true, true}},
		Comparison{valueFloatBits(BLUA32_FLOAT_NAN), valueFloatBits(BLUA32_FLOAT_NAN), {false, false, false}},
		Comparison{a, a, {true, false, true}},
		Comparison{a, b, {false, true, true}},
		Comparison{b, a, {false, false, false}},
	};
	for (const auto& c : cases) {
		if (&c != cases.data()) m.cpu.beginCompletionCall(closure);
		auto regs = m.cpu.activeThread()->currentFrame->registers;
		regs.set(0, c.left);
		regs.set(1, c.right);
		const bool assigned = c.results[predicate] == expected;
		constexpr int grant = 64;
		require(m.cpu.runUntilDepth(0, grant) == RunResult::Halted
			&& m.cpu.readCompletionValues().get(0) == valueBool(assigned)
			&& m.cpu.instructionBudgetRemaining == grant - 20 - 2 * assigned,
			"numeric and String predicates select the guest arm and charge only the instructions it executes");
	}
}

void constantsBelongToTheirImage(bool scalar) {
	test::Blua32TestImage image;
	image.text.resize(5 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::KBOOL, 1, 0);
	writeABC(image.text, 1, Bc::EQVK, 0, 0, 0);
	writeAD(image.text, 2, Bc::KBOOL, 1, 1);
	writeAD(image.text, 3, Bc::HALT, 0, 0);
	writeAJ(image.text, 4, Bc::JMP, 0, -5);
	image.functions = {{.firstWord=0, .wordCount=5, .maxStack=2}};
	// Both system revisions retain the same physical layout. Only the local
	// ordering of these two constants changes.
	image.constants = {i32{42}, std::string("same-slot")};
	auto stringImage = image;
	stringImage.constants = {std::string("same-slot"), i32{42}};
	const auto cart = test::encodeBlua32TestRom(RomImageDomain::Cartridge, stringImage);
	const auto replacement = test::encodeBlua32TestRom(RomImageDomain::System, stringImage);
	CpuMachine m(image, scalar, test::cartridgeSlots(cart.bytes));
	const auto check = [&](ExecutionDomainId domain, const test::Blua32TestRom& rom, bool equals) {
		m.cpu.writeFrameExecution(0, domain, rom.functionAddresses[0], rom.textAddress);
		m.cpu.activeThread()->currentFrame->registers.set(0, valueString(m.cpu.stringPool().intern("same-slot")));
		constexpr int grant = 64;
		require(m.cpu.runUntilDepth(0, grant) == RunResult::Halted && m.cpu.isHaltedUntilIrq()
			&& m.cpu.readFrameRegister(0, 1) == valueBool(equals)
			&& m.cpu.instructionBudgetRemaining == grant - 6 - 2 * equals,
			"the same K operand compares against the constant of its executing function image");
		m.cpu.clearHaltUntilIrq();
	};
	check(SYSTEM_EXECUTION_DOMAIN_ID, m.rom, false);
	check(ExecutionDomainId{0}, cart, true);
	check(SYSTEM_EXECUTION_DOMAIN_ID, m.rom, false);
	m.memory.installSystemRom(replacement.bytes);
	m.cpu.replaceExecutionImage(m.addresses.resolveSystemDomain());
	check(SYSTEM_EXECUTION_DOMAIN_ID, replacement, true);
	check(ExecutionDomainId{0}, cart, true);
}
} // namespace

int main() {
	try {
		constexpr std::array operations{OpCode::EQ, OpCode::LT, OpCode::LE};
		for (bool scalar : {true, false}) {
			for (size_t predicate = 0; predicate < operations.size(); ++predicate)
				for (bool expected : {true, false}) comparisonResults(scalar, operations[predicate], predicate, expected);
			constantsBelongToTheirImage(scalar);
		}
	} catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
