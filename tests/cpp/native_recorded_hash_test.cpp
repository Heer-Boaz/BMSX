#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/compiler.h"
#include "machine/cpu/jit/ir/liveness.h"
#include "machine/cpu/jit/ir/region.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"

#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool ok, const char* message) {
	if (!ok) throw std::runtime_error(message);
}

// The block runner cannot dispatch the interpreter. Reaching the successor
// with its result proves both the store and the native continuation.
void recordedNewKey(CPU& cpu, Memory& memory) {
	const auto string = valueString(cpu.stringPool().intern("new field"));
	const auto object = valueTable(cpu.createTable().address());
	for (const Value key : {string, object, valueInteger(1)}) {
		for (const bool empty : {false, true}) {
			auto make = [&] {
				auto t = cpu.createTable(0, empty ? 0 : 1);
				if (!empty) t.setInteger(-19, valueInteger(41)); // force rehash on insertion
				return t;
			};
			auto t = make();
			ValueSlots regs(5);
			std::array rows{
				DecodedInstruction{.a = 3, .b = 0, .c = 1, .op = u8(OpCode::GETT)},
				DecodedInstruction{.a = 0, .b = 1, .c = 2, .op = u8(OpCode::SETT)},
				DecodedInstruction{.a = 4, .b = 0, .c = 1, .op = u8(OpCode::GETT)},
			};
			std::array<NativeBlockInstruction, 3> code;
			for (u32 i = 0; i < code.size(); ++i) {
				rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
				code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES};
				if (i != 2) code[i].observation.observeAbsent(valueTag(key), empty, true, false);
			}
			const std::array sources{NativeBlockSource{code}};
			const NativeCodeBindings bindings(memory, cpu.stringPool());
			const auto blocks = NativeCompiler{}.compile(sources, bindings, {}, {.link = NativeTraceLink::Interpreter});
			NativeBlockRunState state{.heap = &cpu.gcHeap()}; state.remainingCycles = 256;
			regs.set(0, valueTable(t.address())); regs.set(1, key); regs.set(2, object); regs.set(3, valueBool(true));
			require(blocks[0]->run(regs.view(), state) == &blocks[0]->terminal, "missing-key read, NEWREF, store and next load all continue natively");
			require(isNil(regs.get(3)) && regs.get(4) == object && t.get(key) == object
				&& (empty || t.getInteger(-19) == valueInteger(41)), "missing-key guard, rehash, new mapping and aliases");
			auto mt = cpu.createTable(); mt.setStringKey(cpu.stringPool().intern("__newindex"), valueTable(t.address()));
			auto changed = make(); changed.setMetatableAddress(mt.address());
			regs.set(0, valueTable(changed.address())); state.remainingCycles = 256;
			require(blocks[0]->run(regs.view(), state) != &blocks[0]->terminal && isNil(changed.get(key)),
				"an installed metamethod must not be bypassed by a stale absence proof");
		}
	}
}

