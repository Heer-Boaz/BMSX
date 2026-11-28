#include <array>
#include <fstream>
#include <iostream>
#include <iterator>
#include <span>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

#include "machine/runtime/runtime.h"
#include "machine/runtime/history/ram_history.h"
#include "machine/runtime/save_state.h"
#include "machine/runtime/save_state/codec.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/model.h"
#include "spec/bmsx/rom_header.h"

#if defined(BMSX_CONFORMANCE_HEAP_ORACLE)
#include "machine/cpu/errors.h"
#include "support/gc_heap_reference.h"
#include "support/global_bank_reference.h"
#include "support/heap_allocator_reference.h"
#include "support/lua_heap_reference.h"
#include "support/string_pool_reference.h"
#include "support/string_slice_reference.h"
#include "support/table_allocation_reference.h"
#endif

namespace {
using namespace bmsx;

class ProbeInput final : public InputControllerInputSource {
public:
	void sampleInputControllerSnapshot(InputControllerSnapshot&, InputControllerSampleContext) override {}
	bool supervisorRequestLineHigh() const override { return false; }
	void applyInputControllerVibrationEffect(i32, f64, f64) override {}
};

std::vector<u8> loadFile(const char* path) {
	std::ifstream file(path, std::ios::binary);
	if (!file) throw std::runtime_error(std::string("Cannot open ") + path);
	return {std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>()};
}
}

