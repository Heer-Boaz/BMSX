#include "machine/cpu/upvalue.h"
#include "machine/cpu/value_arithmetic.h"
#include "support/number32_cpu_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/bytecode_writer.h"

#include <algorithm>
#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;
using test::Number32Machine;
void require(bool condition, const char* message) {
	if (!condition)
		throw std::runtime_error(message);
}

test::Blua32TestImage chunk(
	std::span<const u32> instructions, std::vector<Blua32EncodedConstant> constants = {}) {
	test::Blua32TestImage image;
	image.text.resize((instructions.size() + 2) * INSTRUCTION_BYTES);
	for (size_t i = 0; i < instructions.size(); ++i) writeInstructionWord(image.text, i, instructions[i]);
	writeAD(image.text, instructions.size(), Bc::HALT, 0, 0);
	writeAJ(image.text, instructions.size() + 1, Bc::JMP, 0, -2);
	image.functions = {
		{.firstWord = 0, .wordCount = static_cast<u32>(instructions.size()), .numParams = 8, .maxStack = 24},
		{.firstWord = static_cast<u32>(instructions.size()), .wordCount = 2, .maxStack = 8, .constants = std::vector<Blua32EncodedConstant>{}}};
	image.exceptionFunctionIndex = 1;
	image.constants = std::move(constants);
	image.globalNames = {"saved"};
	return image;
}
void parity(Number32Machine& native, Number32Machine& scalar) {
	const auto a = native.cpu.captureRuntimeState(), b = scalar.cpu.captureRuntimeState();
	require(a.statusWord == b.statusWord && a.causeWord == b.causeWord && a.epcWord == b.epcWord
		&& a.badAddressWord == b.badAddressWord && a.luaFaultReasonWord == b.luaFaultReasonWord
		&& a.hardHalted == b.hardHalted && a.exceptionDomainWord == b.exceptionDomainWord,
		"independent context executions preserve privilege and fault outcomes");
	const auto x = native.cpu.readCompletionValues(), y = scalar.cpu.readCompletionValues();
	require(x.size() == y.size(), "context functions return the same result count");
	for (size_t i = 0; i < x.size(); ++i) {
		// SELF's table result is checked against each machine's own original
		// receiver below. All other results in these fixtures are scalar values.
		if (valueIsTable(x.get(i))) require(valueIsTable(y.get(i)), "SELF returns its original table receiver");
		else require(x.get(i) == y.get(i), "context functions preserve raw result tags and words");
	}
}
int completePrograms(Number32Machine& native, Number32Machine& scalar, int firstOffer) {
	const auto a = test::runFixtureSchedule(native.cpu, {firstOffer, 1000});
	const auto b = test::runFixtureSchedule(scalar.cpu, {firstOffer, 1000});
	// A call over the fixture's halted fault handler ends with Returned: the
	// host call ended that wait, so the handler is a live caller again.
	const auto ended = [](RunResult result) { return result == RunResult::Halted || result == RunResult::Returned; };
	require(a.result == b.result && ended(a.result),
		"the declared context schedules reach return or the fixture's fault handler");
	require(a.consumed == b.consumed, "independent context executions charge the same completed program");
	return a.consumed;
}
void requireNative(CPU& cpu,u64 expectedReturns=1) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
	require(cpu.nativeGateProfile().exits[static_cast<size_t>(NativeBlockExit::ScalarBoundary)].entries == 0,
		"context operation must not escape to the interpreter");
	require(cpu.nativeGateProfile().exits[static_cast<size_t>(NativeBlockExit::Return)].entries == expectedReturns,
		"context operation must complete through generated execution");
#else
	(void)cpu;
	(void)expectedReturns;