void newReferenceConsumers(CPU& cpu, Memory& memory) {
	const auto key = valueString(cpu.gcHeap().newIndexKey);
	const auto object = valueTable(cpu.createTable().address());
	std::array rows{
		DecodedInstruction{.a = 0, .b = 1, .c = 2, .op = u8(OpCode::SETT)},
		DecodedInstruction{.a = 6, .b = 0, .c = 1, .op = u8(OpCode::GETT)},
		DecodedInstruction{.a = 2, .b = 3, .op = u8(OpCode::MOV)},
		DecodedInstruction{.a = 5, .b = 0, .c = 1, .op = u8(OpCode::GETT)},
		DecodedInstruction{.a = 0, .b = 1, .c = 4, .op = u8(OpCode::SETT)},
	};
	std::array<NativeBlockInstruction, rows.size()> code;
	for (u32 i = 0; i < rows.size(); ++i) {
		rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
		code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES};
	}
	code[0].observation.observeAbsent(ValueTag::String, true, true, false);
	const std::array sources{NativeBlockSource{std::span(code).first<3>()}, NativeBlockSource{std::span(code).last<2>()}};
	const NativeCompileSpecializations specs{.link = NativeTraceLink::Interpreter, .newIndexKey = cpu.gcHeap().newIndexKey};
	NativeIrRegion ir; NativeRegisterUses uses;
	ir.build(sources, uses, false, {}, specs);
	const auto& head = ir.blocks().front(); const auto& tail = ir.blocks().back();
	const auto def = head.instructions[0].newRef;
	require(def && std::holds_alternative<NativeMove>(head.instructions[1].operation), "the first read forwards the stored value");
	const auto& load = std::get<NativeReferencedSlot>(tail.instructions[0].operation);
	const auto& store = std::get<NativeReferencedSlot>(tail.instructions[1].operation);
	require(load.ref == def && !load.write && store.ref == def && store.write && load.home && load.home == store.home,
		"overwriting the source needs an HLOAD, not another lookup; a private edge carries the same address into HSTORE");
	const NativeCodeBindings bindings(memory, cpu.stringPool());
	const auto blocks = NativeCompiler{}.compile(sources, bindings, {}, specs);
	for (Value replacement : {valueNil(), valueBool(false)}) {
		auto mt = cpu.createTable(), t = cpu.createTable(); t.setMetatableAddress(mt.address());
		ValueSlots regs(7);
		regs.set(0, valueTable(mt.address())); regs.set(1, key); regs.set(2, object);
		regs.set(3, valueInteger(99)); regs.set(4, replacement);
		NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 256};
		const auto* ex = blocks[0]->run(regs.view(), state);
		require(ex->exit == NativeBlockExit::Continue && ex->nextPc == code.back().pc + INSTRUCTION_BYTES && regs.get(6) == object
			&& regs.get(5) == object && regs.get(2) == valueInteger(99) && mt.get(key) == replacement,
			"the physical HLOAD and HSTORE survive register changes and the private block transition");
		require(t.newIndexMetatable() == (isNil(replacement) ? 0u : mt.address()),
			"an HSTORE of nil removes __newindex; false is still a present method");
	}
}

void rehashInvalidatesAliasingReferences(CPU& cpu, Memory& memory) {
	std::array rows{
		DecodedInstruction{.a = 0, .b = 1, .c = 2, .op = u8(OpCode::SETT)},
		DecodedInstruction{.a = 3, .b = 4, .c = 5, .op = u8(OpCode::SETT)},
		DecodedInstruction{.a = 6, .b = 0, .c = 1, .op = u8(OpCode::GETT)},
	};
	std::array<NativeBlockInstruction, rows.size()> code;
	for (u32 i = 0; i < rows.size(); ++i) {
		rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
		code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES};
	}
	code[0].observation.observeAbsent(ValueTag::String, true, true, false);
	code[1].observation.observeAbsent(ValueTag::String, false, true, false);
	const std::array sources{NativeBlockSource{code}};
	const NativeCompileSpecializations specs{.link = NativeTraceLink::Interpreter, .newIndexKey = cpu.gcHeap().newIndexKey};
	NativeIrRegion ir; NativeRegisterUses uses; ir.build(sources, uses, false, {}, specs);
	const auto body = ir.blocks().front().instructions;
	require(body[0].newRef && body[1].newRef && body[0].newRef != body[1].newRef
		&& std::holds_alternative<NativeTableAccess>(body[2].operation), "a second NEWREF through a possible alias invalidates the first address");
	auto t = cpu.createTable();
	ValueSlots regs(7); regs.set(0, valueTable(t.address())); regs.set(3, regs.get(0));
	regs.set(1, valueString(cpu.stringPool().intern("first"))); regs.set(4, valueString(cpu.stringPool().intern("second")));
	regs.set(2, valueInteger(11)); regs.set(5, valueInteger(23));
	const NativeCodeBindings bindings(memory, cpu.stringPool());
	const auto blocks = NativeCompiler{}.compile(sources, bindings, {}, specs);
	NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 256};
	require(blocks[0]->run(regs.view(), state) == &blocks[0]->terminal && t.hashSlots() == 2 && regs.get(6) == regs.get(2)
		&& t.get(regs.get(4)) == regs.get(5), "the real rehash and the necessary fresh lookup both stay native");
}

