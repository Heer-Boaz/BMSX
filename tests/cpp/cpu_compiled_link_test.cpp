#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/value_arithmetic.h"
#include "machine/cpu/jit/compiler.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/common/numeric.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/value_bank.h"

#include <algorithm>
#include <array>
#include <iostream>
#include <optional>
#include <stdexcept>
#include <utility>
#include <vector>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

std::vector<int> fundingFor(int total, int quantum) {
	std::vector<int> funding(static_cast<size_t>(total / quantum), quantum);
	if (total % quantum != 0) funding.push_back(total % quantum);
	return funding;
}

struct CpuMachine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	CpuMachine(const test::Blua32TestImage& image, bool scalar)
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, image, test::RAM_CODE_FIXTURE_BYTES))
		, memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes)
		, irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; },
			nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	}
};

void requireParity(CpuMachine& native, CpuMachine& scalar) {
	const auto& first = *native.cpu.activeThread()->frameAtDepth(0);
	const auto& second = *scalar.cpu.activeThread()->frameAtDepth(0);
	require(first.readControl(bmsx::FrameField::Pc) == second.readControl(bmsx::FrameField::Pc) && static_cast<bmsx::i32>(first.readControl(bmsx::FrameField::Top)) == static_cast<bmsx::i32>(second.readControl(bmsx::FrameField::Top))
		&& native.cpu.readCurrentInstructionPc() == scalar.cpu.readCurrentInstructionPc()
		&& native.cpu.lastPc == scalar.cpu.lastPc,
		"completed linked work publishes the same PC, WIDE body and register extent as scalar instructions");
	for (int reg = 0; reg < 12; ++reg) require(first.registers.get(reg) == second.registers.get(reg),
		"completed linked work preserves each raw live register");
}

void grantsAndTargetRetirement(bool inRam) {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::ADD), 8, 8, 1);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::JMPIF), 2, 0, 2);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::UNM), 0, 0, 0);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::JMP), 0, 0, 2);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::SHL), 0, 0, 1);
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::MOV), 3, 8, 0);
	writeInstruction(image.text, 6, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 7, static_cast<u8>(OpCode::ADD), 4, 0, 8);
	writeInstruction(image.text, 8, static_cast<u8>(OpCode::JMP), 0, 63, 55, 255);
	image.functions = {{.firstWord = 0, .wordCount = 9, .maxStack = 12}};
	CpuMachine native(image, false), scalar(image, true);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	native.cpu.setNativeCompilationProfiling(true);
#endif
	const u32 startPc = inRam ? DYNAMIC_RAM_BASE : native.rom.textAddress;
	for (auto* machine : {&native, &scalar}) {
		if (inRam) machine->memory.writeBytes(startPc, image.text.data(), image.text.size());
		auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
		frame.registers.set(0, valueInteger(2)); frame.registers.set(1, valueInteger(1)); frame.registers.set(8, valueInteger(0));
	}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// The direct-entry test below exercises internal links on both sides.
	if (!inRam) native.cpu.prepareSystemNativeCode();
#endif
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	// Request the root before either branch can submit a different job.
	for (int visit = 0; visit < NATIVE_BLOCK_COMPILATION_THRESHOLD + 8; ++visit) {
		for (auto* machine : {&native, &scalar}) machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID,
			machine->rom.functionAddresses[0], startPc);
		test::runFixedOffer(native.cpu, scalar.cpu, 1);
	}
	test::waitForNativeEntry(native.cpu, *native.cpu.activeThread()->frameAtDepth(0)->decodedPage,
		(startPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
#endif
	for (const bool flag : {true, false}) {
		for (auto* machine : {&native, &scalar}) {
			machine->cpu.activeThread()->frameAtDepth(0)->registers.set(2, valueBool(flag));
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], startPc);
		}
		require(test::runFixedOffer(native.cpu, scalar.cpu, 2048) == RunResult::Yielded, "warm both branch paths");
	}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	const u32 base = (startPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	test::waitForNativeEntry(native.cpu, page, base);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (inRam) for (const bool flag : {true, false}) {
		const u32 target = base + (flag ? 4u : 2u);
		// The single worker can still own another branch or a feedback job.
		// Publish submitted work, then exercise the desired edge with a real
		// grant. Polling with no budget cannot request a missing branch.
		test::waitForFixtureWorkerRequests(native.cpu);
		for (int pass = 0; pass < 4; ++pass) {
			for (auto* machine : {&native, &scalar}) {
				machine->cpu.activeThread()->frameAtDepth(0)->registers.set(2, valueBool(flag));
				machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], startPc);
			}
			test::runFixedOffer(native.cpu, scalar.cpu, 2048);
			test::waitForFixtureWorkerRequests(native.cpu);
			if (page.nativeBlocks && page.nativeBlocks->entry(target)) break;
		}
		require(page.nativeBlocks && page.nativeBlocks->entry(target),
			"the worker publishes the actual exercised RAM branch after competing jobs drain");
	}
	if (inRam) for (const bool flag : {true, false}) {
		for (auto* machine : {&native, &scalar}) {
			machine->cpu.activeThread()->frameAtDepth(0)->registers.set(2, valueBool(flag));
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], startPc);
		}
		test::runFixedOffer(native.cpu, scalar.cpu, 2048);
	}
#endif
	const auto* root = page.nativeBlocks->entry(base).get();
	require(page.nativeBlocks->entry(base + 2) && page.nativeBlocks->entry(base + 4),
		"both branch paths have published native entries");
	if (inRam) {
		u32 externalLinks = 0;
		for (const auto& block : page.nativeBlocks->blocks()) {
			if (!block) continue;
			const auto countLink = [&](const NativeBlockExitSite& exit) {
				if (exit.link.target && exit.link.target->region != block->region) ++externalLinks;
			};
			countLink(block->terminal);
			for (const auto& exit : block->sideExits) countLink(exit);
		}
		require(externalLinks != 0, "warm independent same-page entries really chain across owners");
	}
	if (!inRam) {
		require(root->region == page.nativeBlocks->entry(base + 2)->region
			&& root->region == page.nativeBlocks->entry(base + 4)->region,
			"a discovered ROM graph keeps both branch targets as internal entries");
	for (const bool flag : {false, true}) for (const u32 start : {0u, 2u, 4u, 6u}) for (int grant = 2; grant <= 64; ++grant) {
		std::array<Value, 12> registers; registers.fill(valueInteger(0));
		registers[0] = valueInteger(2); registers[1] = valueInteger(1); registers[2] = valueBool(flag);
		auto expected = registers;
		auto slots = test::valueBank(registers);
		int remaining = grant, top = 0;
		u32 segment = start;
		const NativeBlockExitSite* expectedExit;
		for (;;) {
			const auto& current = *page.nativeBlocks->entry(base + segment);
			if (remaining <= 0) { expectedExit = nullptr; break; }
			if (segment == 0) {
				expected[8] = valueInteger(asInteger(expected[8]) + 1); top = std::max(top, 9);
			} else if (segment == 2) {
				expected[0] = valueInteger(-asInteger(expected[0])); top = std::max(top, 1);
			} else if (segment == 4) {
				expected[0] = valueInteger(static_cast<i32>(valuePayload(expected[0]) << 1u)); top = std::max(top, 1);
			} else {
				expected[4] = valueInteger(asInteger(expected[0]) + asInteger(expected[8])); top = std::max(top, 5);
			}
			remaining -= BASE_CYCLES[static_cast<u8>(OpCode::ADD)];
			expectedExit = &current.terminal;
			if (segment == 0) {
				if (flag) expectedExit = &current.sideExits.back();
				segment = flag ? 4u : 2u;
			} else if (segment == 4) {
				expected[3] = expected[8]; top = std::max(top, 4); segment = 6;
			} else if (segment == 2) segment = 6;
			else segment = 0;
			remaining -= BASE_CYCLES[static_cast<u8>(OpCode::ADD)];
			if (remaining <= 0) break;
		}
		NativeBlockRunState run{.constants = native.cpu.activeThread()->frameAtDepth(0)->executionImage->constPool,
			.remainingCycles = grant};
		const auto* exit = page.nativeBlocks->entry(base + start)->run(slots.view(), run);
		require((expectedExit ? exit == expectedExit : exit->exit == NativeBlockExit::ScalarBoundary) && run.remainingCycles == remaining && run.registerTop == top,
			"one native entry traverses both branches, a WIDE merge and a backedge without a CPU dispatcher or intermediate frame");
		require(test::matchesValues(slots.view(), expected), "linked execution preserves all live register values");
	}
	}

