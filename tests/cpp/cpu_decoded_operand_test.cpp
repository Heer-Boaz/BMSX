#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "machine/execution_address_space.h"
#include "spec/bmsx/model.h"
#include "support/bytecode_writer.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/ram_function.h"

#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

struct Machine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	Machine(const test::Blua32TestImage& image, bool scalar, u32 bss = 0)
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, image, bss)),
		  memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes),
		  irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0});
	}
};

void functionConstants(bool scalar) {
	test::Blua32TestImage image;
	image.text.resize(9 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::CLOSURE, 0, 0);
	writeABC(image.text, 1, Bc::CALL, 0, 1, 2);
	writeAD(image.text, 2, Bc::CLOSURE, 1, 0);
	writeABC(image.text, 3, Bc::CALL, 1, 1, 2);
	writeAD(image.text, 4, Bc::RET, 0, 3);
	writeAD(image.text, 5, Bc::LOADK, 0, 0);
	writeAD(image.text, 6, Bc::RET, 0, 2);
	writeAD(image.text, 7, Bc::LOADK, 0, 0);
	writeAD(image.text, 8, Bc::RET, 0, 2);
	image.functions = {{.firstWord=0, .wordCount=5, .maxStack=2},
		{.firstWord=5, .wordCount=2, .constants=std::vector<Blua32EncodedConstant>{i32{17}}},
		{.firstWord=7, .wordCount=2, .constants=std::vector<Blua32EncodedConstant>{i32{81}}}};
	image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 1)},
		{2, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}};
	Machine m(image, scalar);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (!scalar) m.cpu.prepareSystemNativeCode();
#endif
	const int grant = 2 * (BC_CYCLES[u8(Bc::CLOSURE)] + BC_CYCLES[u8(Bc::CALL)] + BC_CYCLES[u8(Bc::LOADK)])
		+ 3 * BC_CYCLES[u8(Bc::RET)];
	require(m.cpu.runUntilDepth(0, grant) == RunResult::Halted && m.cpu.instructionBudgetRemaining == 0,
		"both child invocations complete and pay their issue tariffs");
	const auto result = m.cpu.captureRuntimeState().completionValues;
	require(result.size() == 2 && result[0] == valueInteger(17) && result[1] == valueInteger(81),
		"CLOSURE and LOADK resolve through each function's own constant table");
}

void invalidOperandTariff(bool scalar) {
	test::Blua32TestImage image;
	image.text.resize(4 * INSTRUCTION_BYTES);
	writeABC(image.text, 0, Bc::ADDVK, 0, 0, 0);
	writeAD(image.text, 1, Bc::RET, 0, 2);
	writeAD(image.text, 2, Bc::HALT, 0, 0);
	writeAJ(image.text, 3, Bc::JMP, 0, -2);
	image.functions = {{.firstWord=0, .wordCount=2}, {.firstWord=2, .wordCount=2}};
	image.exceptionFunctionIndex = 1;
	Machine m(image, scalar);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (!scalar) m.cpu.prepareSystemNativeCode();
#endif
	const int tariff = BC_CYCLES[u8(Bc::ADDVK)];
	m.cpu.runUntilDepth(0, tariff);
	require(m.cpu.instructionBudgetRemaining == 0 && m.cpu.readEpcWord() == m.rom.textAddress
		&& m.cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_INVALID_ARGUMENT,
		"an invalid local K operand faults at issue and pays the original opcode");
}

void ramCodeWrite(bool scalar) {
	test::Blua32TestImage image;
	image.text.resize(2 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::HALT, 0, 0);
	writeAJ(image.text, 1, Bc::JMP, 0, -2);
	image.functions = {{.firstWord=0, .wordCount=2, .maxStack=2}};
	Machine m(image, scalar, test::RAM_CODE_FIXTURE_BYTES);
	std::array<u8, 3 * INSTRUCTION_BYTES> text;
	writeASD(text, 0, Bc::KSMI, 1, 1);
	writeABC(text, 1, Bc::ADDVV, 0, 0, 1);
	writeAJ(text, 2, Bc::JMP, 0, -2);
	const auto function = test::installRamFunction(m.memory, text, 3, {.maxStack=2});
	constexpr auto head = DYNAMIC_RAM_BASE + INSTRUCTION_BYTES;
	m.cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, function, DYNAMIC_RAM_BASE);
	auto& frame = *m.cpu.activeThread()->currentFrame;
	frame.registers.set(0, valueInteger(0));
	constexpr int loops = 256;
	const int loopCycles = BC_CYCLES[u8(Bc::ADDVV)] + BC_CYCLES[u8(Bc::JMP)];
	require(m.cpu.runUntilDepth(0, BC_CYCLES[u8(Bc::KSMI)] + loops * loopCycles) == RunResult::Yielded
		&& m.cpu.instructionBudgetRemaining == 0 && frame.registers.get(0) == valueInteger(loops)
		&& m.cpu.readFramePc(0) == head, "RAM code completes a fixed funded number of loops");
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (!scalar) test::waitForNativeEntry(m.cpu, *frame.code, head);
#endif
	writeABC(text, 1, Bc::SUBVV, 0, 0, 1);
	m.memory.writeBytes(head, text.data() + INSTRUCTION_BYTES, INSTRUCTION_BYTES);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	require(frame.code->compiledEntry(head) == nullptr, "the watched word withdraws the compiled RAM loop");
