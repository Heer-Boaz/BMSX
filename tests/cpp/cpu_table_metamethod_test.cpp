#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/bytecode_writer.h"

#include <array>
#include <iostream>
#include <stdexcept>
#include <string>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

int cycles(OpCode op) { return BASE_CYCLES[static_cast<u8>(op)]; }

struct Program {
	test::Blua32TestImage image;
	u32 next;
	Program(OpCode op) : next(1) {
		image.text.resize(MAPPED_PAGE_BYTE_SIZE);
		switch (op) {
		case OpCode::GETT: writeABC(image.text, 0, Bc::GETT, 0, 0, 1); break;
		case OpCode::GETFIELD: writeABC(image.text, 0, Bc::GETFIELD, 0, 0, 0); break;
		case OpCode::SELF: writeABC(image.text, 0, Bc::SELF, 0, 0, 0); break;
		case OpCode::SETI: writeABC(image.text, 0, Bc::SETI, 0, 2, 2); break;
		case OpCode::SETFIELD: writeABC(image.text, 0, Bc::SETFIELD, 0, 0, 2); break;
		case OpCode::SETT: writeABC(image.text, 0, Bc::SETT, 0, 1, 2); break;
		case OpCode::CALL: writeABC(image.text, 0, Bc::CALL, 0, 0, 2); break;
		case OpCode::LEN: writeAD(image.text, 0, Bc::LEN, 0, 0); break;
		default: BMSX_UNREACHABLE();
		}
		writeAD(image.text, 1, Bc::MOV, 8, 0);
		writeAD(image.text, 2, Bc::HALT, 0, 0);
		writeAJ(image.text, 3, Bc::JMP, 0, -2);
		writeAD(image.text, 64, Bc::HALT, 0, 0);
		writeAJ(image.text, 65, Bc::JMP, 0, -2);
		image.constants = {std::string("field"), std::string("length result")};
		image.functions = {{.firstWord=0, .wordCount=4, .maxStack=16}, {.firstWord=64, .wordCount=2}};
		image.exceptionFunctionIndex = 1;
	}
};

struct Machine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	Machine(const Program& program, bool scalar)
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, program.image)),
		memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes),
		irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0});
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		else cpu.prepareSystemNativeCode();
#endif
	}
	Value bindHandler(u32 word) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[2], rom.textAddress + word * INSTRUCTION_BYTES);
		const auto closure = valueClosure(cpu.activeThread()->currentFrame->closureAddress());
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], rom.textAddress);
		return closure;
	}
};

void parity(Machine& generated, Machine& scalar, int grant) {
	test::runFixedOffer(generated.cpu, scalar.cpu, grant);
	const auto g = generated.cpu.captureRuntimeState(), s = scalar.cpu.captureRuntimeState();
	require(test::samePublishedCpuState(g, s) && g.epcWord == s.epcWord && g.luaFaultReasonWord == s.luaFaultReasonWord && g.lastPc == s.lastPc
		&& test::sameLanguageRam(generated.cpu, scalar.cpu), "native and scalar table semantics preserve the same guest state");
}

void rawKeysAndReadForwarding() {
	for (Value key : {valueNil(), valueFloatBits(0xffa01234u)}) for (bool invalidForward : {false, true}) {
		Program program(OpCode::GETT);
		Machine generated(program, false), scalar(program, true);
		for (auto* m : {&generated, &scalar}) {
			auto root = m->cpu.createTable(0, 1), meta = m->cpu.createTable(0, 1);
			if (invalidForward) meta.setStringKey(m->cpu.stringPool().intern("__index"), valueBool(false));
			root.setMetatableAddress(meta.address());
			auto r = m->cpu.activeThread()->currentFrame->registers;
			r.set(0, valueTable(root.address())); r.set(1, key); r.set(8, valueInteger(57));
		}
		parity(generated, scalar, 1);
		require(generated.cpu.instructionBudgetRemaining == 1 - cycles(OpCode::GETT), "an inadmissible raw key pays only the issued opcode");
		if (invalidForward) {
			require(generated.cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_INDEX_NON_TABLE
				&& generated.cpu.readEpcWord() == generated.rom.textAddress && valueIsTable(generated.cpu.readFrameRegister(0, 0)),
				"a nonnil, nonindexable forwarding value faults at the original read");
		} else {
			require(generated.cpu.readCauseWord() == 0 && isNil(generated.cpu.readFrameRegister(0, 0))
				&& generated.cpu.readFrameRegister(0, 8) == valueInteger(57), "ordinary nil and NaN keys miss without executing a later instruction");
		}
	}
}