#endif
	const int loopCycles = 2 * BASE_CYCLES[static_cast<u8>(OpCode::ADD)] + BASE_CYCLES[static_cast<u8>(OpCode::JMPIF)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::SHL)] + BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	const auto restart = [&](Value flag) {
		for (auto* machine : {&native, &scalar}) {
			auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
			frame.registers.clear(0, 12); frame.registers.set(0, valueInteger(2)); frame.registers.set(1, valueInteger(1));
			frame.registers.set(2, flag); frame.registers.set(8, valueInteger(0)); frame.setTop(0);
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], startPc);
		}
	};
	const std::pair<Value, bool> flags[] = {{valueFromTag(ValueTag::True, 57), true}, {valueFromTag(ValueTag::False, 93), false},
		{valueFromTag(ValueTag::Nil, 72), false}, {valueInteger(0), true}, {valueFloatBits(0x7fc00000u), true}};
	for (const auto [flag, truthy] : flags) for (int grant = 1; grant <= 96; ++grant) {
		restart(flag);
		const auto funding = fundingFor(8 * loopCycles, grant);
		for (auto* machine : {&native, &scalar}) {
			const auto executed = test::runFixtureSchedule(machine->cpu, funding);
			const auto& frame = *machine->cpu.activeThread()->currentFrame;
			require(executed.result == RunResult::Yielded && executed.consumed == 8 * loopCycles
				&& frame.readControl(FrameField::Pc) == startPc && frame.readWindow(FrameField::Top) == 9 && frame.registers.get(8) == valueInteger(8)
				&& frame.registers.get(0) == valueInteger(truthy ? 512 : 2)
				&& test::samePublishedValue(frame.registers.get(3), truthy ? valueInteger(8) : valueNil())
				&& frame.registers.get(4) == valueInteger(truthy ? 520 : 10),
				"independent short funding completes eight priced branch loops with exact truthiness and live values");
		}
		requireParity(native, scalar);
	}
	if (!inRam) return;
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	test::waitForFixtureWorkerRequests(native.cpu);
#endif
	std::array<u8, INSTRUCTION_BYTES> replacement{};
	writeInstruction(replacement, 0, static_cast<u8>(OpCode::SUB), 4, 0, 8);
	for (auto* machine : {&native, &scalar}) machine->memory.writeBytes(DYNAMIC_RAM_BASE + 7u * INSTRUCTION_BYTES,
		replacement.data(), replacement.size());
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (page.nativeBlocks) for (u32 entry = 0; entry < DECODED_PAGE_WORDS; ++entry) {
		const auto& block = page.nativeBlocks->entry(entry);
		require(!block || entry > 7u || entry + block->sourceWords <= 7u,
			"rewriting the WIDE body retires every native source that depends on it");
	}
#endif
	restart(valueBool(true));
	test::runFixedOffer(native.cpu, scalar.cpu, 128 * loopCycles);
	requireParity(native, scalar);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	test::waitForFixtureWorkerRequests(native.cpu);
	for (int pass = 0; pass < 4 && (!page.nativeBlocks || !page.nativeBlocks->entry(0) || !page.nativeBlocks->entry(4)); ++pass) {
		test::runFixedOffer(native.cpu, scalar.cpu, 128 * loopCycles);
		test::waitForFixtureWorkerRequests(native.cpu);
	}
#endif
	test::waitForNativeEntry(native.cpu, page, 0);
	require(page.nativeBlocks && page.nativeBlocks->entry(0) && page.nativeBlocks->entry(4),
		"both the surviving source and updated target have native entries");
#endif
	restart(valueBool(true));
	test::runFixedOffer(native.cpu, scalar.cpu, 50000 * loopCycles);
	require(native.cpu.readFramePc(0) == startPc && native.cpu.readFrameRegister(0, 8) == valueInteger(50000)
		&& native.cpu.readFrameRegister(0, 4) == valueInteger(-50000),
		"the regenerated SUB target completes a long bounded-stack loop with its new effect");
	requireParity(native, scalar);
	// This also destroys a cyclic incoming/outgoing graph under the sanitizers.
	native.cpu.reset();
}

void crossPageLinksRetireTheirTargetsAndKeepBoundedStack() {
	test::Blua32TestImage image; image.text.resize(2 * MAPPED_PAGE_BYTE_SIZE);
	constexpr u32 second = DECODED_PAGE_WORDS;
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::ADD), 8, 8, 1);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::JMP), 0, 3, 62);
	writeInstruction(image.text, second, static_cast<u8>(OpCode::MUL), 0, 0, 1);
	writeInstruction(image.text, second + 1, static_cast<u8>(OpCode::MOV), 3, 8, 0);
	writeInstruction(image.text, second + 2, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, second + 3, static_cast<u8>(OpCode::ADD), 4, 0, 8);
	writeInstruction(image.text, second + 4, static_cast<u8>(OpCode::JMP), 0, 59, 59, 255);
	image.functions = {{.firstWord = 0, .wordCount = second + 5, .maxStack = 12}};
	CpuMachine native(image, false), scalar(image, true);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	native.cpu.setNativeCompilationProfiling(true);
#endif
	for (auto* machine : {&native, &scalar}) {
		machine->memory.writeBytes(DYNAMIC_RAM_BASE, image.text.data(), image.text.size());
		auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
		frame.registers.set(0, valueInteger(2)); frame.registers.set(1, valueInteger(1)); frame.registers.set(8, valueInteger(0));
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], DYNAMIC_RAM_BASE);
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 2048);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	test::waitForFixtureWorkerRequests(native.cpu);
	auto& decodedPages = native.cpu.activeThread()->frameAtDepth(0)->executionImage->decodedPages;
	auto& sourceDecoded = *decodedPages.find(DYNAMIC_RAM_BASE);
	auto& targetDecoded = *decodedPages.find(DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE);
	for (int pass = 0; pass < 4 && (!sourceDecoded.nativeBlocks || !sourceDecoded.nativeBlocks->entry(0)
		|| !targetDecoded.nativeBlocks || !targetDecoded.nativeBlocks->entry(0)); ++pass) {
		test::runFixedOffer(native.cpu, scalar.cpu, 2048);
		test::waitForFixtureWorkerRequests(native.cpu);
	}
	test::waitForNativeEntry(native.cpu, sourceDecoded, 0);
	test::waitForNativeEntry(native.cpu, targetDecoded, 0);
	test::runFixedOffer(native.cpu, scalar.cpu, 2048);
	test::waitForFixtureWorkerRequests(native.cpu);
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	const auto& lookup = *native.cpu.activeThread()->frameAtDepth(0)->executionImage->nativeCodeLookup;
	auto* firstPage = lookup.find(DYNAMIC_RAM_BASE, 0);
	auto* secondPage = lookup.find(DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE, 0);
	const auto* root = firstPage->nativeBlocks->entry(0).get();
	const auto* target = secondPage->nativeBlocks->entry(0).get();
	require(firstPage->nativeCode && (*firstPage->nativeCode->cell(0))
		&& secondPage->nativeCode && (*secondPage->nativeCode->cell(0)), "compiled pages publish their native dispatch words");
	require(root && target && root->terminal.link.target == target && target->terminal.link.target == root,
		"both cross-page edges enter the real successor body without the CPU dispatcher");
	root->terminal.link.disconnect();
