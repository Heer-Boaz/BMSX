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
#include "machine/cpu/closure.h"
#include "machine/cpu/table_layout.h"
#include "spec/blua32/bytecode.h"
#include "spec/blua32/instruction_format.h"
#include "machine/cpu/value_slots.h"
#include "machine/memory/bus_signals.h"
#include "spec/blua32/execution_domain.h"
#include "spec/bmsx/cartridge.h"
#include "spec/bmsx/memory_map.h"

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
#include "machine/cpu/jit/limits.h"
#include "machine/cpu/jit/runtime/function_code.h"
#endif

namespace bmsx {

struct Blua32ExecutionImage;
class Memory;

// The directory is scoped to one mounted execution image. A version names a
// checked ROM span, not a latched copy of physical RAM code.
struct Blua32RomFunctionVersion {
	FunctionEntry entry;
	u32 endPc, upvalueTableAddress, upvalueCount, constantBase, constantCount;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// Borrow immutable prototype data; no decoded liveness map per image.
	Span<const u8> slotLimits{};
	// Open locals retained across replacement/restore may predate this
	// prototype's child descriptors (snap_usedef, in addition to snap_useuv).
	mutable u32 retainedOpenSlots = 0;
	std::optional<u32> liveSlotsAfter(u32 pc) const;
	// Counts instances of this mounted prototype, not CALL-site visits.
	mutable u8 nativeClosuresCreated = 0;
	void countNativeClosure() const {
		if (nativeClosuresCreated < NATIVE_POLYMORPHIC_CLOSURES) ++nativeClosuresCreated;
	}
#endif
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
	Compiled = Refresh + 7,
	HotCall = Refresh + 8,
	HotLoop = Refresh + 9,
	Count = Refresh + 10,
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
	u32 capacity, constantBase, constantCount;
	// ROM version index of a published function, -1 for latched RAM code.
	i32 version;
	// Guest source of the words: ROM storage or the RAM array.
	const u8* source;
	// Verified executable words. The op byte names a fault when verification failed.
	std::unique_ptr<u32[]> base;
	// Dispatch copy: the op byte selects Refresh, fusion, observation or a native tier.
	std::unique_ptr<u32[]> words;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	std::unique_ptr<NativeFunctionCode> native{};
	NativeBlock* compiledEntry(u32 pc) const { return native ? native->entry(index(pc)) : nullptr; }
	void* const* entryCell(u32 pc) const { return native ? native->cell(index(pc)) : nullptr; }
#endif
	u32 length() const { return (endPc - firstPc) / INSTRUCTION_BYTES; }
	u32 index(u32 pc) const { return (pc - firstPc) / INSTRUCTION_BYTES; }
	bool admits(u32 pc) const { return (pc & (INSTRUCTION_BYTES - 1u)) == 0u && pc - firstPc < endPc - firstPc; }
	void setDispatchOp(u32 index, u8 op) { words[index] = withDispatchOp(words[index], op); }
	// Issue tariff of a prepared word. A word that failed verification keeps
	// the tariff of its guest opcode; an unassigned opcode costs nothing.
	u8 cycles(u32 index) const;
	static std::unique_ptr<PreparedCode> create(u32 functionAddress, const FunctionEntry& entry,
		u32 constantBase, u32 constantCount, i32 version, const u8* source);
};

struct Blua32RomFunctionDirectory {
	u32 tableAddress = 0;
	u32 textAddress = 0;
	const u8* text = nullptr;
	std::vector<Blua32RomFunctionVersion> versions;
	std::vector<u32> codeOrder;
	// Prepared on first use, one per version.
	std::vector<std::unique_ptr<PreparedCode>> prepared;
	static Blua32RomFunctionDirectory read(const Memory&, ExecutionDomainId, const u8* imageHeader, u32 constantCount);
	static constexpr bool ownsAddress(ExecutionDomainId domain, u32 address) {
		return domain == SYSTEM_EXECUTION_DOMAIN_ID
			? address - SYSTEM_ROM_BASE < SYSTEM_ROM_SIZE : address - CART_ROM_BASE < CART_ROM_SIZE;
	}
	i32 versionIndex(u32 record) const;
	// The version of a ROM-backed closure's prototype. CLOSURE took that
	// record from this directory, so it is in range and aligned: no checks,
	// the same single step as LuaJIT's LFUNC->pc.
	u32 closureVersion(u32 record) const { return (record - tableAddress) / BLUA32_FUNCTION_RECORD_SIZE; }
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
	MappedBusSignals busSignals = MAPPED_BUS_MASTER_CPU;
	bool romBacked = false; // True when the function data is backed by immutable ROM.
	u32 address = 0;
	FunctionEntry entry{};
	u32 upvalueTableAddress = 0;
	u32 upvalueCount = 0;
};

struct Blua32ExecutionImage {
	ExecutionDomainId executionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	u32 irqFunctionAddress = 0;
	u32 staticEnd = 0;
	u32 constantBase = 0;
	ConstValueSpan constPool;
	// Derived from the immutable pool, including during restore. Only a
	// String resolved to a RAM record is an edge to the language heap.
	std::vector<StringId> constantStringRoots;
	// Constructor templates by ordinal, the Integer constant of TDUP, and
	// their parts. Rebuilt from ROM at every activation, also on restore.
	std::vector<TableTemplate> tableTemplates;
	std::vector<Value> tableTemplateArrays;
	std::vector<TableNode> tableTemplateNodes;
	u32 globalMapBase = 0;
	u32 globalNameCount = 0, systemNameCount = 0;
	Blua32RomFunctionDirectory romFunctions{};
	// Latched RAM code versions by function record address. Their words stay writable.
	std::unordered_map<u32, std::vector<std::unique_ptr<PreparedCode>>> ramCode;
	u32 globalMapBytes() const { return 4u * (globalNameCount + systemNameCount); }
	// Bank slot of each image global name, read through the RAM global map.
	u32 globalSlot(const Memory&, u32 index) const;
	u32 systemSlot(const Memory&, u32 index) const;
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