void rawBuiltinsDistinguishExplicitKeysFromMissingArguments() {
	for (const auto id : {BuiltinFunctionId::RawGet, BuiltinFunctionId::RawSet}) {
		for (const Value key : {valueNil(), valueFloatBits(0xffa01234u)}) for (bool supplied : {false, true}) {
			Program program(OpCode::CALL);
			Machine generated(program, false), scalar(program, true);
			const bool write = id == BuiltinFunctionId::RawSet;
			for (auto* m : {&generated, &scalar}) {
				auto root = m->cpu.createTable(0, 1), meta = m->cpu.createTable(0, 1);
				meta.setStringKey(m->cpu.stringPool().intern(write ? "__newindex" : "__index"), m->cpu.createBuiltinFunction(BuiltinFunctionId::Error));
				root.setMetatableAddress(meta.address());
				auto* frame = m->cpu.activeThread()->currentFrame;
				frame->registers.set(0, m->cpu.createBuiltinFunction(id)); frame->registers.set(1, valueTable(root.address()));
				frame->registers.set(2, key); frame->registers.set(3, valueNil());
				frame->setTop((write ? 3 : 2) + supplied);
			}
			parity(generated, scalar, 1);
			if (supplied && !write) {
				require(generated.cpu.readCauseWord() == 0 && isNil(generated.cpu.readFrameRegister(0, 0)),
					"rawget of explicit nil or NaN misses without invoking __index");
			} else {
				const u32 reason = !supplied ? LUA_FAULT_REASON_INVALID_ARGUMENT : valueIsNaN(key) ? LUA_FAULT_REASON_INDEX_NAN : LUA_FAULT_REASON_INDEX_NIL;
				require(generated.cpu.readLuaFaultReasonWord() == reason && generated.cpu.readEpcWord() == generated.rom.textAddress,
					"missing and explicitly invalid arguments fault from their own raw CALL contract, not __newindex");
			}
		}
	}
}

void stringForwardingUsesTheLibraryAndStopsOnCycles() {
	constexpr u32 install = 72;
	Program program(OpCode::GETT);
	writeABC(program.image.text, install, Bc::CALL, 12, 2, 1);
	writeAD(program.image.text, install+1, Bc::HALT, 0, 0);
	writeAJ(program.image.text, install+2, Bc::JMP, 0, -2);
	program.image.functions.push_back({.firstWord=install, .wordCount=3, .maxStack=16});
	Machine generated(program, false), scalar(program, true);
	for (auto* m : {&generated, &scalar}) {
		auto& cpu = m->cpu;
		auto root = cpu.createTable(0, 1), meta = cpu.createTable(0, 1), methods = cpu.createTable(0, 1), methodsMeta = cpu.createTable(0, 1);
		const auto index = cpu.stringPool().intern("__index");
		const Value forwarded = valueString(cpu.stringPool().intern("proxy"));
		meta.setStringKey(index, forwarded); root.setMetatableAddress(meta.address());
		methodsMeta.setStringKey(index, cpu.createBuiltinFunction(BuiltinFunctionId::Type)); methods.setMetatableAddress(methodsMeta.address());
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[2], m->rom.textAddress + install * INSTRUCTION_BYTES);
		auto r = cpu.activeThread()->currentFrame->registers;
		r.set(12, cpu.createBuiltinFunction(BuiltinFunctionId::SetStringIndex)); r.set(13, valueTable(methods.address()));
		cpu.runUntilDepth(0, 1);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
		r.set(0, valueTable(root.address())); r.set(1, valueNil()); r.set(2, forwarded);
		r.set(3, valueTable(methodsMeta.address())); r.set(4, valueTable(root.address()));
	}
	parity(generated, scalar, 1);
	const auto result = generated.cpu.readFrameRegister(0, 0);
	require(valueIsString(result) && generated.cpu.stringPool().toString(asStringId(result)) == "table"
		&& generated.cpu.instructionBudgetRemaining == 1 - cycles(OpCode::GETT) - 1,
		"a method on the string library receives the library as the reached table");
	for (auto* m : {&generated, &scalar}) {
		auto& cpu = m->cpu;
		auto r = cpu.activeThread()->currentFrame->registers;
		asTable(r.get(3), cpu.gcHeap()).setStringKey(cpu.stringPool().intern("__index"), r.get(2));
		r.set(0, r.get(4));
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
	}
	parity(generated, scalar, 1);
	require(generated.cpu.readLuaFaultReasonWord() == LUA_FAULT_REASON_METATABLE_LOOP
		&& generated.cpu.readEpcWord() == generated.rom.textAddress
		&& generated.cpu.instructionBudgetRemaining == 1 - cycles(OpCode::GETT),
		"a cyclic table-to-string lookup fails at the issuing read");
}