#endif
	const int loopCycles = 2 * BASE_CYCLES[static_cast<u8>(OpCode::ADD)] + BASE_CYCLES[static_cast<u8>(OpCode::MUL)]
		+ BASE_CYCLES[static_cast<u8>(OpCode::MOV)] + 2 * BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	const auto restart = [&] {
		for (auto* machine : {&native, &scalar}) {
			auto& frame = *machine->cpu.activeThread()->currentFrame;
			frame.registers.clear(0, 12); frame.registers.set(0, valueInteger(2)); frame.registers.set(1, valueInteger(1));
			frame.registers.set(8, valueInteger(0)); frame.setTop(0);
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], DYNAMIC_RAM_BASE);
		}
	};
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// Admission of a successor is a native-local assertion. The complete-work
	// comparison below gives both backends the same predeclared funding.
	for (const int extra : {0, 1}) {
		restart(); root->terminal.link.disconnect();
		require(native.cpu.runUntilDepth(0, root->terminal.cycles + extra) == RunResult::Yielded,
			"the native cross-page source publishes its own exhausted frontier");
		require(extra == 0 ? !root->terminal.link.target : root->terminal.link.target == target,
			"only positive remaining credit admits and links the warm cross-page successor");
	}
#endif
	for (int grant = 1; grant <= 128; ++grant) {
		restart();
		const auto funding = fundingFor(8 * loopCycles, grant);
		for (auto* machine : {&native, &scalar}) {
			const auto executed = test::runFixtureSchedule(machine->cpu, funding);
			require(executed.result == RunResult::Yielded && executed.consumed == 8 * loopCycles
				&& machine->cpu.readFramePc(0) == DYNAMIC_RAM_BASE && machine->cpu.readFrameRegister(0, 8) == valueInteger(8)
				&& machine->cpu.readFrameRegister(0, 3) == valueInteger(8) && machine->cpu.readFrameRegister(0, 4) == valueInteger(10),
				"short independent funding completes eight exact cross-page loops");
		}
		requireParity(native, scalar);
	}
	std::array<u8, INSTRUCTION_BYTES> replacement{};
	writeInstruction(replacement, 0, static_cast<u8>(OpCode::SUB), 4, 0, 8);
	for (auto* machine : {&native, &scalar}) machine->memory.writeBytes(
		DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE + 3 * INSTRUCTION_BYTES, replacement.data(), replacement.size());
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	require(firstPage->nativeBlocks->entry(0).get() == root && !root->terminal.link.target,
		"retiring a cross-page target disconnects its incoming edge without discarding the independent source");
	require((*firstPage->nativeCode->cell(0)) && secondPage->nativeCode && (*secondPage->nativeCode->cell(0)) == nullptr,
		"retirement withdraws the native dispatch bank before releasing the last target region");
#endif
	restart();
	test::runFixedOffer(native.cpu, scalar.cpu, 128 * loopCycles);
	requireParity(native, scalar);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	test::waitForFixtureWorkerRequests(native.cpu);
	for (int pass = 0; pass < 4 && (!targetDecoded.nativeBlocks || !targetDecoded.nativeBlocks->entry(0)); ++pass) {
		test::runFixedOffer(native.cpu, scalar.cpu, 128 * loopCycles);
		test::waitForFixtureWorkerRequests(native.cpu);
	}
	test::waitForNativeEntry(native.cpu, targetDecoded, 0);
	test::runFixedOffer(native.cpu, scalar.cpu, 128 * loopCycles);
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	require(root->terminal.link.target == secondPage->nativeBlocks->entry(0).get(), "a rewritten target regenerates and links again");
	require(secondPage->nativeCode && (*secondPage->nativeCode->cell(0)), "a regenerated target republishes its native dispatch word");
#endif
	restart();
	test::runFixedOffer(native.cpu, scalar.cpu, 50000 * loopCycles);
	require(native.cpu.readFramePc(0) == DYNAMIC_RAM_BASE && native.cpu.readFrameRegister(0, 8) == valueInteger(50000)
		&& native.cpu.readFrameRegister(0, 4) == valueInteger(-49998),
		"a long regenerated cross-page loop retains bounded host stack and executes the replacement SUB");
	requireParity(native, scalar);
	native.cpu.reset();
}

void shortGrantsDoNotPromoteSequentialPositions(bool inRam) {
	test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	for (u32 word = 0; word < 12; ++word) writeInstruction(image.text, word, static_cast<u8>(OpCode::ADD), 0, 0, 1);
	writeInstruction(image.text, 12, static_cast<u8>(OpCode::JMP), 0, 63, 51, 255); // -13 words
	writeInstruction(image.text, 32, static_cast<u8>(OpCode::JMP), 0, 63, 35, 255); // enter word 4
	image.functions = {{.firstWord = 0, .wordCount = 33, .maxStack = 12}};
	CpuMachine native(image, false), scalar(image, true);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	native.cpu.setNativeCompilationProfiling(true);
#endif
	const u32 start = inRam ? DYNAMIC_RAM_BASE : native.rom.textAddress;
	const int loopCycles = 12 * BASE_CYCLES[static_cast<u8>(OpCode::ADD)] + BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	for (auto* machine : {&native, &scalar}) {
		if (inRam) machine->memory.writeBytes(start, image.text.data(), image.text.size());
		auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
		frame.registers.set(0, valueInteger(0)); frame.registers.set(1, valueInteger(1));
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], start);
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 128 * loopCycles);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	const auto entry = (start & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	test::waitForNativeEntry(native.cpu, page, entry);
	require(page.nativeBlocks && page.nativeBlocks->entry(entry)
		&& page.nativeBlocks->entry(entry)->sourceWords == 13,
		"entry admission preserves successor stability heat and compiles a complete ROM/RAM loop");
	const auto originalRegion = page.nativeBlocks->entry(entry)->region;
	const auto initialProfile = native.cpu.readNativeCompilationProfile();
	require(initialProfile.prepareRequests != 0 && initialProfile.regionsPublished != 0
		&& initialProfile.entriesPublished != 0 && initialProfile.sourceInstructions >= 13
		&& initialProfile.codeBytes == page.nativeBlocks->entry(entry)->region->codeBytes
		&& initialProfile.emittedCodeBytes == initialProfile.codeBytes
		&& initialProfile.peakCodeBytes == initialProfile.codeBytes,
		"compilation profile counts published regions once and reads the actual executable byte owner");
	require(initialProfile.prepareNanoseconds != 0
		&& initialProfile.maxPrepareNanoseconds <= initialProfile.prepareNanoseconds
		&& initialProfile.prepareNanoseconds == initialProfile.discoveryNanoseconds
			+ initialProfile.retirementNanoseconds + initialProfile.compilationNanoseconds,
		"prepare timing partitions the owning scope and retains its maximum");
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	require(initialProfile.compilationNanoseconds == 0 && initialProfile.backgroundCompleted != 0
		&& initialProfile.backgroundNanoseconds != 0,
		"worker emission is accounted separately from CPU-thread preparation");
#else
	require(initialProfile.compilationNanoseconds != 0,
		"synchronous emission is included in CPU-thread preparation");
#endif
	require(initialProfile.maxPrepareDomain == SYSTEM_EXECUTION_DOMAIN_ID
		&& initialProfile.maxPrepareCartridgeSlot == 0u && initialProfile.maxPrepareRootPc == start
		&& initialProfile.maxPreparePagePc == (start & ~MAPPED_PAGE_BYTE_MASK),
		"the worst prepare reports its raw guest identity rather than source or debugger metadata");
#endif
	for (int grant = 1; grant <= 31; ++grant) {
		const auto funding = fundingFor(16 * loopCycles, grant);
		for (auto* machine : {&native, &scalar}) {
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], start);
			auto& frame = *machine->cpu.activeThread()->currentFrame;
			frame.registers.set(0, valueInteger(0)); frame.setTop(2);
			const auto executed = test::runFixtureSchedule(machine->cpu, funding);
			require(executed.result == RunResult::Yielded && executed.consumed == 16 * loopCycles
				&& machine->cpu.readFramePc(0) == start && frame.registers.get(0) == valueInteger(16 * 12),
				"each independently funded schedule completes sixteen loops without promoting resumptions");
		}
		requireParity(native, scalar);
	}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	require(page.nativeBlocks->blocks().size() == 1 && !page.nativeBlocks->entry(entry + 4),
		"arbitrary sequential grant resumptions do not create overlapping suffix translations");
	const auto warmProfile = native.cpu.readNativeCompilationProfile();
	require(warmProfile.prepareRequests == initialProfile.prepareRequests
		&& warmProfile.prepareNanoseconds == initialProfile.prepareNanoseconds,
		"warm execution does not enter compilation profiling or accumulate compilation time");
