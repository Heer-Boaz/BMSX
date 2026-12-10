#include "machine/cpu/cpu.h"
#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/devices/irq/controller.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/bytecode_writer.h"

#include <algorithm>
#include <array>
#include <iostream>
#include <stdexcept>
#include "spec/blua32/machine_strings.h"

namespace {
using namespace bmsx;
void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}
enum class KeyKind { String, Integer, Boolean };
constexpr std::array forms{std::pair{OpCode::GETFIELD, KeyKind::String}, std::pair{OpCode::SELF, KeyKind::String},
	std::pair{OpCode::GETT, KeyKind::String}, std::pair{OpCode::GETI, KeyKind::Integer},
	std::pair{OpCode::GETT, KeyKind::Integer}, std::pair{OpCode::GETT, KeyKind::Boolean}};

struct Program {
	test::Blua32TestImage image;
	std::array<u32, 4> starts;
	// A handler prefix creates a closure of function 2 in r3 once, before the loop; the caller links
	// function 2 and the prefix's relocation.
	Program(OpCode op, bool handlerPrefix = false) {
		image.text.resize(MAPPED_PAGE_BYTE_SIZE);
		u32 word = 0;
		if (handlerPrefix) writeAD(image.text, word++, Bc::CLOSURE, 3, 0);
		starts[0] = word;
		writeAD(image.text, word++, Bc::MOV, 6, 0);
		starts[1] = word;
		const auto bc = op == OpCode::GETFIELD ? Bc::GETFIELD : op == OpCode::SELF ? Bc::SELF
			: op == OpCode::GETI ? Bc::GETI : Bc::GETT;
		writeABC(image.text, word++, bc, 6, 6, bc == Bc::GETFIELD || bc == Bc::SELF ? 0 : 1);
		starts[2] = word;
		writeAD(image.text, word++, Bc::MOV, 8, 6);
		starts[3] = word;
		writeAJ(image.text, word, Bc::JMP, 0, static_cast<int>(starts[0]) - static_cast<int>(word) - 1);
		writeAD(image.text, 64, Bc::HALT, 0, 0);
		writeAJ(image.text, 65, Bc::JMP, 0, -2);
		image.constants = {std::string("field")};
		image.functions = {{.firstWord=0, .wordCount=word+1, .maxStack=24}, {.firstWord=64, .wordCount=2}};
		image.exceptionFunctionIndex = 1;
	}
};

struct Machine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	Machine(const test::Blua32TestImage& image, bool scalar)
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, image)),
		  memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes),
		  irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0});
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		else cpu.prepareSystemNativeCode();
#endif
	}
};

void sameSnapshot(const CpuRuntimeState& a, const CpuRuntimeState& b) {
	require(a == b
		&& a.epcWord == b.epcWord
		&& a.luaFaultReasonWord == b.luaFaultReasonWord && a.lastPc == b.lastPc,
		"complete guest graphs and instruction/fault boundaries match");
}
Value keyFor(CPU& cpu, KeyKind kind) {
	return kind == KeyKind::String ? valueString(cpu.stringPool().intern("field"))
		: kind == KeyKind::Integer ? valueInteger(1) : valueBool(false);
}
TableRecord makeChain(CPU& cpu, TableRecord root, int depth, Value key, Value value) {
	auto current = root;
	for (int i = 1; i < depth; ++i) {
		auto next = cpu.createTable(2, 2); auto meta = cpu.createTable(0, 1);
		meta.setStringKey(INDEX_KEY, valueTable(next.address())); current.setMetatableAddress(meta.address()); current = next;
	}
	current.set(key, value);
	return current;
}
void integerStoreTariff() {
	Program program(OpCode::SETT);
	writeABC(program.image.text, 1, Bc::SETT, 6, 1, 2);
	Machine generated(program.image, false), scalar(program.image, true);
	for (const int capacity : {1, 8192}) for (const int spare : {0, 1}) {
		for (auto* m : {&generated, &scalar}) {
			auto& cpu = m->cpu;
			// The previous offer ended after its store: the rest of that iteration returns to the loop head.
			if (cpu.readFramePc(0) != m->rom.textAddress)
				cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + BASE_CYCLES[static_cast<u8>(OpCode::JMP)]);
			require(cpu.readFramePc(0) == m->rom.textAddress, "each offer starts at the loop head");
			auto table = cpu.createTable(capacity, spare);
			for (int i = 1; i <= capacity; ++i) table.setInteger(i, valueInteger(i));
			auto r = cpu.activeThread()->currentFrame->registers;
			r.set(0, valueTable(table.address())); r.set(1, valueFloat(capacity + 1));
			r.set(2, valueBool(false)); r.set(8, valueInteger(91));
		}
		test::runFixedOffer(generated.cpu, scalar.cpu, 3);
		auto table = asTable(generated.cpu.readFrameRegister(0, 0), generated.cpu.gcHeap());
		require(3 - generated.cpu.instructionBudgetRemaining == BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + BASE_CYCLES[static_cast<u8>(OpCode::SETT)], "array growth has the store tariff");
		require(valueTag(table.getInteger(capacity+1)) == ValueTag::False && generated.cpu.readFrameRegister(0, 8) == valueInteger(91),
			"the store is published without issuing the suffix");
	}
}