int main(int argc, char** argv) {
	try {
		if (argc < 4 || argc > 6) throw std::runtime_error("Expected system ROM, trace, cross-core checkpoint, and optional cartridge ROMs");
		const auto rom = loadFile(argv[1]);
		const auto cart = argc >= 5 ? loadFile(argv[4]) : std::vector<u8>{};
		const auto secondCart = argc == 6 ? loadFile(argv[5]) : std::vector<u8>{};
		CartridgeSocketMediaPair cartridges{};
		if (argc >= 5) cartridges[0] = CartridgeCardMedia{std::span<const u8>(cart), {}, false};
		if (argc == 6) cartridges[1] = CartridgeCardMedia{std::span<const u8>(secondCart), {}, false};
		std::ifstream trace(argv[2]);
		if (!trace) throw std::runtime_error("Cannot open trace");
		ProbeInput input;
		Runtime runtime({rom, cartridges, PSX_MACHINE_SPEC}, input);
		runtime.boot();
		auto& cpu = runtime.machine.cpu;
		auto& memory = runtime.machine.memory;
#if defined(BMSX_CONFORMANCE_HEAP_ORACLE)
		bmsx::test::GcHeap collector(cpu);
		HeapAllocator arena(memory);
		LuaHeap heapBudget(cpu);
		bmsx::test::StringPoolReference strings(cpu);
#endif
		auto& scheduler = runtime.machine.scheduler;
		std::vector<std::vector<u8>> replacementRoms;
		RuntimeSaveState saved;
		RuntimeCheckpointState historyCheckpoint;
		RamHistory ramHistory;
		RamHistory::PageMap historyBaseline, historyPartial, historyEnd;
		for (char op; trace >> op;) {
			switch (op) {
#if defined(BMSX_CONFORMANCE_HEAP_ORACLE)
				case '=': {
					u32 source, first, bytes;
					trace >> source >> first >> bytes;
					try {
						const u32 id = bmsx::test::StringSliceReference::intern(strings, source, first, bytes);
						std::cout << id << '\n';
					} catch (const LuaOutOfMemorySignal&) {
						std::cout << "0\n";
					} catch (const std::runtime_error& error) {
						const std::string_view message(error.what());
						if (message.ends_with("BLua32 ROM String chain is invalid.")) std::cout << "1\n";
						else if (message.ends_with("BLua32 ROM String header is invalid.")) std::cout << "2\n";
						else if (message.ends_with("BLua32 ROM String is truncated.")) std::cout << "3\n";
						else throw;
					}
					break;
				}

				// Reference only: feed the raw retirement fixture into the existing owners.
				case '%': {
					char operation;
					u32 address;
					trace >> operation >> address;
					if (operation == 'g') {
						u32 globals;
						trace >> globals;
						for (const u32 bankAddress : {address, globals}) {
							GlobalBank bank(memory, bankAddress);
							bmsx::test::NativeGlobalBankReference(bank).clear(collector);
						}
					} else if (operation == 'i') {
						for (u32 lane = 0; lane < EXECUTION_DOMAIN_COUNT; ++lane, address += 8) {
							const u32 base = memory.readRamRecordWord(address);
							if (base == 0) continue;
							memory.writeRamRecordWord(address, 0); // Native releaseImageData exchanges this before the free.
							heapBudget.releaseRecord(base, memory.readRamRecordWord(address + 4));
						}
						strings.clearRomTables();
					} else throw std::runtime_error("Expected native namespace or image retirement");
					break;
				}
#endif
				case 'E': {
					int cycles;
					trace >> cycles;
					const auto result = scheduler.runCpuSlice(0, cycles, 0u, CpuRunKind::Scheduled);
					std::cout << static_cast<int>(result) << ' ' << cycles - cpu.instructionBudgetRemaining << ' '
						<< memory.ramBusEnd()
						<< ' ' << static_cast<int>(cpu.activeCartridgeSlot()) << '\n';
					break;
				}
#if defined(BMSX_CONFORMANCE_HEAP_ORACLE)
				case 'J': {
					int cycles, mode;
					trace >> cycles >> mode;
					const auto result = scheduler.runCpuSlice(0, cycles, 0u, mode == 0 ? CpuRunKind::Direct : CpuRunKind::Scheduled);
					std::cout << static_cast<int>(result) << ' ' << cycles - cpu.instructionBudgetRemaining << ' '
						<< cpu.fixedInterruptActive() << ' ' << arena.occupiedBytes()
						<< ' ' << heapBudget.usedBytes() << '\n';
					break;
				}
				case 'g':
				case 'n': {
					int cycles, target;
					trace >> cycles >> target;
					const auto result = scheduler.runCpuSlice(target, cycles,
						op == 'n' ? cpu.rootThread()->address : 0u, CpuRunKind::Scheduled);
					std::cout << static_cast<int>(result) << ' ' << cycles - cpu.instructionBudgetRemaining << ' '
						<< arena.occupiedBytes() << ' ' << heapBudget.usedBytes() << '\n';
					break;
				}
				case 'L': {
					int cycles;
					trace >> cycles;
					const auto result = scheduler.runCpuSlice(0, cycles, 0u, CpuRunKind::Scheduled);
					std::cout << static_cast<int>(result) << ' ' << cycles - cpu.instructionBudgetRemaining << ' '
						<< collector.fullEpochs()
						<< ' ' << static_cast<int>(collector.phase()) << ' ' << heapBudget.usedBytes() << '\n';
					break;
				}
#endif
				case 'j': {
					u32 address, word;
					trace >> address >> word;
					int grants = 0;
					while (memory.readRamRecordWord(address) != word && grants < 16384) {
						if (scheduler.runCpuSlice(0, 1, 0u, CpuRunKind::Scheduled) != RunResult::Yielded || !cpu.fixedInterruptActive())
							throw std::runtime_error("Object sweep lost the CPU before the observed store");
						++grants;
					}
					if (grants == 0 || memory.readRamRecordWord(address) != word || !cpu.fixedInterruptActive())
						throw std::runtime_error("Object sweep did not suspend at the observed store");
					std::cout << grants << '\n';
					break;
				}
#if defined(BMSX_CONFORMANCE_HEAP_ORACLE)
				case 'w': {
					u32 words;
					trace >> words;
					std::cout << collector.stepFullCollection(collector.fullEpochs(), words) << '\n';
					break;
				}
				case 'b': {
					std::string seed;
					trace >> seed;
					std::cout << strings.intern(seed) << '\n';
					break;
				}
				case 'm': {
					u32 tag, payload, queue;
					trace >> tag >> payload >> queue;
					const bool marked = collector.markValue(valueFromTag(static_cast<ValueTag>(tag), payload), queue);
					std::cout << marked << ' ' << strings.takeMarkWork() << '\n';
					break;
				}
				case 'f': {
					std::string name;
					trace >> name;
					const auto key = strings.intern(name);
					const auto value = bmsx::test::NativeGlobalBankReference::getGlobalByKey(cpu, key);
					bmsx::test::NativeGlobalBankReference::setGlobalByKey(cpu, key, valueNil());
					std::cout << static_cast<u32>(valueTag(value)) << ' ' << valuePayload(value) << '\n';
					break;
				}
				case 'k': {
					u32 key;
					trace >> key;
					bmsx::test::NativeGlobalBankReference::setGlobalByKey(cpu, key, valueNil());
					break;
				}
#endif
				case 'o': {
#if defined(BMSX_NATIVE_GATE_PROFILE)
					u32 function;
					int cycles;
					trace >> function >> cycles;
					const auto depth = cpu.getFrameDepth();
					const auto& reads = cpu.nativeGateProfile().exits[static_cast<size_t>(NativeBlockExit::ReadMemory)];
					const auto readCount = reads.entries;
					cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, function);
					if (runtime.cpuExecution.runSuspendedUntilDepth(runtime, depth, cycles) != CpuSuspendedRunResult::Completed)
						throw std::runtime_error("Ordinary System call did not complete.");
					std::cout << asInteger(cpu.readCompletionValues().get(0)) << ' ' << reads.entries - readCount << '\n';
#else
					throw std::runtime_error("Ordinary System native aperture evidence requires BMSX_NATIVE_GATE_PROFILE.");
#endif
					break;
				}
				case 'q': {
					u32 target;
					int depth, cycles;
					trace >> target >> depth >> cycles;
					const auto before = scheduler.nowCycles();
					const auto result = runtime.cpuExecution.runSuspendedUntilDepth(runtime, depth, cycles, target);
					const auto runningDepth = cpu.getFrameDepth();
					std::cout << static_cast<unsigned>(result) << ' ' << scheduler.nowCycles() - before
						<< ' ' << runningDepth
						<< ' ' << cpu.readFramePc(runningDepth - 1) << ' ' << cpu.isHaltedUntilIrq() << '\n';
					break;
				}
				case '?': {
					u32 valueEnd, frameEnd, deadline;
					trace >> valueEnd >> frameEnd >> deadline;
					cpu.requestRegisterWindow(valueEnd, frameEnd, deadline);
					break;
				}
#if defined(BMSX_CONFORMANCE_HEAP_ORACLE)
				case 'T': {
					char source;
					u32 target;
					trace >> source >> target;
					const auto budget = cpu.instructionBudgetRemaining;
					const auto cycle = scheduler.nowCycles();
					bool admitted = true;
					try {
						if (source == 'N') cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, target, BuiltinArgsView{cpu.readCompletionValues()});
						else if (source == 'n') cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, target);
						else if (source == 'b') cpu.beginCompletionCall(target, BuiltinArgsView{cpu.readCompletionValues()});
						else if (source == 'c') cpu.beginCompletionCall(target);
						else if (source == 'i') {
							ExecutionDomainId domain;
							size_t count;
							trace >> domain >> count;
							std::vector<Value> args(count);
							for (auto& arg : args) {
								i32 word;
								trace >> word;
								arg = valueInteger(word);
							}
							cpu.beginCompletionCallInExecutionDomain(domain, target, BuiltinArgsView{args});
						} else throw std::runtime_error("Expected a Function or Closure completion call.");
					} catch (const std::runtime_error& error) {
						if (std::string_view(error.what()) != "External call exceeds the admitted register window.") throw;
						admitted = false;
					}
					std::cout << admitted << ' ' << budget - cpu.instructionBudgetRemaining << ' ' << scheduler.nowCycles() - cycle
						<< ' ' << static_cast<int>(collector.phase()) << ' ' << arena.occupiedBytes()
						<< ' ' << heapBudget.usedBytes() << '\n';
					break;
				}
				case 'G': {
					int frame, domain;
					u32 function, pc;
					trace >> frame >> domain >> function >> pc;
					const auto budget = cpu.instructionBudgetRemaining;
					const auto cycle = scheduler.nowCycles();
					int admission = 1;
					try {
						cpu.writeFrameExecution(frame, static_cast<ExecutionDomainId>(domain), function, pc);
					} catch (const std::runtime_error& error) {
						const std::string_view message(error.what());
						if (message == "Frame execution exceeds the admitted register window.") admission = 0;
						else if (message == "Frame execution does not preserve its capture binding.") admission = 2;
						else throw;
					}
					std::cout << admission << ' ' << budget - cpu.instructionBudgetRemaining << ' ' << scheduler.nowCycles() - cycle
						<< ' ' << arena.occupiedBytes() << ' ' << heapBudget.usedBytes() << '\n';
					break;
				}
				case 'D': {
					int cycles;
					trace >> cycles;
					const auto before = scheduler.nowCycles();
					const auto result = runtime.cpuExecution.runSuspendedUntilDepth(runtime, 0, cycles, cpu.rootThread()->address);
					std::cout << static_cast<int>(result) << ' ' << scheduler.nowCycles() - before
						<< ' ' << cpu.fixedInterruptActive() << ' '
						<< arena.occupiedBytes() << ' ' << heapBudget.usedBytes() << '\n';
					break;
				}
#endif
				case 'K': {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS) && defined(BMSX_NATIVE_GATE_PROFILE)
					char opcode;
					trace >> opcode;
					if (opcode != 'F' && opcode != 'V')
						throw std::runtime_error("Expected generated SETFIELD or VARARG");
					const bool growField = opcode == 'F';
					const bool vararg = opcode == 'V';
					const auto gate = vararg ? NativeBlockExit::Vararg : NativeBlockExit::WriteField;
					if (vararg) {
						auto& frame = *cpu.activeThread()->currentFrame;
						const u32 closure = frame.readControl(FrameField::Closure);
						const std::array warm{frame.thread->stack.get(frame.readWindow(FrameField::VarargBase))};
						for (int visit = 0; visit < 128; ++visit) {
							if (visit != 0) cpu.beginCompletionCall(closure, {warm.data(), warm.size()});
							const auto outcome = scheduler.runCpuSlice(0, 65536, 0u, CpuRunKind::Scheduled);
							if (outcome != RunResult::Halted)
								throw std::runtime_error("A fitting VARARG suspend would invalidate the native gate warm-up");
						}
						std::array<Value, 33> args;
						for (int i = 0; i < static_cast<int>(args.size()); ++i) args[i] = valueInteger(74 + i);
						cpu.beginCompletionCall(closure, {args.data(), args.size()});
					}
					cpu.prepareSystemNativeCode();
					const u32 owner = cpu.activeThread()->address;
					const auto& allocation = cpu.nativeGateProfile().exits[static_cast<size_t>(gate)];
					const auto before = allocation;
					auto result = scheduler.runCpuSlice(0, 65536, 0u, CpuRunKind::Scheduled);
					// Startup and the entry wrapper can each reserve ROM closures
					// before this guest instruction, on separate firmware grants.
					for (int grant = 0; grant < 512 && allocation.entries == before.entries && result == RunResult::Yielded; ++grant)
						result = scheduler.runCpuSlice(0, 65536, 0u, CpuRunKind::Scheduled);
					if (allocation.entries != before.entries + 1 || allocation.returns != before.returns + 1
						|| allocation.resumes != before.resumes || allocation.exceptions != before.exceptions)
						throw std::runtime_error("The generated allocation exit did not hand off exactly once: "
							+ std::to_string(allocation.entries - before.entries) + " entries, "
							+ std::to_string(allocation.returns - before.returns) + " returns at PC "
							+ std::to_string(cpu.readCurrentInstructionPc()) + ", run result " + std::to_string(static_cast<int>(result)));
					const u32 cause = vararg ? CPU_CAUSE_CODE_REGISTER_WINDOW : CPU_CAUSE_CODE_STORAGE_WINDOW;
					if (result != RunResult::Halted || cpu.fixedInterruptActive()
						|| cpu.readCauseWord() != cause || cpu.activeThread()->address != (growField ? cpu.rootThread()->address : owner)
						|| memory.readRamRecordWord(CPU_INTERRUPTED_CONTEXT_ADDRESS) != 0u)
						throw std::runtime_error("Generated instruction did not retire through its ordinary window exception: cause "
							+ std::to_string(cpu.readCauseWord()) + ", run " + std::to_string(static_cast<int>(result)));
					std::cout << allocation.entries - before.entries << ' ' << cpu.readCauseWord() << ' ' << cpu.readEpcWord() << '\n';
#else
					throw std::runtime_error("Generated allocation proof requires BMSX_NATIVE_GATE_PROFILE and native blocks");
#endif
					break;
				}
