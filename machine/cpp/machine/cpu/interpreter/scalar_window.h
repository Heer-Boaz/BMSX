#pragma once

#include "machine/cpu/values/table_lookup.h"
#include "machine/cpu/frames/thread.h"
#include "machine/cpu/builtins/scalar.h"

namespace bmsx {
// A single live window across ordinary transfers and runtime continuations.
// ARM keeps code, PC, dispatch, budget and BASE in r5-r9.
struct ScalarWindow {
#ifdef BMSX_ARM32_DISPATCH
	const u32* typeNames = TYPE_NAME_ADDRESSES.data();
	CPU* cpu;
	GcHeap* heap;
	StringPool* strings;
	Thread* thread;
	u8* threadRecord;
	u32 threadAddress;
	u32 rootThread;
	// Guest address A is guest + A: PC is a pointer into it (vm_arm.dasc PC).
	u8* guest;
	u8* ram;
	u32 ramEnd;
	// The bytes each ROM owner exposes to the data bus.
	u32 systemRomSize;
	u32 cartRomSize;
	u32 gcControl;
	const u32* historyPages;
	Value* globals;
	Value* systemGlobals;
	const Value* stackEnd;
	u32 history;

	// KBASE of the running prototype, across an entry or exit of the ARM loop.
	const u8* kbase;
	// The method (guest pc of its bc[0]) that vmeta_binop enters.
	u32 targetPc;
	// Its frame slot (the lj_meta_* return value, less one slot).
	Value* metaFrame;
	const u32* next;
	int remaining;
	bool exitRequested;
	Value tmpkey;
	bool mmcall(CallResultPlacement result, Value method, std::span<const Value> args);
	static const Value* metaGet(ScalarWindow& window, const Value& table, const Value& key, int destination);
	static u32 metaCall(ScalarWindow& window, u32 word, u32 count);
	static u32 duplicateTable(GcHeap& heap, u32 record);
	void bindThread(Thread& active);
	void rebindStack(Thread& active);
	void resumeFrame(Thread& active);
	static const Value* switchThread(ScalarWindow& window, u32 address, ThreadStatus leaving, u32 produced);
	static void emitOffsets();
#endif
	ValueSpan regs;
	const u32* runStart;
	const u32* runSource;
	TableLookupResult lookup;
};

#ifdef BMSX_ARM32_DISPATCH
// lj_dispatch.h: GG_State. All VM fields are at fixed offsets immediately
// below DISPATCH. One table per CPU, not per thread or interpreter entry.
struct ArmState {
	ScalarWindow window{};
	uintptr_t dispatch[256 + BUILTIN_FUNCTION_COUNT];
	ArmState();
};
extern "C" u32 bmsx_vm_arm(const uintptr_t* dispatch, int budget, const u32* ip);
#endif

} // namespace bmsx
