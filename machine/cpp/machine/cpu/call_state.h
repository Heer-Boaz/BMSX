#pragma once

#include <algorithm>
#include <cstdint>
#include <array>

#include "common/primitives.h"
#include "machine/cpu/closure.h"
#include "machine/cpu/value_slots.h"
#include "machine/memory/memory.h"
#include "spec/blua32/execution_domain.h"
#include "spec/blua32/opcode.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {

struct Blua32ExecutionImage;
struct DecodedInstructionPage;
struct NativeBlockExitSite;
struct Thread;

enum class ProtectedCallKind : uint8_t {
	PCall,
	XPCallBody,
	XPCallHandler,
	CloseJump,
	CloseUnwind,
	CloseThread,
	ClosingSlot,
};

enum class ProtectedField : u32 { Flags = 0, Caller = 4, Base = 8, Wanted = 12, ValueWord = 16 };
constexpr u32 PROTECTED_CALL_BYTES = 20;
// Low byte: call kind and, only while running an xpcall handler, its nesting depth.
constexpr u32 PROTECTED_HANDLER_SHIFT = 3u;
constexpr u32 PROTECTED_CALL_KIND_MASK = (1u << PROTECTED_HANDLER_SHIFT) - 1u;
constexpr u32 MAX_MESSAGE_HANDLER_DEPTH = 0xffu >> PROTECTED_HANDLER_SHIFT;
constexpr u32 PROTECTED_CALL_PARENT = 1u << 8;
constexpr u32 PROTECTED_VALUE_TAG_SHIFT = 9;

enum class FrameField : u32 { Function = 0, CallSite = 4, Protected = 8, Flags = 12, Pc = 16, VarargBase = 20, VarargCount = 24, ReturnBase = 28, ReturnCount = 32, Top = 36, Closure = 40, StackBase = 44, StackCapacity = 48 };
constexpr u32 FRAME_CONTROL_BYTES = 52;
constexpr u32 FRAME_COMPLETION = 1u;
constexpr u32 FRAME_EXCEPTION = 2u;
constexpr u32 FRAME_NMI = 4u;
constexpr u32 FRAME_BANK_CART = 1u << 3;
constexpr u32 FRAME_BANK_SECOND = 1u << 4;
constexpr u32 FRAME_BANK_MASK = FRAME_BANK_CART | FRAME_BANK_SECOND;
constexpr u32 FRAME_EXTEND_RESULT_TOP = 1u << 5;
constexpr u32 frameBankWord(ExecutionDomainId domain) {
	return domain == SYSTEM_EXECUTION_DOMAIN_ID ? 0u : FRAME_BANK_CART | (static_cast<u32>(domain) << 4);
}

constexpr ExecutionDomainId frameExecutionBank(u32 flags) {
	return (flags & FRAME_BANK_CART) != 0u ? static_cast<ExecutionDomainId>((flags & FRAME_BANK_SECOND) >> 4u) : SYSTEM_EXECUTION_DOMAIN_ID;
}

// The low word still carries CALL's open/fixed result count. An implicit
// invocation writes its receiving slot without truncating the caller's top.
struct CallResultPlacement {
	constexpr bool operator==(const CallResultPlacement&) const = default;
	i32 base;
	u32 word;
	// A predicate consumes the first result as a branch, never as a VM slot.
	// These destinations are outside every possible register backing; the
	// native register-return gate already hands them to semantic return.
	static constexpr i32 predicateBase = 1 << 30;
	static constexpr CallResultPlacement predicate(bool expected) { return single(predicateBase | expected); }
	constexpr bool isPredicate() const { return (base & predicateBase) != 0; }
	// A suspended CAT needs the destination (A:14), window base (B:15),
	// unread prefix (C:15) and width of its issued instruction, not a frame.
	static constexpr i32 concatBase = 1 << 29;
	constexpr bool isOperator() const { return base >= concatBase; }
	constexpr bool isConcat() const { return (base & concatBase) != 0; }
	static constexpr CallResultPlacement concat(int dest, int first, int unread, bool wide) {
		static_assert(MAX_EXT_REGISTER_A == 0x3fff && MAX_EXT_REGISTER_BC == 0x7fff);
		return {concatBase | (dest << 15) | first, single(0).word | (static_cast<u32>(unread) << 16) | (wide ? 0x8000u : 0u)};
	}
	constexpr int concatDestination() const { return (base >> 15) & MAX_EXT_REGISTER_A; }
	constexpr int concatFirst() const { return base & MAX_EXT_REGISTER_BC; }
	constexpr int concatUnread() const { return (word >> 16) & MAX_EXT_REGISTER_BC; }
	constexpr int instructionBytes() const { return (word & 0x8000u) ? 2 * INSTRUCTION_BYTES : INSTRUCTION_BYTES; }
	constexpr bool skipsFor(bool truth) const { return truth != ((base & 1) != 0); }
	static constexpr u32 extendTopBit = 1u << 31;

	static constexpr CallResultPlacement call(i32 base, i32 requested) {
		return {base, requested < 0 ? 0u : static_cast<u32>(encodeFixedValueCount(requested))};
	}
	static constexpr CallResultPlacement single(i32 base) {
		return {base, static_cast<u32>(encodeFixedValueCount(1)) | extendTopBit};
	}
	static constexpr CallResultPlacement discard() {
		return {0, static_cast<u32>(encodeFixedValueCount(0)) | extendTopBit};
	}
	static constexpr CallResultPlacement frame(i32 base, i32 count, u32 flags) {
		return {base, static_cast<u32>(count) | ((flags & FRAME_EXTEND_RESULT_TOP) != 0u ? extendTopBit : 0u)};
	}
	constexpr u32 countWord() const { return word & ~extendTopBit; }
	constexpr int selected(int available) const { return decodeValueCount(word & MAX_EXT_REGISTER_BC, available); }
	constexpr int limit() const { return selected(-1); }
	constexpr bool extendsTop() const { return (word & extendTopBit) != 0u; }
	constexpr i32 topAfter(i32 before, int count) const {
		return extendsTop() ? std::max(before, base + count) : base + count;
	}
};