void tableValuedNewIndexAndOwnOverwrite() {
	for (const auto op : {OpCode::SETI, OpCode::SETFIELD, OpCode::SETT}) {
		Program program(op);
		writeAJ(program.image.text, 2, Bc::JMP, 0, -3);
	program.image.functions[0].wordCount = 3;
		Machine generated(program, false), scalar(program, true);
		for (auto* m : {&generated, &scalar}) {
			auto own = m->cpu.createTable(4, 2), holder = m->cpu.createTable(4, 2), meta = m->cpu.createTable(0, 1);
			const Value key = op == OpCode::SETI ? valueInteger(2) : valueString(m->cpu.stringPool().intern("field"));
			meta.setStringKey(m->cpu.stringPool().intern("__newindex"), valueTable(holder.address()));
			own.setMetatableAddress(meta.address());
			own.set(key, valueBool(false));
			auto r = m->cpu.activeThread()->currentFrame->registers;
			r.set(0, valueTable(own.address())); r.set(1, key); r.set(2, valueInteger(37));
			r.set(3, valueTable(holder.address())); r.set(8, valueInteger(57));
		}
		parity(generated, scalar, cycles(op) + cycles(OpCode::MOV) + cycles(OpCode::JMP));
		const auto read = [&](int slot) {
			return asTable(generated.cpu.readFrameRegister(0, slot), generated.cpu.gcHeap()).get(generated.cpu.readFrameRegister(0, 1));
		};
		require(read(0) == valueInteger(37) && isNil(read(3)) && generated.cpu.instructionBudgetRemaining == 0
			&& generated.cpu.readFrameRegister(0, 8) == generated.cpu.readFrameRegister(0, 0),
			"existing false is present: ordinary overwrite stays on its own Table");
		for (auto* m : {&generated, &scalar}) {
			auto own = asTable(m->cpu.readFrameRegister(0, 0), m->cpu.gcHeap());
			own.set(m->cpu.readFrameRegister(0, 1), valueNil());
			m->cpu.activeThread()->currentFrame->registers.set(8, valueInteger(57));
			m->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
		}
		parity(generated, scalar, 1);
		require(isNil(read(0)) && read(3) == valueInteger(37) && generated.cpu.instructionBudgetRemaining == 1 - cycles(op)
			&& generated.cpu.readFrameRegister(0, 8) == valueInteger(57), "after deleting the own entry, the same site writes the live holder and charges its visit");
	}
}