void overwriteRespectsSnapshots(CPU& cpu, Memory& memory) {
	for (const bool guarded : {false, true}) {
		std::array rows{
			DecodedInstruction{.a = 0, .b = 1, .c = 2, .op = u8(OpCode::SETT)},
			guarded ? DecodedInstruction{.a = 5, .b = 4, .c = 0, .op = u8(OpCode::GETFIELD)}
				: DecodedInstruction{.a = 5, .b = 4, .op = u8(OpCode::MOV)},
			DecodedInstruction{.a = 0, .b = 1, .c = 3, .op = u8(OpCode::SETT)},
		};
		std::array<NativeBlockInstruction, rows.size()> code;
		for (u32 i = 0; i < rows.size(); ++i) {
			rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
			code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES};
		}
		code[0].observation.observeAbsent(ValueTag::String, true, true, false);
		const std::array sources{NativeBlockSource{code}};
		const NativeCompileSpecializations specs{.link = NativeTraceLink::Interpreter, .newIndexKey = cpu.gcHeap().newIndexKey};
		NativeIrRegion ir; NativeRegisterUses uses; ir.build(sources, uses, false, {}, specs);
		const auto& head = ir.blocks().front().instructions.front();
		require(head.newRef && (std::get<NativeReferencedSlot>(head.operation).elided == NativeReferencedSlot::Overwritten) == !guarded,
			"an overwritten HSTORE is dead only if no intervening guard can expose it");
		const NativeCodeBindings bindings(memory, cpu.stringPool());
		const auto blocks = NativeCompiler{}.compile(sources, bindings, {}, specs);
		ValueSlots regs(6), constants(1); auto t = cpu.createTable();
		const auto key = valueString(cpu.stringPool().intern("new field"));
		regs.set(0, valueTable(t.address())); regs.set(1, key); regs.set(2, valueInteger(7)); regs.set(3, valueInteger(10));
		regs.set(4, valueNil()); constants.set(0, key);
		NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap(), .remainingCycles = 256};
		const auto* exit = blocks.front()->run(regs.view(), state);
		require((exit == &blocks.front()->terminal) == !guarded && t.get(key) == valueInteger(guarded ? 7 : 10),
			"a side exit observes the first committed value; on the guard-free path only the replacement matters");
	}
}

// fwd_href_tnew: the second key is absent only if the first store
// cannot have used it. Replay with a formerly distinct input set to it.
void freshHashMiss(CPU& cpu, Memory& memory) {
	const auto first = valueString(cpu.stringPool().intern("first"));
	const auto second = valueString(cpu.stringPool().intern("second"));
	const std::array names{NativeImageConstant{0, first}, NativeImageConstant{1, second}};
	const NativeCompileSpecializations specs{.imageConstants = names, .link = NativeTraceLink::Interpreter,
		.newIndexKey = cpu.gcHeap().newIndexKey};
	for (const bool dynamic : {false, true}) {
		std::array rows{
			DecodedInstruction{.a = 0, .op = u8(OpCode::NEWT)},
			dynamic ? DecodedInstruction{.a = 0, .b = 3, .c = 1, .op = u8(OpCode::SETT)}
				: DecodedInstruction{.a = 0, .b = 0, .c = 1, .op = u8(OpCode::SETFIELD)},
			DecodedInstruction{.a = 0, .b = 1, .c = 2, .op = u8(OpCode::SETFIELD)},
		};
		std::array<NativeBlockInstruction, rows.size()> code;
		for (u32 i = 0; i < rows.size(); ++i) {
			rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
			code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES};
			if (i) code[i].observation.observeAbsent(ValueTag::String, i == 1, true, false);
		}
		const std::array sources{NativeBlockSource{code}};
		NativeIrRegion ir; NativeRegisterUses uses; ir.build(sources, uses, true, {}, specs);
		const auto defs = ir.newReferences();
		require(defs.size() == 2 && defs[0].guard.freshMiss && defs[1].guard.freshMiss == !dynamic,
			"distinct constant keys on a new table need no absence probe; a prior unknown key can conflict");
		const auto blocks = NativeCompiler{}.compile(sources, NativeCodeBindings(memory, cpu.stringPool(), &cpu), {}, specs);
		ValueSlots regs(4); regs.set(1, valueInteger(7)); regs.set(2, valueInteger(10)); regs.set(3, second);
		NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 256};
		const auto* exit = blocks.front()->run(regs.view(), state);
		const auto t = asTable(regs.get(0), cpu.gcHeap());
		require(dynamic ? (exit->currentPc == code.back().pc && exit->exit == NativeBlockExit::WriteField
				&& isNil(t.get(first)) && t.get(second) == valueInteger(7))
			: (exit->exit == NativeBlockExit::Continue && exit->nextPc == code.back().pc + INSTRUCTION_BYTES
				&& t.get(first) == valueInteger(7) && t.get(second) == valueInteger(10)),
			"a changed dynamic key leaves before duplicate insertion, both distinct proved keys continue natively");
	}
}

