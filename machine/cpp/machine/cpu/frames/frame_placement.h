#pragma once

#include <algorithm>
#include <cstddef>
#include <optional>

#include "common/types.h"
#include "machine/cpu/frames/thread_record.h"
#include "machine/cpu/image/execution_image.h"

namespace bmsx {

// Counts for writing one receiving window: a prefix from the supplied values,
// followed by nil padding. No backing has been acquired yet.
struct ValuePlacement {
	int copied, padded;

	static constexpr ValuePlacement fit(int supplied, int selected) {
		const int copied = std::min(supplied, selected);
		return {copied, selected - copied};
	}
	constexpr int count() const { return copied + padded; }
};

// Every activation has a frame slot directly below its register window. A
// fixed function's window starts at its arguments, so its slot is the one
// below them: the callee register of a CALL, or a slot the entry reserved.
// A variadic activation puts a second frame slot after the supplied
// arguments and its window above that, leaving the extras below
// (LuaJIT BC_IFUNCV, vm_arm.dasc).
struct ArgumentPlacement {
	ValuePlacement formals;
	int argumentBase, stackBase, varargBase, varargCount;
	size_t capacity;
	bool relocatesFormals;

	// The frame size is A of the function header, including for RAM prototypes.
	// The argument window and frame must both fit on the thread stack.
	static constexpr std::optional<ArgumentPlacement> forEntry(int base, int supplied, const PreparedCode& code) {
		const u32 capacity = instructionA(code.header);
		const bool vararg = instructionOp(code.header) == dispatchByte(DispatchOp::IFUNCV);
		const int stackBase = vararg ? base + supplied + 1 : base;
		if (static_cast<size_t>(stackBase) > MAX_THREAD_VALUE_SLOTS
			|| capacity > MAX_THREAD_VALUE_SLOTS - static_cast<size_t>(stackBase)) return std::nullopt;
		return ArgumentPlacement(base, supplied, stackBase, code.entry.numParams, capacity, vararg);
	}

	void placeDetached(ValueSpan& stack, BuiltinArgsView args) const {
		args.placeInto(stack, stackBase, formals.copied, formals.padded);
		for (int i = 0; i < varargCount; ++i) stack.set(varargBase + i, args[top() + i]);
		if (relocatesFormals) stack.clear(argumentBase, formals.copied);
	}
	constexpr int top() const { return formals.count(); }
	constexpr int frameSlot() const { return stackBase - 1; }
	// 0, or a variadic window's distance from the slot below it to its real frame slot.
	constexpr u32 varargDistance() const { return static_cast<u32>(stackBase - argumentBase); }
	constexpr size_t stackEnd() const { return static_cast<size_t>(stackBase) + capacity; }

private:
	constexpr ArgumentPlacement(int base, int supplied, int window, u32 parameters, u32 reserve, bool vararg)
		: formals(ValuePlacement::fit(supplied, static_cast<int>(parameters))),
		  argumentBase(base),
		  stackBase(window),
		  varargBase(base + static_cast<int>(parameters)),
		  varargCount(vararg && static_cast<u32>(supplied) > parameters
			  ? static_cast<int>(static_cast<u32>(supplied) - parameters) : 0),
		  capacity(reserve),
		  relocatesFormals(vararg) {}
};

} // namespace bmsx