void fixedFieldAssignmentReusesTheTerminalProof() {
	Program program(OpCode::SETFIELD);
	writeAJ(program.image.text, 2, Bc::JMP, 0, -3);
	program.image.functions[0].wordCount = 3;
	Machine generated(program, false), scalar(program, true);
	for (auto* m : {&generated, &scalar}) {
		auto& cpu = m->cpu;
		auto& strings = cpu.stringPool();
		const auto field = *strings.find("field"), newIndex = strings.intern("__newindex");
		auto own = cpu.createTable(1, 2), holder = cpu.createTable(1, 2);
		auto meta = cpu.createTable(0, 1), holderMeta = cpu.createTable(0, 2);
		meta.setStringKey(newIndex, valueTable(holder.address()));
		holderMeta.setStringKey(strings.intern("unrelated method"), valueBool(false));
		own.setMetatableAddress(meta.address());
		holder.setMetatableAddress(holderMeta.address());
		own.setStringKey(field, valueBool(false));
		holder.setInteger(1, valueInteger(61));
		const auto home = holder.beginStringProbe(field).node;
		for (int i = 0; i < 64; ++i) {
			const auto collider = strings.intern("terminal collision " + std::to_string(i));
			if (holder.beginStringProbe(collider).node != home) continue;
			holder.setStringKey(collider, valueInteger(27));
			break;
		}
		auto registers = cpu.activeThread()->currentFrame->registers;
		registers.set(0, valueTable(own.address()));
		registers.set(3, valueTable(holder.address()));
		registers.set(4, valueTable(holderMeta.address()));
	}
	const auto assign = [&](Value value) {
		for (auto* m : {&generated, &scalar}) {
			auto& cpu = m->cpu;
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, m->rom.functionAddresses[0], m->rom.textAddress);
			auto registers = cpu.activeThread()->currentFrame->registers;
			registers.set(2, value); registers.set(8, valueInteger(57));
		}
		parity(generated, scalar, cycles(OpCode::SETFIELD) + cycles(OpCode::MOV) + cycles(OpCode::JMP));
		const auto& cpu = generated.cpu;
		const u32 jump = generated.rom.textAddress + (program.next + 1) * INSTRUCTION_BYTES;
		require(cpu.instructionBudgetRemaining == 0 && cpu.readCurrentInstructionPc() == jump && cpu.lastPc == jump
			&& cpu.readFramePc(0) == generated.rom.textAddress
			&& cpu.readFrameRegister(0, 8) == cpu.readFrameRegister(0, 0),
			"the store and completed suffix charge exactly one own or inherited assignment");
	};
	auto& cpu = generated.cpu;
	const auto field = *cpu.stringPool().find("field");
	auto own = asTable(cpu.readFrameRegister(0, 0), cpu.gcHeap());
	auto holder = asTable(cpu.readFrameRegister(0, 3), cpu.gcHeap());
	const Value negativeZero = valueFloatBits(0x80000000u), rawNaN = valueFloatBits(0xffc01234u);
	assign(negativeZero);
	require(own.getStringKey(field) == negativeZero
		&& isNil(holder.getStringKey(field)), "a present false field never forwards");
	assign(valueBool(false));
	require(valueTag(own.getStringKey(field)) == ValueTag::False,
		"the warmed own slot accepts the next exact tagged value");

	for (auto* m : {&generated, &scalar})
		asTable(m->cpu.readFrameRegister(0, 0), m->cpu.gcHeap()).setStringKey(field, valueNil());
	assign(negativeZero);
	require(isNil(own.getStringKey(field)) && holder.getStringKey(field) == negativeZero,
		"a forwarded assignment updates the holder, not the receiver");
	assign(valueNil());
	require(isNil(holder.getStringKey(field)) && holder.getInteger(1) == valueInteger(61),
		"the terminal delete writes nil without disturbing the holder's array");
	assign(valueBool(false));
	require(valueTag(holder.getStringKey(field)) == ValueTag::False,
		"the next forwarded write restores the terminal tombstone");

	for (auto* m : {&generated, &scalar}) {
		auto& lane = m->cpu;
		asTable(lane.readFrameRegister(0, 4), lane.gcHeap())
			.setStringKey(lane.stringPool().intern("__newindex"), lane.readFrameRegister(0, 0));
	}
	assign(rawNaN);
	require(holder.getStringKey(field) == rawNaN && isNil(own.getStringKey(field)),
		"a live false terminal slot takes precedence over its own redirect and preserves the original raw Float");
}