// Architectural words for a new activation. The same record is published
// through the RAM port or into a backing already admitted by a native grant.
struct FrameEntryControl {
	u32 function, pc, callSite, flags;
	i32 varargBase, varargCount;
	CallResultPlacement result;
	i32 top;
	u32 closure;
	i32 stackBase, capacity;

	template<typename Write> void writeWords(Write&& write) const {
		write(FrameField::Function, function);
		write(FrameField::CallSite, callSite);
		write(FrameField::Protected, static_cast<u32>(-1));
		write(FrameField::Flags, flags | (result.extendsTop() ? FRAME_EXTEND_RESULT_TOP : 0u));
		write(FrameField::Pc, pc);
		write(FrameField::VarargBase, static_cast<u32>(varargBase));
		write(FrameField::VarargCount, static_cast<u32>(varargCount));
		write(FrameField::ReturnBase, static_cast<u32>(result.base));
		write(FrameField::ReturnCount, result.countWord());
		write(FrameField::Top, static_cast<u32>(top));
		write(FrameField::Closure, closure);
		write(FrameField::StackBase, static_cast<u32>(stackBase));
		write(FrameField::StackCapacity, static_cast<u32>(capacity));
	}
};

struct CallFrame {
	Thread* thread = nullptr;
	CallFrame* previous = nullptr;
	CallFrame* next = nullptr;
	Memory* controlMemory = nullptr;
	u32 controlOffset = 0;
	u8* nativeControl = nullptr;
	void bindControl(Memory& memory, u32 offset);
	u32 readControl(FrameField field) const {
		return controlMemory->readRamRecordWord(controlOffset + static_cast<u32>(field));
	}
	i32 readWindow(FrameField field) const {
		return static_cast<i32>(readControl(field));
	}
	void writeControl(FrameField field, u32 word) {
		controlMemory->writeRamRecordWord(controlOffset + static_cast<u32>(field), word);
	}
	void setTop(i32 top) {
		writeControl(FrameField::Top, static_cast<u32>(top));
	}
	void extendTop(i32 extent) {
		const u32 top = readControl(FrameField::Top);
		if (extent > static_cast<i32>(top))
			writeControl(FrameField::Top, static_cast<u32>(extent));
	}
	void placeResultTop(CallResultPlacement result, int count) {
		if (result.extendsTop()) extendTop(result.base + count);
		else setTop(result.base + count);
	}
	u32 closureAddress() const { return readControl(FrameField::Closure); }
	u32 captureAddress(u32 index) const {
		return controlMemory->readRamRecordWord(ClosureRecord::captureWordAddress(readControl(FrameField::Closure), index));
	}
	u32 captureCount() const {
		return ClosureRecord::captureCount(*controlMemory, readControl(FrameField::Closure));
	}
	ExecutionDomainId savedExecutionBank() const {
		return frameExecutionBank(readControl(FrameField::Flags));
	}
	void saveExecutionBank(ExecutionDomainId domain) {
		writeControl(FrameField::Flags, (readControl(FrameField::Flags) & ~FRAME_BANK_MASK) | frameBankWord(domain));
	}
	void initializeControl(const FrameEntryControl& entry);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// Only used inside a grant that already admitted the linear frame/stack
	// backing and recorded those ranges for history.
	u32 readAdmittedControl(FrameField field) const {
		return readLE32(nativeControl + static_cast<u32>(field));
	}
	i32 readAdmittedWindow(FrameField field) const {
		return static_cast<i32>(readAdmittedControl(field));
	}
	void writeAdmittedControl(FrameField field, u32 word) {
		writeLE32(nativeControl + static_cast<u32>(field), word);
	}
	void setAdmittedTop(i32 top) {
		writeAdmittedControl(FrameField::Top, static_cast<u32>(top));
	}
#endif
	i32 stackBase() const { return readWindow(FrameField::StackBase); }
	i32 stackCapacity() const { return readWindow(FrameField::StackCapacity); }
	void growRegisterWindow(i32 capacity);
	bool hasControlFlag(u32 mask) const;
	void addControlFlags(u32 flags);
	Blua32ExecutionImage* executionImage = nullptr;
	DecodedInstructionPage* decodedPage = nullptr;
	// Host translation admission for the next PC; not architectural state.
	bool compilationEntry = true;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	bool nativeCallEntry = false; // An activation event, not a branch to word zero.
	// The native grant owns this activation until return or publication
	// before an observer. Its call site stays live until publication.
	const NativeBlockExitSite* pendingNativeCall = nullptr;
	u32 pendingNativeClosure;
	i32 pendingNativeStackBase;
	// Excess arguments, if any, occupy [varargBase, stackBase).
	i32 pendingNativeVarargBase;
	i32 pendingNativeCallerTop;
	// Host translation binding for the suspended caller. Not guest/saved state.
	std::array<void* const*, 2> nativeContinuationCells{};
	u32 nativeContinuationPc = 0;
#endif
	ValueSpan registers;
};

} // namespace bmsx