#endif
}
void indexedConstants() {
	constexpr std::array program{instructionAD(u32(Bc::KSMI), 7, 1),
		instructionAD(u32(Bc::LOADKR), 2, 0),
		instructionAD(u32(Bc::RET), 2, 2)};
	for (Value index : {valueInteger(0), valueInteger(1), valueFloat(-0.0f), valueFloat(1.875f), valueInteger(-1),
			 valueInteger(2), valueFloatBits(0x7fa12345), valueFloatBits(0x7f800000), valueBool(true)})
		for (int grant : {1, 2, 3, 4, 5, 6, 32}) {
			const auto image = chunk(program, {i32{16777217}, Blua32FloatConstant{0xffa12345}});
			Number32Machine native(image), scalar(image, false);
			for (auto* m : {&native, &scalar}) {
				auto r = m->cpu.activeThread()->currentFrame->registers;
				r.set(0, index);
				r.set(2, valueInteger(917));
			}
			const int consumed = completePrograms(native, scalar, grant);
			parity(native, scalar);
			const bool valid = index == valueInteger(0) || index == valueInteger(1) || index == valueFloat(-0.0f) ||
							   index == valueFloat(1.875f);
			if (valid) {
				requireNative(native.cpu);
				const bool second = index == valueInteger(1) || index == valueFloat(1.875f);
				require(native.cpu.readCompletionValues().get(0) ==
							(second ? valueFloatBits(0xffa12345) : valueInteger(16777217)),
					"constant indexing truncates finite Floats and copies the selected raw subtype");
			}
			if (!valid) {
				require(native.cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_INVALID_ARGUMENT &&
							native.cpu.readFrameRegister(0, 2) == valueInteger(917),
					"invalid constant indices do not publish a destination");
				require(consumed == BASE_CYCLES[static_cast<u8>(OpCode::KSMI)]
					+ BASE_CYCLES[static_cast<u8>(OpCode::LOADKR)] + BASE_CYCLES[static_cast<u8>(OpCode::HALT)],
					"a failed indexed constant load pays its prefix and fault-handler HALT once");
			}
		}
}
void methodReceivers() {
	for (int source : {0, 2, 3, 6})
		for (int kind = 0; kind < 4; ++kind)
			for (int grant : {1, 2, 3, 4, 5, 6, 7, 8, 32}) {
				const std::array program{instructionAD(u32(Bc::KSMI), 7, 1),
					instructionABC(u32(Bc::SELF), 2, source, 0),
					instructionAD(u32(Bc::RET), 2, 3)};
				const auto image = chunk(program, {std::string("method")});
				Number32Machine native(image), scalar(image, false);
				std::array<Value, 2> receivers{};
				size_t receiverIndex = 0;
				for (auto* machine : {&native, &scalar}) {
					Value base = kind == 1 ? valueInteger(-1) : kind == 2 ? valueFloatBits(0xffa12345) : valueBool(false);
					if (kind == 0) {
						auto table = machine->cpu.createTable();
						table.setStringKey(machine->cpu.stringPool().intern("method"), valueInteger(77));
						base = valueTable(table.address());
					}
					auto registers = machine->cpu.activeThread()->currentFrame->registers;
					registers.set(2, valueInteger(811));
					registers.set(3, valueFloatBits(0x80000000));
					registers.set(source, base);
					receivers[receiverIndex++] = base;
				}
				completePrograms(native, scalar, grant);
				parity(native, scalar);
				if (kind == 0) {
					requireNative(native.cpu);
					size_t index = 0;
					for (auto* machine : {&native, &scalar}) {
						const auto results = machine->cpu.readCompletionValues();
						require(results.size() == 2 && results.get(0) == valueInteger(77) && results.get(1) == receivers[index++],
							"SELF returns both the method value and its own original receiver, including aliases");
					}
				}
			}
}
void controlWords() {
	for (int field : std::array<int, 6>{COP0_EPC, COP0_BAD_ADDRESS, COP0_LUA_FAULT_REASON, COP0_CAUSE, COP0_EXEC, 7})
		for (bool user : {false, true})
			for (int kind = 0; kind < 4; ++kind)
				for (int grant : {1, 2, 3, 4, 5, 6, 32}) {
					const std::array program{instructionAD(u32(Bc::LOADK), 0, 0),
						instructionAD(u32(Bc::MTC0), 0, COP0_STATUS),
						instructionAD(u32(Bc::LOADK), 1, 1),
						instructionAD(u32(Bc::MTC0), 1, field),
						instructionAD(u32(Bc::MFC0), 2, COP0_EPC),
						instructionAD(u32(Bc::RET), 2, 2)};
					const Blua32EncodedConstant value =
						kind == 0	? Blua32EncodedConstant{i32{INT32_MIN}}
						: kind == 1 ? Blua32EncodedConstant{Blua32FloatConstant{0x4f000000}}
						: kind == 2 ? Blua32EncodedConstant{Blua32FloatConstant{0x7fc00000}}
									: Blua32EncodedConstant{true};
					const auto image = chunk(
						program, {static_cast<i32>(user ? CPU_STATUS_CART_ENTRY : CPU_STATUS_SYSTEM_ENTRY), value});
					Number32Machine native(image), scalar(image, false);
					for (auto* m : {&native, &scalar})
						m->cpu.activeThread()->currentFrame->registers.set(2, valueInteger(917));
					completePrograms(native, scalar, grant);
					parity(native, scalar);
					if (user || kind >= 2) {
						require((native.cpu.readCauseWord() & CPU_CAUSE_CODE_MASK) ==
									(user ? CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE : CPU_CAUSE_CODE_TRAP),
							"control privilege faults precede even invalid source conversion");
						require(
							native.cpu.readLuaFaultReasonWord() == (user ? 0u : LUA_FAULT_REASON_INVALID_ARGUMENT) &&
								native.cpu.readEpcWord() == native.rom.textAddress + 3 * INSTRUCTION_BYTES &&
								native.cpu.readFrameRegister(0, 2) == valueInteger(917),
							"ignored/unknown control fields still obey operand admission");
					}
					if (!user && kind < 2 && field != COP0_EXEC && field != 7)
						requireNative(native.cpu);
				}
	for (int field : std::array<int, 4>{COP0_EXEC, COP0_STATUS, COP0_EPC, 7})
		for (bool user : {false, true}) {
			const std::array program{instructionAD(u32(Bc::LOADK), 0, 0),
				instructionAD(u32(Bc::MTC0), 0, COP0_STATUS),
				instructionAD(u32(Bc::MFC0), 2, field),
				instructionAD(u32(Bc::RET), 2, 2)};
			const auto image =
				chunk(program, {static_cast<i32>(user ? CPU_STATUS_CART_ENTRY : CPU_STATUS_SYSTEM_ENTRY)});
			Number32Machine native(image), scalar(image, false);
			test::runFixedOffer(native.cpu, scalar.cpu, 64);
			parity(native, scalar);
			if (!user && field != 7)
				requireNative(native.cpu);
		}
}
void lengths() {
	constexpr std::array program{instructionAD(u32(Bc::KSMI), 7, 1),
		instructionAD(u32(Bc::LEN), 2, 0),
		instructionAD(u32(Bc::RET), 2, 2)};
	for (int kind = 0; kind < 5; ++kind)
		for (int grant = 1; grant <= 70; ++grant) {
			Number32Machine native(chunk(program)), scalar(chunk(program), false);
			for (auto* m : {&native, &scalar}) {
				Value value;
				if (kind == 0)
					value = valueString(m->cpu.stringPool().intern("A\xf0\x9f\x98\x80\xe2\x82\xac"));
				else if (kind == 1 || kind == 2) {
					auto table = m->cpu.createTable(8, 8);
					for (int i = 1; i <= (kind == 1 ? 8 : 20); ++i)
						table.setInteger(i, valueBool(true));
					if (kind == 2)
						table.setInteger(8, valueNil());
					value = valueTable(table.address());
				} else
					value = kind == 3 ? valueFloatBits(0xffa12345) : valueBool(false);
				auto r = m->cpu.activeThread()->currentFrame->registers;
				r.set(0, value);
				r.set(2, valueInteger(917));
			}
			completePrograms(native, scalar, grant);
			parity(native, scalar);
			if (kind < 3)
				requireNative(native.cpu);
		}
}