void coldFieldAssignmentPublishesItsFrontierOnce() {
	constexpr u32 handler = 72;
	Program program(OpCode::SETFIELD);
	program.next = 2;
	writeASD(program.image.text, 0, Bc::KSMI, 10, 1);
	writeABC(program.image.text, 1, Bc::SETFIELD, 0, 0, 2);
	writeAD(program.image.text, 2, Bc::MOV, 8, 0);
	writeAD(program.image.text, 3, Bc::HALT, 0, 0);
	writeAJ(program.image.text, 4, Bc::JMP, 0, -2);
	program.image.functions[0].wordCount = 5;
	writeABC(program.image.text, handler, Bc::SETI, 0, 1, 2);
	writeAD(program.image.text, handler + 1, Bc::RET, 0, 1);
	program.image.functions.push_back({.firstWord=handler, .wordCount=2, .numParams=3, .maxStack=8});
	Machine machine(program, true); // Skip precompilation; enter ordinary scalar dispatch.
	auto& cpu = machine.cpu;
	cpu.setExecutionHook({});
	cpu.luaHeap().setCollectionTarget(static_cast<u32>(cpu.luaHeap().capacity()));
	const Value method = machine.bindHandler(handler);
	auto root = cpu.createTable(1, 0);
	root.setInteger(1, valueInteger(17));
	const auto field = *cpu.stringPool().find("field");
	const unsigned storePc = machine.rom.textAddress + INSTRUCTION_BYTES;
	const unsigned successor = machine.rom.textAddress + program.next * INSTRUCTION_BYTES;
	const int throughStore = cycles(OpCode::KSMI) + cycles(OpCode::SETFIELD);
	const auto start = [&](Value value) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine.rom.functionAddresses[0], machine.rom.textAddress);
		auto* frame = cpu.activeThread()->currentFrame;
		frame->registers.set(0, valueTable(root.address()));
		frame->registers.set(2, value);
		frame->registers.set(8, valueInteger(57));
		frame->setTop(9);
	};

	start(valueBool(false));
	require(cpu.runUntilDepth(0, throughStore) == RunResult::Yielded && cpu.instructionBudgetRemaining == 0
		&& cpu.readCurrentInstructionPc() == storePc && cpu.lastPc == storePc
		&& cpu.readFramePc(0) == successor
		&& cpu.readFrameRegister(0, 8) == valueInteger(57) && cpu.readFrameRegister(0, 10) == valueInteger(1),
		"cold insertion retires the store, not the unexecuted suffix");
	require(valueTag(root.getStringKey(field)) == ValueTag::False && root.getInteger(1) == valueInteger(17),
		"the first own insertion stores the field without touching the array element");
	const u32 storage = root.hashAddress();
	auto meta = cpu.createTable(0, 1);
	meta.setStringKey(cpu.stringPool().intern("__newindex"), method);
	root.setMetatableAddress(meta.address());
	start(valueInteger(29));
	require(cpu.runUntilDepth(0, throughStore) == RunResult::Yielded && cpu.instructionBudgetRemaining == 0
		&& root.hashAddress() == storage && root.getStringKey(field) == valueInteger(29)
		&& root.getInteger(1) == valueInteger(17), "the next store updates the own slot in place without a method call");

	root.setStringKey(field, valueNil());
	start(valueInteger(41));
	require(cpu.runUntilDepth(0, throughStore) == RunResult::Yielded,
		"a deleted own field dispatches to the current callable method");
	const auto* child = cpu.activeThread()->currentFrame;
	require(cpu.activeThread()->frameDepth() > 1u && cpu.readFramePc(static_cast<int>(cpu.activeThread()->frameDepth()) - 2) - INSTRUCTION_BYTES == storePc
		&& cpu.readFramePc(static_cast<int>(cpu.activeThread()->frameDepth()) - 2) == successor
		&& child->registers.get(0) == valueTable(root.address()) && child->registers.get(1) == valueString(field)
		&& child->registers.get(2) == valueInteger(41) && isNil(root.getStringKey(field)),
		"__newindex sees the exact caller frontier and original operands before any store commits");
	require(cpu.runUntilDepth(0, cycles(OpCode::SETI) + cycles(OpCode::RET) + cycles(OpCode::MOV)) == RunResult::Yielded
		&& cpu.getFrameDepth() == 1 && cpu.instructionBudgetRemaining == 0
		&& cpu.readFrameRegister(0, 8) == valueTable(root.address()) && cpu.readFramePc(0) == successor + INSTRUCTION_BYTES
		&& root.getInteger(1) == valueInteger(41) && isNil(root.getStringKey(field)),
		"the method and successor finish once without replaying the original assignment");
}