#endif
	for (auto* machine : {&native, &scalar}) {
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], start + 32 * INSTRUCTION_BYTES);
		machine->cpu.activeThread()->currentFrame->registers.set(0, valueInteger(0));
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 2 * BASE_CYCLES[static_cast<u8>(OpCode::JMP)]
		+ 8 * BASE_CYCLES[static_cast<u8>(OpCode::ADD)] + 128 * loopCycles);
	require(native.cpu.readFramePc(0) == start && native.cpu.readFrameRegister(0, 0) == valueInteger(8 + 128 * 12),
		"the real interior branch executes its eight-operation tail before complete loop work");
	requireParity(native, scalar);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	test::waitForNativeEntry(native.cpu, page, entry + 4);
	require(static_cast<bool>(page.nativeBlocks->entry(entry + 4)),
		"an actual branch into the same interior position remains eligible for native execution");
	const auto incrementalProfile = native.cpu.readNativeCompilationProfile();
	require(page.nativeBlocks->entry(entry)->region == originalRegion
		&& page.nativeBlocks->entry(entry)->region != page.nativeBlocks->entry(entry + 4)->region
		&& incrementalProfile.regionsPublished > initialProfile.regionsPublished
		&& incrementalProfile.codeBytes == incrementalProfile.emittedCodeBytes
		&& incrementalProfile.capacityEvictedRegions == 0 && incrementalProfile.capacityRetiredCodeBytes == 0
		&& incrementalProfile.maxPrepareNanoseconds >= initialProfile.maxPrepareNanoseconds,
		"an interior entry adds an independent owner without replacing the original");
#endif
}

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
void boundedGroupsResumeWithoutRetranslation() {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	for (u32 word = 0; word < 130; ++word)
		writeInstruction(image.text, word, static_cast<u8>(OpCode::ADD), 0, 0, 1);
	writeInstruction(image.text, 130, static_cast<u8>(OpCode::JMP), 0, 61, 61, 255);
	writeInstruction(image.text, 160, static_cast<u8>(OpCode::JMP), 0, 62, 31, 255);
	image.functions = {{.firstWord = 0, .wordCount = 161, .maxStack = 12}};
	CpuMachine native(image, false), scalar(image, true);
	native.cpu.setNativeCompilationProfiling(true);
	const int loopCycles = 130 * BASE_CYCLES[static_cast<u8>(OpCode::ADD)] + BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	for (auto* machine : {&native, &scalar}) {
		machine->memory.writeBytes(DYNAMIC_RAM_BASE, image.text.data(), image.text.size());
		auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
		frame.registers.set(0, valueInteger(0)); frame.registers.set(1, valueInteger(1));
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID,
			machine->rom.functionAddresses[0], DYNAMIC_RAM_BASE);
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 128 * loopCycles);
	requireParity(native, scalar);
	auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	test::waitForNativeEntry(native.cpu, page, 0);
	require(page.nativeBlocks->occupied[64] && page.nativeBlocks->occupied[128]
		&& page.nativeBlocks->entry(64) && page.nativeBlocks->entry(128)
		&& page.nativeCode->cell(64) && *page.nativeCode->cell(64)
		&& page.nativeCode->cell(128) && *page.nativeCode->cell(128),
		"every bounded group has a native resume cell before its first short grant");
	const auto originalRegion = page.nativeBlocks->entry(0)->region;
	require(page.nativeBlocks->residentEntry(64)->region == originalRegion
		&& page.nativeBlocks->residentEntry(128)->region == originalRegion,
		"one source region owns every bounded continuation");
	const auto published = native.cpu.readNativeCompilationProfile().regionsPublished;
	for (auto* machine : {&native, &scalar}) {
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID,
			machine->rom.functionAddresses[0], DYNAMIC_RAM_BASE);
		machine->cpu.activeThread()->currentFrame->registers.set(0, valueInteger(0));
	}
	for (const int completed : {64, 128}) {
		require(native.cpu.runUntilDepth(0, 1) == RunResult::Yielded
			&& native.cpu.readFramePc(0) == DYNAMIC_RAM_BASE + completed * INSTRUCTION_BYTES
			&& native.cpu.readFrameRegister(0, 0) == valueInteger(completed)
			&& native.cpu.instructionBudgetRemaining == 1 - 64 * BASE_CYCLES[static_cast<u8>(OpCode::ADD)],
			"each positive short grant completes exactly one bounded native group and retains its full debt");
	}
	require(native.cpu.readNativeCompilationProfile().regionsPublished == published
		&& page.nativeBlocks->entry(64)->region == originalRegion,
		"the second grant reuses the existing guarded group entry without translation");
	for (auto* machine : {&native, &scalar}) {
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID,
			machine->rom.functionAddresses[0], DYNAMIC_RAM_BASE + 160u * INSTRUCTION_BYTES);
		machine->cpu.activeThread()->currentFrame->registers.set(0, valueInteger(0));
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 2 * BASE_CYCLES[static_cast<u8>(OpCode::JMP)]
		+ 66 * BASE_CYCLES[static_cast<u8>(OpCode::ADD)] + 128 * loopCycles);
	require(native.cpu.readFramePc(0) == DYNAMIC_RAM_BASE && native.cpu.readFrameRegister(0, 0) == valueInteger(66 + 128 * 130),
		"the branch resumes at group 64 and completes its remaining tail and predeclared loops");
	requireParity(native, scalar);
	test::waitForNativeEntry(native.cpu, page, 64);
	require(page.nativeBlocks->entry(64)->region == originalRegion,
		"an independent branch enters the existing group without replacing its source owner");
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	test::waitForFixtureWorkerRequests(native.cpu);
#endif
	std::array<u8, INSTRUCTION_BYTES> replacement{};
	writeInstruction(replacement, 0, static_cast<u8>(OpCode::SUB), 0, 0, 1);
	for (auto* machine : {&native, &scalar})
		machine->memory.writeBytes(DYNAMIC_RAM_BASE + 128u * INSTRUCTION_BYTES,
			replacement.data(), replacement.size());
	require(!page.nativeBlocks || !page.nativeBlocks->entry(64),
		"changing a source group retires every resume entry of its region");
	for (auto* machine : {&native, &scalar}) {
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], DYNAMIC_RAM_BASE);
		machine->cpu.activeThread()->currentFrame->registers.set(0, valueInteger(0));
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 128 * loopCycles);
	require(native.cpu.readFrameRegister(0, 0) == valueInteger(128 * 128),
		"the invalidated final group executes SUB exactly once per rebuilt loop");
	requireParity(native, scalar);
	// Restore intentionally rebuilds execution-image views and code caches.
	// The published group frontier must still resume with the same effects.
	for (auto* machine : {&native, &scalar})
		machine->cpu.restoreRuntimeState(machine->cpu.captureRuntimeState());
	test::runFixedOffer(native.cpu, scalar.cpu, 128 * loopCycles);
	requireParity(native, scalar);
}

