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
#include "machine/memory/mapped_page.h"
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
	RET0 = Refresh + 5,
	RET1 = Refresh + 6,
	Count = Refresh + 7,
	// Function entries are private to the prepared prototype, not guest PCs.
	IFUNCF = Count, IFUNCV,
};
inline constexpr size_t DISPATCH_OP_COUNT = static_cast<size_t>(DispatchOp::Count);
constexpr u8 dispatchByte(DispatchOp op) { return static_cast<u8>(op); }
constexpr u32 withDispatchOp(u32 word, u8 op) { return (word & ~0xffu) | op; }

// lj_obj.h GCproto + proto_bc: the private entry immediately precedes
// the instruction stream. A function's first guest PC names words()[0].
struct PreparedCode {
	u32 closureCount = 0;
	const Value* constants;
	FunctionEntry entry;
	u32 functionAddress;
	u32 poolCell;
	ExecutionDomainId executionDomainId;
#ifdef BMSX_ARM32_DISPATCH
	// Subtract from a private instruction pointer for FRAME_PC, add
	// back on return. No host pointer goes into a guest slot.
	uintptr_t framePcBias;
#endif
	// lj_bcread.c: bc[0] = BCINS_AD(op, pt->framesize, 0).
	// Copyright (C) 2005-2026 Mike Pall. See third_party/luajit/COPYRIGHT.
	u32 header;

	// LuaJIT lj_obj.h funcproto: the LFUNC owns bc[0], not a second
	// pointer to the enclosing allocation.
	static PreparedCode* fromPc(u32* pc) {
		return reinterpret_cast<PreparedCode*>(reinterpret_cast<u8*>(pc) - offsetof(PreparedCode, header));
	}
	struct Free {
		void operator()(u32* pc) const { delete fromPc(pc); }
	};
	using Function = std::unique_ptr<u32, Free>;
	static Function create(u32 record, const FunctionEntry&, const Value* pool, u32 poolCell, ExecutionDomainId);
	static void operator delete(void* p) noexcept { ::operator delete(p); }
	u32* words() { return reinterpret_cast<u32*>(this + 1); }
	const u32* words() const { return reinterpret_cast<const u32*>(this + 1); }
	u32 endPc() const { return entry.codeAddress + entry.codeByteCount; }
	u32 length() const { return entry.codeByteCount / INSTRUCTION_BYTES; }
	u32 index(u32 pc) const { return (pc - entry.codeAddress) / INSTRUCTION_BYTES; }
	u32 pcOf(const u32* word) const { return entry.codeAddress + static_cast<u32>(word - words()) * INSTRUCTION_BYTES; }
	bool admits(u32 pc) const { return (pc & (INSTRUCTION_BYTES - 1u)) == 0u && pc - entry.codeAddress < entry.codeByteCount; }
	void setDispatchOp(u32 index, u8 op) { words()[index] = withDispatchOp(words()[index], op); }
};

static_assert(offsetof(PreparedCode, header) + sizeof(u32) == sizeof(PreparedCode));

/** The first failed check of an image: the ROM address of the failing record and a host message. */
struct ExecutionImageFault {
	u32 address = 0;
	const char* reason = "";
};

// Native LFUNC->pc fields indexed by closure address. Guest RAM holds
// the serializable binding, never a host pointer. Only pages with bound
// closures are resident. Like ROM functions these point at bc[0].
struct ClosurePage {
	std::array<u32*, MAPPED_PAGE_BYTE_SIZE / GC_RECORD_ALIGNMENT> pcs{};
	u32 live = 0;
};

struct Blua32RomFunctionDirectory {
	u32 tableAddress = 0;
	u32 textAddress = 0;
	const u8* text = nullptr;
	const u8* pcs = nullptr;
	const u8* records = nullptr;
	u32 pc(u32 address) const { return readLE32(pcs + (address - tableAddress)); }
	// One field_pc per record; the prototype itself is lazy.
	std::vector<PreparedCode::Function> functions;
	// Reads and checks the directory named by the image header; nothing after a fault.
	static std::optional<Blua32RomFunctionDirectory> read(const Memory&, ExecutionDomainId, const u8* imageHeader,
		u32 constantCount, u32 imageAddress, ExecutionImageFault& fault);
	static constexpr bool ownsAddress(ExecutionDomainId domain, u32 address) {
		return domain == SYSTEM_EXECUTION_DOMAIN_ID
			? address - SYSTEM_ROM_BASE < SYSTEM_ROM_SIZE : address - CART_ROM_BASE < CART_ROM_SIZE;
	}
	// Only raw addresses entering the CPU need record alignment checks.
	const u8* findRecord(u32 address) const;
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
	// The guest address selects LFUNC.pc. Only first binding reads the descriptor.
	PreparedCode* romCode(u32 address) {
		const u32 index = (address - romFunctions.tableAddress) / BLUA32_LFUNC_SIZE;
		auto& fn = romFunctions.functions[index];
		if (!fn) [[unlikely]] {
			const auto* record = romFunctions.records + index * BLUA32_PROTOTYPE_SIZE;
			const auto entry = FunctionEntry::fromRecord(record, romFunctions.pc(address));
			fn = PreparedCode::create(address, entry, constPool.slots(), 0, executionDomainId);
		}
		return PreparedCode::fromPc(fn.get());
	}
	// Latched RAM code versions by function record address. Their words stay writable.
	std::unordered_map<u32, std::vector<PreparedCode::Function>> ramCode;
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