#if defined(BMSX_CONFORMANCE_HEAP_ORACLE)
				case 'a':
				case 'd': {
					auto& frames = runtime.frameScheduler;
					const auto before = frames.lastTickSequence;
					const auto cycles = scheduler.nowCycles();
					const int result = op == 'a' ? static_cast<int>(frames.advanceLogicalTick(runtime, 0))
						: static_cast<int>(frames.stepInstruction(runtime, 1));
					std::cout << result << ' ' << (scheduler.nowCycles() - cycles) << ' ' << (frames.lastTickSequence != before)
						<< ' ' << cpu.fixedInterruptActive()
						<< ' ' << memory.readIoU32(IO_IRQ_FLAGS)
						<< ' ' << arena.occupiedBytes() << ' ' << heapBudget.usedBytes() << '\n';
					break;
				}
#endif
				case 'v': {
					int cycles;
					trace >> cycles;
					advanceRuntimeTime(runtime, cycles);
					std::cout << scheduler.nowCycles() << '\n';
					break;
				}
				case '>':
					if (!runtime.machine.gxGpu.backendCommandDrainPending()) throw std::runtime_error("Expected completed GPU command prefix");
					runtime.machine.gxGpu.retireExecutedCommands();
					break;
				case 'p': {
					i64 cycles;
					trace >> cycles;
					auto& frames = runtime.frameScheduler;
					const auto before = scheduler.nowCycles();
					const auto tick = frames.lastTickSequence;
					const bool completed = frames.runCyclesToNextLogicalTick(runtime, cycles);
					std::cout << completed << ' ' << scheduler.nowCycles() - before << ' '
						<< frames.lastTickSequence - tick << ' '
						<< cpu.isHaltedUntilIrq() << '\n';
					break;
				}
