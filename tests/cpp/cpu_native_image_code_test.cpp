#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/runtime/record_constructor.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/instruction_format.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"

#include <algorithm>
#include <iostream>
#include <stdexcept>
#include <string_view>
#include <utility>
#include <vector>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

std::vector<Value> iteratedKeys(const TableRecord& table) {
	std::vector<Value> keys;
	for (size_t slot = 0; slot < table.storedSlotCount(); ++slot) {
		Value key, value;
		if (table.loadStoredEntry(slot, key, value)) keys.push_back(key);
	}
	return keys;
}

std::vector<Value> mappedKeys(const TableRecord& table) {
	auto keys = iteratedKeys(table);
	std::ranges::sort(keys);
	return keys;
}

// Prepared system code is the explicit synchronous publication owner. The
// scalar reference runs the same image on the instrumented interpreter.
struct Machine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;

	explicit Machine(const test::Blua32TestImage& image, bool scalar = false)
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, image))
		, memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes)
		, irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	}

	// Every program enters through a one-word JMP to its measured body.
	void enterBody() {
		const u32 successor = cpu.readFramePc(0) + INSTRUCTION_BYTES;
		require(cpu.runUntilDepth(0, BASE_CYCLES[static_cast<u8>(OpCode::JMP)]) == RunResult::Yielded
			&& cpu.instructionBudgetRemaining == 0 && cpu.readFramePc(0) == successor,
			"the entry grant executes exactly the program's one-word jump");
	}
};

const NativeBlock* entryAt(CPU& cpu, u32 pc) {
	const auto& image = *cpu.rootThread()->currentFrame->executionImage;
	if (!image.nativeCodeLookup) return nullptr;
	const auto* page = image.nativeCodeLookup->find(pc, 0u);
	return page && page->nativeBlocks
		? page->nativeBlocks->entry((pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES).get() : nullptr;
}

void preparedCodeUsesItsImageConstants() {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	image.functions = {{.firstWord = 0, .wordCount = 5, .maxStack = 4}};
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::JMP), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::LOADK), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::LOADKR), 1, 2, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::SETI), 3, 1, 63, 7); // RK(C) = K[0].
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::JMP), 0, 63, 60, 255);
	int grant = 0;
	for (const auto op : {OpCode::LOADK, OpCode::LOADKR, OpCode::SETI, OpCode::JMP})
		grant += BASE_CYCLES[static_cast<u8>(op)];
	for (const auto& [literal, value] : {
		std::pair<Blua32EncodedConstant, Value>{i32{13}, valueInteger(13)},
		std::pair<Blua32EncodedConstant, Value>{Blua32FloatConstant{0xffa12345u}, valueFloatBits(0xffa12345u)},
		std::pair<Blua32EncodedConstant, Value>{false, valueBool(false)},
	}) {
		image.constants = {literal};
		Machine prepared(image), scalar(image, true);
		prepared.cpu.prepareSystemNativeCode();
		prepared.enterBody();
		scalar.enterBody();
		const u32 body = prepared.rom.textAddress + INSTRUCTION_BYTES;
		require(entryAt(prepared.cpu, body) && !entryAt(scalar.cpu, body),
			"only the prepared CPU has installed this entry");
		for (auto* machine : {&prepared, &scalar}) {
			auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
			auto table = machine->cpu.createTable(1);
			table.setInteger(1, valueInteger(0));
			frame.registers.set(2, valueInteger(0));
			frame.registers.set(3, valueTable(table.address()));
		}
		for (auto* machine : {&prepared, &scalar})
			require(machine->cpu.runUntilDepth(0, grant) == RunResult::Yielded,
				"each backend independently completes one iteration at the original offer");
		for (auto* machine : {&prepared, &scalar}) {
			const auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
			const auto table = asTable(frame.registers.get(3), machine->cpu.gcHeap());
			require(frame.registers.get(0) == value && frame.registers.get(1) == value && table.getInteger(1) == value
					&& machine->cpu.readFramePc(0) == body && machine->cpu.instructionBudgetRemaining == 0,
				"LOADK, LOADKR and an RK store preserve the same image value and exact frontier");
		}
	}
}