void callableIndexUsesARealDetachedActivation() {
	constexpr u32 handlerWord = 72;
	for (const auto op : {OpCode::GETFIELD, OpCode::GETI, OpCode::GETT, OpCode::SELF}) {
		Program program(op, true);
		writeAD(program.image.text, handlerWord, Bc::RET, 0, 3);
		program.image.functions.push_back({.firstWord=handlerWord, .wordCount=1, .numParams=2, .maxStack=8});
		program.image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 2)}};
		Machine generated(program.image, false), scalar(program.image, true);
		const std::array machines{&generated, &scalar};
		for (auto* m : machines) {
			auto& cpu = m->cpu;
			const Value key = op == OpCode::GETI ? valueInteger(1) : op == OpCode::GETT ? valueFloat(1.0f) : keyFor(cpu, KeyKind::String);
			require(cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)]) == RunResult::Yielded
				&& cpu.readFramePc(0) == m->rom.textAddress + program.starts[0] * INSTRUCTION_BYTES,
				"the prefix places the handler closure in r3");
			auto* frame = cpu.activeThread()->currentFrame;
			frame->setTop(static_cast<bmsx::i32>(11u));
			auto root = cpu.createTable(0, 2);
			frame->registers.set(0, valueTable(root.address())); frame->registers.set(1, key);
			auto receiver = makeChain(cpu, root, 2, key, valueNil());
			frame->registers.set(2, valueTable(receiver.address()));
			auto meta = cpu.createTable(0, 1);
			meta.setStringKey(INDEX_KEY, frame->registers.get(3));
			receiver.setMetatableAddress(meta.address());
			frame->registers.set(8, valueInteger(57)); frame->registers.set(9, valueInteger(99));
		}
		const int baseCycles = BASE_CYCLES[static_cast<u8>(op)];
		const int callCycles = BASE_CYCLES[static_cast<size_t>(OpCode::MOV)] + baseCycles;
		const int grant = callCycles;
		require(test::runFixedOffer(generated.cpu, scalar.cpu, grant) == RunResult::Yielded,
			"a short grant suspends after entering the metamethod, before its first instruction");
		// The caller is frame 0, the handler runs above it.
		const auto caller = [&](int index) { return generated.cpu.readFrameRegister(0, index); };
		const auto* handlerThread = generated.cpu.activeThread();
		const auto callerFrame = ThreadRecord::frameAt(generated.cpu.memory(), handlerThread->address, 0u, static_cast<u32>(handlerThread->frameDepth()));
		const auto* handler = handlerThread->currentFrame;
		const auto readPc = generated.rom.textAddress + program.starts[1] * INSTRUCTION_BYTES;
		const auto nextPc = generated.rom.textAddress + program.starts[2] * INSTRUCTION_BYTES;
		require(generated.cpu.instructionBudgetRemaining == grant - callCycles
			&& handlerThread->frameDepth() == 2u && static_cast<u32>(handler->stackBase()) >= callerFrame.end
			&& generated.cpu.readFramePc(static_cast<int>(generated.cpu.activeThread()->frameDepth()) - 2) - INSTRUCTION_BYTES == readPc && generated.cpu.readFramePc(static_cast<int>(generated.cpu.activeThread()->frameDepth()) - 2) == nextPc,
			"the indexed read charges one traversal and admits a non-overlapping frame at the original opcode PC");
		require(handler->registers.get(0) == caller(2) && handler->registers.get(1) == caller(1)
			&& caller(6) == caller(0)
			&& (op != OpCode::SELF || caller(7) == caller(0)),
			"the current forwarded receiver and original key reach the handler, while SELF keeps its initial receiver");
		require(test::samePublishedCpuState(generated.cpu.captureRuntimeState(), scalar.cpu.captureRuntimeState()),
			"published CPU latches agree at the declared fixture checkpoint");
		require(test::sameLanguageRam(generated.cpu, scalar.cpu), "pending method call has the same guest frame and arguments");
		const std::array ram{generated.memory.captureSaveState(), scalar.memory.captureSaveState()};
		const std::array cpu{generated.cpu.captureRuntimeState(), scalar.cpu.captureRuntimeState()};
		const std::array<int, 3> successorGrants{0, 0, BASE_CYCLES[static_cast<u8>(OpCode::MOV)]};
		for (size_t pass = 0; pass < successorGrants.size(); ++pass) {
			if (pass != 0) for (size_t i = 0; i < machines.size(); ++i) {
				machines[i]->memory.restoreSaveState(ram[i]);
				machines[i]->cpu.restoreRuntimeState(cpu[i]);
			}
			const int successorCycles = successorGrants[pass];
			const int returnCycles = BASE_CYCLES[static_cast<u8>(OpCode::RET)];
			test::runFixedOffer(generated.cpu, scalar.cpu, returnCycles + successorCycles);
			const auto* frame = generated.cpu.activeThread()->currentFrame;
			const u32 frontier = generated.rom.textAddress + program.starts[successorCycles != 0 ? 3 : 2] * INSTRUCTION_BYTES;
			require(generated.cpu.instructionBudgetRemaining == 0 && generated.cpu.getFrameDepth() == 1
				&& frame->pc() == frontier
				&& frame->registers.get(6) == frame->registers.get(2)
				&& frame->registers.get(8) == (successorCycles != 0 ? frame->registers.get(2) : valueInteger(57))
				&& frame->registers.get(9) == valueInteger(99),
				"RET places only the first result, preserves caller top, and executes only the admitted successor");
			require(test::samePublishedCpuState(generated.cpu.captureRuntimeState(), scalar.cpu.captureRuntimeState()),
				"published CPU latches agree at the declared fixture checkpoint");
			require(test::sameLanguageRam(generated.cpu, scalar.cpu), "restored method return has identical guest state");
			if (successorCycles == 0) test::runFixedOffer(generated.cpu, scalar.cpu, 2);
			require(generated.cpu.readFrameRegister(0, 8) == generated.cpu.readFrameRegister(0, 2),
				"the successor consumes the placed result without re-running the index");
		}
	}
}

