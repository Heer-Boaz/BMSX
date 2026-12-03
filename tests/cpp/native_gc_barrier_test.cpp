#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/jit/compiler.h"
#include "machine/cpu/upvalue.h"
#include "machine/devices/irq/controller.h"
#include "machine/runtime/history/ram_history.h"
#include "spec/bmsx/model.h"

#include <array>
#include <cstring>
#include <iostream>
#include <numeric>
#include <stdexcept>
#include <vector>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

enum class Destination { Field, StringIndex, Array, IntegerIndex, Closed, Global, SystemGlobal };

bool isTable(Destination destination) { return destination <= Destination::IntegerIndex; }
bool isField(Destination destination) { return destination <= Destination::StringIndex; }
bool isGlobal(Destination destination) { return destination >= Destination::Global; }

struct Machine {
	Memory memory{MemoryInit{}, PSX_MACHINE_SPEC.ramBytes};
	IrqController irq{memory};
	ExecutionAddressSpace addresses{memory};
	CPU cpu{memory, irq, addresses};
	ValueSpan global{memory, 0x1000u, 0x1010u, 1};
	ValueSpan systemGlobal{memory, 0x1040u, 0x1050u, 1};
	ValueSlots registers{16}, constants{3};
	u32 table = 0, cell = 0, closure = 0, grandchild = 0;
	StringId key = 0;
	int prediction = -1;
	std::array<Value, 2> values{};
	Destination destination;

	Machine(Destination selected, GcPhase phase, bool weak, ValueTag tag) : destination(selected) {
		auto& heap = cpu.gcHeap();
		cpu.luaHeap().setCollectionTarget(cpu.luaHeap().capacity());
		key = cpu.stringPool().intern("native reference field");
		auto owner = cpu.createTable(2, 4);
		table = owner.address();
		prediction = owner.setStringKey(key, valueInteger(17));
		owner.setInteger(1, valueInteger(17));
		if (weak) {
			auto meta = cpu.createTable(0, 1);
			meta.setStringKey(cpu.stringPool().intern("__mode"), valueString(cpu.stringPool().intern("v")));
			owner.setMetatableAddress(meta.address());
		}
		std::array<u32, 1> cells{};
		closure = heap.budget.allocateClosureRecord(1, false, cells);
		cell = cells[0];
		ClosureRecord::initialize(memory, closure, {}, heap.white(), 1, false, false);
		ClosureRecord::setCaptureAddress(memory, closure, 0, cell);
		Upvalue::store(heap, cell, valueInteger(17));
		global.set(0, valueInteger(17)); systemGlobal.set(0, valueInteger(17));
		grandchild = cpu.createTable().address();
		for (size_t i = 0; i != values.size(); ++i) {
			switch (tag) {
			case ValueTag::Table: {
				auto child = cpu.createTable(1, 0);
				child.setInteger(1, valueTable(grandchild));
				values[i] = valueTable(child.address());
				break;
			}
			case ValueTag::Thread:
				values[i] = valueThread(cpu.luaHeap().allocateThreadRecord(0u));
				break;
			case ValueTag::Closure: {
				const u32 address = heap.budget.allocateClosureRecord(0, false, {});
				ClosureRecord::initialize(memory, address, {}, heap.white(), 0, false, false);
				values[i] = valueClosure(address);
				break;
			}
			case ValueTag::String:
				values[i] = valueString(cpu.stringPool().intern(i == 0 ? "first new String" : "second new String"));
				break;
			case ValueTag::Float: values[i] = valueFloatBits(i == 0 ? 0xffa12345u : 0x80000000u); break;
			default: values[i] = valueFromTag(tag, static_cast<u32>(31 + i)); break;
			}
			registers.set(i + 1u, values[i]); constants.set(i + 1u, values[i]);
		}
		constants.set(0, valueString(key));
		registers.set(0, valueTable(table));
		registers.set(3, isField(destination) ? valueString(key) : valueInteger(1));
		registers.set(12, valueInteger(0x3fc00000));
		memory.writeRamRecordByte(control(), static_cast<u8>(phase));
		memory.writeRamRecordByte(table + GC_COLOR_OFFSET, 3u);
		memory.writeRamRecordByte(cell + GC_COLOR_OFFSET, 3u);
		if (tag == ValueTag::String) cpu.stringPool().beginReachabilityEpoch();
	}

