#pragma once

#include "machine/cpu/cpu.h"
#include "machine/cpu/builtins/scalar.h"

namespace bmsx {
#ifdef BMSX_ARM32_DISPATCH
extern "C" const void* const bmsx_vm_dispatch[];
#endif

// A single live window across ordinary transfers and runtime continuations.
// Grant, PC, code and register base enter and leave ARM in r4-r6 and r9.
struct CPU::ScalarWindow {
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
	u32 ramEnd;
	u32 gcControl;
	const u32* watches;
	const Span<const u8>* bios;
	const Span<const u8>* cart;
	Value* globals;
	Value* systemGlobals;
	struct RomBank {
		u32 table, tableBytes;
		const PreparedCode* prototypes;
		const Value* pool;
		u32 poolSize;
		const TableTemplate* templates;
	};
	RomBank banks[EXECUTION_DOMAIN_COUNT];
	const Value* stackEnd;
	u32 history;

	const u32* next;
	int remaining;
	Value tmpkey;
	u32 dispatch(int budget, const u32* ip, const void* const* row) asm("bmsx_vm_arm");
	static u32 metaCall(ScalarWindow& window, u32 word);
	static u32 growStack(ScalarWindow& window, u32 extent, u32 word, const Value* receiver);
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

} // namespace bmsx