#if defined(BMSX_CONFORMANCE_HEAP_ORACLE)
				case 'A': {
					u32 bytes;
					trace >> bytes;
					std::cout << arena.allocate(bytes, true) << '\n';
					break;
				}
				case 'V': {
					u32 address;
					trace >> address;
					arena.free(address);
					break;
				}
#endif
				case 'c': {
					const auto values = runtime.readCompletionValues();
					std::cout << values.size();
					for (size_t i = 0; i < values.size(); ++i) {
						const auto value = values.get(i);
						std::cout << ' ' << static_cast<u32>(valueTag(value)) << ' ' << valuePayload(value);
					}
					std::cout << '\n';
					break;
				}
				case 'C': {
					const auto values = runtime.readCompletionValues();
					std::cout << (values.size() == 0 ? 0 : asInteger(values.get(0))) << '\n';
					break;
				}
#if defined(BMSX_CONFORMANCE_HEAP_ORACLE)
				case 'Y': {
					int array, hash;
					trace >> array >> hash;
					std::cout << bmsx::test::allocateTableReference(cpu, array, hash).address() << '\n';
					break;
				}
				case 'z': {
					u32 table;
					trace >> table;
					std::cout << collector.step(valueTable(table), valueNil(), valueNil(), 0u, false, 1) << '\n';
					break;
				}
				case 'y': {
					u32 string;
					trace >> string;
					std::cout << collector.step(valueString(string), valueNil(), valueNil(), 0u, false, 1) << '\n';
					break;
				}