void integralFloatArrayKeysKeepTheirDirectPrice() {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 4}};
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::JMP), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::SETT), 0, 1, 2);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::GETT), 3, 0, 1);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	const int baseCycles = BASE_CYCLES[static_cast<u8>(OpCode::SETT)] + BASE_CYCLES[static_cast<u8>(OpCode::GETT)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::HALT)];
	for (const auto key : {valueInteger(1), valueFloat(1.0f), valueFloatBits(0x80000000u),
		valueFloat(1.5f), valueFloat(0x1p31f), valueFloatBits(0x7f800000u)}) {
		for (const auto value : {valueNil(), valueBool(false), valueInteger(73)}) {
			Machine prepared(image), scalar(image, true);
			prepared.cpu.prepareSystemNativeCode();
			prepared.enterBody();
			scalar.enterBody();
			for (auto* machine : {&prepared, &scalar}) {
				auto table = machine->cpu.createTable(2, 8);
				table.setInteger(1, valueInteger(99));
				auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
				frame.registers.set(0, valueTable(table.address()));
				frame.registers.set(1, key);
				frame.registers.set(2, value);
				frame.setTop(4);
			}
			const bool inArray = key == valueInteger(1) || key == valueFloat(1.0f);
			const int charge = baseCycles + (inArray ? 0 : TABLE_FIELD_MISS_CYCLES * (isNil(value) ? 2 : 1));
			for (auto* machine : {&prepared, &scalar}) {
				require(machine->cpu.runUntilDepth(0, charge + 1) == RunResult::Halted
					&& machine->cpu.instructionBudgetRemaining == 1,
					"exact Float array keys have the Integer price; fractional and out-of-range keys retain hash miss prices");
				const auto table = asTable(machine->cpu.readFrameRegister(0, 0), machine->cpu.gcHeap());
				require(machine->cpu.readFrameRegister(0, 3) == value && table.get(key) == value
					&& (inArray || table.getInteger(1) == valueInteger(99)),
					"nil and false retain their values and non-integral keys cannot alias an array slot");
			}
		}
	}
}

