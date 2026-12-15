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

// Internal dispatch opcodes share the op byte of a prepared word with the
// executable opcodes (bytecode.h), as LuaJIT patches JLOOP/ILOOP over its
// own bytecode (lj_trace.c setbc_op). Guest words never carry them.
enum class DispatchOp : u8 {
	Refresh = BC_COUNT,
	ReservedInstruction = Refresh + 1,
	InvalidImageOperand = Refresh + 2,
	Observe = Refresh + 3,
	ObserveFault = Refresh + 4,
	Count = Refresh + 5,
};
inline constexpr size_t DISPATCH_OP_COUNT = static_cast<size_t>(DispatchOp::Count);
constexpr u8 dispatchByte(DispatchOp op) { return static_cast<u8>(op); }
constexpr u32 withDispatchOp(u32 word, u8 op) { return (word & ~0xffu) | op; }

/** One published function's code, prepared once for direct dispatch (lj_bcread.c bcread_bytecode). */
struct PreparedCode {
	// ARM LDRD loads the dispatch address and the guest entry PC together.
	std::unique_ptr<u32[]> words;
	FunctionEntry entry;
	u32 capacity;
	const Value* constants;

	explicit PreparedCode(FunctionEntry entry) : entry(entry), capacity(entry.registerCapacity()), constants(nullptr) {}
	ExecutionDomainId domain() const;
	u32 endPc() const { return entry.codeAddress + entry.codeByteCount; }
	u32 length() const { return entry.codeByteCount / INSTRUCTION_BYTES; }
	u32 index(u32 pc) const { return (pc - entry.codeAddress) / INSTRUCTION_BYTES; }
	u32 pcOf(const u32* word) const { return entry.codeAddress + static_cast<u32>(word - words.get()) * INSTRUCTION_BYTES; }
	bool admits(u32 pc) const { return (pc & (INSTRUCTION_BYTES - 1u)) == 0u && pc - entry.codeAddress < entry.codeByteCount; }
	void setDispatchOp(u32 index, u8 op) { words[index] = withDispatchOp(words[index], op); }
	static u32* prepare(PreparedCode& code, const Value* pool);
};

// Only latched RAM code borrows storage from a collectable pool.
struct RamCode : PreparedCode {
	u32 poolCell;
	ExecutionDomainId executionDomainId;
	RamCode(const LatchedEntry& binding, ExecutionDomainId domain)
		: PreparedCode(binding.entry), poolCell(binding.poolCell), executionDomainId(domain) {}
};

// ROM text identifies its bank. The same writable text can be bound
// in either image, so only RAM prototypes carry the latched domain.
inline ExecutionDomainId PreparedCode::domain() const {
	if (entry.codeAddress >= RAM_BASE && entry.codeAddress < CART_ROM_BASE)
		return static_cast<const RamCode*>(this)->executionDomainId;
	return romFunctionDomain(entry.codeAddress);
}

/** The first failed check of an image: the ROM address of the failing record and a host message. */
struct ExecutionImageFault {
	u32 address = 0;
	const char* reason = "";
};

struct Blua32RomFunctionDirectory {
	u32 tableAddress = 0;
	u32 textAddress = 0;
	const u8* text = nullptr;
	const u8* records = nullptr;
	// One prototype at the same ordinal as each guest record. ARM32
	// uses the record's byte offset directly. Words stay demand-paged.
	std::vector<PreparedCode> prototypes;
	// Reads and checks the directory named by the image header; nothing after a fault.
	static std::optional<Blua32RomFunctionDirectory> read(const Memory&, ExecutionDomainId, const u8* imageHeader,
		u32 constantCount, u32 imageAddress, ExecutionImageFault& fault);
	static constexpr bool ownsAddress(ExecutionDomainId domain, u32 address) {
		return domain == SYSTEM_EXECUTION_DOMAIN_ID
			? address - SYSTEM_ROM_BASE < SYSTEM_ROM_SIZE : address - CART_ROM_BASE < CART_ROM_SIZE;
	}
	// Only raw addresses entering the CPU need record alignment checks.
	const u8* findRecord(u32 address) const;
	const PreparedCode* find(u32 address) const {
		return findRecord(address) ? &prototypes[(address - tableAddress) / BLUA32_FUNCTION_RECORD_SIZE] : nullptr;
	}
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
	// A bound ROM function already names a record.
	PreparedCode* romCode(u32 record) {
		const u32 offset = record - romFunctions.tableAddress;
		auto& code = romFunctions.prototypes[offset / BLUA32_FUNCTION_RECORD_SIZE];
		if (!code.words) [[unlikely]] PreparedCode::prepare(code, constPool.slots());
		return &code;
	}
	// Latched RAM code versions by function record address. Their words stay writable.
	std::unordered_map<u32, std::vector<std::unique_ptr<RamCode>>> ramCode;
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