void protectedBuiltinIndexDoesNotUseLiveSlotsForTemporaries() {
	Program program(OpCode::GETT); Machine generated(program.image, false), scalar(program.image, true);
	for (auto* m : {&generated, &scalar}) {
		auto& cpu = m->cpu;
		auto root = cpu.createTable(0, 1), meta = cpu.createTable(0, 1);
		meta.setStringKey(INDEX_KEY, cpu.createBuiltinFunction(BuiltinFunctionId::XPCall));
		root.setMetatableAddress(meta.address());
		auto* frame = cpu.activeThread()->currentFrame;
		frame->registers.set(0, valueTable(root.address()));
		frame->registers.set(1, cpu.createBuiltinFunction(BuiltinFunctionId::PCall));
		frame->registers.set(7, valueInteger(44)); frame->registers.set(8, valueInteger(57));
		frame->setTop(static_cast<bmsx::i32>(11u));
	}
	test::runFixedOffer(generated.cpu, scalar.cpu, 3);
	const auto* frame = generated.cpu.activeThread()->currentFrame;
	require(generated.cpu.readCauseWord() == 0 && generated.cpu.activeThread()->protectedDepth() == 0
		&& valueTag(frame->registers.get(6)) == ValueTag::False && frame->registers.get(7) == valueInteger(44)
		&& frame->registers.get(8) == valueInteger(57),
		"the nested protected result is adjusted to one without clobbering adjacent slots or leaving a continuation");
	require(test::samePublishedCpuState(generated.cpu.captureRuntimeState(), scalar.cpu.captureRuntimeState()),
		"published CPU latches agree at the declared fixture checkpoint");
	require(test::sameLanguageRam(generated.cpu, scalar.cpu), "nested protection is entirely guest state");
}