void compilationProfilingIsOptInAndSurvivesReset() {
	test::Blua32TestImage image; image.text.resize(2 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::MOV), 0, 1, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::JMP), 0, 63, 62, 255);
	image.functions = {{.firstWord = 0, .wordCount = 2, .maxStack = 4}};
	CpuMachine native(image, false);
	native.cpu.runUntilDepth(0, 2048);
	test::waitForNativeEntry(native.cpu, *native.cpu.activeThread()->frameAtDepth(0)->decodedPage,
		(native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	const auto disabled = native.cpu.readNativeCompilationProfile();
	require(disabled.codeBytes != 0 && disabled.prepareRequests == 0 && disabled.prepareNanoseconds == 0
		&& disabled.regionsPublished == 0 && disabled.compilationNanoseconds == 0,
		"unprofiled compilation publishes executable code without collecting counters or timing");
	native.cpu.setNativeCompilationProfiling(true);
	native.cpu.reset();
	native.cpu.runUntilDepth(0, 2048);
	test::waitForNativeEntry(native.cpu, *native.cpu.activeThread()->frameAtDepth(0)->decodedPage,
		(native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	const auto first = native.cpu.readNativeCompilationProfile();
	require(first.prepareRequests != 0 && first.regionsPublished != 0 && first.codeBytes != 0,
		"opting in observes subsequent real compilation");
	native.cpu.reset();
	const auto reset = native.cpu.readNativeCompilationProfile();
	require(reset.codeBytes == 0 && reset.prepareRequests == first.prepareRequests
		&& reset.prepareNanoseconds == first.prepareNanoseconds && reset.peakCodeBytes == first.peakCodeBytes,
		"guest reset clears live executable ownership but not host-lifetime profile counters");
	native.cpu.runUntilDepth(0, 2048);
	test::waitForNativeEntry(native.cpu, *native.cpu.activeThread()->frameAtDepth(0)->decodedPage,
		(native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	const auto second = native.cpu.readNativeCompilationProfile();
	require(second.prepareRequests > first.prepareRequests && second.emittedCodeBytes > first.emittedCodeBytes
		&& second.maxPrepareNanoseconds >= first.maxPrepareNanoseconds,
		"recompilation after reset accumulates instead of rewinding host measurements");
	const auto saved = native.cpu.captureRuntimeState();
	native.cpu.restoreRuntimeState(saved);
	const auto restored = native.cpu.readNativeCompilationProfile();
	require(restored.prepareRequests == second.prepareRequests && restored.prepareNanoseconds == second.prepareNanoseconds
		&& restored.peakCodeBytes == second.peakCodeBytes && restored.codeBytes == 0,
		"save-state restore retires code without restoring or rewinding compilation measurements");
}
#endif

void entriesIntoWideBodiesRetainIndependentOwners() {
	test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::ADD), 0, 0, 1);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::ADD), 2, 0, 1);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::JMP), 0, 63, 60, 255);
	writeInstruction(image.text, 16, static_cast<u8>(OpCode::JMP), 0, 63, 48, 255);
	image.functions = {{.firstWord = 0, .wordCount = 17, .maxStack = 12}};
	CpuMachine native(image, false), scalar(image, true);
	const int loopCycles = 2 * BASE_CYCLES[static_cast<u8>(OpCode::ADD)] + BASE_CYCLES[static_cast<u8>(OpCode::JMP)];
	const auto restart = [&](u32 offset) {
		for (auto* machine : {&native, &scalar}) {
			auto& frame = *machine->cpu.activeThread()->currentFrame;
			frame.registers.set(0, valueInteger(0)); frame.registers.set(1, valueInteger(1)); frame.registers.set(2, valueInteger(0)); frame.setTop(0);
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID,
				machine->rom.functionAddresses[0], DYNAMIC_RAM_BASE + offset * INSTRUCTION_BYTES);
		}
	};
	for (auto* machine : {&native, &scalar}) {
		machine->memory.writeBytes(DYNAMIC_RAM_BASE, image.text.data(), image.text.size());
		auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
		frame.registers.set(0, valueInteger(0)); frame.registers.set(2, valueInteger(0)); frame.registers.set(1, valueInteger(1));
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, machine->rom.functionAddresses[0], DYNAMIC_RAM_BASE);
	}
	test::runFixedOffer(native.cpu, scalar.cpu, 1200);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	auto& decoded = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	test::waitForNativeEntry(native.cpu, decoded, 0);
	for (const u32 entry : {16u, 1u}) {
		for (int visit = 0; visit < NATIVE_BLOCK_COMPILATION_THRESHOLD + 8; ++visit) {
			for (auto* machine : {&native, &scalar}) machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID,
				machine->rom.functionAddresses[0], DYNAMIC_RAM_BASE + entry * INSTRUCTION_BYTES);
			test::runFixedOffer(native.cpu, scalar.cpu, 1);
		}
		test::waitForNativeEntry(native.cpu, decoded, entry);
	}
#endif
	for (int visit = 0; visit < NATIVE_BLOCK_COMPILATION_THRESHOLD + 8; ++visit) {
		restart(16);
		test::runFixedOffer(native.cpu, scalar.cpu, BASE_CYCLES[static_cast<u8>(OpCode::JMP)] + 64 * loopCycles);
		requireParity(native, scalar);
	}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	const auto& page = *native.cpu.activeThread()->frameAtDepth(0)->decodedPage;
	const auto& entries = *page.nativeBlocks;
	require(entries.entry(0) && entries.entry(1) && entries.entry(16) && entries.entry(0)->region != entries.entry(1)->region,
		"prefix and raw-body entries own independent overlapping native sources");
#endif
	for (const u32 offset : {0u, 1u, 2u}) for (int grant = 1; grant <= 31; ++grant) {
		restart(offset);
		const int total = 8 * loopCycles + (offset == 2 ? BASE_CYCLES[static_cast<u8>(OpCode::ADD)] + BASE_CYCLES[static_cast<u8>(OpCode::JMP)] : 0);
		const auto funding = fundingFor(total, grant);
		for (auto* machine : {&native, &scalar}) {
			const auto executed = test::runFixtureSchedule(machine->cpu, funding);
			require(executed.result == RunResult::Yielded && executed.consumed == total
				&& machine->cpu.readFramePc(0) == DYNAMIC_RAM_BASE && machine->cpu.readFrameRegister(0, 0) == valueInteger(8)
				&& machine->cpu.readFrameRegister(0, 2) == valueInteger(9),
				"prefix, body and suffix entries complete their authored path and eight whole loops");
		}
		requireParity(native, scalar);
	}
	std::array<u8, INSTRUCTION_BYTES> replacement{};
	writeInstruction(replacement, 0, static_cast<u8>(OpCode::SUB), 2, 0, 1);
	for (auto* machine : {&native, &scalar}) machine->memory.writeBytes(DYNAMIC_RAM_BASE + 2u * INSTRUCTION_BYTES,
		replacement.data(), replacement.size());
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	require(!page.nativeBlocks || (!page.nativeBlocks->entry(0) && !page.nativeBlocks->entry(1)),
		"rewriting the shared suffix retires both overlapping owners");
