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
void CPU::ScalarWindow::execute() {
	// ARM EABI, little endian, libstdc++ single-word unique_ptr with default deleter.
	static_assert(std::endian::native == std::endian::little && sizeof(Value) == 8);
	static_assert(sizeof(PreparedCode::words) == 4 && sizeof(*prepared) == 4);
	static_assert(offsetof(ScalarWindow, ip) == 8 && offsetof(ScalarWindow, code) == 4);
	static_assert(BLUA32_FUNCTION_RECORD_SIZE == 40 && RAM_RECORD_WORD_MASK == 0x3ffffc);
	static_assert(FRAME_LINK_SLOT_SHIFT == 10 && FRAME_LINK_INDEX_SHIFT == 18);
	static_assert(INSTRUCTION_JUMP_BIAS == 0x8000 && INSTRUCTION_BYTES == 4);

	// Dynamic string keys join the corresponding constant-key probe.
	static_assert(BC_CYCLES[u8(Bc::GETT)] == BC_CYCLES[u8(Bc::GETFIELD)]);
	static_assert(BC_CYCLES[u8(Bc::SETT)] == BC_CYCLES[u8(Bc::SETFIELD)]);
	static_assert(BC_CYCLES[u8(Bc::SETTK)] == BC_CYCLES[u8(Bc::SETFIELDK)]);

	// Bind assembly constants to the compiler's target layout and tariffs.
#define EQU(name, value) asm volatile(".equ " #name ", %c0" :: "i" (value))
#define FIELD(name) EQU(run_##name, offsetof(ScalarWindow, name))
	EQU(run_base, offsetof(ScalarWindow, regs) + ValueSpan::slotsOffset());
	EQU(run_capacity, offsetof(ScalarWindow, regs) + ValueSpan::sizeOffset());
	FIELD(word); FIELD(runStart); FIELD(runSource); FIELD(last); FIELD(history); FIELD(threadRecord);
	FIELD(globals); FIELD(systemGlobals);
	FIELD(ram); FIELD(table); FIELD(prepared); FIELD(count); FIELD(stackEnd);
#undef FIELD
#define ARM_OP(name) EQU(cost_##name, BC_CYCLES[static_cast<size_t>(Bc::name)]);
#include "machine/cpu/interpreter/arm32/handlers.inl"
#undef ARM_OP
	EQU(code_words, offsetof(PreparedCode, words));
	EQU(code_first, offsetof(PreparedCode, firstPc));
	EQU(code_k, offsetof(PreparedCode, constants));
	EQU(code_capacity, offsetof(PreparedCode, capacity));
	EQU(code_flags, offsetof(PreparedCode, entry) + offsetof(FunctionEntry, flags));
	EQU(code_params, offsetof(PreparedCode, entry) + offsetof(FunctionEntry, numParams));
	static_assert(UPVALUE_ADDRESS_MASK == 0x3ffff8 && sizeof(TableNode) == 24);
	static_assert(ValueTag::Nil == ValueTag{} && VALUE_HEADER_BYTE_OFFSET == 4);
	EQU(tag_false, static_cast<int>(ValueTag::False));
	EQU(tag_true, static_cast<int>(ValueTag::True));
#if (__ARM_FP & 12) == 12
	EQU(floating_point, 1);
	EQU(float_nan, BLUA32_FLOAT_NAN);
#endif
	EQU(tag_float, static_cast<int>(ValueTag::Float));
	EQU(tag_table, static_cast<int>(ValueTag::Table));
	EQU(tag_string, static_cast<int>(ValueTag::String));
	EQU(string_shift, BLUA32_STRING_RECORD_ALIGNMENT_SHIFT);
	EQU(tab_hash, static_cast<int>(TableHeader::Hash));
	EQU(tab_nodes, static_cast<int>(TableHeader::HashStorage));
	EQU(tab_array, static_cast<int>(TableHeader::Array));
	EQU(tab_values, static_cast<int>(TableHeader::ArrayStorage));
	EQU(tab_meta, static_cast<int>(TableHeader::Metatable));
	EQU(node_key, offsetof(TableNode, key));
	EQU(node_next, offsetof(TableNode, next));
	EQU(closure_count, CLOSURE_COUNT_BEFORE);
	EQU(closure_words, CLOSURE_CAPTURE_WORDS);
	EQU(cell_ref, UPVALUE_REF);
	EQU(thread_open, static_cast<u32>(ThreadField::OpenHead));
	EQU(thread_multres, static_cast<u32>(ThreadField::Multres));
	EQU(tag_int, static_cast<int>(ValueTag::Integer));
	EQU(tag_rom, static_cast<int>(ValueTag::RomFunction));
	EQU(tag_closure, static_cast<int>(ValueTag::Closure));
	EQU(closure_proto, CLOSURE_PROTOTYPE_ADDRESS);
	EQU(frame_varg, FRAME_TYPE_VARG);
	EQU(vararg_count, VARARG_COUNT);
	EQU(frame_type, FRAME_TYPE_MASK);
	EQU(vararg, BLUA32_FUNCTION_VARARG);
	EQU(refresh, dispatchByte(DispatchOp::Refresh));
#undef EQU

	// LuaJIT PC=r6, DISPATCH=r7, BASE=r9, RA=r10, RC=r11, OP=ip,
	// INS=lr. BMSX needs a grant (r4) and PreparedCode (r5) rather
	// than MASKR8 and KBASE. r8 is the run, r0-r3 are scratch.
	register ScalarWindow* run asm("r8") = this;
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
)"
#include "machine/cpu/interpreter/arm32/scalar.inl"
#include "machine/cpu/interpreter/arm32/control.inl"
#include "machine/cpu/interpreter/arm32/tables.inl"
#include "machine/cpu/interpreter/arm32/calls.inl"
R"(
		.purgem ins_next
.Larm_done:
		stmia r8, {r4-r6}
		str r9, [r8, #run_base]
		str lr, [r8, #run_word]
)" : : "r" (run) : "r0", "r1", "r2", "r3", "r4", "r5", "r6", "r7", "r9", "r10", "r11", "ip", "lr",
#if (__ARM_FP & 12) == 12
		"d0", "d1",
#endif
		"cc", "memory");
}