void yieldingBuiltinIndexRestoresItsPlacement() {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeAD(image.text, 0, Bc::CLOSURE, 1, 0); // the coroutine body
	writeABC(image.text, 1, Bc::CALL, 0, 2, 2);
	writeAD(image.text, 2, Bc::MOV, 3, 12); writeAD(image.text, 3, Bc::MOV, 4, 0); writeAD(image.text, 4, Bc::MOV, 5, 13);
	writeABC(image.text, 5, Bc::CALL, 3, 3, 4); // resume(receiver) takes status, receiver, key
	writeAD(image.text, 6, Bc::HALT, 0, 0);
	writeAD(image.text, 7, Bc::MOV, 3, 12); writeAD(image.text, 8, Bc::MOV, 4, 0); writeASD(image.text, 9, Bc::KSMI, 5, 1);
	writeABC(image.text, 10, Bc::CALL, 3, 3, 3); // resume(1) supplies the result of the in-flight index
	writeAD(image.text, 11, Bc::HALT, 0, 0);
	writeAJ(image.text, 12, Bc::JMP, 0, -2);
	writeASD(image.text, 64, Bc::KSMI, 10, 1);
	writeABC(image.text, 65, Bc::GETFIELD, 0, 0, 0);
	writeAD(image.text, 66, Bc::HALT, 0, 0);
	writeAD(image.text, 67, Bc::RET, 0, 2);
	image.constants = {std::string("field")};
	image.functions = {{.firstWord=0, .wordCount=13, .maxStack=16}, {.firstWord=64, .wordCount=4, .numParams=1, .maxStack=12}};
	image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	Machine generated(image, false), scalar(image, true);
	const std::array machines{&generated, &scalar};
	for (auto* m : machines) {
		auto& cpu = m->cpu;
		require(cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::CLOSURE)]) == RunResult::Yielded,
			"the prefix places the coroutine body in r1");
		auto* frame = cpu.activeThread()->currentFrame;
		auto root = cpu.createTable(0, 1), meta = cpu.createTable(0, 1);
		meta.setStringKey(INDEX_KEY, cpu.createBuiltinFunction(BuiltinFunctionId::CoroutineYield));
		root.setMetatableAddress(meta.address());
		frame->registers.set(0, cpu.createBuiltinFunction(BuiltinFunctionId::CoroutineCreate));
		frame->registers.set(12, cpu.createBuiltinFunction(BuiltinFunctionId::CoroutineResume));
		frame->registers.set(13, valueTable(root.address()));
	}
	for (auto* m : machines) {
		auto& cpu = m->cpu;
		const u32 rootThread = cpu.rootThread()->address;
		require(test::runFixtureSchedule(cpu, {1, 1000}).result == RunResult::Halted
			&& cpu.activeThread()->address == rootThread && cpu.readFramePc(0) == m->rom.textAddress + 7 * INSTRUCTION_BYTES,
			"the caller reaches its declared suspension checkpoint");
		require(valueTag(cpu.readFrameRegister(0, 3)) == ValueTag::True
			&& cpu.readFrameRegister(0, 4) == cpu.readFrameRegister(0, 13)
			&& cpu.readFrameRegister(0, 5) == keyFor(cpu, KeyKind::String),
			"coroutine.yield as __index returns the original receiver and key through ordinary resume");
		const auto beforeRam = m->memory.captureSaveState();
		const auto beforeCpu = cpu.captureRuntimeState();
		CpuRuntimeState afterCpu;
		MemorySaveState afterRam;
		for (const bool replay : {false, true}) {
			if (replay) { m->memory.restoreSaveState(beforeRam); cpu.restoreRuntimeState(beforeCpu); }
			cpu.clearHaltUntilIrq();
			require(test::runFixtureSchedule(cpu, {1, 1000}).result == RunResult::Halted, "resume reaches the live activation checkpoint");
			const auto* resumed = cpu.activeThread()->currentFrame;
			require(cpu.activeThread()->address != rootThread
				&& resumed->pc() == m->rom.textAddress + 67 * INSTRUCTION_BYTES
				&& resumed->registers.get(0) == valueInteger(1)
				&& resumed->registers.get(10) == valueInteger(1),
				"resume fills only the suspended index result without truncating its live guest window");
			cpu.clearHaltUntilIrq();
			require(cpu.run(1000) == RunResult::Halted && cpu.activeThread()->address == rootThread
				&& cpu.readLuaFaultReasonWord() == 0 && valueTag(cpu.readFrameRegister(0, 3)) == ValueTag::True
				&& cpu.readFrameRegister(0, 4) == valueInteger(1),
				"the coroutine completes the ordinary read using the supplied result");
			if (replay) {
				sameSnapshot(cpu.captureRuntimeState(), afterCpu);
				require(m->memory.captureSaveState().ram == afterRam.ram, "replay restores this backend's own suspended transfer and heap");
			} else { afterCpu = cpu.captureRuntimeState(); afterRam = m->memory.captureSaveState(); }
		}
	}
}

