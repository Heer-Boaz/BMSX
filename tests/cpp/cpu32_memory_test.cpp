#include "machine/cpu/value_arithmetic.h"
#include "support/number32_cpu_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/bytecode_writer.h"

#include <algorithm>
#include <iostream>
#include <stdexcept>
#include <string_view>
#include <utility>

namespace {
using namespace bmsx;
using test::Number32Machine;
constexpr u32 MEMORY_BSS_BYTES = 2 * MAPPED_PAGE_BYTE_SIZE;
constexpr u32 LAST_STATIC_WORD = DYNAMIC_RAM_BASE + MEMORY_BSS_BYTES - sizeof(u32);
// A memory access names its format family and word displacement C.
struct Access { Bc first; u8 displacement; };
constexpr Access LOAD{Bc::LDW, 0}, LOAD_DISPLACED{Bc::LDW, 255}, STORE{Bc::STW, 0}, STORE_DISPLACED{Bc::STW, 255},
	STORE_WORDS{Bc::STWORDS, 0};
constexpr std::pair<std::string_view, Access> FORMAT_CASES[] = {
	{"load", LOAD}, {"load_displaced", LOAD_DISPLACED},
	{"store", STORE}, {"store_displaced", STORE_DISPLACED},
};
void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}
test::Blua32TestImage program(Access access, u8 kind, bool known = false, bool alias = false) {
	test::Blua32TestImage image;
	image.constants = {Blua32FloatConstant{0xffa12345}, i32{DYNAMIC_RAM_BASE + 0x400}, i32{16777217}};
	image.text.resize(7 * INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::LOADK, 7, 0);
	writeAD(image.text, 1, known ? Bc::LOADK : Bc::MOV, 0, known ? 1 : 0);
	writeAD(image.text, 2, known ? Bc::LOADK : Bc::MOV, 2, 2);
	// The source register aliases its own destination in one load variant.
	const u8 target = alias ? 0 : 2;
	if (access.first == Bc::STWORDS) writeABC(image.text, 3, Bc::STWORDS, target, 0, kind);
	else writeABC(image.text, 3, static_cast<Bc>(static_cast<u8>(access.first) + kind), target, 0, access.displacement);
	writeAD(image.text, 4, Bc::RET, target, 2);
	writeAD(image.text, 5, Bc::HALT, 0, 0);
	writeAJ(image.text, 6, Bc::JMP, 0, -2);
	image.functions = {{.firstWord=0, .wordCount=5, .numParams=8, .maxStack=24},
		{.firstWord=5, .wordCount=2, .maxStack=8}};
	image.exceptionFunctionIndex = 1;
	return image;
}
void parity(Number32Machine& native, Number32Machine& scalar) {
	const auto a = native.cpu.captureRuntimeState(), b = scalar.cpu.captureRuntimeState();
	require(a.lastPc == b.lastPc && a.causeWord == b.causeWord && a.epcWord == b.epcWord &&
		a.badAddressWord == b.badAddressWord && a.luaFaultReasonWord == b.luaFaultReasonWord &&
		a.hardHalted == b.hardHalted && a.memoryWriteBlocked == b.memoryWriteBlocked &&
		a.memoryWriteBlockedAddress == b.memoryWriteBlockedAddress,
		"memory exits retain exact fault and blocking state");
	const auto nativeResults = native.cpu.readCompletionValues(), scalarResults = scalar.cpu.readCompletionValues();
	require(nativeResults.size() == scalarResults.size(), "completed memory programs return the same result count");
	for (size_t i = 0; i < nativeResults.size(); ++i)
		require(nativeResults.get(i) == scalarResults.get(i), "completed memory programs return the same scalar values");
	require(native.memory.ramBusEnd() == scalar.memory.ramBusEnd(), "the public RAM window agrees");
	require(std::equal(native.memory.ramData(), native.memory.ramData() + native.memory.ramBusEnd() - RAM_BASE, scalar.memory.ramData()),
		"public memory effects, including a partial word span, match exactly");
}
void requireNative(CPU& cpu) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
	require(cpu.nativeGateProfile().exits[static_cast<size_t>(NativeBlockExit::ScalarBoundary)].entries == 0,
		"an admitted memory operation must not escape to the interpreter");
#else
	(void)cpu;