#endif
	for (const u32 offset : {0u, 1u, 2u}) for (int grant = 1; grant <= 31; ++grant) {
		restart(offset);
		const int total = 8 * loopCycles + (offset == 2 ? BASE_CYCLES[static_cast<u8>(OpCode::SUB)] + BASE_CYCLES[static_cast<u8>(OpCode::JMP)] : 0);
		const auto funding = fundingFor(total, grant);
		for (auto* machine : {&native, &scalar}) {
			const auto executed = test::runFixtureSchedule(machine->cpu, funding);
			require(executed.result == RunResult::Yielded && executed.consumed == total
				&& machine->cpu.readFramePc(0) == DYNAMIC_RAM_BASE && machine->cpu.readFrameRegister(0, 0) == valueInteger(8)
				&& machine->cpu.readFrameRegister(0, 2) == valueInteger(7),
				"every regenerated owner executes the changed SUB suffix with the same complete-work charge");
		}
		requireParity(native, scalar);
	}
	std::array<u32, 2> observed{};
	for (size_t index = 0; index < observed.size(); ++index) {
		auto* machine = index == 0 ? &native : &scalar;
		InstructionObserverBinding observer;
		observer.points[0].insert(DYNAMIC_RAM_BASE + INSTRUCTION_BYTES);
		observer.context = &observed[index];
		observer.observe = [](void* context, ExecutionDomainId, u32, ConstValueSpan) { ++*static_cast<u32*>(context); };
		machine->cpu.setInstructionObserver(std::move(observer));
	}
	for (const u32 offset : {0u, 1u}) {
		restart(offset);
		test::runFixedOffer(native.cpu, scalar.cpu, loopCycles);
		requireParity(native, scalar);
	}
	require(observed[0] == 1 && observed[1] == 1,
		"a late observer sees the raw WIDE body entry but not a prefix instruction");
}

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
void adjacentLocalAndPublicEntryFrontiers() {
	test::Blua32TestImage image;
	image.text.resize(INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 1}};
	CpuMachine machine(image, false);
	constexpr u32 pc = DYNAMIC_RAM_BASE;
	DecodedInstruction literal{.op = static_cast<u8>(OpCode::KSMI), .width = 1};
	literal.setSbx(17);
	DecodedInstruction copy{.a = 1, .c = static_cast<i16>(ValueMoveKind::FloatFromBits), .op = static_cast<u8>(OpCode::MOV), .width = 1};
	DecodedInstruction again = copy;
	again.a = 2; again.b = 1; again.c = 0;
	for (auto* op : {&literal, &copy, &again}) op->baseCycles = BASE_CYCLES[op->op];
	const std::array rows{NativeBlockInstruction{&literal, pc}, NativeBlockInstruction{&copy, pc + INSTRUCTION_BYTES},
		NativeBlockInstruction{&again, pc + 2 * INSTRUCTION_BYTES}};
	const std::array runs{NativeBlockSource{std::span(rows).first(1)}, NativeBlockSource{std::span(rows).subspan(1)}};
	auto blocks = NativeCompiler{}.compile(runs, NativeCodeBindings(machine.memory, machine.cpu.stringPool()));
	require(blocks.size() == 2, "both adjacent blocks publish public entries");
	const std::array initial{valueNil(), valueInteger(4), valueInteger(5)};
	auto regs = test::valueBank(initial);
	NativeBlockRunState state{};
	state.remainingCycles = literal.baseCycles;
	require(blocks[0]->run(regs.view(), state) == &blocks[0]->terminal && regs.get(0) == valueInteger(17)
		&& regs.get(1) == initial[1], "an exhausted predecessor does not enter the adjacent body");
	state.remainingCycles = literal.baseCycles + 1;
	const auto* shortEdge = blocks[0]->run(regs.view(), state);
	require(shortEdge == &blocks[1]->terminal && shortEdge->nextPc == pc + 3 * INSTRUCTION_BYTES
		&& state.remainingCycles == 1 - copy.baseCycles - again.baseCycles && regs.get(2) == valueFloatBits(17),
		"one remaining cycle completes the successor group without a scalar admission replay");
	state.remainingCycles = 64;
	require(blocks[0]->run(regs.view(), state) == &blocks[1]->terminal && regs.get(2) == valueFloatBits(17),
		"a local edge carries the produced value into the adjacent body");
	regs.set(1, initial[1]); regs.set(2, initial[2]);
	state.remainingCycles = 1;
	const auto* shortEntry = blocks[1]->run(regs.view(), state);
	require(shortEntry == &blocks[1]->terminal && regs.get(2) == valueFloatBits(17)
		&& state.remainingCycles == 1 - copy.baseCycles - again.baseCycles,
		"an external positive grant admits the same bounded successor group");
	regs.set(1, initial[1]); regs.set(2, initial[2]);
	regs.set(0, valueBool(false)); state.remainingCycles = 64;
	const auto* rejected = blocks[1]->run(regs.view(), state);
	require(rejected->exit == NativeBlockExit::ScalarBoundary && regs.get(2) == initial[2],
		"external entry cannot inherit the predecessor's type proof");
	regs.set(0, valueInteger(0x7fa12345)); state.remainingCycles = 64;
	require(blocks[1]->run(regs.view(), state) == &blocks[1]->terminal && regs.get(2) == valueFloatBits(0x7fa12345u),
		"public entry imports the current raw payload instead of the predecessor's registers");
}

void fullWordBankAcrossFallthrough() {
	test::Blua32TestImage image;
	image.text.resize(INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 1}};
	CpuMachine machine(image, false);
	std::array<DecodedInstruction, 16> ops{};
	std::array<NativeBlockInstruction, 16> rows{};
	int prefix = 0;
	for (int i = 0; i < 16; ++i) {
		auto& op = ops[i];
		op.op = static_cast<u8>(i < 8 ? OpCode::KSMI : OpCode::MOV);
		op.a = i;
		if (i < 8) op.setSbx(i - 4);
		else op.b = i - 8;
		op.width = 1;
		op.baseCycles = BASE_CYCLES[op.op];
		if (i < 8) prefix += op.baseCycles;
		rows[i] = {&op, DYNAMIC_RAM_BASE + static_cast<u32>(i) * INSTRUCTION_BYTES};
	}
	const std::array runs{NativeBlockSource{std::span(rows).first(8)}, NativeBlockSource{std::span(rows).last(8)}};
	auto blocks = NativeCompiler{}.compile(runs, NativeCodeBindings(machine.memory, machine.cpu.stringPool()));
	for (int grant : {prefix, prefix + 1, 128}) {
		ValueSlots slots(16);
		for (int i = 0; i < 16; ++i) slots.set(i, valueNil());
		NativeBlockRunState state{.remainingCycles = grant};
		const auto* exit = blocks[0]->run(slots.view(), state);
		require(exit == (grant > prefix ? &blocks[1]->terminal : &blocks[0]->terminal),
			"a positive successor grant completes its bounded group without scalar replay");
		for (int i = 0; i < 8; ++i)
			require(slots.get(i) == valueInteger(i - 4) && test::samePublishedValue(slots.get(i + 8), grant > prefix ? slots.get(i) : valueNil()),
				"both shared words survive local transfer and both cold exits");
	}
}