void preparedCodeRecordsNumericFieldFeedback() {
	test::Blua32TestImage image;
	image.text.resize(2u * MAPPED_PAGE_BYTE_SIZE);
	image.functions = {{.firstWord = 0, .wordCount = 7, .maxStack = 5}, {.firstWord = 65, .wordCount = 1}};
	image.constants = {std::string("x"), Blua32FloatConstant{0u}};
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::JMP), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::K1), 4, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::GETFIELD), 2, 0, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::SUB), 3, 2, 1);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::LT), 0, 3, 62, 7); // RK(C) = K[1].
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::JMP), 0, 63, 59, 255);
	writeInstruction(image.text, 6, static_cast<u8>(OpCode::JMP), 0, 63, 58, 255);
	writeInstruction(image.text, 65, static_cast<u8>(OpCode::HALT), 0, 0, 0);

	const int readCycles = BASE_CYCLES[static_cast<u8>(OpCode::GETFIELD)];
	const int compareGrant = readCycles + BASE_CYCLES[static_cast<u8>(OpCode::SUB)] + BASE_CYCLES[static_cast<u8>(OpCode::LT)];
	const int loopCycles = compareGrant + BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	for (const bool inherited : {false, true}) {
		Machine machine(image);
		auto& cpu = machine.cpu;
		cpu.prepareSystemNativeCode();
		machine.enterBody();
		const u32 root = machine.rom.textAddress + INSTRUCTION_BYTES, pc = root + INSTRUCTION_BYTES;
		const auto* cold = entryAt(cpu, root);
		require(cold && entryAt(cpu, root + 64u * INSTRUCTION_BYTES),
			"cold code prepares the complete field body and the independent callable entry");
		const auto coldRegion = cold->region;
		auto& frame = *cpu.activeThread()->frameAtDepth(0);
		auto receiver = cpu.createTable(0, 1);
		auto holder = receiver;
		if (inherited) {
			holder = cpu.createTable(0, 1);
			auto meta = cpu.createTable(0, 1);
			meta.setStringKey(cpu.stringPool().intern("__index"), valueTable(holder.address()));
			receiver.setMetatableAddress(meta.address());
		}
		const auto key = cpu.stringPool().intern("x");
		holder.setStringKey(key, valueFloat(4.0f));
		frame.registers.set(0, valueTable(receiver.address()));
		frame.registers.set(1, valueFloat(0.5f));
		frame.setTop(5);
		const int completeLoop = loopCycles + BASE_CYCLES[static_cast<u8>(OpCode::K1)]
			+ (inherited ? TABLE_FIELD_MISS_CYCLES : 0);
		if (!inherited) {
			// The original ROM star positions first contain integers, then
			// ordinary movement settles on Float. Exercise the same startup
			// type change through real bytecode, not seeded compiler hints.
			holder.setStringKey(key, valueInteger(4));
			require(cpu.runUntilDepth(0, 2 * completeLoop) == RunResult::Yielded,
				"the cold Float step first consumes an Integer field");
			holder.setStringKey(key, valueFloat(4.0f));
		}
		const u32 word = (root & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
		for (int sample = 0; sample < 16; ++sample) {
			require(cpu.runUntilDepth(0, completeLoop) == RunResult::Yielded && cpu.instructionBudgetRemaining == 0,
				"each generic or specialized traversal consumes exactly one completed loop");
		}
		auto& page = *frame.decodedPage;
		require(entryAt(cpu, root) == cold && cold->region == coldRegion
			&& page.words[word + 2u].nativeNumericTypes().stable(),
			"completed generic operations train both routes without replacing their published entries");
		if (inherited) continue;

		// An independent cache withdrawal, not learning a pair, permits a
		// later compilation to consume the field and arithmetic feedback.
		coldRegion->retire(NativeRetirement::Capacity);
		require(cpu.runUntilDepth(0, NATIVE_BLOCK_COMPILATION_THRESHOLD * completeLoop) == RunResult::Yielded,
			"the live loop reaches readmission after a cache withdrawal");
		test::waitForNativeEntry(cpu, page, word);
		const auto* entry = entryAt(cpu, root);
		require(entry->hasFusedJump && entry->terminal.currentPc == pc + 3 * INSTRUCTION_BYTES,
			"readmission can use existing feedback to specialize the own read and its consumers");
		const auto prefixCycles = BASE_CYCLES[static_cast<u8>(OpCode::K1)];
		NativeBlockRunState grant{.constants = frame.executionImage->constPool, .heap = &cpu.gcHeap(),
			.globalValues = {}, .systemGlobalValues = {}, .remainingCycles = prefixCycles + loopCycles};
		const auto* exit = entry->run(frame.registers, grant);
		require(exit->nextPc == root && grant.remainingCycles == 0 && frame.registers.get(3) == valueFloat(3.5f),
			"the warmed Float path executes through the comparison and fused jump at the exact guest cost");

		holder.setStringKey(key, valueFloat(0.25f));
		grant.remainingCycles = prefixCycles + compareGrant;
		exit = entry->run(frame.registers, grant);
		require(exit->nextPc == pc + 4 * INSTRUCTION_BYTES && grant.remainingCycles == 0
			&& frame.registers.get(3) == valueFloat(-0.25f),
			"negative motion branches to the wrap continuation even when no grant remains for a jump");

		frame.registers.set(1, valueInteger(1));
		frame.registers.set(2, valueInteger(73));
		frame.registers.set(3, valueInteger(99));
		frame.registers.set(4, valueBool(false));
		grant.remainingCycles = prefixCycles + compareGrant;
		exit = entry->run(frame.registers, grant);
		// The loop's invariant step is admitted at its public header. A
		// changed tag declines before K1 or the field read can mutate state.
		require(exit->exit == NativeBlockExit::ScalarBoundary && exit->nextPc == root
			&& grant.remainingCycles == prefixCycles + compareGrant && frame.registers.get(2) == valueInteger(73)
			&& frame.registers.get(3) == valueInteger(99) && frame.registers.get(4) == valueBool(false),
			"a changed loop invariant declines admission without retiring or publishing any body instruction");
	}
}

