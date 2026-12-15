#pragma once

#include "machine/cpu/image/execution_image.h"
#include "machine/cpu/values/table_lookup.h"
#include "machine/cpu/frames/thread.h"
#include "machine/cpu/builtins/scalar.h"

namespace bmsx {
// A single live window across ordinary transfers and runtime continuations.
// ARM keeps code, PC, dispatch, budget and BASE in r5-r9.
struct ScalarWindow {
	PreparedCode* code;
	Blua32ExecutionImage* image;
#ifdef BMSX_ARM32_DISPATCH
	const u32* typeNames = TYPE_NAME_ADDRESSES.data();
	CPU* cpu;
	GcHeap* heap;
	StringPool* strings;
	Thread* thread;
	u8* threadRecord;
	u32 threadAddress;
	u32 rootThread;
	u8* ram;
	uintptr_t closureEntryBias;
	// ROM records are 5*8 bytes apart. Multiplication by the inverse of
	// five maps their addresses to consecutive multiples of eight, plus
	// one constant per directory. Shift once more for ARM32 pointers.
	static constexpr u32 RECORD_SCALE = 0xcccccccdu;
	static_assert(RECORD_SCALE * BLUA32_FUNCTION_RECORD_SIZE == 8u);
	u32 recordScale = RECORD_SCALE;
	u32 ramEnd;
	u32 gcControl;
	const u32* watches;
	const Span<const u8>* bios;
	const Span<const u8>* cart;
	Value* globals;
	Value* systemGlobals;
	struct RomBank {
		uintptr_t prototypeBias;
		uintptr_t framePcBias;
		const Value* pool;
		u32 poolSize;
		const TableTemplate* templates;
	};
	RomBank banks[EXECUTION_DOMAIN_COUNT];
	const Value* stackEnd;
	u32 history;

	// Destination prototype across vmeta_binop, protected entry or RET growth.
	PreparedCode* targetCode;
	const u32* next;
	int remaining;
	u32 observedWord;
	bool exitRequested;
	static void dispatchIns(ScalarWindow& window);
	Value tmpkey;
	bool mmcall(CallResultPlacement result, Value method, std::span<const Value> args);
	static const Value* metaGet(ScalarWindow& window, const Value& table, const Value& key, int destination);
	static u32 metaCall(ScalarWindow& window, u32 word);
	static Value* protectedEntry(ScalarWindow& window, u32 word, PreparedCode* callee, u32 nargs);
	static u32 growStack(ScalarWindow& window, u32 extent, u32 word, i32 baseDelta);
	void bindThread(Thread& active);
	void rebindStack(Thread& active);
	void resumeFrame(Thread& active);
	static const Value* switchThread(ScalarWindow& window, u32 address, ThreadStatus leaving, u32 produced);
	static void emitOffsets();
#endif
	ValueSpan regs;
	const u32* runStart;
	const u32* runSource;
	const PreparedCode* sourceCode;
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