#endif
				case 'Z': std::cout << cpu.readCauseWord() << ' ' << cpu.readLuaFaultReasonWord() << ' ' << cpu.readEpcWord() << '\n'; break;
				case 'F': std::cout << cpu.captureRuntimeState().hardHalted << '\n'; break;
				case '&': {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS) && defined(BMSX_NATIVE_GATE_PROFILE)
					int grant, generated;
					trace >> grant >> generated;
					if (generated) {
						auto& frame = *cpu.activeThread()->currentFrame;
						const u32 closure = frame.readControl(FrameField::Closure);
						const std::array original{frame.registers.get(0), frame.registers.get(1), frame.registers.get(2)};
						const std::array warm{valueBuiltinFunction(BuiltinFunctionId::ToInteger), original[1], original[2]};
						frame.registers.set(0, warm[0]);
						for (int visit = 0; visit < 128; ++visit) {
							if (visit != 0) cpu.beginCompletionCall(closure, {warm.data(), warm.size()});
							if (cpu.runUntilDepth(0, 4096) != RunResult::Halted)
								throw std::runtime_error("Read-only CALL warm-up did not reach its ordinary return.");
						}
						cpu.prepareSystemNativeCode();
						cpu.beginCompletionCall(closure, {original.data(), original.size()});
					} else cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
					const auto gate = static_cast<size_t>(NativeBlockExit::Call);
					const auto before = cpu.nativeGateProfile().exits[gate];
					const auto outcome = scheduler.runCpuSlice(0, grant, 0u, CpuRunKind::Scheduled);
					const auto after = cpu.nativeGateProfile().exits[gate];
					std::cout << static_cast<int>(outcome) << ' ' << grant - cpu.instructionBudgetRemaining
						<< ' ' << after.entries - before.entries << ' ' << after.returns - before.returns << ' '
						<< after.resumes - before.resumes << ' ' << after.exceptions - before.exceptions << '\n';