void lengthWithMetatable(CPU& cpu, Memory& memory) {
	auto t = cpu.createTable(1), mt = cpu.createTable();
	t.setInteger(1, valueInteger(7)); t.setMetatableAddress(mt.address());
	DecodedInstruction len{.a = 1, .b = 0, .op = u8(OpCode::LEN)};
	len.width = 1; len.baseCycles = BASE_CYCLES[len.op];
	const std::array code{NativeBlockInstruction{&len, 0x3000u}};
	const std::array sources{NativeBlockSource{code}};
	const auto blocks = NativeCompiler{}.compile(sources, NativeCodeBindings(memory, cpu.stringPool(), &cpu));
	ValueSlots regs(2); regs.set(0, valueTable(t.address()));
	NativeBlockRunState state{.heap = &cpu.gcHeap(), .remainingCycles = 256};
	require(blocks[0]->run(regs.view(), state)->exit == NativeBlockExit::Continue && regs.get(1) == valueInteger(1),
		"a metatable without __len still returns the raw border to native code");
	mt.setStringKey(cpu.gcHeap().lengthKey, valueBool(false));
	regs.set(1, valueInteger(99)); state.remainingCycles = 256;
	require(blocks[0]->run(regs.view(), state)->exit == NativeBlockExit::Length && regs.get(1) == valueInteger(99),
		"a real __len, even false, goes to method resolution without publishing a raw length");
}

