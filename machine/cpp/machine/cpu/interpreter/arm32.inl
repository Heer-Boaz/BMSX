// ARM32 interpreter runs, adapted from LuaJIT src/vm_arm.dasc (see
// third_party/luajit/COPYRIGHT). GNU assembler syntax, not DynASM.
//
// Copyright (C) 2005-2026 Mike Pall. All rights reserved.
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in
// all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
// THE SOFTWARE.

// One leaf invocation per uninterrupted run. No allocation, stack growth,
// runtime calls or observation inside it. The entry and exit word is fetched
// but not charged; a grant exit instead leaves ip at the unfetched successor.
struct Arm32Run {
	int budget;
	PreparedCode* code;
	const u32* ip;
	Value* base;
	size_t capacity;
	u32 word;
	const u32* runStart;
	const u32* runSource;
	u32 lastPc;
	const u8* ram;
	u32 table;
	const std::unique_ptr<PreparedCode>* prepared;
	size_t count;
	const Value* stackEnd;
	const Value* captureTop;

	[[gnu::noinline, gnu::noclone]] void execute();
};

void Arm32Run::execute() {
	// ARM EABI, little endian, libstdc++ single-word unique_ptr with default deleter.
	static_assert(std::endian::native == std::endian::little && sizeof(Value) == 8);
	static_assert(sizeof(PreparedCode::words) == 4 && sizeof(*prepared) == 4);
	static_assert(offsetof(Arm32Run, ip) == 8 && offsetof(Arm32Run, code) == 4);
	static_assert(BLUA32_FUNCTION_RECORD_SIZE == 40 && RAM_RECORD_WORD_MASK == 0x3ffffc);
	static_assert(FRAME_LINK_SLOT_SHIFT == 10 && FRAME_LINK_INDEX_SHIFT == 18);
	static_assert(INSTRUCTION_JUMP_BIAS == 0x8000 && INSTRUCTION_BYTES == 4);

	// Bind assembly constants to the compiler's target layout and tariffs.
#define EQU(name, value) asm volatile(".equ " #name ", %c0" :: "i" (value))
#define FIELD(name) EQU(run_##name, offsetof(Arm32Run, name))
	FIELD(base); FIELD(capacity); FIELD(word); FIELD(runStart); FIELD(runSource); FIELD(lastPc);
	FIELD(ram); FIELD(table); FIELD(prepared); FIELD(count); FIELD(stackEnd); FIELD(captureTop);
#undef FIELD
#define COST(name) EQU(cost_##name, BC_CYCLES[static_cast<size_t>(Bc::name)])
	COST(MOV); COST(ADDVK); COST(ADDVV); COST(FORLOOP); COST(CALL); COST(RET);
#undef COST
	EQU(code_words, offsetof(PreparedCode, words));
	EQU(code_first, offsetof(PreparedCode, firstPc));
	EQU(code_k, offsetof(PreparedCode, constants));
	EQU(code_capacity, offsetof(PreparedCode, capacity));
	EQU(code_flags, offsetof(PreparedCode, entry) + offsetof(FunctionEntry, flags));
	EQU(code_params, offsetof(PreparedCode, entry) + offsetof(FunctionEntry, numParams));
	EQU(tag_int, static_cast<int>(ValueTag::Integer));
	EQU(tag_rom, static_cast<int>(ValueTag::RomFunction));
	EQU(tag_closure, static_cast<int>(ValueTag::Closure));
	EQU(closure_proto, CLOSURE_PROTOTYPE_ADDRESS);
	EQU(frame_type, FRAME_TYPE_MASK);
	EQU(vararg, BLUA32_FUNCTION_VARARG);
	EQU(refresh, dispatchByte(DispatchOp::Refresh));
#undef EQU

	// LuaJIT PC=r6, DISPATCH=r7, BASE=r9, RA=r10, RC=r11, OP=ip,
	// INS=lr. BMSX needs a grant (r4) and PreparedCode (r5) rather
	// than MASKR8 and KBASE. r8 is the run, r0-r3 are scratch.
	register Arm32Run* run asm("r8") = this;
	asm volatile(R"(
		.macro ins_next cost
		subs r4, r4, #\cost
		ble .Larm_done
		ldrb ip, [r6]
		ldr lr, [r6], #4
		ldr ip, [r7, ip, lsl #2]
		ubfx r10, lr, #8, #8
		lsr r11, lr, #16
		add pc, r7, ip
		.endm

		ldmia r8, {r4-r6}
		ldr r9, [r8, #run_base]
		ldr lr, [r8, #run_word]
		adr r7, .Larm_row
		uxtb ip, lr
		ldr ip, [r7, ip, lsl #2]
		ubfx r10, lr, #8, #8
		lsr r11, lr, #16
		add pc, r7, ip

		// PC-relative dispatch row, in the same order as the C++ interpreter.
		.macro slot name
		.ifdef cost_\name
		.word .Larm_\name - .Larm_row
		.else
		.word .Larm_done - .Larm_row
		.endif
		.endm
.Larm_row:
)"
#define BC(name) "slot " #name "\n"
#define OP(name) BC(name)
#include "spec/blua32/bytecode_list.inl"
#include "machine/cpu/interpreter/dispatch_op_list.inl"
#undef OP
#undef BC
R"(
		.purgem slot
.Larm_MOV:
		lsl r11, r11, #3
		lsl r10, r10, #3
		ldrd r0, [r9, r11]
		strd r0, [r9, r10]
		ins_next cost_MOV

		// ins_arithpre: ADDVN and ADDVV. BLua integer addition wraps.
		.macro add_int rhs, cost
		and ip, r11, #255
		lsr r11, lr, #24
		lsl ip, ip, #3
		lsl r11, r11, #3
		ldrd r0, [r9, r11]
		ldrd r2, [\rhs, ip]
		cmp r1, #tag_int
		cmpeq r3, #tag_int
		bne .Larm_done
		add r0, r0, r2
		lsl r10, r10, #3
		strd r0, [r9, r10]
		ins_next \cost
		.endm
.Larm_ADDVK:
		ldr r3, [r5, #code_k]
		add_int r3, cost_ADDVK
.Larm_ADDVV:
		add_int r9, cost_ADDVV
		.purgem add_int

		// BC_IFORL: integer overflow terminates, the sign selects the
		// comparison. BLua has no separate FOR_EXT slot.
.Larm_FORLOOP:
		add r10, r9, r10, lsl #3
		ldrd r0, [r10]
		ldr r2, [r10, #16]
		cmp r1, #tag_int
		bne .Larm_done
		adds r0, r0, r2
		ldr r3, [r10, #8]
		bvs 2f
		cmp r2, #0
		ble 1f
		cmp r0, r3
		bgt 2f
		b 3f
1:		cmp r0, r3
		blt 2f
3:		strd r0, [r10]
		sub ip, r6, #4
		add r6, r6, r11, lsl #2
		sub r6, r6, #0x20000
		str ip, [r8, #run_runSource]
		str r6, [r8, #run_runStart]
2:		ins_next cost_FORLOOP

		// Bound guest record r0 -> PreparedCode r2. No native pointer
		// in a guest closure. Unsigned /40 as in GCC's preparedFor.
		.macro lookup
		ldr r1, [r8, #run_table]
		movw ip, #0xcccd
		movt ip, #0xcccc
		sub r0, r0, r1
		umull r1, r2, ip, r0
		ldr r1, [r8, #run_count]
		lsr r2, r2, #5
		ldr r0, [r8, #run_prepared]
		cmp r2, r1
		bhs .Larm_done
		ldr r2, [r0, r2, lsl #2]
		cmp r2, #0
		beq .Larm_done
		.endm

		// BC_CALL/BC_IFUNCF. Only a fixed, fully supplied call enters.
		// Leave the real slot untouched until every admission succeeds.
.Larm_CALL:
		ldr r0, [r8, #run_capacity]
		cmp r10, r0
		bhs .Larm_done
		add r11, r9, r10, lsl #3
		ldrd r0, [r11]
		uxtb ip, r1
		cmp ip, #tag_rom
		beq 1f
		cmp ip, #tag_closure
		bne .Larm_done
		add r0, r0, #closure_proto
		ldr r2, [r8, #run_ram]
		ubfx r0, r0, #2, #20
		ldr r0, [r2, r0, lsl #2]
1:		lookup
		ldr r0, [r2, #code_flags]
		ldr r3, [r2, #code_params]
		tst r0, #vararg
		bne .Larm_done
		cmp r3, lr, lsr #24
		bhs .Larm_done
		ldr r3, [r2, #code_capacity]
		add r1, r11, #8
		ldr ip, [r8, #run_captureTop]
		cmp r1, ip
		bls .Larm_done
		ldr r0, [r8, #run_stackEnd]
		add ip, r1, r3, lsl #3
		cmp ip, r0
		bhi .Larm_done
		ldr ip, [r5, #code_words]
		mov r9, r1
		ldr r0, [r11, #4]
		sub r1, r6, ip
		orr r0, r0, r10, lsl #10
		orr r0, r0, r1, lsl #16
		str r0, [r11, #4]
		ldr r0, [r2, #code_words]
		sub r4, r4, #cost_CALL
		b .Larm_transfer

		// BC_RET1. Leave multiple results, vararg links, protected
		// calls and modified call sites to the normal return handler.
.Larm_RET:
		cmp r11, #2
		bne .Larm_done
		ldr r3, [r9, #-4]
		tst r3, #frame_type
		bne .Larm_done
		ubfx ip, r3, #10, #8
		sub r11, r9, #8
		sub r11, r11, ip, lsl #3
		ldrb r1, [r11, #-4]
		ldr r0, [r11, #-8]
		cmp r1, #tag_rom
		beq 1f
		add r0, r0, #closure_proto
		ldr r2, [r8, #run_ram]
		ubfx r0, r0, #2, #20
		ldr r0, [r2, r0, lsl #2]
1:		lookup
		ldr r1, [r2, #code_words]
		lsr ip, r3, #18
		add r1, r1, ip, lsl #2
		ldr r0, [r1, #-4]
		uxtb ip, r0
		cmp ip, #refresh
		beq .Larm_done
		ubfx ip, r0, #8, #8
		ubfx r3, r3, #10, #8
		cmp ip, r3
		bne .Larm_done
		ubfx ip, r0, #16, #8
		cmp ip, #2
		bne .Larm_done
		ldr r0, [r8, #run_capacity]
		cmp r10, r0
		bhs .Larm_done
		ldr r0, [r2, #code_capacity]
		cmp r3, r0
		bhs .Larm_done
		mov r3, r0
		mov ip, r1
		lsl r10, r10, #3
		ldrd r0, [r9, r10]
		strd r0, [r9, #-8]
		mov r0, ip
		mov r9, r11
		sub r4, r4, #cost_RET

		// The outgoing word is the predecessor of the incoming run.
.Larm_transfer:
		ldr r1, [r5, #code_words]
		ldr ip, [r5, #code_first]
		sub r6, r6, #4
		sub r6, r6, r1
		add r6, r6, ip
		str r6, [r8, #run_lastPc]
		mov r5, r2
		mov r6, r0
		mov r1, #0
		str r3, [r8, #run_capacity]
		str r6, [r8, #run_runStart]
		str r1, [r8, #run_runSource]
		ins_next 0
		.purgem lookup
		.purgem ins_next
.Larm_done:
		stmia r8, {r4-r6}
		str r9, [r8, #run_base]
		str lr, [r8, #run_word]
)" : : "r" (run) : "r0", "r1", "r2", "r3", "r4", "r5", "r6", "r7", "r9", "r10", "r11", "ip", "lr", "cc", "memory");
}