void mergedLocationsDoNotMergeValues() {
	test::Blua32TestImage image;
	image.text.resize(INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 1}};
	CpuMachine machine(image, false);
	constexpr u32 firstPc = DYNAMIC_RAM_BASE, otherPc = firstPc + 64, joinPc = otherPc + 64;
	DecodedInstruction bits{.a = 1, .c = static_cast<i16>(ValueMoveKind::FloatFromBits), .op = static_cast<u8>(OpCode::MOV)};
	DecodedInstruction integer{.a = 1, .op = static_cast<u8>(OpCode::KSMI)};
	integer.setSbx(-13);
	DecodedInstruction jump{.op = static_cast<u8>(OpCode::JMP)};
	jump.setBx(joinPc);
	DecodedInstruction copy{.a = 2, .b = 1, .op = static_cast<u8>(OpCode::MOV)};
	for (auto* op : {&bits, &integer, &jump, &copy}) {
		op->width = 1;
		op->baseCycles = BASE_CYCLES[op->op];
	}
	const std::array left{NativeBlockInstruction{&bits, firstPc}, NativeBlockInstruction{&jump, firstPc + INSTRUCTION_BYTES}};
	const std::array right{NativeBlockInstruction{&integer, otherPc}, NativeBlockInstruction{&jump, otherPc + INSTRUCTION_BYTES}};
	const std::array join{NativeBlockInstruction{&copy, joinPc}};
	const std::array runs{NativeBlockSource{left}, NativeBlockSource{right}, NativeBlockSource{join}};
	auto blocks = NativeCompiler{}.compile(runs, NativeCodeBindings(machine.memory, machine.cpu.stringPool()));
	const std::array initial{valueInteger(0x7fa12345), valueBool(true), valueNil()};
	for (int entry = 0; entry < 3; ++entry) {
		const Value expected = entry == 0 ? valueFloatBits(0x7fa12345) : entry == 1 ? valueInteger(-13) : initial[1];
		auto regs = test::valueBank(initial);
		NativeBlockRunState state{.remainingCycles = 64};
		require(blocks[entry]->run(regs.view(), state) == &blocks[2]->terminal
			&& regs.get(1) == expected && regs.get(2) == expected,
			"a shared join location carries each predecessor's raw bits and tag, including a direct public import");
	}
}

void loopEntryFeedbackStillWidensAtItsScalarConsumer() {
	for (const bool prefix : {false, true}) {
		const u32 arithmetic = prefix ? 1u : 0u;
		const u32 branch = arithmetic + 1u, backedge = arithmetic + 2u, halt = arithmetic + 3u;
		test::Blua32TestImage image;
		image.text.resize(MAPPED_PAGE_BYTE_SIZE);
		if (prefix) writeInstruction(image.text, 0, static_cast<u8>(OpCode::K1), 7, 0, 0);
		writeInstruction(image.text, arithmetic, static_cast<u8>(OpCode::ADD), 0, 0, 1);
		writeInstruction(image.text, branch, static_cast<u8>(OpCode::JMPIF), 2, 0, 1);
		writeInstruction(image.text, backedge, static_cast<u8>(OpCode::JMP), 0, 63, static_cast<u8>(63u - backedge), 255);
		writeInstruction(image.text, halt, static_cast<u8>(OpCode::HALT), 0, 0, 0);
		image.functions = {{.firstWord = 0, .wordCount = halt + 1u, .maxStack = 12}};
		CpuMachine native(image, false), scalar(image, true);
		const auto restart = [&](Value left, Value right, bool stop) {
			for (auto* machine : {&native, &scalar}) {
				machine->cpu.clearHaltUntilIrq();
				machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID,
					machine->rom.functionAddresses[0], machine->rom.textAddress);
				auto& frame = *machine->cpu.activeThread()->currentFrame;
				frame.registers.set(0, left); frame.registers.set(1, right); frame.registers.set(2, valueBool(stop));
				frame.setTop(3);
			}
		};
		restart(valueInteger(3), valueInteger(1), false);
		require(native.cpu.runUntilDepth(0, 2048) == RunResult::Yielded, "the real loop trains numeric operands");
		native.cpu.prepareSystemNativeCode(); // Publish an outstanding worker snapshot before inspecting its owner.
		auto& lookup = *native.cpu.activeThread()->currentFrame->executionImage->nativeCodeLookup;
		auto& page = *lookup.find(native.rom.textAddress, 0);
		const u32 word = (native.rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
		auto& observed = page.words[word + arithmetic];
		require(observed.nativeNumericTypes().stable(), "the loop has an observed Integer specialization");
		if (page.nativeBlocks && page.nativeBlocks->entry(word))
			page.nativeBlocks->entry(word)->region->retire(NativeRetirement::Capacity);
		native.cpu.prepareSystemNativeCode();
		require(page.nativeBlocks && page.nativeBlocks->entry(word), "the trained root loop is published");
		const auto typed = page.nativeBlocks->entry(word)->region;
		const auto execute = [&](Value left, Value right) {
			restart(left, right, true);
			for (auto* machine : {&native, &scalar})
				require(machine->cpu.runUntilDepth(0, 1000) == RunResult::Halted
					&& machine->cpu.readFrameRegister(0, 0) == valueAdd(left, right)
					&& machine->cpu.getFrameDepth() == 1,
					"each changed loop input completes with the same live result and caller");
			requireParity(native, scalar);
		};
		for (int attempt = 0; attempt < 16 && !observed.nativeNumericTypes().polymorphic(); ++attempt)
			execute(valueFloat(0.25f), valueFloat(0.5f));
		require(observed.nativeNumericTypes().polymorphic(),
			"a hoisted root guard still widens the actual scalar arithmetic, including after a nonnumeric prefix");
		native.cpu.prepareSystemNativeCode();
		require(page.nativeBlocks && page.nativeBlocks->entry(word) && page.nativeBlocks->entry(word)->region != typed,
			"a changed loop contract withdraws every old source user before republishing");
		const auto widened = page.nativeBlocks->entry(word)->region;
		for (int iteration = 0; iteration < 8; ++iteration) {
			execute(valueInteger(iteration), valueInteger(3));
			execute(valueFloat(0.25f), valueFloat(0.5f));
			require(page.nativeBlocks && page.nativeBlocks->entry(word)->region == widened,
				"the widened loop keeps one body through later Integer and Float inputs");
		}
	}
}