#else
					throw std::runtime_error("Ordinary CALL gate proof requires BMSX_NATIVE_GATE_PROFILE and native blocks");
#endif
					break;
				}

				case '!': {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS) && defined(BMSX_NATIVE_GATE_PROFILE)
					int grant, native, mode;
					trace >> grant >> native >> mode;
					if (native) {
						auto& frame = *cpu.activeThread()->currentFrame;
						const auto closure = frame.readControl(FrameField::Closure);
						const auto original = frame.registers.get(0);
						const std::array warm{valueInteger(73)};
						const std::array wanted{original};
						frame.registers.set(0, warm[0]);
						for (int visit = 0; visit < 128; ++visit) {
							if (visit != 0) cpu.beginCompletionCall(closure, {warm.data(), warm.size()});
							if (cpu.runUntilDepth(0, 4096) != RunResult::Halted)
								throw std::runtime_error("Warm scalar closed SETUP did not finish as an ordinary write");
						}
						cpu.prepareSystemNativeCode();
						cpu.beginCompletionCall(closure, {wanted.data(), wanted.size()});
					} else cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
					const auto gate = static_cast<size_t>(NativeBlockExit::WriteUpvalue);
					const auto before = cpu.nativeGateProfile().exits[gate];
					const auto result = scheduler.runCpuSlice(0, grant, 0u, mode == 0 ? CpuRunKind::Direct : CpuRunKind::Scheduled);
					const auto after = cpu.nativeGateProfile().exits[gate];
					std::cout << static_cast<int>(result) << ' ' << grant - cpu.instructionBudgetRemaining << ' '
						<< after.entries - before.entries << ' ' << after.returns - before.returns
						<< ' ' << after.resumes - before.resumes << ' ' << after.exceptions - before.exceptions << '\n';