test::Blua32TestImage capturedChunk(bool onlyStore = false, bool suspendFactory = false) {
	const std::array readWrite{instructionAD(u32(Bc::LOADK), 8, 0),
		instructionAD(u32(Bc::GETUP), 20, 0),
		instructionAD(u32(Bc::MOV), 21, 20),
		instructionAD(u32(Bc::SETUP), 1, 0),
		instructionAD(u32(Bc::GETUP), 22, 0),
		instructionAD(u32(Bc::RET), 20, 4)};
	const std::array store{instructionAD(u32(Bc::SETUP), 0, 0),
		instructionAD(u32(Bc::RET), 0, 1)};
	auto image = onlyStore ? chunk(store) : chunk(readWrite, {Blua32FloatConstant{0xffa12345}});
	image.functions[0].staticClosure = false;
	image.functions[0].upvalues = {{true, 8}};
	const u32 first = image.text.size() / INSTRUCTION_BYTES;
	image.text.resize((first + 3 + suspendFactory) * INSTRUCTION_BYTES);
	writeAD(image.text, first, Bc::CLOSURE, 9, 0);
	u32 tail = first + 1;
	if (suspendFactory) writeAD(image.text, tail++, Bc::HALT, 0, 0);
	writeAJ(image.text, tail++, Bc::JMP, 1, 0);
	writeAD(image.text, tail++, Bc::RET, 9, 2);
	image.functions.push_back({.firstWord = first, .wordCount = tail - first, .maxStack = 16});
	image.startupFunctionIndex = 2;
	image.irqFunctionIndex = 1;
	image.closureRelocations = {{first, test::blua32TestFunctionAddress(RomImageDomain::System, 0)}};
	return image;
}
u32 beginCaptured(Number32Machine& machine, bool suspended = false) {
	require(machine.cpu.run(1000) == RunResult::Halted, "factory returns a real captured closure");
	auto closure = asClosure(suspended ? machine.cpu.activeThread()->currentFrame->registers.get(9)
										: machine.cpu.readCompletionValues().get(0));
	machine.cpu.setGlobalByKey(
		*machine.cpu.stringPool().find("saved"), valueClosure(closure));
	machine.cpu.beginCompletionCall(closure);
	return closure;
}
void captures() {
	for (bool open : {false,true})
		for (Value value : {valueInteger(INT32_MIN), valueFloatBits(0xffa12345), valueBool(true)})
			for (int grant = 1; grant <= 40; ++grant) {
				const auto image = capturedChunk(false, open);
				Number32Machine native(image), scalar(image, false);
				// The stack slot of the outer frame's register 8, per machine.
				size_t parents[2]{};
				for (int i = 0; i < 2; ++i) {
					auto& m = i == 0 ? native : scalar;
					auto closure = beginCaptured(m, open);
					auto* frame = m.cpu.activeThread()->currentFrame;
					const u32 cell = ClosureRecord::captureAddress(m.cpu.memory(), closure, 0);
					if (open) {
						auto* thread = m.cpu.activeThread();
						const u32 depth = static_cast<u32>(thread->frameDepth());
						parents[i] = ThreadRecord::frameAt(m.cpu.memory(), thread->address, depth - 2u, depth).base + 8u;
						thread->stack.set(parents[i], value);
					}
					Upvalue::store(m.cpu.gcHeap(), cell, value);
					frame->registers.set(0, value);
					frame->registers.set(1, valueFloatBits(0x7fc12345));
				}
				completePrograms(native, scalar, grant);
				parity(native, scalar);
				{
					requireNative(native.cpu,open ? 1 : 2);
					const auto results = native.cpu.readCompletionValues();
					require(results.size() == 3 && test::samePublishedValue(results.get(0), value) && test::samePublishedValue(results.get(1), value) &&
								results.get(2) == valueFloatBits(0x7fc12345),
						"open and closed cells copy complete words, including the selected Float payload");
				}
				if (open)
					require(native.cpu.activeThread()->stack.get(parents[0]) == scalar.cpu.activeThread()->stack.get(parents[1]),
						"open outer-frame writes retain every Float/Integer bit");
			}
}
void closedBarrierAfterHeapGrowth() {
	const auto image = capturedChunk(true);
	Number32Machine native(image), scalar(image, false);
	u32 children[2];
	u32 cells[2];
	for (int i = 0; i < 2; ++i) {
		auto& m = i == 0 ? native : scalar;
		// Churn allocator pages before admitting the closure and its new cell.
		for (int n = 0; n < 600; ++n)
			m.cpu.createTable();
		auto closure = beginCaptured(m);
		auto child = m.cpu.createTable(1);
		child.setInteger(1, valueInteger(123));
		children[i] = child.address();
		const u32 cell = ClosureRecord::captureAddress(m.cpu.memory(), closure, 0);
		cells[i] = cell;
		m.cpu.gcHeap().step(valueNil(), valueNil(), valueNil());
		require(m.cpu.memory().readRamRecordByte(cell + GC_COLOR_OFFSET) == 3, "collector has scanned the closed cell before mutation");
		m.cpu.activeThread()->currentFrame->registers.set(0, valueTable(child.address()));
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 1);
	parity(native, scalar);
	require(native.cpu.memory().readRamRecordByte(cells[0] + GC_COLOR_OFFSET) == 2
		&& scalar.cpu.memory().readRamRecordByte(cells[1] + GC_COLOR_OFFSET) == 2,
		"closed writes queue the scanned cell again");
	test::runFixedOffer(native.cpu, scalar.cpu, 100);
	parity(native, scalar);
	requireNative(native.cpu,2);
	for (int i = 0; i < 2; ++i) {
		auto& m = i == 0 ? native : scalar;
		m.cpu.collectHeap();
		const auto child = asTable(Upvalue::load(m.cpu.memory(), cells[i]), m.cpu.gcHeap());
		require(child.address() == children[i] && child.getInteger(1) == valueInteger(123),
			"a child introduced by a closed-cell write survives the incremental collector");
	}
}
} // namespace
int main() {
	try {
		methodReceivers();
		indexedConstants();
		controlWords();
		lengths();
		std::cerr << "captures\n";
		captures();
		std::cerr << "closed barrier\n";
		closedBarrierAfterHeapGrowth();
		std::cout << "Native compact constants, control, lengths, captures and barriers passed\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