test::Blua32TestImage recordConstructorProgram(std::string firstKey = "castle") {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	image.functions = {{.firstWord = 0, .wordCount = 9, .maxStack = 6}};
	image.constants = {std::move(firstKey), std::string("room"), std::string("player"), std::string("room_number")};
	constexpr u32 wideKey = 1u << BASE_OPERAND_BC_BITS;
	image.constants.resize(wideKey + 1u);
	image.constants[wideKey] = std::string("item_id");
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::JMP), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::NEWT), 0, 0, 5);
	for (u32 field = 0; field < 4; ++field)
		writeInstruction(image.text, 2 + field, static_cast<u8>(OpCode::SETFIELD), 0, field, field + 1);
	writeInstruction(image.text, 6, static_cast<u8>(OpCode::WIDE), 0, 1, 0);
	writeInstruction(image.text, 7, static_cast<u8>(OpCode::SETFIELD), 0, 0, 5);
	writeInstruction(image.text, 8, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	return image;
}

void refusedRecordConstructorRetiresOnlyAllocation() {
	Machine prepared(recordConstructorProgram());
	auto& cpu = prepared.cpu;
	cpu.prepareSystemNativeCode();
	prepared.enterBody();
	const u32 start = prepared.rom.textAddress + INSTRUCTION_BYTES;
	const auto* entry = entryAt(cpu, start);
	require(entry && entry->terminal.recordConstructor, "this real native NEWT has a fused field recipe");
	auto& frame = *cpu.activeThread()->frameAtDepth(0);
	frame.registers.set(0, valueInteger(73));
	frame.registers.set(1, valueInteger(31));
	for (int i = 2; i < 6; ++i) frame.registers.set(i, valueInteger(i));
	frame.setTop(6);
	const auto key = cpu.stringPool().intern("castle");
	auto& budget = cpu.luaHeap();
	auto& arena = cpu.heapAllocator();
	budget.setCollectionTarget(budget.capacity());
	cpu.createTable(1024, 0);
	constexpr u32 header = TableRecord::HEADER_BYTES + GC_OBJECT_PREFIX;
	const auto spare = arena.allocate(header, true);
	require(spare != 0u, "a real header can be exclusively reserved before exhausting backing");
	while (arena.allocate(4088u, true)) {}
	while (arena.allocate(header, true)) {}
	arena.free(spare);
	cpu.gcHeap().step(valueNil(), valueNil(), valueNil(), 0u, false, 1u);
	const u32 paidAt = arena.managementOffset() + HEAP_GC_CONTROL_OFFSET + GC_PACE_PAID;
	const u32 beforeAssist = prepared.memory.readRamRecordWord(paidAt);
	const int grant = BASE_CYCLES[static_cast<u8>(OpCode::NEWT)] +
		5 * (BASE_CYCLES[static_cast<u8>(OpCode::SETFIELD)] + TABLE_FIELD_MISS_CYCLES);
	require(cpu.runUntilDepth(0, grant, 0, CpuRunKind::Scheduled) == RunResult::ParkedAllocation,
		"native allocation declines even with enough accepted cycles for all fused fields");
	const auto assist = prepared.memory.readRamRecordWord(paidAt) - beforeAssist;
	require(assist > 0 && cpu.readFrameRegister(0, 0) == valueInteger(73) && cpu.readFramePc(0) == start
		&& cpu.instructionBudgetRemaining == grant - BASE_CYCLES[static_cast<u8>(OpCode::NEWT)] - 3 * static_cast<int>(assist),
		"the exit charges only NEWT and its allocation assist without publishing the destination");
	for (int n = 0; !cpu.allocationReady() && n < 120; ++n)
		require(cpu.advanceAllocationRecovery(), "collection advances in the same shared maintenance owner");
	require(cpu.allocationReady(), "the dead backing has been reclaimed");
	cpu.instructionBudgetRemaining = 0;
	cpu.resumeAllocation();
	require(!cpu.allocationParked() && cpu.readFramePc(0) == start + INSTRUCTION_BYTES
		&& cpu.instructionBudgetRemaining == 0, "the pending allocation retires at the original first store without a second charge");
	auto table = asTable(cpu.readFrameRegister(0, 0), cpu.gcHeap());
	require(isNil(table.getStringKey(key)), "retry does not reuse an executable constructor plan");
	cpu.runUntilDepth(0, 1);
	require(table.getStringKey(key) == valueInteger(31), "the actual following store publishes the first field");
}