void recordedFieldOperands(CPU& cpu, Memory& memory) {
	const std::array keys{cpu.stringPool().intern("x"), cpu.stringPool().intern("z"),
		cpu.stringPool().intern("y"), cpu.stringPool().intern("w")};
	auto a = cpu.createTable(0, 8), b = cpu.createTable(0, 8);
	for (int k = 0; k < 4; ++k) {
		a.setStringKey(keys[k], valueInteger(100 + k));
		b.setStringKey(keys[k], valueInteger(200 + k));
	}
	ValueSlots constants(keys.size()), regs(7);
	std::array<NativeImageConstant, 4> names;
	std::array<NativeRecordedHashSlot, 4> nodes;
	for (u16 i = 0; i < keys.size(); ++i) {
		const auto* node = a.stringNode(keys[i]);
		require(node && TableRecord::nodeValue(node) == valueInteger(100 + i), "record the actual node");
		const auto* base = memory.ramData() + (a.hashAddress() & RAM_RECORD_WORD_MASK);
		nodes[i] = {a.hashSlots(), u32(node - base) / HASH_NODE_BYTES};
		constants.set(i, valueString(keys[i]));
		names[i] = {i, constants.get(i)};
	}
	// R6 aliases R0 on this recording, not on the independent entry.
	std::array rows{
		DecodedInstruction{.a = 2, .b = 0, .c = 0, .op = u8(OpCode::GETFIELD)},
		DecodedInstruction{.a = 0, .b = 1, .c = 1, .op = u8(OpCode::SETFIELD)},
		DecodedInstruction{.a = 6, .b = 0, .op = u8(OpCode::MOV)},
		DecodedInstruction{.a = 3, .b = 6, .c = 2, .op = u8(OpCode::GETFIELD)},
		DecodedInstruction{.a = 4, .b = 0, .c = 3, .op = u8(OpCode::GETFIELD)},
	};
	constexpr std::array<u16, 5> observed{1, 2, 0, 3, 4};
	std::array<NativeBlockInstruction, rows.size()> code;
	int charge = 0, prefix = 0;
	for (u32 i = 0; i < rows.size(); ++i) {
		rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
		code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES, {observed[i]}};
		charge += rows[i].baseCycles;
		if (i < 3) prefix = charge;
	}
	const std::array sources{NativeBlockSource{std::span(code).first<3>()}, NativeBlockSource{std::span(code).last<2>()}};
	const NativeCompileSpecializations specs{.imageConstants = names, .link = NativeTraceLink::Interpreter, .hashSlots = nodes};
	const NativeCodeBindings bindings(memory, cpu.stringPool());
	const auto blocks = NativeCompiler{}.compile(sources, bindings, {}, specs);
	require(blocks.size() == 1, "only the head is independently callable");
	const auto atB = NativeCompiler{}.compile(std::span(sources).last<1>(), bindings, {}, specs);
	const auto stored = valueFloatBits(0x80000000u);
	NativeBlockRunState state{.constants = constants.view(), .heap = &cpu.gcHeap()};
	regs.set(0, valueTable(a.address())); regs.set(1, stored);
	state.remainingCycles = charge;
	require(blocks[0]->run(regs.view(), state)->nextPc == code.back().pc + INSTRUCTION_BYTES && state.remainingCycles == 0
		&& a.getStringKey(keys[1]) == stored && regs.get(2) == valueInteger(100)
		&& regs.get(3) == valueInteger(102) && regs.get(4) == valueInteger(103), "fixed slots across the paid edge");

	// Same geometry, different vector: an independent dispatch supplies its
	// own receiver. The other physical slot need not be its alias.
	regs.set(6, valueTable(b.address())); state.remainingCycles = charge - prefix;
	require(atB.front()->run(regs.view(), state) == &atB.front()->terminal && state.remainingCycles == 0
		&& regs.get(3) == valueInteger(202) && regs.get(4) == valueInteger(103), "entry must not conflate two receiver parameters");

	// The cold GC barrier returns to the very same native region. It
	// preserves the full-width vector and the stored object identity.
	memory.writeRamRecordByte(a.address() + GC_COLOR_OFFSET, 3u);
	regs.set(1, valueTable(b.address())); state.remainingCycles = charge;
	require(blocks[0]->run(regs.view(), state)->nextPc == code.back().pc + INSTRUCTION_BYTES && a.getStringKey(keys[1]) == valueTable(b.address())
		&& regs.get(4) == valueInteger(103), "a returning barrier must not truncate an address");
	regs.set(1, stored);

	// A positive grant admits the whole recorded group. A separate B
	// must not reuse its hash proof, even with the same physical registers.
	state.remainingCycles = 1;
	require(blocks[0]->run(regs.view(), state)->nextPc == code.back().pc + INSTRUCTION_BYTES && state.remainingCycles == 1 - charge, "debit the admitted group");
	auto small = cpu.createTable(0, 1);
	for (Value other : {valueNil(), valueTable(small.address())}) {
		regs.set(6, other); state.remainingCycles = 19;
		const auto* exit = atB.front()->run(regs.view(), state);
		require(exit->exit == NativeBlockExit::ScalarBoundary && exit->nextPc == code[3].pc && state.remainingCycles == 19,
			"an independent B resumes the untouched lookup for another receiver or hash extent");
	}

	// Equal extent is NOT a shape proof. A nil old value must still take
	// the language lookup, after the preceding store but before its own result.
	a.setStringKey(keys[2], valueNil());
	a.setStringKey(keys[1], valueInteger(17)); regs.set(3, valueBool(false));
	state.remainingCycles = charge;
	const auto* exit = blocks[0]->run(regs.view(), state);
	require(exit->exit == NativeBlockExit::ScalarBoundary && exit->nextPc == code[3].pc
		&& a.getStringKey(keys[1]) == stored && valueTag(regs.get(3)) == ValueTag::False
		&& state.remainingCycles == charge - prefix, "missing field restores the correct committed prefix");

	// An unrelated non-nil key at an in-bounds recorded offset fails HREFK
	// itself, even though its value would satisfy the result guard.
	auto wrong = cpu.createTable(0, a.hashSlots());
	StringId occupant;
	for (unsigned i = 0;; ++i) {
		occupant = cpu.stringPool().intern("different field " + std::to_string(i));
		if (u32(wrong.beginStringProbe(occupant).node) == nodes[2].slot) break;
	}
	require(u32(wrong.setStringKey(occupant, valueInteger(102))) == nodes[2].slot, "same slot occupied by a different key");
	regs.set(6, valueTable(wrong.address())); state.remainingCycles = charge;
	exit = atB.front()->run(regs.view(), state);
	require(exit->exit == NativeBlockExit::ScalarBoundary && exit->nextPc == code[3].pc && valueTag(regs.get(3)) == ValueTag::False,
		"the live node must contain the selected key, not just a present value");
}