#else
					throw std::runtime_error("SETUP gate proof requires BMSX_NATIVE_GATE_PROFILE and native blocks");
#endif
					break;
				}
				case 'W': {
					u32 address, word;
					trace >> address >> word;
					memory.writeRamRecordWord(address, word);
					break;
				}
				case 'O': {
					u32 address, word;
					trace >> address >> word;
					memory.writeMappedWord(address, word);
					break;
				}
				case 'H': {
					u32 first, end, hash = 0x811c9dc5u;
					trace >> first >> end;
					const auto* ram = memory.ramData();
					for (u32 i = first; i < end; ++i) hash = (hash ^ ram[i]) * 0x01000193u;
					std::cout << hash << '\n';
					break;
				}
				case 'M':
				case 'Q': {
					u32 address;
					trace >> address;
					MappedBusSignals signals = MAPPED_BUS_MASTER_CPU;
					if (op == 'Q') {
						u32 raw;
						trace >> raw;
						signals = static_cast<MappedBusSignals>(raw);
					}
					const u32 sequence = memory.readBusFaultSequence();
					const u32 value = memory.readMappedBusU32LE(address, signals);
					std::cout << value << ' ' << (memory.readBusFaultSequence() != sequence) << '\n';
					break;
				}
				case 'P': {
					const auto depth = cpu.getFrameDepth();
					std::cout << depth << ' ' << cpu.readFramePc(depth - 1) << '\n';
					break;
				}
				case '_': {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS) && defined(BMSX_NATIVE_GATE_PROFILE)
					cpu.prepareSystemNativeCode();
					const auto gate = static_cast<size_t>(NativeBlockExit::ScalarBoundary);
					const auto before = cpu.nativeGateProfile().exits[gate].entries;
					int cycles;
					trace >> cycles;
					cpu.runUntilDepth(0, cycles);
					std::cout << cpu.nativeGateProfile().exits[gate].entries - before << '\n';
#else
					throw std::runtime_error("Vector capture admission evidence requires native profiling.");