void recordConstructorPublishesBoundedGroups() {
	const auto image = recordConstructorProgram();
	const int allocateCycles = BASE_CYCLES[static_cast<u8>(OpCode::NEWT)];
	const int fieldCycles = BASE_CYCLES[static_cast<u8>(OpCode::SETFIELD)] + TABLE_FIELD_MISS_CYCLES;
	const int constructionCycles = allocateCycles + 5 * fieldCycles;
	for (const int grant : {0, 1, allocateCycles, allocateCycles + 2 * fieldCycles, constructionCycles}) {
		Machine prepared(image), scalar(image, true);
		prepared.cpu.prepareSystemNativeCode();
		prepared.enterBody();
		scalar.enterBody();
		const u32 start = prepared.rom.textAddress + INSTRUCTION_BYTES;
		for (auto* machine : {&prepared, &scalar}) {
			auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
			frame.registers.set(1, valueBool(false));
			frame.registers.set(2, valueNil());
			frame.registers.set(3, valueTable(machine->cpu.createTable().address()));
			frame.registers.set(4, valueFloatBits(0x80000000u));
			frame.registers.set(5, valueInteger(11));
			frame.setTop(6);
		}
		auto* plan = entryAt(prepared.cpu, start)->terminal.recordConstructor;
		require(plan && plan->count == 5
			&& plan->keys[4] == asStringId(prepared.cpu.activeThread()->currentFrame->executionImage->constPool.get(1u << BASE_OPERAND_BC_BITS))
			&& plan->layout.homes != 0,
			"native preparation already binds the image keys and layout, including the extended WIDE constant");
		const size_t before = prepared.cpu.luaHeap().usedBytes();
		if (grant == 0) {
			require(prepared.cpu.runUntilDepth(0, 0) == RunResult::Yielded
				&& prepared.cpu.readFramePc(0) == start && prepared.cpu.luaHeap().usedBytes() == before,
				"zero credit cannot begin allocation or any of its fields");
		}
		const int admitted = grant == 0 ? 1 : grant;
		require(prepared.cpu.runUntilDepth(0, admitted) == RunResult::Yielded
			&& prepared.cpu.readFramePc(0) == start + 7 * INSTRUCTION_BYTES
			&& prepared.cpu.instructionBudgetRemaining == admitted - constructionCycles,
			"positive credit completes the proved constructor and retains its whole bounded debt");
		require(prepared.cpu.luaHeap().usedBytes() - before == 32u + 8u * 10u,
			"construction reserves the complete field capacity once");
		require(scalar.cpu.runUntilDepth(0, constructionCycles) == RunResult::Yielded
			&& scalar.cpu.readFramePc(0) == start + 7 * INSTRUCTION_BYTES,
			"the scalar route reaches the same completed constructor checkpoint");
		const auto table = [](Machine& machine) {
			return asTable(machine.cpu.activeThread()->frameAtDepth(0)->registers.get(0), machine.cpu.gcHeap());
		};
		auto a = table(prepared), b = table(scalar);
		require(mappedKeys(a) == mappedKeys(b), "both execution tiers enumerate exactly the constructed fields");
		for (auto* machine : {&prepared, &scalar}) {
			int source = 1;
			for (const auto* key : {"castle", "room", "player", "room_number", "item_id"}) {
				require(table(*machine).getStringKey(machine->cpu.stringPool().intern(key))
					== machine->cpu.readFrameRegister(0, source++),
					"construction preserves each source value, including object identity and raw Float bits");
			}
		}
		if (grant == 1) {
			const auto ram = prepared.memory.captureSaveState();
			const auto runtime = prepared.cpu.captureRuntimeState();
			const auto keys = iteratedKeys(a);
			a.setStringKey(prepared.cpu.stringPool().intern("castle"), valueInteger(97));
			prepared.memory.restoreSaveState(ram);
			prepared.cpu.restoreRuntimeState(runtime);
			require(iteratedKeys(table(prepared)) == keys
				&& table(prepared).getStringKey(prepared.cpu.stringPool().intern("castle")) == valueBool(false)
				&& table(prepared).getStringKey(prepared.cpu.stringPool().intern("player")) == prepared.cpu.readFrameRegister(0, 3)
				&& prepared.cpu.readFramePc(0) == start + 7 * INSTRUCTION_BYTES,
				"save/load preserves the completed group, shared object identity and visible order");
		}
		for (auto* machine : {&prepared, &scalar}) {
			auto& cpu = machine->cpu;
			auto body = table(*machine);
			const auto item = cpu.stringPool().intern("item_id");
			const auto room = cpu.stringPool().intern("room");
			const auto extra = cpu.stringPool().intern("actor_direction");
			const size_t before = cpu.luaHeap().usedBytes();
			require(body.getStringKey(item) == valueInteger(11), "completed construction publishes all admitted values");
			body.setStringKey(item, valueInteger(29));
			body.setStringKey(room, valueInteger(37));
			require(body.getStringKey(item) == valueInteger(29) && body.getStringKey(room) == valueInteger(37)
				&& cpu.luaHeap().usedBytes() == before, "the absent field occupies its prepaid mapping");
			body.setStringKey(extra, valueInteger(43));
			require(body.getStringKey(extra) == valueInteger(43) && body.hashSlots() == 8u
				&& cpu.luaHeap().usedBytes() == before,
				"an additional field can reuse the paid-for hash slots");
			body.setStringKey(extra, valueNil());
			require(cpu.luaHeap().usedBytes() == before, "deleting the extra field leaves the slot reservation unchanged");
		}
	}

	{
		Machine prepared(image), scalar(image, true);
		prepared.cpu.prepareSystemNativeCode();
		prepared.enterBody();
		scalar.enterBody();
		const u32 start = prepared.rom.textAddress + INSTRUCTION_BYTES;
		const auto* recipe = entryAt(prepared.cpu, start)->terminal.recordConstructor;
		require(recipe && recipe->count == 5,
			"publication retains the complete constructor recipe");
		const int fullGrant = allocateCycles + 5 * fieldCycles + BASE_CYCLES[static_cast<u8>(OpCode::HALT)] + 1;
		for (auto* machine : {&prepared, &scalar}) {
			require(machine->cpu.runUntilDepth(0, fullGrant) == RunResult::Halted
				&& machine->cpu.instructionBudgetRemaining == 1,
				"both paths reach HALT after charging the complete construction");
		}
	}

	{
		Machine prepared(image);
		auto& cpu = prepared.cpu;
		cpu.prepareSystemNativeCode();
		prepared.enterBody();
		const u32 start = prepared.rom.textAddress + INSTRUCTION_BYTES;
		const u32 firstFieldPc = start + INSTRUCTION_BYTES;
		auto& frame = *cpu.activeThread()->frameAtDepth(0);
		auto other = cpu.createTable();
		frame.registers.set(0, valueTable(other.address()));
		frame.registers.set(1, valueInteger(47));
		frame.setTop(2);
		frame.writeControl(FrameField::Pc, firstFieldPc);
		require(cpu.runUntilDepth(0, fieldCycles) == RunResult::Yielded
			&& cpu.readFramePc(0) == firstFieldPc + INSTRUCTION_BYTES
			&& other.getStringKey(cpu.stringPool().intern("castle")) == valueInteger(47),
			"an independent field entry executes one ordinary store against its own receiver");
	}

	for (const bool lateObserver : {false, true}) {
		Machine observed(image);
		const u32 start = observed.rom.textAddress + INSTRUCTION_BYTES;
		if (lateObserver) {
			observed.cpu.prepareSystemNativeCode();
			observed.enterBody();
			require(entryAt(observed.cpu, start)->terminal.recordConstructor,
				"the recipe is installed before replacing the observer");
		}
		int storesObserved = 0;
		InstructionObserverBinding observer;
		observer.points[0].insert(start + 3 * INSTRUCTION_BYTES);
		observer.context = &storesObserved;
		observer.observe = [](void* context, ExecutionDomainId, u32, ConstValueSpan) {
			++*static_cast<int*>(context);
		};
		observed.cpu.setInstructionObserver(std::move(observer));
		if (lateObserver)
			require(!entryAt(observed.cpu, start), "a late observer retires the prepared recipe");
		else {
			observed.cpu.prepareSystemNativeCode();
			observed.enterBody();
			require(!entryAt(observed.cpu, start)->terminal.recordConstructor,
				"constructor preparation cannot cross an observed guest instruction");
		}
		observed.cpu.runUntilDepth(0, allocateCycles + 5 * fieldCycles);
		require(storesObserved == 1, "the observed original field store runs exactly once");
	}
}

