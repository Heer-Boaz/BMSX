#include <unordered_set>
#include "machine/cpu/jit/runtime/block.h"
#include "common/endian.h"
#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "machine/execution_address_space.h"
#include "machine/memory/memory.h"
#include "spec/blua32/builtin.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/memory_access_kind.h"
#include "spec/blua32/opcode.h"
#include "spec/bmsx/model.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/memory_map.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/bytecode_writer.h"
#include "support/ram_function.h"

#include <algorithm>
#include <chrono>
#include <iomanip>
#include <iostream>
#include <stdexcept>
#include <string_view>
#include "spec/blua32/machine_strings.h"

namespace {
using namespace bmsx;

enum class Workload { Registers, Tables, FieldMiss, FieldHitInheritedHome, FieldHitStableSlot, FieldHitAlternatingSlot, Builtin, Ram, Calls, CallsBacked, CallsArithmetic, CallsRamRecord, CodeWrites, Fractions, Comparisons, TableChurn, TableChurnLive, Globals, Upvalues, Varargs };
constexpr u32 RAM_RECORD_ADDRESS = DYNAMIC_RAM_BASE + 0x18000;

test::Blua32TestImage program(Workload workload) {
	test::Blua32TestImage image;
	image.text.resize(9u * INSTRUCTION_BYTES);
	image.functions = {{.firstWord = 0, .wordCount = 9, .maxStack = 8}};
	auto& text = image.text;
	switch (workload) {
	case Workload::Registers:
		writeAD(text, 0, Bc::MOV, 4, 0);
		writeABC(text, 1, Bc::ADDVV, 0, 0, 1);
		writeABC(text, 2, Bc::BXORVV, 5, 4, 2);
		writeABC(text, 3, Bc::BANDVV, 0, 0, 3);
		writeABC(text, 4, Bc::SUBVV, 6, 5, 1);
		writeAD(text, 5, Bc::NOT, 7, 6);
		writeAJ(text, 6, Bc::JMPIFNOT, 7, -7);
		break;
	case Workload::FieldMiss:
		image.text.resize(4 * INSTRUCTION_BYTES);
		image.functions[0].wordCount = 4;
		image.constants = {std::string("field")};
		writeAD(text, 0, Bc::MOV, 6, 0);
		writeABC(text, 1, Bc::GETFIELD, 6, 6, 0);
		writeAD(text, 2, Bc::MOV, 7, 6);
		writeAJ(text, 3, Bc::JMP, 0, -4);
		break;
	case Workload::FieldHitInheritedHome:
	case Workload::FieldHitStableSlot:
	case Workload::FieldHitAlternatingSlot:
		image.text.resize(6 * INSTRUCTION_BYTES);
		image.functions[0].wordCount = 6;
		image.constants = {std::string("field")};
		writeABC(text, 0, Bc::GETFIELD, 6, 0, 0);
		writeABC(text, 1, Bc::BORVV, 7, 7, 6);
		writeAD(text, 2, Bc::MOV, 2, 0);
		writeAD(text, 3, Bc::MOV, 0, 1);
		writeAD(text, 4, Bc::MOV, 1, 2);
		writeAJ(text, 5, Bc::JMP, 0, -6);
		break;
	case Workload::Tables:
		image.constants = {std::string("field")};
		writeABC(text, 0, Bc::GETFIELD, 5, 0, 0);
		writeABC(text, 1, Bc::ADDVV, 5, 5, 1);
		writeABC(text, 2, Bc::SETFIELD, 0, 0, 5);
		writeABC(text, 3, Bc::GETT, 6, 0, 2);
		writeABC(text, 4, Bc::SETI, 0, 1, 5);
		writeAD(text, 5, Bc::LEN, 7, 0);
		writeAJ(text, 6, Bc::JMP, 0, -7);
		break;
	case Workload::TableChurn:
	case Workload::TableChurnLive:
		image.constants = {std::string("field")};
		writeABC(text, 0, Bc::NEWT, 0, 1, 1);
		writeABC(text, 1, Bc::SETFIELD, 0, 0, 1);
		writeABC(text, 2, Bc::GETFIELD, 5, 0, 0);
		writeABC(text, 3, Bc::ADDVV, 5, 5, 2);
		writeABC(text, 4, Bc::SETI, 0, 1, 5);
		writeABC(text, 5, Bc::GETI, 6, 0, 1);
		writeAJ(text, 6, Bc::JMP, 0, -7);
		break;
	case Workload::Builtin:
		writeAD(text, 0, Bc::MOV, 4, 0);
		writeAD(text, 1, Bc::MOV, 5, 1);
		writeAD(text, 2, Bc::MOV, 6, 2);
		writeABC(text, 3, Bc::CALL, 4, encodeFixedValueCount(2), 2);
		writeAD(text, 4, Bc::MOV, 7, 4);
		writeAJ(text, 5, Bc::JMP, 0, -6);
		break;
	case Workload::Ram:
		writeABC(text, 0, Bc::LDU32, 0, 1, 0);
		writeABC(text, 1, Bc::ADDVV, 0, 0, 2);
		writeABC(text, 2, Bc::STU32, 0, 1, 0);
		writeABC(text, 3, Bc::BANDVV, 0, 0, 3);
		writeAJ(text, 4, Bc::JMP, 0, -5);
		break;
	case Workload::Calls:
	case Workload::CallsBacked:
	case Workload::CallsArithmetic:
	case Workload::CallsRamRecord: {
		const bool arithmetic = workload == Workload::CallsArithmetic;
		if (arithmetic) text.resize(40u * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc::CLOSURE, 0, 0);
		writeAD(text, 1, Bc::MOV, 4, 0);
		writeAD(text, 2, Bc::MOV, 4, 0);
		writeABC(text, 3, Bc::CALL, 4, encodeFixedValueCount(0), 2);
		writeAD(text, 4, Bc::MOV, 6, 4);
		writeAJ(text, 5, Bc::JMP, 0, -4);
		writeAD(text, 6, Bc::KSMI, 0, 1);
		if (arithmetic) {
			for (u32 word = 7; word < 39; ++word) writeABC(text, word, Bc::ADDVV, 0, 0, 0);
		}
		writeAD(text, arithmetic ? 39 : 7, Bc::RET, 0, 2);
		image.functions = {{.firstWord = 0, .wordCount = 6, .maxStack = 8}, {.firstWord = 6, .wordCount = arithmetic ? 34u : 2u}};
		image.closureRelocations = {{0, workload == Workload::CallsRamRecord
			? RAM_RECORD_ADDRESS : test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
		break;
	}
	case Workload::CodeWrites:
		writeABC(text, 0, Bc::STU32, 0, 1, 0);
		writeAD(text, 1, Bc::KSMI, 6, 1);
		writeABC(text, 2, Bc::BXORVV, 0, 0, 4);
		writeABC(text, 3, Bc::ADDVV, 7, 6, 2);
		writeAJ(text, 4, Bc::JMP, 0, -5);
		writeAD(text, 8, Bc::KSMI, 6, 0);
		break;
	case Workload::Fractions:
		writeAD(text, 0, Bc::MOV, 4, 0);
		writeABC(text, 1, Bc::ADDVV, 0, 0, 1);
		writeABC(text, 2, Bc::MULVV, 0, 0, 2);
		writeABC(text, 3, Bc::SUBVV, 5, 4, 3);
		writeABC(text, 4, Bc::DIVVV, 6, 5, 2);
		writeAJ(text, 5, Bc::JMP, 0, -6);
		break;
	case Workload::Comparisons:
		text.resize(12u * INSTRUCTION_BYTES);
		image.functions[0].wordCount = 12;
		writeABC(text, 0, Bc::ADDVV, 0, 0, 1);
		writeABC(text, 1, Bc::BANDVV, 0, 0, 3);
		writeABC(text, 2, Bc::NLTVV, 0, 0, 2);
		writeAJ(text, 3, Bc::JMP, 0, 1);
		writeAD(text, 4, Bc::MOV, 5, 0);
		writeABC(text, 5, Bc::LEVV, 0, 0, 2);
		writeAJ(text, 6, Bc::JMP, 0, 1);
		writeAD(text, 7, Bc::MOV, 6, 0);
		writeABC(text, 8, Bc::NEVV, 0, 0, 2);
		writeAJ(text, 9, Bc::JMP, 0, 1);
		writeAD(text, 10, Bc::MOV, 7, 0);
		writeAJ(text, 11, Bc::JMP, 0, -12);
		break;
	case Workload::Globals:
		image.globalNames = {"value"}; image.systemGlobalNames = {"value"}; image.constants = {11};
		writeAD(text, 0, Bc::GETGL, 0, 0);
		writeABC(text, 1, Bc::ADDVV, 0, 0, 1);
		writeAD(text, 2, Bc::SETGL, 0, 0);
		writeAD(text, 3, Bc::GETSGL, 2, 0);
		writeABC(text, 4, Bc::ADDVV, 2, 2, 3);
		writeAD(text, 5, Bc::SETSGL, 2, 0);
		writeAD(text, 6, Bc::LOADKR, 4, 5);
		writeAD(text, 7, Bc::LOADNIL, 6, 2);
		writeAJ(text, 8, Bc::JMP, 0, -9);
		break;
	case Workload::Upvalues:
	case Workload::Varargs: {
		const bool captures = workload == Workload::Upvalues;
		text.resize(11u * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc::CLOSURE, 0, 0);
		writeAD(text, 1, Bc::MOV, 4, 0);
		const u32 call = captures ? 2u : 5u;
		if (!captures) {
			for (u32 argument = 1; argument <= 3; ++argument) {
				writeAD(text, 1 + argument, Bc::MOV, 4 + argument, argument);
			}
		}
		writeABC(text, call, Bc::CALL, 4, encodeFixedValueCount(captures ? 0 : 3), 2);
		writeAJ(text, call + 1, Bc::JMP, 0, captures ? -3 : -6);
		const u32 callee = call + 2;
		if (captures) {
			writeAD(text, callee, Bc::KSMI, 1, 1);
			writeAD(text, callee + 1, Bc::GETUP, 0, 0);
			writeABC(text, callee + 2, Bc::ADDVV, 0, 0, 1);
			writeAD(text, callee + 3, Bc::SETUP, 0, 0);
			writeAD(text, callee + 4, Bc::GETUP, 2, 0);
			writeAD(text, callee + 5, Bc::RET, 2, 2);
		} else {
			writeAD(text, callee, Bc::VARARG, 0, 6);
			writeAD(text, callee + 1, Bc::VARARG, 0, 0);
			writeABC(text, callee + 2, Bc::ADDVV, 0, 0, 1);
			writeAD(text, callee + 3, Bc::RET, 0, 2);
		}
		image.functions = {{.firstWord = 0, .wordCount = call + 2, .maxStack = 8},
			{.firstWord = callee, .wordCount = captures ? 6u : 4u, .maxStack = 5, .isVararg = !captures, .staticClosure = !captures,
				.upvalues = captures ? std::vector<Blua32UpvalueRecord>{{true, 1}} : std::vector<Blua32UpvalueRecord>{}}};
		image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
		break;
	}
	}
	return image;
}

void measure(Workload workload, const char* name, int grant, int round, bool fullyBacked, int fieldNodes = 0) {
	const auto image = program(workload);
	// Code writes run in RAM: the startup returns the RAM function's closure for a host call.
	const u32 codeAddress = DYNAMIC_RAM_BASE + 0x1000;
	const u32 codeRecord = codeAddress + static_cast<u32>(image.text.size());
	auto rom = test::encodeBlua32TestRom(RomImageDomain::System,
		workload == Workload::CodeWrites ? test::ramFunctionHostImage(codeRecord) : image);
	if (fullyBacked || workload == Workload::CallsBacked || workload == Workload::CallsRamRecord) {
		// The same program with a fully backed final page complements the ROM-tail case.
		rom.bytes.resize((rom.bytes.size() + MAPPED_PAGE_BYTE_MASK) & ~static_cast<size_t>(MAPPED_PAGE_BYTE_MASK));
	}
	Memory memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	cpu.reset();
	ValueSpan registers = cpu.activeThread()->currentFrame->registers;
	registers.set(0, valueInteger(1)); registers.set(1, valueInteger(3));
	registers.set(2, valueInteger(7)); registers.set(3, valueInteger(65535));
	std::optional<TableRecord> retained;
	if (workload == Workload::Globals) {
		cpu.setGlobalByKey(cpu.stringPool().intern("value"), valueInteger(1));
		cpu.setSystemGlobalByKey(cpu.stringPool().intern("value"), valueInteger(1)); registers.set(5, valueInteger(0));
	}
	if (workload == Workload::TableChurnLive) {
		retained = cpu.createTable(4096, 0);
		cpu.setGlobalByKey(cpu.stringPool().intern("retained"), valueTable(retained->address()));
		const auto field = cpu.stringPool().intern("field");
		for (int index = 1; index <= 4096; ++index) {
			auto child = cpu.createTable(1, 1);
			child.setInteger(1, valueInteger(index));
			child.setStringKey(field, valueInteger(index));
			retained->setInteger(index, valueTable(child.address()));
		}
	}
	if (workload == Workload::FieldMiss) {
		auto table = cpu.createTable(0, 64);
		registers.set(0, valueTable(table.address()));
		cpu.activeThread()->currentFrame->setTop(1);
		const auto field = cpu.stringPool().intern("field");
		const int home = table.beginStringProbe(field).node;
		for (int n = 0, added = 0; added < fieldNodes; ++n) {
			const auto key = cpu.stringPool().intern("field_" + std::to_string(n));
			if (table.beginStringProbe(key).node != home) continue;
			table.setStringKey(key, valueInteger(++added));
		}
		auto probe = table.beginStringProbe(field);
		if (table.advanceStringProbe(field, probe, 64) != static_cast<size_t>(fieldNodes) || !isNil(probe.value))
			throw std::runtime_error("Field miss must traverse the specified chain.");
		registers.set(7, valueBool(false));
	}
	const bool inherited = workload == Workload::FieldHitInheritedHome;
	const bool fieldHit = inherited || workload == Workload::FieldHitStableSlot || workload == Workload::FieldHitAlternatingSlot;
	if (fieldHit) {
		const auto field = cpu.stringPool().intern("field");
		int slots[2];
		for (int i = 0; i < 2; ++i) {
			const int capacity = inherited ? 0 : std::max(64, fieldNodes) * (i == 1 && workload == Workload::FieldHitAlternatingSlot ? 2 : 1);
			auto table = cpu.createTable(0, capacity);
			registers.set(i, valueTable(table.address()));
			cpu.activeThread()->currentFrame->setTop(i + 1);
			if (inherited) {
				auto meta = cpu.createTable(0, 1);
				table.setMetatableAddress(meta.address());
				auto parent = cpu.createTable(0, 1);
				meta.setStringKey(INDEX_KEY, valueTable(parent.address()));
				parent.setStringKey(field, valueInteger(i + 1));
				continue;
			}
			const auto home = table.beginStringProbe(field).node;
			// Insert the field as the first displaced node. Each subsequent
			// collision is inserted after home, leaving the field at the tail.
			for (int n = 0, added = 0; added < fieldNodes;) {
				if (added == 1) {
					slots[i] = table.setStringKey(field, valueInteger(i + 1));
				} else if (fieldNodes > 64) {
					// Arbitrary Integer and String keys share the hash. Construct
					// deep mixed-key chains without interning a large scratch pool.
					const auto key = valueInteger(n++);
					if ((hashCanonicalTableKey(key) & (capacity - 1u)) != static_cast<u32>(home)) continue;
					table.set(key, valueBool(false));
				} else {
					const auto key = cpu.stringPool().intern("field_" + std::to_string(n++));
					if (table.beginStringProbe(key).node != home) continue;
					table.setStringKey(key, valueBool(false));
				}
				++added;
			}
			auto probe = table.beginStringProbe(field);
			if (table.advanceStringProbe(field, probe, table.hashSlots()) != static_cast<size_t>(fieldNodes)
				|| probe.value != valueInteger(i + 1)) throw std::runtime_error("Expected the field at the specified depth.");
		}
		if (!inherited && ((slots[0] == slots[1]) != (workload == Workload::FieldHitStableSlot)))
			throw std::runtime_error("Unexpected aliasing of predicted field slots.");
		registers.set(7, valueInteger(0));
		cpu.activeThread()->currentFrame->setTop(8);
	}
	if (workload == Workload::Tables) {
		TableRecord table = cpu.createTable(8, 1);
		registers.set(0, valueTable(table.address()));
		for (int index = 1; index <= 8; ++index) table.setInteger(index, valueInteger(index));
		table.setStringKey(cpu.stringPool().intern("field"), valueInteger(1));
	} else if (workload == Workload::Builtin) {
		registers.set(0, cpu.createBuiltinFunction(BuiltinFunctionId::StringByte));
		registers.set(1, valueString(cpu.stringPool().intern(std::string(1024, 'x'))));
		registers.set(2, valueInteger(1024));
	} else if (workload == Workload::Ram) {
		registers.set(1, valueInteger(DYNAMIC_RAM_BASE + 0x100));
		registers.set(2, valueInteger(1));
		memory.writeMappedU32LE(DYNAMIC_RAM_BASE + 0x100, 1);
	} else if (workload == Workload::CallsRamRecord) {
		const auto& callee = image.functions[1];
		test::writeRamFunction(memory, RAM_RECORD_ADDRESS, RAM_RECORD_ADDRESS + BLUA32_FUNCTION_RECORD_SIZE,
			std::span<const u8>(image.text).subspan(callee.firstWord * INSTRUCTION_BYTES, callee.wordCount * INSTRUCTION_BYTES));
	} else if (workload == Workload::CodeWrites) {
		test::writeRamFunction(memory, codeRecord, codeAddress, image.text, {.maxStack = 8});
		test::enterFunction(cpu);
		registers = cpu.activeThread()->currentFrame->registers;
		registers.set(0, valueInteger(readLE32(image.text.data() + INSTRUCTION_BYTES)));
		registers.set(1, valueInteger(codeAddress + INSTRUCTION_BYTES));
		registers.set(2, valueInteger(7));
		registers.set(4, valueInteger(readLE32(image.text.data() + INSTRUCTION_BYTES)
			^ readLE32(image.text.data() + 8 * INSTRUCTION_BYTES)));
	} else if (workload == Workload::Fractions) {
		registers.set(0, valueFloat(0.125));
		registers.set(1, valueFloat(0.125));
		registers.set(2, valueFloat(0.5));
		registers.set(3, valueFloat(0.25));
	}
	// Keep the amount of baseline-weighted work constant when evaluating a uniform
	// instruction timing calibration. These work units are not retired instructions.
	const int cyclesPerWorkUnit = BASE_CYCLES[static_cast<size_t>(OpCode::MOV)];
	const int cycleGrant = grant * cyclesPerWorkUnit;
	const i64 measuredCycles = 2000000 * static_cast<i64>(cyclesPerWorkUnit);
	u32 codeOutcomes = 0;
	for (int warmup = 0; warmup < 64; ++warmup) {
		const auto result = cpu.run(cycleGrant);
		if (result != RunResult::Yielded || cpu.readCauseWord() != 0u) {
			std::cerr << "Invalid benchmark workload " << name << " cause=" << cpu.readCauseWord()
				<< " epc=" << cpu.readEpcWord() << " bus_address=" << memory.readIoU32(IO_SYS_BUS_FAULT_ADDR) << '\n';
			throw std::runtime_error("Benchmark must execute its workload, not an exception handler.");
		}
		if (workload == Workload::CodeWrites) {
			const Value value = cpu.readFrameRegister(0, 6);
			codeOutcomes |= value == valueInteger(0) ? 1u : 0u;
			codeOutcomes |= value == valueInteger(1) ? 2u : 0u;
		}
	}
	if (fieldHit && cpu.readFrameRegister(0, 7) != valueInteger(3))
		throw std::runtime_error("The same field read must have observed both receiver values.");
	if (workload == Workload::FieldMiss && !isNil(cpu.readFrameRegister(0, 7)))
		throw std::runtime_error("The field miss loop must have published its nil result.");
	if (workload == Workload::CodeWrites && codeOutcomes != 3u) {
		throw std::runtime_error("Executable RAM writes must change both the instruction and its observed result.");
	}
	if (workload == Workload::CallsRamRecord && cpu.readFrameRegister(0, 6) != valueInteger(1)) {
		throw std::runtime_error("RAM record calls must execute the callee and return its result.");
	}
	if (workload == Workload::CallsArithmetic && cpu.readFrameRegister(0, 6) != valueInteger(0)) {
		throw std::runtime_error("Arithmetic calls must execute the complete callee body and return its result.");
	}
	if (workload == Workload::Globals && (cpu.readFrameRegister(0, 4) != valueInteger(11)
		|| !isNil(cpu.readFrameRegister(0, 6)) || !isNil(cpu.readFrameRegister(0, 7)))) {
		throw std::runtime_error("Context workloads must perform dynamic constant reads and range fills.");
	}
	if ((workload == Workload::TableChurn || workload == Workload::TableChurnLive)
		&& cpu.readFrameRegister(0, 6) != valueInteger(10)) {
		throw std::runtime_error("Allocation workload must populate and read its new tables.");
	}
	i64 cycles = 0;
	const auto start = std::chrono::steady_clock::now();
	while (cycles < measuredCycles) {
		const int budget = static_cast<int>(std::min<i64>(cycleGrant, measuredCycles - cycles));
		if (cpu.run(budget) != RunResult::Yielded) throw std::runtime_error("Runnable CPU benchmark stopped.");
		cycles += budget - cpu.instructionBudgetRemaining;
	}
	const auto nanoseconds = std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now() - start).count();
	if (retained) {
		for (int index = 1; index <= 4096; ++index) {
			if (asTable(retained->getInteger(index), cpu.gcHeap()).getInteger(1) != valueInteger(index)) {
				throw std::runtime_error("Collection must preserve the entire retained graph.");
			}
		}
	}
	const double mhz = static_cast<double>(cycles) * 1000.0 / static_cast<double>(nanoseconds);
	size_t nativeBlocks = 0;
	size_t nativeCodeBytes = 0;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	std::unordered_set<const NativeCodeRegion*> regions;
	test::forEachPreparedCode(*cpu.activeThread()->currentFrame->executionImage, [&](const PreparedCode& code) {
		if (!code.native) return;
		for (auto* use = code.native->users; use; use = use->next) {
			const auto* region = use->region;
			if (regions.insert(region).second) nativeCodeBytes += region->codeBytes;
			if (const auto* block = code.compiledEntry(region->traceStartPc); block && block->region.get() == region) ++nativeBlocks;
		}
	});
	if (fullyBacked && (workload == Workload::Registers || workload == Workload::Fractions || workload == Workload::CallsArithmetic)
		&& !nativeBlocks) throw std::runtime_error("Backed arithmetic benchmarks must exercise native code.");
#endif
	std::cout << "[cpu-throughput] workload=" << name << " grant=" << cycleGrant
		<< " grant_work_units=" << grant << " round=" << round
		<< " active_cycles=" << cycles << " idle_cycles=0 wall_ms=" << static_cast<double>(nanoseconds) / 1000000.0
		<< " cycles_per_work_unit=" << cyclesPerWorkUnit
		<< " normalized_work_units=" << static_cast<double>(cycles) / cyclesPerWorkUnit
		<< " normalized_work_mhz=" << mhz / cyclesPerWorkUnit
		<< " rom_bytes=" << rom.bytes.size()
		<< " guest_mhz=" << mhz << " target_mhz=" << static_cast<double>(PSX_MACHINE_SPEC.cpuFreqHz) / 1000000.0
		<< " realtime=" << mhz * 1000000.0 / static_cast<double>(PSX_MACHINE_SPEC.cpuFreqHz)
		<< " last_pc=" << cpu.lastPc << " fully_backed=" << fullyBacked
		<< " native_blocks=" << nativeBlocks << " native_code_bytes=" << nativeCodeBytes << std::endl;
}
}

int main(int argc, char** argv) {
	bool fieldMisses = false, fieldHits = false, ramRecords = false, comparisons = false, allocations = false, fullyBacked = false, context = false;
	for (int argument = 1; argument < argc; ++argument) {
		const std::string_view option(argv[argument]);
		if (option == "--field-misses") fieldMisses = true;
		else if (option == "--field-hits") fieldHits = true;
		else if (option == "--ram-records") ramRecords = true;
		else if (option == "--comparisons") comparisons = true;
		else if (option == "--allocations") allocations = true;
		else if (option == "--fully-backed") fullyBacked = true;
		else if (option == "--context") context = true;
		else throw std::runtime_error("Expected --field-hits, --field-misses, --ram-records, --comparisons, --allocations, --context or --fully-backed.");
	}
	std::cout << std::fixed << std::setprecision(3);
	for (const int grant : {256, 4096}) for (int round = 0; round < 3; ++round) {
		if (fieldHits) {
			measure(Workload::FieldHitInheritedHome, "field-hit-inherited-home", grant, round, fullyBacked);
			measure(Workload::FieldHitStableSlot, "field-hit-stable-64", grant, round, fullyBacked, 64);
			measure(Workload::FieldHitAlternatingSlot, "field-hit-alternating-16", grant, round, fullyBacked, 16);
			measure(Workload::FieldHitAlternatingSlot, "field-hit-alternating-64", grant, round, fullyBacked, 64);
			measure(Workload::FieldHitAlternatingSlot, "field-hit-alternating-256", grant, round, fullyBacked, 256);
			continue;
		}
		if (fieldMisses) {
			measure(Workload::FieldMiss, "field-miss-1", grant, round, fullyBacked, 1);
			measure(Workload::FieldMiss, "field-miss-16", grant, round, fullyBacked, 16);
			measure(Workload::FieldMiss, "field-miss-64", grant, round, fullyBacked, 64);
			continue;
		}
		if (context) {
			measure(Workload::Globals, "globals", grant, round, fullyBacked);
			measure(Workload::Upvalues, "upvalues", grant, round, fullyBacked);
			measure(Workload::Varargs, "varargs", grant, round, fullyBacked);
			continue;
		}
		if (ramRecords) {
			measure(Workload::CallsRamRecord, "calls-ram-record", grant, round, fullyBacked);
			continue;
		}
		if (comparisons) {
			measure(Workload::Comparisons, "comparisons", grant, round, fullyBacked);
			continue;
		}
		if (allocations) {
			measure(Workload::TableChurn, "table-churn", grant, round, fullyBacked);
			measure(Workload::TableChurnLive, "table-churn-live", grant, round, fullyBacked);
			continue;
		}
		measure(Workload::Registers, "registers", grant, round, fullyBacked);
		measure(Workload::Tables, "tables", grant, round, fullyBacked);
		measure(Workload::Builtin, "builtin-byte", grant, round, fullyBacked);
		measure(Workload::Ram, "ram-words", grant, round, fullyBacked);
		measure(Workload::Calls, "calls", grant, round, fullyBacked);
		measure(Workload::CallsBacked, "calls-backed", grant, round, fullyBacked);
		measure(Workload::CallsArithmetic, "calls-arithmetic", grant, round, fullyBacked);
		measure(Workload::CodeWrites, "code-writes", grant, round, fullyBacked);
		measure(Workload::Fractions, "fractions", grant, round, fullyBacked);
	}
}