#endif
					break;
				}
				case 'N': cpu.requestNonMaskableInterrupt(); break;
				case 'h': cpu.clearHaltUntilIrq(); break;
				case 'i': {
					u32 flags;
					trace >> flags;
					runtime.machine.irqController.raise(flags);
					break;
				}
				case 'I': std::cout << cpu.enterPendingInterrupt() << '\n'; break;
				case 'r': {
					auto& controller = runtime.machine.systemController;
					controller.requestReset();
					const auto step = runtime.frameScheduler.stepInstruction(runtime, 1);
					const auto state = cpu.captureRuntimeState();
					std::cout << static_cast<int>(step) << ' ' << controller.hasResetRequest()
						<< ' ' << state.hardHalted << ' ' << state.activeThreadAddress << ' '
						<< state.previousActiveContextWord << '\n';
					break;
				}
				case 'R': {
					const auto before = scheduler.nowCycles();
					const auto pc = cpu.readFramePc(cpu.getFrameDepth() - 1);
					const auto requireRefusal = [&](auto&& change, std::string_view refusal) {
						try {
							change();
						} catch (const std::runtime_error& error) {
							if (std::string_view(error.what()) != refusal) throw;
							if (scheduler.nowCycles() != before || cpu.readFramePc(cpu.getFrameDepth() - 1) != pc
								|| !cpu.fixedInterruptActive())
								throw std::runtime_error("Refused control transfer changed suspended execution");
							return;
						}
						throw std::runtime_error("Control transfer entered while fixed execution was suspended");
					};
					const std::string_view fixedRefusal = "System IRQ must retire before reset.";
					requireRefusal([&] { runtime.rebootSystem(); }, fixedRefusal);
					requireRefusal([&] { cpu.reset(); }, fixedRefusal);
					requireRefusal([&] { runtime.callClosure(0u); }, "External Lua closure execution requires a settled CPU and device frontier.");
#if defined(BMSX_CONFORMANCE_HEAP_ORACLE)
					requireRefusal([&] { bmsx::test::GcHeap::abortCompletionCall(cpu, 0); }, "Fixed execution must retire before replacing code execution.");
#endif
					std::cout << "reset deferred\n";
					break;
				}
				case 'S': saved = captureRuntimeSaveState(runtime); break;
				case 'U': applyRuntimeSaveState(runtime, saved); break;
				case 'l': ramHistory.capture(memory, nullptr, historyBaseline); break;
				case 's':
					captureRuntimeCheckpointState(runtime, historyCheckpoint);
					ramHistory.capture(memory, &historyBaseline, historyPartial);
					break;
				case 'u':
					ramHistory.capture(memory, &historyPartial, historyEnd);
					ramHistory.restore(memory, historyEnd, historyPartial);
					applyRuntimeCheckpointState(runtime, historyCheckpoint, RuntimeRestoreOrigin::HistorySeek);
					break;
				case '[': {
					ExecutionDomainId slot;
					std::string path;
					trace >> slot >> path;
					runtime.machine.cartridgeController.installRom(slot, replacementRoms.emplace_back(loadFile(path.c_str())));
					cpu.replaceExecutionImage(*runtime.machine.executionAddressSpace.resolveDomain(slot));
					break;
				}
				case '^':
				case '+': {
					std::string path;
					trace >> path;
					if (op == '+') memory.ramWriteWatches().armHistoryWrites();
					memory.installSystemRom(replacementRoms.emplace_back(loadFile(path.c_str())));
					if (op == '^') {
						runtime.rebootSystem();
						break;
					}
					bool published = true, blocked = false;
					try {
						cpu.replaceExecutionImage(runtime.machine.executionAddressSpace.resolveSystemDomain());
					} catch (const std::runtime_error& error) {
						if (std::string_view(error.what()) != "Replacement image requires an installed operand binding.") throw;
						published = false;
						try {
							cpu.runUntilDepth(0, 1);
						} catch (const std::runtime_error& refusal) {
							if (std::string_view(refusal.what()) != "Installed ROM must be published before CPU execution.") throw;
							blocked = true;
						}
					}
					const bool dirty = memory.ramWriteWatches().historyPageDirty(0, memory.ramByteCount() >> MAPPED_PAGE_BYTE_SHIFT);
					memory.ramWriteWatches().disarmHistoryWrites();
					std::cout << published << ' ' << blocked << ' ' << dirty;
#if defined(BMSX_CONFORMANCE_HEAP_ORACLE)
					std::cout << ' ' << arena.occupiedBytes() << ' ' << heapBudget.usedBytes();
#endif
					std::cout << '\n';
					break;
				}
				case 'X': applyRuntimeSaveState(runtime, decodeRuntimeSaveState(loadFile(argv[3]), PSX_MACHINE_SPEC.ramBytes,
					PSX_MACHINE_SPEC.gxGpuVramBytes)); break;
				case 'x': {
					std::string path;
					trace >> path;
					const auto bytes = encodeRuntimeSaveState(captureRuntimeSaveState(runtime));
					std::ofstream file(path, std::ios::binary);
					if (!file.write(reinterpret_cast<const char*>(bytes.data()), static_cast<std::streamsize>(bytes.size())))
						throw std::runtime_error("Could not export C++ checkpoint");
					break;
				}
				default: throw std::runtime_error("Unknown fixture operation");
			}
			if (!trace) throw std::runtime_error("Incomplete fixture operation");
		}
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