void recordConstructorsRespectTheGroupBound() {
	constexpr u32 fields = 5;
	for (const bool fits : {true, false}) {
		const u32 prefix = NATIVE_BLOCK_MAX_INSTRUCTIONS - fields - (fits ? 1u : 0u);
		auto image = recordConstructorProgram();
		const auto original = image.text;
		std::copy_n(original.begin() + INSTRUCTION_BYTES, 8 * INSTRUCTION_BYTES,
			image.text.begin() + (prefix + 1) * INSTRUCTION_BYTES);
		for (u32 word = 1; word <= prefix; ++word)
			writeInstruction(image.text, word, static_cast<u8>(OpCode::MOV), 6, 6, 0);
		image.functions[0].wordCount += prefix;
		image.functions[0].maxStack = 7;
		Machine machine(image);
		machine.cpu.prepareSystemNativeCode();
		machine.enterBody();
		const u32 start = machine.rom.textAddress + INSTRUCTION_BYTES;
		const auto* entry = entryAt(machine.cpu, start);
		require(entry && (entry->terminal.recordConstructor != nullptr) == fits,
			"constructor fusion includes its entering prefix in the static group bound");
		auto& frame = *machine.cpu.activeThread()->frameAtDepth(0);
		for (u32 field = 1; field <= fields; ++field) frame.registers.set(field, valueInteger(field));
		frame.setTop(7);
		const int fieldCycles = BASE_CYCLES[static_cast<u8>(OpCode::SETFIELD)] + TABLE_FIELD_MISS_CYCLES;
		const int prefixCycles = static_cast<int>(prefix) * BASE_CYCLES[static_cast<u8>(OpCode::MOV)]
			+ BASE_CYCLES[static_cast<u8>(OpCode::NEWT)];
		require(machine.cpu.runUntilDepth(0, 1) == RunResult::Yielded
			&& machine.cpu.instructionBudgetRemaining == 1 - prefixCycles - (fits ? static_cast<int>(fields) * fieldCycles : 0),
			"the admitted group records every executed source charge without starting a second group");
		const auto table = asTable(machine.cpu.readFrameRegister(0, 0), machine.cpu.gcHeap());
		require(iteratedKeys(table).size() == (fits ? fields : 0u),
			"a recipe beyond the group limit leaves its fields for the next positive grant");
	}
}