void callableNewIndexDiscardsAllResults() {
	constexpr u32 handler = 72;
	for (const Value key : {valueNil(), valueFloatBits(0xffa01234u)}) {
		Program program(OpCode::SETT);
		writeABC(program.image.text, handler, Bc::SETFIELD, 0, 0, 2);
		writeAD(program.image.text, handler+1, Bc::RET, 0, 3);
		program.image.functions.push_back({.firstWord=handler, .wordCount=2, .numParams=3, .maxStack=8});
		Machine generated(program, false), scalar(program, true);
		for (auto* m : {&generated, &scalar}) {
			const Value method = m->bindHandler(handler);
			auto root = m->cpu.createTable(0, 1), meta = m->cpu.createTable(0, 1);
			const auto field = m->cpu.stringPool().intern("field");
			root.setStringKey(field, valueBool(false));
			meta.setStringKey(m->cpu.stringPool().intern("__newindex"), method);
			root.setMetatableAddress(meta.address());
			auto* frame = m->cpu.activeThread()->currentFrame;
			frame->registers.set(0, valueTable(root.address())); frame->registers.set(1, key);
			frame->registers.set(2, valueInteger(73)); frame->registers.set(8, valueInteger(57));
			frame->setTop(static_cast<bmsx::i32>(11u));
		}
		parity(generated, scalar, 1);
		const auto* child = generated.cpu.activeThread()->currentFrame;
		require(generated.cpu.activeThread()->frameDepth() > 1u && generated.cpu.readFramePc(static_cast<int>(generated.cpu.activeThread()->frameDepth()) - 2) - INSTRUCTION_BYTES == generated.rom.textAddress
			&& child->registers.get(0) == generated.cpu.readFrameRegister(static_cast<int>(generated.cpu.activeThread()->frameDepth()) - 2, 0) && child->registers.get(1) == key
			&& child->registers.get(2) == valueInteger(73) && generated.cpu.instructionBudgetRemaining == 1 - cycles(OpCode::SETT),
			"the callback sees the original nil or raw NaN and starts a real three-argument activation");
		parity(generated, scalar, cycles(OpCode::SETFIELD) + cycles(OpCode::RET));
		const auto* caller = generated.cpu.activeThread()->currentFrame;
		const auto table = asTable(caller->registers.get(0), generated.cpu.gcHeap());
		require(generated.cpu.getFrameDepth() == 1 && generated.cpu.instructionBudgetRemaining == 0
			&& caller->registers.get(1) == key
			&& caller->registers.get(8) == valueInteger(57) && table.getStringKey(generated.cpu.stringPool().intern("field")) == valueInteger(73),
			"assignment returns no registers or receiving charge, while the handler's own mutation commits");
	}
}