	u32 control() const { return cpu.heapAllocator().managementOffset() + HEAP_GC_CONTROL_OFFSET; }
	u8 color(u32 address) const { return memory.readRamRecordByte(address + GC_COLOR_OFFSET) & GC_COLOR_MASK; }
	u32 owner() const { return destination == Destination::Closed ? cell : table; }
	Value stored() {
		if (isGlobal(destination)) return (destination == Destination::Global ? global : systemGlobal).get(0);
		if (destination == Destination::Closed) return Upvalue::load(memory, cell);
		auto owner = TableRecord(cpu.gcHeap(), table);
		return isField(destination) ? owner.getStringKey(key) : owner.getInteger(1);
	}
	void scalarStore(Value value) {
		auto& heap = cpu.gcHeap();
		if (isGlobal(destination)) {
			(destination == Destination::Global ? global : systemGlobal).set(0, value);
			heap.markGlobalWrite(value);
		} else if (destination == Destination::Closed) Upvalue::store(heap, cell, value);
		else if (isField(destination)) TableRecord(heap, table).setStringKey(key, value);
		else TableRecord(heap, table).setInteger(1, value);
	}
};

DecodedInstruction row(OpCode op, u16 a = 0, i16 b = 0, i16 c = 0) {
	DecodedInstruction result{.a = a, .b = b, .c = c, .op = static_cast<u8>(op), .width = 1,
		.baseCycles = BASE_CYCLES[static_cast<u8>(op)]};
	return result;
}

struct Program {
	std::vector<DecodedInstruction> decoded;
	std::vector<NativeBlockInstruction> source;
	std::vector<std::unique_ptr<NativeBlock>> blocks;
	int charge = 0;
	Program(Machine& machine, bool known) {
		if (known) for (u16 i : {1u, 2u}) {
			decoded.push_back(row(OpCode::LOADK, i)); decoded.back().setBx(i);
		}
		for (u16 i = 4; i != 8; ++i) {
			decoded.push_back(row(OpCode::KSMI, i)); decoded.back().setSbx(11 + (i - 4) * 2);
		}
		decoded.push_back(row(OpCode::MOV, 8, 12, static_cast<i16>(ValueMoveKind::FloatFromBits)));
		for (i16 value : {1, 2}) {
			switch (machine.destination) {
			case Destination::Field:
				if (value == 2) {
					decoded.push_back(row(OpCode::MOV, 3, 0));
					decoded.push_back(row(OpCode::K0, 0));
				}
				decoded.push_back(row(OpCode::SETFIELD, value == 1 ? 0 : 3, 0, value));
				break;
			case Destination::StringIndex: case Destination::IntegerIndex:
				decoded.push_back(row(OpCode::SETT, 0, 3, value)); break;
			case Destination::Array: decoded.push_back(row(OpCode::SETI, 0, 1, value)); break;
			case Destination::Closed: decoded.push_back(row(OpCode::SETUP, value)); break;
			case Destination::Global: decoded.push_back(row(OpCode::SETGL, value)); break;
			case Destination::SystemGlobal: decoded.push_back(row(OpCode::SETSYS, value)); break;
			}
			if (isField(machine.destination)) decoded.back().tableCacheSlot() =
				machine.destination == Destination::Field && value == 2 ? -1 : machine.prediction;
		}
		if (machine.destination == Destination::Field) decoded.push_back(row(OpCode::MOV, 0, 3));
		decoded.push_back(row(OpCode::ADD, 9, 4, 5));
		decoded.push_back(row(OpCode::ADD, 9, 9, 6));
		decoded.push_back(row(OpCode::ADD, 9, 9, 7));
		decoded.push_back(row(OpCode::ADD, 8, 8, 8));
		decoded.push_back(row(OpCode::JMP)); decoded.back().setBx(0x2000u);
		for (size_t i = 0; i != decoded.size(); ++i) {
			source.push_back({&decoded[i], 0x1000u + static_cast<u32>(i) * INSTRUCTION_BYTES});
			charge += decoded[i].baseCycles;
		}
		const std::array runs{NativeBlockSource{source}};
		const std::array constants{NativeImageConstant{1, machine.values[0]}, NativeImageConstant{2, machine.values[1]}};
		blocks = NativeCompiler{}.compile(runs,
			NativeCodeBindings(machine.memory, machine.cpu.stringPool(), &machine.cpu), {},
			{.imageConstants = known ? std::span(constants) : std::span<const NativeImageConstant>{}});
		require(!blocks.empty() && std::ranges::all_of(blocks, [&](const auto& block) {
			return block->region == blocks.front()->region;
		}), "the two stores and live numeric suffix share one generated region");
	}
	void run(Machine& machine) {
		// Global banks use the public write port. Its first write on a clean
		// history page is intentionally semantic; exercise the subsequent
		// admitted native store after an ordinary same-value page write.
		if (isGlobal(machine.destination)) {
			machine.global.set(0, machine.global.get(0));
			machine.systemGlobal.set(0, machine.systemGlobal.get(0));
		}
		NativeBlockRunState state{.constants = machine.constants.view(), .heap = &machine.cpu.gcHeap(),
			.globalValues = &machine.global, .systemGlobalValues = &machine.systemGlobal,
			.remainingCycles = charge, .closure = machine.closure};
		const auto used = machine.cpu.luaHeap().usedBytes();
		const auto phase = machine.cpu.gcHeap().phase();
		const auto* exit = blocks.front()->run(machine.registers.view(), state);
		require(exit == &blocks.back()->terminal && state.remainingCycles == 0
			&& machine.registers.get(9) == valueInteger(56) && machine.registers.get(8) == valueFloat(3.0f),
			"both returning barriers preserve live Integer/Float values and execute the compiled suffix in the same grant");
		require(machine.cpu.luaHeap().usedBytes() == used && machine.cpu.gcHeap().phase() == phase,
			"the native barrier neither allocates nor advances the collector phase");
	}
};