#endif
	require(m.cpu.runUntilDepth(0, BC_CYCLES[u8(Bc::SUBVV)]) == RunResult::Yielded
		&& m.cpu.instructionBudgetRemaining == 0 && frame.registers.get(0) == valueInteger(loops - 1),
		"the next grant uses the verified replacement word");
}

// RET reads its receiver from the word before the caller's Pc (LuaJIT's BC_RET
// reads the CALL at PC-4): a frame entered by a CALL stores none. Guest RAM
// code is writable, so the word in force at the return selects the receiver.
void rewrittenCallWord(bool scalar) {
	test::Blua32TestImage image;
	image.text.resize(2 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::HALT, 0, 0);
	writeAJ(image.text, 1, Bc::JMP, 0, -2);
	image.functions = {{.firstWord=0, .wordCount=2, .maxStack=2}};
	Machine m(image, scalar, test::RAM_CODE_FIXTURE_BYTES);
	constexpr u32 record = DYNAMIC_RAM_BASE + 0x1800u, calleeCode = DYNAMIC_RAM_BASE + 0x2000u;
	std::array<u8, 5 * INSTRUCTION_BYTES> text;
	writeAD(text, 0, Bc::CLOSUREREG, 4, 5);
	writeAD(text, 1, Bc::MOV, 0, 4);
	writeABC(text, 2, Bc::CALL, 0, 1, 2);
	writeAD(text, 3, Bc::HALT, 0, 0);
	writeAJ(text, 4, Bc::JMP, 0, -2);
	std::array<u8, 3 * INSTRUCTION_BYTES> callee;
	writeASD(callee, 0, Bc::KSMI, 0, 7);
	writeASD(callee, 1, Bc::KSMI, 1, 9);
	writeAD(callee, 2, Bc::RET, 0, 3);
	const auto function = test::installRamFunction(m.memory, text, 5, {.maxStack=8});
	test::writeRamFunction(m.memory, record, calleeCode, callee, {.maxStack=2});
	m.cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, function, DYNAMIC_RAM_BASE);
	auto& caller = *m.cpu.activeThread()->currentFrame;
	caller.registers.set(5, valueInteger(static_cast<i32>(record)));
	const int entered = BC_CYCLES[u8(Bc::CLOSUREREG)] + BC_CYCLES[u8(Bc::MOV)] + BC_CYCLES[u8(Bc::CALL)];
	require(m.cpu.runUntilDepth(0, entered) == RunResult::Yielded && m.cpu.getFrameDepth() == 2,
		"the funded CALL enters its callee");
	const Value closure = m.cpu.readFrameRegister(0, 4); // Register 0 is the live frame slot.
	// Two results at register 2 instead of one at register 0.
	writeABC(text, 2, Bc::CALL, 2, 1, 3);
	m.memory.writeBytes(DYNAMIC_RAM_BASE + 2 * INSTRUCTION_BYTES, text.data() + 2 * INSTRUCTION_BYTES, INSTRUCTION_BYTES);
	require(m.cpu.runUntilDepth(0, 1000) == RunResult::Halted && m.cpu.getFrameDepth() == 1,
		"the callee returns into the halting caller");
	require(caller.registers.get(2) == valueInteger(7) && caller.registers.get(3) == valueInteger(9)
		&& caller.registers.get(0) == closure,
		"RET delivers through the caller's current, verified CALL word");
}
} // namespace

int main() {
	try {
		for (const bool scalar : {true, false}) {
			functionConstants(scalar);
			invalidOperandTariff(scalar);
			ramCodeWrite(scalar);
			rewrittenCallWord(scalar);
		}
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
	return 0;
}