void structuralEffectsEndHashProofs() {
	std::array rows{
		DecodedInstruction{.a = 3, .b = 0, .op = u8(OpCode::GETFIELD)},
		DecodedInstruction{.a = 0, .b = 1, .c = 1, .op = u8(OpCode::SETFIELD)},
		DecodedInstruction{.a = 2, .b = 3, .c = i16(MemoryAccessKind::Word), .op = u8(OpCode::STORE_MEM)},
		DecodedInstruction{.a = 4, .b = 0, .c = 2, .op = u8(OpCode::GETFIELD)},
		DecodedInstruction{.a = 0, .b = 5, .op = u8(OpCode::MOV)},
		DecodedInstruction{.a = 4, .b = 0, .c = 3, .op = u8(OpCode::GETFIELD)},
	};
	constexpr std::array observed{NativeRecordedHashSlot{8, 0}, NativeRecordedHashSlot{8, 1},
		NativeRecordedHashSlot{8, 2}, NativeRecordedHashSlot{8, 3}};
	constexpr std::array<u16, 6> hash{1, 2, 0, 3, 0, 4};
	std::array<NativeBlockInstruction, rows.size()> code;
	for (u32 i = 0; i < rows.size(); ++i) {
		rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
		code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES, {hash[i]}};
	}
	NativeRegisterUses uses;
	NativeIrRegion ir;
	const std::array sources{NativeBlockSource{code}};
	ir.build(sources, uses, false, {}, {.link = NativeTraceLink::Interpreter, .hashSlots = observed});
	const auto body = ir.blocks().front().instructions;
	const auto& x = std::get<NativeTableAccess>(body[0].operation);
	const auto& z = std::get<NativeTableAccess>(body[1].operation);
	const auto& y = std::get<NativeTableAccess>(body[3].operation);
	const auto& w = std::get<NativeTableAccess>(body[5].operation);
	require(!x.hashInput && x.hashRef && z.hashInput && z.hashRef == x.hashRef, "a scalar store uses the proved vector");
	require(!y.hashInput && y.hashRef != x.hashRef && !w.hashInput && w.hashRef != y.hashRef,
		"a potential structural effect or a different receiver requires a fresh proof");
}

void privateBlocksInheritTheirHashProofs() {
	// Every table remains live across the intervening private blocks.
	// None of those blocks needs an independent set of hash imports.
	constexpr u16 fields = 40, transit = NATIVE_REGION_MAX_INSTRUCTIONS / fields + 1;
	constexpr size_t size = 2 * fields + transit;
	std::vector<DecodedInstruction> rows(size);
	std::vector<NativeBlockInstruction> code(size);
	const std::array observed{NativeRecordedHashSlot{8, 0}, NativeRecordedHashSlot{8, 1}};
	for (u16 i = 0; i < size; ++i) {
		const bool first = i < fields, last = i >= fields + transit;
		rows[i] = {.a = fields, .b = i16(first ? i : last ? i - fields - transit : fields + 1),
			.c = i16(last), .op = u8(first || last ? OpCode::GETFIELD : OpCode::MOV)};
		rows[i].width = 1; rows[i].baseCycles = BASE_CYCLES[rows[i].op];
		code[i] = {&rows[i], 0x3000u + i * INSTRUCTION_BYTES, {u16(first ? 1 : last ? 2 : 0)}};
	}
	std::vector<NativeBlockSource> sources{{std::span(code).first(fields)}};
	for (u16 i = 0; i < transit; ++i) sources.push_back({std::span(code).subspan(fields + i, 1)});
	sources.push_back({std::span(code).last(fields)});
	NativeIrRegion ir;
	NativeRegisterUses uses;
	ir.build(sources, uses, false, {}, {.link = NativeTraceLink::Interpreter, .hashSlots = observed});
	require(ir.blocks().size() == sources.size(), "private transit blocks do not generate a quadratic import map");
	for (u16 i = 0; i < fields; ++i) {
		const auto& first = std::get<NativeTableAccess>(ir.blocks().front().instructions[i].operation);
		const auto& last = std::get<NativeTableAccess>(ir.blocks().back().instructions[i].operation);
		require(last.hashInput && last.hashRef == first.hashRef, "each transit receiver retains its own guarded hash vector");
	}
}

} // namespace

int main() {
	try {
		Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
		IrqController irq(memory); ExecutionAddressSpace space(memory); CPU cpu(memory, irq, space);
		recordedNewKey(cpu, memory);
		newReferenceConsumers(cpu, memory);
		rehashInvalidatesAliasingReferences(cpu, memory);
		overwriteRespectsSnapshots(cpu, memory);
		freshHashMiss(cpu, memory);
		lengthWithMetatable(cpu, memory);
		recordedFieldOperands(cpu, memory);
		structuralEffectsEndHashProofs();
		privateBlocksInheritTheirHashProofs();
	} catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
}
