#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <optional>
#include <unordered_map>
#include <span>
#include <vector>

#include "common/primitives.h"
#include "machine/cpu/frames/closure.h"
#include "machine/cpu/values/table_layout.h"
#include "spec/blua32/bytecode.h"
#include "spec/blua32/instruction_format.h"
#include "machine/cpu/values/value_slots.h"
#include "machine/memory/bus_signals.h"
#include "spec/blua32/execution_domain.h"
#include "spec/bmsx/cartridge.h"
#include "spec/bmsx/memory_map.h"


namespace bmsx {

struct Blua32ExecutionImage;
class Memory;

// The directory is scoped to one mounted execution image. A version names a
// checked ROM span, not a latched copy of physical RAM code.
struct Blua32RomFunctionVersion {
	FunctionEntry entry;
	u32 endPc, upvalueTableAddress, upvalueCount;
	bool contains(u32 pc) const { return pc >= entry.codeAddress && pc < endPc; }
};

// Internal dispatch opcodes share the op byte of a prepared word with the
// executable opcodes (bytecode.h), as LuaJIT patches JLOOP/ILOOP over its
// own bytecode (lj_trace.c setbc_op). Guest words never carry them.
enum class DispatchOp : u8 {
	Refresh = BC_COUNT,
	ReservedInstruction = Refresh + 1,
	InvalidImageOperand = Refresh + 2,
	FusedShlBxor = Refresh + 3,
	FusedAddShl = Refresh + 4,
	FusedShrBxor = Refresh + 5,
	Observe = Refresh + 6,
	Count = Refresh + 7,
};
inline constexpr size_t DISPATCH_OP_COUNT = static_cast<size_t>(DispatchOp::Count);
constexpr u8 dispatchByte(DispatchOp op) { return static_cast<u8>(op); }
constexpr u32 withDispatchOp(u32 word, u8 op) { return (word & ~0xffu) | op; }

enum class FusionFirst : u8 { None, Shl, Add, Shr };

constexpr bool bcIsArithmetic(u8 bc) { return bc >= BC_ARITH_FIRST_VK && bc < BC_ARITH_FIRST_VV + BC_ARITH_COUNT; }

// Semantic operation of an executable opcode (BC_OPERATION covers every row).
inline OpCode arithmeticOperation(u8 bc) { return BC_OPERATION[bc]; }

// First instruction of a fused pair: SHL;BXOR, ADD;SHL and SHR;BXOR.
inline FusionFirst fusionFirst(u8 bc) {
	if (!bcIsArithmetic(bc)) return FusionFirst::None;
	switch (BC_OPERATION[bc]) {
		case OpCode::SHL: return FusionFirst::Shl;
		case OpCode::ADD: return FusionFirst::Add;
		case OpCode::SHR: return FusionFirst::Shr;
		default: return FusionFirst::None;
	}
}

/** One published function's code, prepared once for direct dispatch (lj_bcread.c bcread_bytecode). */
struct PreparedCode {
	u32 functionAddress, firstPc, endPc;
	FunctionEntry entry;
	// Registers present on entry: the bound for every fixed register operand.
	u32 capacity;
	// KBASE points directly into ROM or the immutable dense array of the RAM pool.
	const Value* constants;
	u32 poolCell;
	// ROM version index of a published function, -1 for latched RAM code.
	i32 version;
	// Guest source of the words: ROM storage or the RAM array.
	const u8* source;
	// Verified executable words. The op byte names a fault when verification failed.
	std::unique_ptr<u32[]> base;
	// Dispatch copy: the op byte selects Refresh, fusion or observation.
	std::unique_ptr<u32[]> words;
	u32 length() const { return (endPc - firstPc) / INSTRUCTION_BYTES; }
	u32 index(u32 pc) const { return (pc - firstPc) / INSTRUCTION_BYTES; }
	u32 pcOf(const u32* word) const { return firstPc + static_cast<u32>(word - words.get()) * INSTRUCTION_BYTES; }
	bool admits(u32 pc) const { return (pc & (INSTRUCTION_BYTES - 1u)) == 0u && pc - firstPc < endPc - firstPc; }
	void setDispatchOp(u32 index, u8 op) { words[index] = withDispatchOp(words[index], op); }
	// Issue tariff of a prepared word. A word that failed verification keeps
	// the tariff of its guest opcode; an unassigned opcode costs nothing.
	u8 cycles(u32 index) const;
	static std::unique_ptr<PreparedCode> create(u32 functionAddress, const FunctionEntry& entry,
		const Value* constants, u32 poolCell, i32 version, const u8* source);
};

/** The first failed check of an image: the ROM address of the failing record and a host message. */
struct ExecutionImageFault {
	u32 address = 0;
	const char* reason = "";
};

struct Blua32RomFunctionDirectory {
	u32 tableAddress = 0;
	u32 textAddress = 0;
	const u8* text = nullptr;
	std::vector<Blua32RomFunctionVersion> versions;
	std::vector<u32> codeOrder;
	// Prepared on first use, one per version.
	std::vector<std::unique_ptr<PreparedCode>> prepared;
	// Reads and checks the directory named by the image header; nothing after a fault.
	static std::optional<Blua32RomFunctionDirectory> read(const Memory&, ExecutionDomainId, const u8* imageHeader,
		u32 constantCount, u32 imageAddress, ExecutionImageFault& fault);
	static constexpr bool ownsAddress(ExecutionDomainId domain, u32 address) {
		return domain == SYSTEM_EXECUTION_DOMAIN_ID
			? address - SYSTEM_ROM_BASE < SYSTEM_ROM_SIZE : address - CART_ROM_BASE < CART_ROM_SIZE;
	}
	i32 versionIndex(u32 record) const;
	u32 closureVersion(u32 record) const { return (record - tableAddress) / BLUA32_FUNCTION_RECORD_SIZE; }
	// A bound function names a record in one of the disjoint ROM directories
	// or a latched record in RAM. The unsigned index excludes both other
	// images and RAM. Only raw addresses entering the CPU need versionIndex.
	PreparedCode* preparedFor(u32 record) const {
		const u32 index = closureVersion(record);
		return index < prepared.size() ? prepared[index].get() : nullptr;
	}
	const Blua32RomFunctionVersion* find(u32 record) const {
		const i32 index = versionIndex(record);
		return index < 0 ? nullptr : &versions[static_cast<size_t>(index)];
	}
	const Blua32RomFunctionVersion* atPc(u32 pc) const;
};

/**
 * Control flow of a function's words, as lj_parse.c guarantees it for a
 * prototype: every jump lands inside the function, no instruction falls
 * through its end, and a skipping instruction has a successor to skip.
 * Returns null when the function is valid.
 */
const char* blua32ControlFlowError(const u8* words, u32 firstPc, u32 endPc);

struct Blua32FunctionRecordLatch {
	Blua32ExecutionImage* image = nullptr;
	bool romBacked = false; // True when the function data is backed by immutable ROM.
	u32 address = 0;
	FunctionEntry entry{};
	u32 upvalueTableAddress = 0;
	u32 upvalueCount = 0;
};

/**
 * A published image: views of its validated ROM tables. Constants and
 * templates hold their final String ids, so publishing copies nothing.
 */
struct Blua32ExecutionImage {
	ExecutionDomainId executionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	u32 irqFunctionAddress = 0;
	u32 staticEnd = 0;
	ConstValueSpan constPool;
	// Constructor templates by ordinal, the Integer constant of TDUP.
	std::vector<TableTemplate> tableTemplates;
	// Global operands name a bank slot below these counts.
	u32 globalSlotCount = 0, systemGlobalSlotCount = 0;
	// The image's own global name records, naming the slots from globalNameBase on.
	const u8* globalNames = nullptr;
	u32 globalNameBase = 0, globalNameCount = 0;
	Blua32RomFunctionDirectory romFunctions{};
	// Latched RAM code versions by function record address. Their words stay writable.
	std::unordered_map<u32, std::vector<std::unique_ptr<PreparedCode>>> ramCode;
};

/** End of the fixed register footprint of one semantic operation. */
u32 fixedRegisterExtent(OpCode op, int a, int b, int c);

/**
 * Verify one word against its function, as lj_parse.c guarantees operands of
 * a parsed prototype: constants index the function's table, field keys are
 * strings, global slots exist and fixed registers stay inside the frame.
 * Returns the executable word, with a fault opcode when an operand is invalid.
 */
u32 verifyInstructionWord(const Blua32ExecutionImage&, const PreparedCode&, u32 word, u32 pc);

} // namespace bmsx