void tableLengthAllowsOrdinaryMetamethodResult() {
	constexpr u32 handler = 72;
	Program program(OpCode::LEN);
	writeAD(program.image.text, handler, Bc::LOADK, 0, 1);
	writeAD(program.image.text, handler+1, Bc::RET, 0, 2);
	program.image.functions.push_back({.firstWord=handler, .wordCount=2, .numParams=2, .maxStack=4});
	Machine generated(program, false), scalar(program, true);
	for (auto* m : {&generated, &scalar}) {
		const Value method = m->bindHandler(handler);
		auto root = m->cpu.createTable(4, 0), meta = m->cpu.createTable(0, 1);
		meta.setStringKey(m->cpu.stringPool().intern("__len"), method);
		root.setInteger(1, valueInteger(27)); root.setMetatableAddress(meta.address());
		auto* frame = m->cpu.activeThread()->currentFrame;
		frame->registers.set(0, valueTable(root.address())); frame->registers.set(8, valueInteger(-1));
	}
	parity(generated, scalar, 1);
	const auto* child = generated.cpu.activeThread()->currentFrame;
	require(generated.cpu.activeThread()->frameDepth() > 1u && child->registers.get(0) == generated.cpu.readFrameRegister(static_cast<int>(generated.cpu.activeThread()->frameDepth()) - 2, 0) && child->registers.get(1) == child->registers.get(0)
		&& generated.cpu.instructionBudgetRemaining == 1 - cycles(OpCode::LEN),
		"table LEN calls its method with both receiver operands and no raw length probes");
	parity(generated, scalar, cycles(OpCode::LOADK) + cycles(OpCode::RET) + cycles(OpCode::MOV) + cycles(OpCode::HALT));
	const auto result = generated.cpu.readFrameRegister(0, 8);
	require(generated.cpu.instructionBudgetRemaining == 0 && valueIsString(result)
		&& generated.cpu.stringPool().toString(asStringId(result)) == "length result"
		&& generated.cpu.lastPc == generated.rom.textAddress + (program.next + 1) * INSTRUCTION_BYTES,
		"the completed continuation preserves the actual non-integer length result and pays its HALT");
}
// A comparison answered by a method selects its caller's arm when the method
// returns: the caller is suspended below the handler at that moment.
void comparisonMethodSelectsTheCallersArm() {
	constexpr u32 handler = 72;
	for (const bool expected : {true, false}) for (const bool answer : {true, false}) {
		Program program(OpCode::LEN);
		writeABC(program.image.text, 0, comparisonBc(BC_COMPARE_FIRST_VV, OpCode::LT, expected), 0, 0, 1);
		writeAD(program.image.text, 1, Bc::KBOOL, 8, 1);
		writeAD(program.image.text, handler, Bc::KBOOL, 0, answer ? 1 : 0);
		writeAD(program.image.text, handler+1, Bc::RET, 0, 2);
		program.image.functions.push_back({.firstWord=handler, .wordCount=2, .numParams=2, .maxStack=4});
		Machine generated(program, false), scalar(program, true);
		for (auto* m : {&generated, &scalar}) {
			const Value method = m->bindHandler(handler);
			auto left = m->cpu.createTable(0, 0), right = m->cpu.createTable(0, 0), meta = m->cpu.createTable(0, 1);
			meta.setStringKey(m->cpu.stringPool().intern("__lt"), method);
			left.setMetatableAddress(meta.address()); right.setMetatableAddress(meta.address());
			auto* frame = m->cpu.activeThread()->currentFrame;
			frame->registers.set(0, valueTable(left.address())); frame->registers.set(1, valueTable(right.address()));
			frame->registers.set(8, valueBool(false));
		}
		parity(generated, scalar, 64);
		for (auto* m : {&generated, &scalar})
			require(m->cpu.activeThread()->frameDepth() == 1 && m->cpu.readFrameRegister(0, 8) == valueBool(answer == expected),
				"a comparison method's answer executes or skips the caller's next instruction");
	}
}
} // namespace

int main() {
	try {
		rawKeysAndReadForwarding(); rawBuiltinsDistinguishExplicitKeysFromMissingArguments();
		stringForwardingUsesTheLibraryAndStopsOnCycles(); tableValuedNewIndexAndOwnOverwrite();
		fixedFieldAssignmentReusesTheTerminalProof();
		coldFieldAssignmentPublishesItsFrontierOnce();
		callableNewIndexDiscardsAllResults(); tableLengthAllowsOrdinaryMetamethodResult();
		comparisonMethodSelectsTheCallersArm();
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
	return 0;
}