#endif
}
void setup(Number32Machine& m, Value address, Value value) {
	auto r = m.cpu.activeThread()->currentFrame->registers;
	r.set(0, address); r.set(2, value); r.set(3, valueInteger(-1)); r.set(4, valueBool(true));
	m.memory.writeMappedWord(DYNAMIC_RAM_BASE + 0x400, 0x7fa12345);
	m.memory.writeMappedWord(DYNAMIC_RAM_BASE + 0x404, 0xffa12345);
	m.memory.writeMappedWord(LAST_STATIC_WORD, 0x3ff00000);
}
void scalarFormats(Access access) {
	const Value addresses[] = {valueInteger(DYNAMIC_RAM_BASE+0x400), valueInteger(DYNAMIC_RAM_BASE+0x401),
		valueInteger(DYNAMIC_RAM_BASE+0x402), valueInteger(LAST_STATIC_WORD),
		valueInteger(IO_SYS_TIME_MS), valueInteger(0xfffffffcu), valueInteger(0), valueFloat(DYNAMIC_RAM_BASE+0x400),
		valueFloatBits(0x7fc00000), valueBool(true)};
	for (u8 kind=0; kind<=5; ++kind)
		for (Value address : addresses)
			for (int grant : {1,2,5,6,7,8,9,10,11,12,32}) {
				const auto image = program(access, kind);
				Number32Machine native(image, true, MEMORY_BSS_BYTES), scalar(image, false, MEMORY_BSS_BYTES);
				setup(native,address,valueFloatBits(0xffa12345));setup(scalar,address,valueFloatBits(0xffa12345));
				const auto nativeResult = test::runFixtureSchedule(native.cpu, {grant, 1000});
				const auto scalarResult = test::runFixtureSchedule(scalar.cpu, {grant, 1000});
				require(nativeResult.result == RunResult::Halted && scalarResult.result == RunResult::Halted,
					"each memory program reaches RET or its fault handler independently");
				require(nativeResult.consumed == scalarResult.consumed, "completed memory programs retain their full guest charge");
				parity(native,scalar);
				if (grant == 32) requireNative(native.cpu);
			}
}
void directValuesAndAliases() {
	for (Access access : {LOAD, STORE}) for (u8 kind=0; kind<=5; ++kind)
		for (bool known : {false,true}) for (bool alias : {false,true})
			for (Value value : {valueInteger(16777217),valueInteger(INT32_MIN),valueFloatBits(0x80000000),
				valueFloatBits(0xffa12345),valueFloat(-2.75f),valueBool(true)}) {
				const auto image=program(access,kind,known,alias);
				Number32Machine native(image, true, MEMORY_BSS_BYTES), scalar(image, false, MEMORY_BSS_BYTES);
				setup(native,valueInteger(DYNAMIC_RAM_BASE+0x400),value);setup(scalar,valueInteger(DYNAMIC_RAM_BASE+0x400),value);
				test::runFixedOffer(native.cpu,scalar.cpu,32);parity(native,scalar);requireNative(native.cpu);
#if defined(BMSX_NATIVE_GATE_PROFILE)
				if ((access.first==Bc::LDW || valueIsInteger(value) || (kind>=4 && valueIsFloat(value))) &&
					(!known || alias || kind>=4 || valueIsInteger(value))) {
					const auto& profile=native.cpu.nativeGateProfile();
					require(profile.exits[static_cast<size_t>(NativeBlockExit::ReadMemory)].entries == 0 &&
						profile.exits[static_cast<size_t>(NativeBlockExit::WriteMemory)].entries == 0,
						"ordinary RAM with admitted source types stays inside generated code");
				}
#endif
			}
}
void watchedAndCounted() {
	for (const Access access : {STORE, STORE_DISPLACED, STORE_WORDS}) {
		const bool words = access.first == Bc::STWORDS, displaced = access.displacement != 0;
		const auto image=program(access,words?3:5);
		Number32Machine native(image, true, MEMORY_BSS_BYTES), scalar(image, false, MEMORY_BSS_BYTES);
		const u32 address=DYNAMIC_RAM_BASE+MAPPED_PAGE_BYTE_SIZE-4;
		for (auto* m : {&native,&scalar}) {
			setup(*m,valueInteger(address-(displaced?1020u:0)),valueInteger(16777217));
			MappedPageBinding binding;
			m->memory.bindMappedPage(address+4,MAPPED_BUS_MASTER_CPU,binding);
			binding.writeWatch.armWord(0);
		}
		test::runFixedOffer(native.cpu,scalar.cpu,32);parity(native,scalar);requireNative(native.cpu);
		if (words) {
			require(native.memory.readMappedWord(address)==16777217u && native.memory.readMappedWord(address+4)==0xffffffffu &&
				native.memory.readMappedWord(address+8)==0xffa12345, "counted stores retain earlier effects before a bad third source");
			require(native.cpu.readLuaFaultReasonWord()==LUA_FAULT_REASON_INVALID_ARGUMENT, "the partial span reports its source fault");
			require(native.cpu.instructionBudgetRemaining<32-3,"the started counted span pays all three words before its partial source fault");
		} else {
			require(native.memory.readMappedF64LE(address)==16777217.0, "a watched F64 transfer widens Integer exactly");
#if defined(BMSX_NATIVE_GATE_PROFILE)
			require(native.cpu.nativeGateProfile().exits[static_cast<size_t>(NativeBlockExit::WriteMemory)].entries==1,
				"the second page's watch leaves before either direct store");
#endif
		}
	}
}
void retainedWrites() {
	struct Device { bool ready=false; std::vector<u32> words; int lowProbes=0, highProbes=0; };
	constexpr u32 port=IO_BASE+0x5000;
	for (bool bad : {false,true}) {
		const auto image=program(STORE,5);
		Number32Machine native(image, true, MEMORY_BSS_BYTES), scalar(image, false, MEMORY_BSS_BYTES);
		Device devices[2];
		for (int i=0;i<2;++i) {
			auto& m=i==0?native:scalar;
			setup(m,valueInteger(port),bad?valueBool(true):valueInteger(16777217));
			for (u32 address : {port,port+4}) {
				m.memory.mapIoWrite(address,&devices[i],[](void* context,u32,u32 word,MappedBusSignals) {
					static_cast<Device*>(context)->words.push_back(word);
				});
				m.memory.mapIoWriteReady(address,[](void* context,u32 address,MappedBusSignals) {
					auto& device=*static_cast<Device*>(context);
					if (address==port) ++device.lowProbes; else ++device.highProbes;
					return device.ready;
				});
			}
		}
		test::runFixedOffer(native.cpu,scalar.cpu,32);parity(native,scalar);requireNative(native.cpu);
		require(native.cpu.isMemoryWriteBlocked() && native.cpu.instructionBudgetRemaining<32 &&
			native.cpu.readLuaFaultReasonWord()==0 && devices[0].words.empty(),
			"F64 readiness precedes source conversion and retains one format charge");
		for (auto* m : {&native,&scalar}) {
			const auto snapshot=m->cpu.captureRuntimeState();
			m->cpu.restoreRuntimeState(snapshot);
		}
		for (int i=0;i<2;++i) { devices[i].ready=true;(i==0?native:scalar).cpu.resumeMemoryWrite(port); }
		test::runFixedOffer(native.cpu,scalar.cpu,0);parity(native,scalar);
		require(devices[0].words.empty(),"zero grant does not commit a ready retained transfer");
		test::runFixedOffer(native.cpu,scalar.cpu,32);parity(native,scalar);
		require(devices[0].words==devices[1].words && devices[0].highProbes==0 && devices[1].highProbes==0,
			"F64 checks readiness at its starting address only, including after restore");
		if (bad)
			require(devices[0].words.empty() && native.cpu.readLuaFaultReasonWord()==LUA_FAULT_REASON_INVALID_ARGUMENT &&
				native.cpu.instructionBudgetRemaining>32-BASE_CYCLES[static_cast<size_t>(OpCode::STORE_MEM_D)],"a resumed source fault does not charge the format again");
		else
			require(devices[0].words==std::vector<u32>{0x10000000,0x41700000} &&
				native.cpu.instructionBudgetRemaining==32-BASE_CYCLES[static_cast<u8>(OpCode::RET)],
				"a resumed transfer writes exact low/high words and pays only RET");
	}
}
} // namespace
int main(int argc, char** argv) {
	try {
		const bool all = argc == 1;
		const std::string_view selected = argc == 2 ? argv[1] : "";
		bool ran = false;
		for (const auto [name, access] : FORMAT_CASES) if (all || selected == name) {
			std::cerr << name << " formats\n";
			scalarFormats(access);
			ran = true;
		}
		if (all || selected == "contexts") {
			std::cerr << "direct values\n";directValuesAndAliases();
			std::cerr << "watches and counted stores\n";watchedAndCounted();
			std::cerr << "retained writes\n";retainedWrites();
			ran = true;
		}
		require(ran, "Select load, load_displaced, store, store_displaced or contexts");
		std::cout << "Native compact memory formats, faults, raw Float words, watches and partial spans passed\n";
		return 0;
	} catch (const std::exception& error) { std::cerr << error.what() << '\n';return 1; }
}