void fieldWritesDuringMarkingRetainTheirReferents() {
	for (const auto wanted : {GcPhase::Mark, GcPhase::MarkAgain, GcPhase::Atomic}) {
		test::Blua32TestImage image;
		image.text.resize(MAPPED_PAGE_BYTE_SIZE);
		writeABC(image.text, 0, Bc::SETFIELD, 0, 0, 2);
		writeAJ(image.text, 1, Bc::JMP, 0, -2);
		image.constants = {std::string("field")};
		image.functions = {{.firstWord=0, .wordCount=2, .maxStack=4}};
		Machine generated(image, false), scalar(image, true);
		for (auto* machine : {&generated, &scalar}) {
			auto& cpu = machine->cpu;
			auto& gc = cpu.gcHeap();
			cpu.luaHeap().setCollectionTarget(cpu.luaHeap().capacity());
			auto table = cpu.createTable(2 * GC_STEP_WORDS, 8);
			auto pending = cpu.createTable(2 * GC_STEP_WORDS, 8);
			const u32 child = cpu.createTable().address();
			const auto key = cpu.stringPool().intern("field");
			table.setStringKey(key, valueBool(false));
			pending.setStringKey(key, valueBool(false));
			auto& frame = *cpu.activeThread()->currentFrame;
			auto registers = frame.registers;
			registers.set(0, valueTable(table.address()));
			registers.set(1, valueTable(pending.address()));
			registers.set(2, valueInteger(7));
			frame.setTop(3);
			const int iteration = BASE_CYCLES[static_cast<u8>(OpCode::SETFIELD)] + BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
			cpu.run(iteration);
			require(cpu.readFramePc(0) == machine->rom.textAddress, "a whole iteration ends at the loop head");
			const u32 control = cpu.heapAllocator().managementOffset() + HEAP_GC_CONTROL_OFFSET;
			const auto color = [&](u32 address) { return machine->memory.readRamRecordByte(address + GC_COLOR_OFFSET); };
			const auto step = [&] { gc.step(valueNil(), valueNil(), valueNil(), 0u, false, 256u); };
			for (unsigned n = 0; n < 512 && (color(pending.address()) != 3u
				|| machine->memory.readRamRecordWord(control + GC_TRACE_RECORD) == pending.address()); ++n) step();
			require(gc.phase() == GcPhase::Mark && color(pending.address()) == 3u, "the first pass supplies a fully scanned owner");
			if (wanted != GcPhase::Mark) {
				pending.setInteger(1, valueTable(table.address()));
				for (unsigned n = 0; n < 512 && gc.phase() != wanted; ++n) step();
			}
			const u32 owner = wanted == GcPhase::Mark ? pending.address() : table.address();
			require(gc.phase() == wanted && color(owner) == 3u && !gc.isAlive(child),
				"each mutation grant begins with a black owner and an unreachable white referent");
			registers.set(0, valueTable(owner));
			registers.set(2, valueTable(child));
			require(gc.nativeGrantAllowed() == (wanted != GcPhase::Atomic),
				"only final Atomic excludes native mutation grants");
			cpu.run(iteration);
			require(cpu.instructionBudgetRemaining == 0
				&& TableRecord(gc, owner).getStringKey(key) == valueTable(child)
				&& (gc.isAlive(child) || color(owner) == 2u), "the native or stopped scalar field barrier retains the new edge at the store tariff");
			registers.set(2, valueNil());
			while (gc.active()) step();
			require(gc.tableRecordAddress(child) == child && TableRecord(gc, owner).getStringKey(key) == valueTable(child),
				"the stored field alone retains the child through final marking and sweep");
		}
		require(test::samePublishedCpuState(generated.cpu.captureRuntimeState(), scalar.cpu.captureRuntimeState()),
			"published CPU latches agree at the declared fixture checkpoint");
		require(test::sameLanguageRam(generated.cpu, scalar.cpu), "native demand during marking has the scalar heap and publication result");
	}
}

} // namespace
int main() {
	try {
		fieldWritesDuringMarkingRetainTheirReferents();
integerStoreTariff();
		callableIndexUsesARealDetachedActivation();
		protectedBuiltinIndexDoesNotUseLiveSlotsForTemporaries(); yieldingBuiltinIndexRestoresItsPlacement();
	}
	catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
	return 0;
}