void recordConstructorUsesItsImageKeys() {
	const int allocateCycles = BASE_CYCLES[static_cast<u8>(OpCode::NEWT)];
	const int fieldCycles = BASE_CYCLES[static_cast<u8>(OpCode::SETFIELD)] + TABLE_FIELD_MISS_CYCLES;
	const int grant = allocateCycles + 5 * fieldCycles;
	for (const char* key : {"castle", "observatory", "room"}) {
		const auto image = recordConstructorProgram(key);
		Machine prepared(image), scalar(image, true);
		prepared.cpu.prepareSystemNativeCode();
		prepared.enterBody();
		scalar.enterBody();
		for (auto* machine : {&prepared, &scalar}) {
			auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
			for (int field = 1; field <= 5; ++field) frame.registers.set(field, valueInteger(field));
			frame.setTop(6);
		}
		const bool duplicate = std::string_view(key) == "room";
		const auto* recipe = entryAt(prepared.cpu, prepared.rom.textAddress + INSTRUCTION_BYTES)->terminal.recordConstructor;
		require((recipe != nullptr) == !duplicate,
			"duplicate image keys select ordinary ordered stores before any constructor executes");
		const int charge = grant - (duplicate ? TABLE_FIELD_MISS_CYCLES : 0) + BASE_CYCLES[static_cast<u8>(OpCode::HALT)];
		for (auto* machine : {&prepared, &scalar})
			require(machine->cpu.runUntilDepth(0, charge) == RunResult::Halted && machine->cpu.instructionBudgetRemaining == 0,
				"each backend independently pays the complete constructor and HALT charge");
		const auto table = [](Machine& machine) {
			return asTable(machine.cpu.activeThread()->frameAtDepth(0)->registers.get(0), machine.cpu.gcHeap());
		};
		const auto a = table(prepared), b = table(scalar);
		require(a.getStringKey(prepared.cpu.stringPool().intern(key)) == valueInteger(duplicate ? 2 : 1),
			"the image's keys drive the recipe and duplicate keys retain ordered writes");
		require(mappedKeys(a) == mappedKeys(b), "the image's key set is complete on both execution routes");
		for (const auto* field : {key, "room", "player", "room_number", "item_id"})
			require(a.getStringKey(prepared.cpu.stringPool().intern(field)) == b.getStringKey(scalar.cpu.stringPool().intern(field)),
				"every mapping agrees after duplicate-key resolution");
	}
}