void repeatedStores(Destination destination, GcPhase phase, bool known, bool weak, ValueTag tag) {
	Machine generated(destination, phase, weak, tag), scalar(destination, phase, weak, tag);
	Program program(generated, known);
	RamHistory archive;
	RamHistory::PageMap before, after;
	archive.capture(generated.memory, nullptr, before);
	const auto original = generated.memory.captureSaveState();
	program.run(generated);
	for (const Value value : scalar.values) scalar.scalarStore(value);
	require(generated.stored() == generated.values[1] && scalar.stored() == generated.values[1],
		"the second reference is the committed value");
	require(std::memcmp(generated.memory.ramData(), scalar.memory.ramData(), generated.memory.ramByteCount()) == 0,
		"native stores produce exactly the scalar payload, color, link, String mark and work-accounting bytes");
	const bool edge = valueTagHasGcEdge(tag);
	const bool forward = isGlobal(destination) || (phase == GcPhase::MarkAgain && !weak);
	if (!isGlobal(destination))
		require(generated.color(generated.owner()) == (edge && !forward ? 2u : 3u),
			"strong remark writes retain the black owner; first-pass and weak writes enqueue the owner once");
	if (edge && tag != ValueTag::String) {
		for (const Value value : generated.values)
			require(generated.cpu.gcHeap().isAlive(valuePayload(value)) == forward,
				"each new strong referent is marked even when its store shares an earlier history admission");
		require(!generated.cpu.gcHeap().isAlive(generated.grandchild),
			"the returning leaf enqueues direct referents without tracing their graph or unpublished roots");
	}
	if (tag == ValueTag::String)
		require(generated.memory.readRamRecordWord(generated.control() + GC_EPOCH_WORK) == (forward ? 2u : 0u)
			&& generated.cpu.stringPool().takeMarkWork() == 0,
			"both new String marks are credited into guest RAM before a checkpoint");
	archive.capture(generated.memory, &before, after);
	archive.restore(generated.memory, after, before);
	require(generated.memory.captureSaveState().ram == original.ram,
		"rewind restores all payload and collector metadata changed by both native writes");
	program.run(generated);
	require(std::memcmp(generated.memory.ramData(), scalar.memory.ramData(), generated.memory.ramByteCount()) == 0,
		"a repeated native grant after rewind reconstructs the same exact collector graph");
	generated.memory.ramWriteWatches().disarmHistoryWrites();
}

} // namespace

int main() {
	try {
		for (const auto destination : {Destination::Field, Destination::StringIndex, Destination::Array,
			Destination::IntegerIndex, Destination::Closed, Destination::Global, Destination::SystemGlobal}) {
			for (const auto phase : {GcPhase::Mark, GcPhase::MarkAgain}) for (const bool known : {false, true}) {
				repeatedStores(destination, phase, known, false, ValueTag::Table);
				if (isTable(destination)) repeatedStores(destination, phase, known, true, ValueTag::Table);
			}
		}
		for (const auto destination : {Destination::Field, Destination::Array, Destination::Closed, Destination::Global}) {
			for (const auto tag : {ValueTag::String, ValueTag::Closure, ValueTag::Thread,
				ValueTag::False, ValueTag::True, ValueTag::Integer, ValueTag::Float, ValueTag::BuiltinFunction})
				for (const bool known : {false, true}) repeatedStores(destination, GcPhase::MarkAgain, known, false, tag);
		}
		std::cout << "Native GC barrier tests passed\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