void codeCapacityRetiresOldestCompleteRegion() {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 1}};
	CpuMachine machine(image, false);
	constexpr u32 firstPc = DYNAMIC_RAM_BASE, secondPc = firstPc + MAPPED_PAGE_BYTE_SIZE - INSTRUCTION_BYTES;
	constexpr u32 thirdPc = firstPc + MAPPED_PAGE_BYTE_SIZE;
	const auto compileJumps = [&](u32 origin, u32 target, size_t entries, bool immutable = false) {
		DecodedInstruction jump{.op = static_cast<u8>(OpCode::JMP), .width = 1};
		jump.setBx(target);
		jump.baseCycles = BASE_CYCLES[jump.op];
		const std::array source{
			NativeBlockInstruction{&jump, origin}, NativeBlockInstruction{&jump, origin + INSTRUCTION_BYTES}};
		const std::array runs{NativeBlockSource{std::span(source).first(1)},
			NativeBlockSource{std::span(source).last(1)}};
		return NativeCompiler{}.compile(std::span(runs).first(entries),
			NativeCodeBindings(machine.memory, machine.cpu.stringPool()), {.immutableSource = immutable});
	};
	auto first = compileJumps(firstPc, secondPc, 2);
	auto second = compileJumps(secondPc, firstPc, 1);
	auto third = compileJumps(thirdPc, secondPc, 2);
	const size_t firstBytes = first[0]->region->codeBytes, secondBytes = second[0]->region->codeBytes;
	const size_t codeBytes = firstBytes + secondBytes;
	const size_t limit = codeBytes + first[0]->region->metadataBytes() + second[0]->region->metadataBytes();
	require(third[0]->region->codeBytes == firstBytes, "the replacement needs exactly one region's bytes");

	NativeCodeCache cache(limit);
	NativeCompilationProfile profile;
	DecodedInstructionPage oldest(MappedPageBinding{0, true, nullptr, {}});
	std::optional<DecodedInstructionPage> incomingStorage(std::in_place, MappedPageBinding{0, true, nullptr, {}});
	auto& incoming = *incomingStorage;
	std::optional<DecodedInstructionPage> calleePage(std::in_place, MappedPageBinding{0, true, nullptr, {}});
	auto& callee = *calleePage;
	NativeSourceFootprint pair, last, inlineBody, otherBody;
	pair.include(0, 1);
	pair.include(1, 1);
	last.include(DECODED_PAGE_WORDS - 1u, 1);
	inlineBody.include(DECODED_PAGE_WORDS - 1u, 2);
	otherBody.include(3u, 1);
	const std::array firstPages{NativeCodeSourcePage{firstPc, &oldest, 0, false, pair}};
	const std::array secondPages{NativeCodeSourcePage{firstPc, &oldest, 0, false, last},
		NativeCodeSourcePage{thirdPc + MAPPED_PAGE_BYTE_SIZE, &callee, 0, true, inlineBody}};
	const std::array incomingPages{NativeCodeSourcePage{thirdPc, &incoming, 0, false, pair},
		NativeCodeSourcePage{thirdPc + MAPPED_PAGE_BYTE_SIZE, &callee, 0, true, otherBody}};
	NativeCodeLookup lookup;
	oldest.nativeCode = &lookup.install(firstPc, 0, oldest);
	incoming.nativeCode = &lookup.install(thirdPc, 0, incoming);
	const auto install = [&lookup](DecodedInstructionPage& page, auto& blocks) {
		for (auto& block : blocks) {
			const u32 word = (block->firstPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
			lookup.entrySlot(*page.nativeCode, word);
			page.publishNativeEntry(0, word, std::move(block));
		}
	};
	require(cache.tryInstall(*first[0]->region, firstPages, NativeCodeAdmission::Warmup, &profile), "first region fits");
	install(oldest, first);
	require(cache.tryInstall(*second[0]->region, secondPages, NativeCodeAdmission::Adaptive, &profile), "second region fits exactly");
	install(oldest, second);
	auto& predecessor = *oldest.nativeBlocks->entry(DECODED_PAGE_WORDS - 1u);
	oldest.nativeBlocks->entry(0)->linkFrom(predecessor.terminal);
	const auto borrowed = oldest.nativeBlocks->entry(0)->region;
	oldest.nativeSourceLeaders.set(0);

	require(cache.full() && cache.codeBytes() == codeBytes, "published bytes hit the exact cap");
	require(!cache.tryInstall(*third[0]->region, incomingPages, NativeCodeAdmission::Warmup, &profile)
		&& cache.codeBytes() == codeBytes && profile.capacityEvictedRegions == 0
		&& predecessor.terminal.link.target == oldest.nativeBlocks->entry(0).get(),
		"warm-up cannot evict or disturb resident code");
	auto oversized = compileJumps(thirdPc, secondPc, 2, true);
	NativeCodeCache tooSmall(oversized[0]->region->codeBytes + oversized[0]->region->metadataBytes() - 1);
	require(!tooSmall.tryInstall(*oversized[0]->region, incomingPages, NativeCodeAdmission::Adaptive, &profile)
		&& tooSmall.codeBytes() == 0 && profile.capacityEvictedRegions == 0,
		"an individually oversized immutable result is not exempt from code capacity");

	require(cache.tryInstall(*third[0]->region, incomingPages, NativeCodeAdmission::Adaptive, &profile),
		"adaptive publication can evict the oldest complete region");
	install(incoming, third);
	require(cache.full() && cache.codeBytes() == codeBytes
		&& profile.capacityEvictedRegions == 1 && profile.capacityRetiredCodeBytes == firstBytes
		&& profile.prepareNanoseconds == profile.retirementNanoseconds,
		"capacity accounting counts resident bytes even if a retired region is borrowed");
	require(oldest.nativeBlocks->blocks().size() == 1 && *oldest.nativeCode->cell(0) == nullptr && *oldest.nativeCode->cell(1) == nullptr
		&& oldest.nativeSourceLeaders[0] && *oldest.nativeCode->cell(DECODED_PAGE_WORDS - 1u) && *incoming.nativeCode->cell(0)
		&& predecessor.terminal.link.target == nullptr,
		"all victim entries and incoming links are withdrawn, while the source leader and newer regions survive");
	std::array<Value, 1> values{valueNil()};
	auto regs = test::valueBank(values);
	NativeBlockRunState state{};
	state.remainingCycles = 64;
	require(predecessor.run(regs.view(), state) == &predecessor.terminal,
		"the surviving predecessor branches through its original cold exit");

	oldest.retireNativeBlocks(0, DECODED_PAGE_WORDS - 1u);
	require(*oldest.nativeCode->cell(DECODED_PAGE_WORDS - 1u) && cache.codeBytes() == codeBytes, "invalidating the sparse gap leaves the final entry resident");
	require(!callee.nativeBlocks && callee.ownsNativeFeedback(DECODED_PAGE_WORDS - 1u),
		"a private body owns its feedback without installing a dispatch entry");
	callee.retireNativeBlocks(4u, DECODED_PAGE_WORDS - 1u);
	require(cache.codeBytes() == codeBytes, "unrelated words on the shared private source page retain both callers");
	callee.retireNativeBlocks(DECODED_PAGE_WORDS, DECODED_PAGE_WORDS + 1u); // Body of the crossing WIDE.
	require(!oldest.nativeBlocks && *incoming.nativeCode->cell(0) && callee.ownsNativeFeedback(3)
		&& !callee.ownsNativeFeedback(DECODED_PAGE_WORDS - 1u), "only the caller using the changed private instruction retires");
	require(cache.codeBytes() == firstBytes && profile.capacityEvictedRegions == 1,
		"explicit source retirement releases bytes without reporting a capacity eviction");
	calleePage.reset();
	require(!incoming.nativeBlocks && !*incoming.nativeCode->cell(0) && cache.codeBytes() == 0
		&& borrowed->codeBytes == firstBytes, "destroying the last private source withdraws its surviving public caller");
}
#endif

} // namespace

int main() {
	try {
		grantsAndTargetRetirement(false); grantsAndTargetRetirement(true); entriesIntoWideBodiesRetainIndependentOwners(); crossPageLinksRetireTheirTargetsAndKeepBoundedStack();
		shortGrantsDoNotPromoteSequentialPositions(false); shortGrantsDoNotPromoteSequentialPositions(true);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		boundedGroupsResumeWithoutRetranslation();
		compilationProfilingIsOptInAndSurvivesReset();
		adjacentLocalAndPublicEntryFrontiers();
		mergedLocationsDoNotMergeValues();
		fullWordBankAcrossFallthrough();
		loopEntryFeedbackStillWidensAtItsScalarConsumer();
		codeCapacityRetiresOldestCompleteRegion();
#endif
		std::cout << "Compiled block link tests passed\n"; return 0;
	}
	catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