void recordTemplatesFollowImageLifetime() {
	Machine machine(recordConstructorProgram());
	auto& cpu = machine.cpu;
	cpu.prepareSystemNativeCode();
	machine.enterBody();
	const auto initializeValues = [&] {
		auto& frame = *cpu.activeThread()->currentFrame;
		for (u32 field = 1; field <= 5; ++field) frame.registers.set(field, valueInteger(field));
		frame.setTop(6);
	};
	initializeValues();
	const u32 start = machine.rom.textAddress + INSTRUCTION_BYTES;
	const int charge = BASE_CYCLES[static_cast<u8>(OpCode::NEWT)]
		+ 5 * (BASE_CYCLES[static_cast<u8>(OpCode::SETFIELD)] + TABLE_FIELD_MISS_CYCLES)
		+ BASE_CYCLES[static_cast<u8>(OpCode::HALT)];
	const auto savedMemory = machine.memory.captureSaveState();
	const auto savedCpu = cpu.captureRuntimeState();
	for (int attempt = 0; attempt < 2; ++attempt) {
		if (attempt != 0) {
			machine.memory.restoreSaveState(savedMemory);
			cpu.restoreRuntimeState(savedCpu);
			require(!entryAt(cpu, start), "restore retires image-owned constructor templates with their execution image");
			cpu.prepareSystemNativeCode();
		}
		const auto* recipe = entryAt(cpu, start)->terminal.recordConstructor;
		require(recipe && recipe->keys[0] == cpu.stringPool().intern("castle") && recipe->layout.homes != 0,
			"each installed image owns a fully bound template before construction starts");
		require(cpu.runUntilDepth(0, charge) == RunResult::Halted && cpu.instructionBudgetRemaining == 0,
			"construction before and after restore independently pays its full fixed charge");
		const auto table = asTable(cpu.readFrameRegister(0, 0), cpu.gcHeap());
		require(table.getStringKey(cpu.stringPool().intern("castle")) == valueInteger(1)
			&& table.getStringKey(cpu.stringPool().intern("room")) == valueInteger(2),
			"restored compilation initializes the captured image's field mappings");
	}

	// The replacement aliases two selectors to one StringId. Reusing the
	// previous image's recipe would overwrite the wrong mapping and charge.
	const auto replacement = test::encodeBlua32TestRom(RomImageDomain::System, recordConstructorProgram("room"));
	machine.memory.installSystemRom(replacement.bytes);
	cpu.replaceExecutionImage(machine.addresses.resolveSystemDomain());
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, replacement.functionAddresses[0], replacement.textAddress);
	cpu.clearHaltUntilIrq();
	cpu.prepareSystemNativeCode();
	machine.enterBody();
	initializeValues();
	require(!entryAt(cpu, replacement.textAddress + INSTRUCTION_BYTES)->terminal.recordConstructor,
		"replacement validates its own key identities and rejects the obsolete unique-key template");
	require(cpu.runUntilDepth(0, charge - TABLE_FIELD_MISS_CYCLES) == RunResult::Halted
		&& cpu.instructionBudgetRemaining == 0,
		"the replacement executes and charges its two ordered writes to the same field");
	const auto table = asTable(cpu.readFrameRegister(0, 0), cpu.gcHeap());
	require(table.getStringKey(cpu.stringPool().intern("room")) == valueInteger(2) && mappedKeys(table).size() == 4,
		"the replacement's duplicate field overwrites exactly once without an obsolete extra mapping");
}

} // namespace

int main() {
	try {
		preparedCodeUsesItsImageConstants();
		integralFloatArrayKeysKeepTheirDirectPrice();
		preparedCodeRecordsNumericFieldFeedback();
		refusedRecordConstructorRetiresOnlyAllocation();
		recordConstructorPublishesBoundedGroups();
		recordConstructorsRespectTheGroupBound();
		recordConstructorUsesItsImageKeys();
		recordTemplatesFollowImageLifetime();
		std::cout << "NATIVE-IMAGE-CODE:PASS\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
