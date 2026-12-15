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

// Inline in runLoop: there is no ARM function entry, separate C++ fast
// dispatch row or host call between the runtime handlers and the interpreter.
// A runtime request leaves INS fetched but uncharged. A grant exit leaves
// PC at the unfetched successor and INS unused.
BMSX_ALWAYS_INLINE u32 CPU::ScalarWindow::dispatch(int& budget, const u32*& ip, i32& probedSlot) {
	// ARM EABI, little endian, libstdc++ single-word unique_ptr with default deleter.
	static_assert(std::endian::native == std::endian::little && sizeof(Value) == 8);
	static_assert(sizeof(PreparedCode::words) == 4 && sizeof(PreparedCode) == BLUA32_FUNCTION_RECORD_SIZE);
	static_assert(RAM_RECORD_WORD_MASK == 0x3ffffc);
	static_assert(FRAME_LINK_SLOT_SHIFT == 10 && FRAME_LINK_INDEX_SHIFT == 18);
	static_assert(INSTRUCTION_JUMP_BIAS == 0x8000 && INSTRUCTION_BYTES == 4);

	// Dynamic and sparse keys join the corresponding hash handlers.
	static_assert(BC_CYCLES[u8(Bc::GETI)] == BC_CYCLES[u8(Bc::GETT)]);
	static_assert(BC_CYCLES[u8(Bc::GETT)] == BC_CYCLES[u8(Bc::GETFIELD)]);
	static_assert(BC_CYCLES[u8(Bc::SETT)] == BC_CYCLES[u8(Bc::SETFIELD)]);
	static_assert(BC_CYCLES[u8(Bc::SETTK)] == BC_CYCLES[u8(Bc::SETFIELDK)]);
	static_assert(BC_CYCLES[u8(Bc::SETTK)] == BC_CYCLES[u8(Bc::SETT)]);

	// Bind assembly constants to the compiler's target layout and tariffs.
#define EQU(name, value) asm volatile(".equ " #name ", %c0" :: "i" (value))
#define FIELD(name) EQU(run_##name, offsetof(ScalarWindow, name))
	EQU(run_capacity, offsetof(ScalarWindow, regs) + ValueSpan::sizeOffset());
	FIELD(typeNames); FIELD(runStart); FIELD(runSource); FIELD(sourceCode); FIELD(history); FIELD(threadRecord);
	FIELD(ramEnd); FIELD(watches); FIELD(bios); FIELD(cart);
	FIELD(globals); FIELD(systemGlobals);
	static_assert(SYSTEM_EXECUTION_DOMAIN_ID == -1 && CART_EXECUTION_DOMAIN_ID == 0);
	EQU(run_systemBank, offsetof(ScalarWindow, banks[0]));
	EQU(run_cartBank, offsetof(ScalarWindow, banks[1]));
	EQU(bank_table, offsetof(RomBank, table));
	EQU(bank_bytes, offsetof(RomBank, tableBytes));
	EQU(bank_prototypes, offsetof(RomBank, prototypes));
	EQU(bank_pool, offsetof(RomBank, pool));
	EQU(bank_poolSize, offsetof(RomBank, poolSize));
	FIELD(ram); FIELD(gcControl); FIELD(stackEnd);
#undef FIELD
#define ARM_OP(name) EQU(cost_##name, BC_CYCLES[static_cast<size_t>(Bc::name)]);
#include "machine/cpu/interpreter/arm32/handlers.inl"
#undef ARM_OP
#define BC(name) EQU(chained_##name, static_cast<int>(registerOp(static_cast<u8>(Bc::name))));
#include "spec/blua32/bytecode_list.inl"
#undef BC
#define BUILTIN(name, cycles) EQU(cost_ff_##name, BC_CYCLES[u8(Bc::CALL)] + cycles);
#include "spec/blua32/builtin_list.inl"
#undef BUILTIN
	static_assert(SYSTEM_ROM_BASE == 0 && SYSTEM_ROM_SIZE <= IO_BASE);
	EQU(bios_size, SYSTEM_ROM_SIZE);
	EQU(ram_base, RAM_BASE);
	EQU(cart_base, CART_ROM_BASE);
	EQU(page_shift, MAPPED_PAGE_BYTE_SHIFT);
	EQU(span_data, offsetof(Span<const u8>, data_));
	EQU(span_length, offsetof(Span<const u8>, size_));
	EQU(code_words, offsetof(PreparedCode, words));
	EQU(code_k, offsetof(PreparedCode, constants));
	EQU(code_capacity, offsetof(PreparedCode, capacity));
	EQU(code_pc, offsetof(PreparedCode, entry) + offsetof(FunctionEntry, codeAddress));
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
	EQU(string_data, BLUA32_STRING_RECORD_HEADER_SIZE);
	EQU(string_length, BLUA32_STRING_LENGTH_OFFSET);
	EQU(string_shift, BLUA32_STRING_RECORD_ALIGNMENT_SHIFT);
	EQU(gc_color, GC_COLOR_OFFSET);
	EQU(gc_black, GC_BLACK);
	EQU(gc_gray, GC_GRAY);
	EQU(gc_link, GC_RECORD_LINK);
	EQU(gc_changed, GC_CHANGED_HEAD);
	EQU(mark_again, static_cast<u32>(GcPhase::MarkAgain));
	EQU(tag_buffer, static_cast<int>(ValueTag::Buffer));
	static_assert(GC_RECORD_LINK + sizeof(u32) <= GC_RECORD_ALIGNMENT);
	static_assert(BC_CYCLES[u8(Bc::SETI)] == BC_CYCLES[u8(Bc::SETT)]);
	static_assert(BC_CYCLES[u8(Bc::SETIK)] == BC_CYCLES[u8(Bc::SETT)]);
	EQU(watch_groups, MAPPED_WATCH_GROUP_MASK);
	EQU(tag_key, static_cast<int>(ValueTag::KeyIndex));
	EQU(tag_rom_table, static_cast<int>(ValueTag::RomTable));
	EQU(tag_builtin, static_cast<int>(ValueTag::BuiltinFunction));
	EQU(name_integer, machineString(MachineString::TypeInteger));
	EQU(name_float, machineString(MachineString::TypeFloat));
	EQU(op_call, static_cast<int>(Bc::CALL));
	EQU(meta_key, METATABLE_KEY);
	EQU(rawget_builtin, static_cast<int>(BuiltinFunctionId::RawGet));
	EQU(next_builtin, static_cast<int>(BuiltinFunctionId::Next));
	EQU(get_index, u8(Bc::GETT));
	EQU(get_immediate, u8(Bc::GETI));
	EQU(get_self, u8(Bc::SELF));
	EQU(set_index_k, u8(Bc::SETTK));
	EQU(set_immediate_k, u8(Bc::SETIK));
	EQU(hash_unprobed, ~TABLE_HASH_UNPROBED);
	EQU(hash_rot, 32 - TABLE_HASH_ROTATE);
	EQU(hash_shift, TABLE_HASH_SHIFT);
	EQU(ref_rot1, 32 - TABLE_REF_ROT1);
	EQU(ref_rot12, 32 - TABLE_REF_ROT12);
	EQU(ref_rot3, 32 - TABLE_REF_ROT3);
#define HASH_WORD(name, value) EQU(name##_lo, (value) & 0xffffu); EQU(name##_hi, (value) >> 16)
	HASH_WORD(ref_bias, TABLE_REF_HASH_BIAS);
	HASH_WORD(hash_mul, TABLE_HASH_MULTIPLIER);
	HASH_WORD(hash_false, hashCanonicalTableKey(valueBool(false)));
	HASH_WORD(hash_true, hashCanonicalTableKey(valueBool(true)));
	HASH_WORD(hash_builtin, hashCanonicalTableKey(valueFromTag(ValueTag::BuiltinFunction)));
#undef HASH_WORD
	EQU(rom_array, BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET);
	EQU(rom_hash, BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET);
	EQU(rom_border, BLUA32_TABLE_TEMPLATE_BORDER_OFFSET);
	EQU(rom_header, BLUA32_TABLE_TEMPLATE_HEADER_SIZE);
	EQU(tab_hash, static_cast<int>(TableHeader::Hash));
	EQU(tab_nodes, static_cast<int>(TableHeader::HashStorage));
	EQU(tab_array, static_cast<int>(TableHeader::Array));
	EQU(tab_values, static_cast<int>(TableHeader::ArrayStorage));
	EQU(tab_nomm, TABLE_NOMM_OFFSET);
	EQU(mm_index, MM_INDEX);
	EQU(mm_newindex, MM_NEW_INDEX);
	EQU(mm_equal, MM_EQUAL);
	EQU(mm_length, MM_LENGTH);
	EQU(tab_meta, static_cast<int>(TableHeader::Metatable));
	EQU(node_key, offsetof(TableNode, key));
	EQU(node_next, offsetof(TableNode, next));
	EQU(closure_count, CLOSURE_COUNT_BEFORE);
	EQU(closure_words, CLOSURE_CAPTURE_WORDS);
	EQU(cell_ref, UPVALUE_REF);
	EQU(cell_flags, UPVALUE_FLAGS);
	EQU(cell_open, UPVALUE_OPEN);
	EQU(thread_protected, static_cast<u32>(ThreadField::ProtectedDepth));
	EQU(depth_bits, std::bit_width(THREAD_CONTROL_COUNT_MASK));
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
	EQU(call_key, CALL_KEY);
	EQU(op_jmp, static_cast<int>(Bc::JMP));
	EQU(iter_call, static_cast<int>(Bc::ITERN));
	EQU(refresh, dispatchByte(DispatchOp::Refresh));
#undef EQU

	// LuaJIT PC=r6, DISPATCH=r7, BASE=r9, RA=r10, RC=r11, OP=ip,
	// INS=lr. BMSX needs a grant (r4) and PreparedCode (r5) rather
	// than MASKR8 and KBASE. r8 is the run, r0-r3 are scratch.
	register int grant asm("r4") = budget;
	register PreparedCode* prototype asm("r5") = code;
	register const u32* pc asm("r6") = ip;
	register ScalarWindow* run asm("r8") = this;
	register Value* base asm("r9") = regs.slots();
	register u32 instruction asm("lr");
	register i32 node asm("r10");
	asm volatile(R"(
		// vm_arm.dasc ins_NEXT1/2/3: separate the two loads from
		// decode so that the current result can retire in between.
		.macro ins_next1 cost
		.ifc \cost,r11
		subs r4, r4, r11
		.else
		subs r4, r4, #\cost
		.endif
		ldrgtb ip, [r6]
		.endm
		.macro ins_next2
		ldrgt lr, [r6], #4
		.endm
		.macro ins_decode
		ldr ip, [r7, ip, lsl #2]
		ubfx r10, lr, #8, #8
		lsr r11, lr, #16
		add pc, r7, ip
		.endm
		.macro ins_next3
		ble .Larm_done
		ins_decode
		.endm
		.macro ins_next cost
		ins_next1 \cost
		ins_next2
		ins_next3
		.endm

		// An entry fetch can still fault before the first instruction.
		// In that case keep the frontier supplied by the caller.
		adr r7, .Larm_row
		ldrb ip, [r6]
		ldr lr, [r6], #4
		cmp ip, #refresh
		beq .Larm_exit
		ins_decode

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

		// ARM_CHAIN | op. Only the register handlers have chained forms.
		.macro chain_slot name
		.if chained_\name
		.word .Larm_chain_\name - .Larm_row
		.else
		.word 0
		.endif
		.endm
)"
#define BC(name) "chain_slot " #name "\n"
#include "spec/blua32/bytecode_list.inl"
#undef BC
R"(
		.purgem chain_slot

		.macro rom_bank address, dest
		cmp \address, #cart_base
		addlo \dest, r8, #run_systemBank
		addhs \dest, r8, #run_cartBank
		.endm

		// Private read of a published string or static table record.
		.macro rom_record address, dest
		cmp \address, #cart_base
		ldrlo \dest, [r8, #run_bios]
		ldrhs \dest, [r8, #run_cart]
		subhs \address, \address, #cart_base
		ldr \dest, [\dest, #span_data]
		add \dest, \dest, \address
		.endm

		// Resolve a GCstr once, for both its length and its bytes.
		.macro string_record address, dest
		cmp \address, #ram_base
		blo 97f
		cmp \address, #cart_base
		bhs 97f
		ubfx \address, \address, #2, #20
		ldr \dest, [r8, #run_ram]
		add \dest, \dest, \address, lsl #2
		b 98f
97:		rom_record \address, \dest
98:
		.endm

		// luaFloatToInteger: compare in double because saturated
		// INT_MAX rounds to 2^31 in float. Z means exact; result in r0.
		.macro exact_integer source
		vmov s0, \source
		vcvt.s32.f32 s2, s0
		vmov r0, s2
		vcvt.f64.f32 d0, s0
		vcvt.f64.s32 d1, s2
		vcmp.f64 d0, d1
		vmrs APSR_nzcv, fpscr
		.endm

		.macro canonical_nan
		lsl ip, r0, #1
		cmp ip, #0xff000000
		movhi r0, #(float_nan >> 22)
		lslhi r0, r0, #22
		.endm

		// Record-port stores to watched pages need bus invalidation.
		.macro unwatched record, mark, tmp
		ldr \tmp, [r8, #run_watches]
		ldr \mark, [r8, #run_ram]
		sub \mark, \record, \mark
		lsr \mark, \mark, #page_shift
		ldr \mark, [\tmp, \mark, lsl #2]
		cmp \mark, #0
		bne .Larm_done
		.endm

		// vm_arm.dasc barrierback. Black to gray, link onto grayagain.
		// Both metadata pages must be writable without the bus invalidation
		// path. Keep the original guest reference, not the host pointer.
		.macro barrierback tab, mark, tmp, owner
		unwatched \tab, \mark, \tmp
		ldr \mark, [r8, #run_gcControl]
		add \mark, \mark, #gc_changed
		lsr \mark, \mark, #page_shift
		ldr \mark, [\tmp, \mark, lsl #2]
		cmp \mark, #0
		bne .Larm_done
		ldr \tmp, [r8, #run_gcControl]
		ldr \mark, [r8, #run_ram]
		add \tmp, \mark, \tmp
		.ifc \owner,field
		// During remark a strong table marks the new edge instead.
		ldrb \mark, [\tmp]
		cmp \mark, #mark_again
		ldreq \mark, [\tab, #tab_meta]
		cmpeq \mark, #0
		beq .Larm_done
		.endif
		ldr \mark, [\tmp, #gc_changed]
		str \mark, [\tab, #gc_link]
		mov \mark, #gc_gray
		strb \mark, [\tab, #gc_color]
		.ifc \owner,r0
		mov \mark, r0
		.else
		.ifc \owner,field
		// rawset's receiver is the first argument, not the function.
		uxtb \mark, lr
		cmp \mark, #op_call
		ubfx \mark, lr, #8, #8
		addeq \mark, \mark, #1
		.else
		ubfx \mark, lr, #8, #8
		.endif
		ldr \mark, [r9, \mark, lsl #3]
		.endif
		str \mark, [\tmp, #gc_changed]
		.endm

		// BC_UCLO and CALL both need the highest open stack slot.
		// Only a scope exit can also run Lua 5.5 closing methods.
		.macro check_open slot, closing=0
		ldr ip, [r8, #run_threadRecord]
		.if \closing
		ldr r0, [ip, #thread_protected]
		ubfx r0, r0, #0, #depth_bits
		cmp r0, #0
		bne .Larm_done
		.endif
		ldr ip, [ip, #thread_open]
		cmp ip, #0
		beq 9f
		ldr r0, [r8, #run_ram]
		add ip, ip, #cell_ref
		ubfx ip, ip, #2, #20
		ldr ip, [r0, ip, lsl #2]
		sub r0, \slot, r0
		cmp r0, ip
		bls .Larm_done
9:
		.endm

		// vm_arm.dasc BC_TGETS/BC_TSETV: the negative cache is on
		// the shared metatable. Only an unknown method needs the VM.
		.macro check_method table, meta, mask
		ldr \meta, [\table, #tab_meta]
		cmp \meta, #0
		beq 8f
		ldr ip, [r8, #run_ram]
		ubfx \meta, \meta, #2, #20
		add \meta, ip, \meta, lsl #2
		ldrb \meta, [\meta, #tab_nomm]
		tst \meta, #\mask
		beq .Larm_done
8:
		.endm

		// Memory::recordPrivateValueWrite for non-stack slots at r0.
		// Consume the history bit without touching code watches.
		.macro private_write
		ldr r1, [r8, #run_history]
		cmp r1, #0
		beq 9f
		ldr ip, [r8, #run_ram]
		ldr r1, [r8, #run_watches]
		sub r0, r0, ip
		lsr r0, r0, #page_shift
		ldr ip, [r1, r0, lsl #2]
		and ip, ip, #watch_groups
		str ip, [r1, r0, lsl #2]
9:
		.endm
)"
#include "machine/cpu/interpreter/arm32/scalar.inl"
#include "machine/cpu/interpreter/arm32/control.inl"
#include "machine/cpu/interpreter/arm32/hash.inl"
#include "machine/cpu/interpreter/arm32/tables.inl"
#include "machine/cpu/interpreter/arm32/iteration.inl"
#include "machine/cpu/interpreter/arm32/fast_functions.inl"
#include "machine/cpu/interpreter/arm32/memory.inl"
#include "machine/cpu/interpreter/arm32/calls.inl"
R"(
		.purgem check_open
		.purgem check_method
		.purgem string_record
		.purgem rom_record
		.purgem rom_bank
		.purgem exact_integer
		.purgem canonical_nan
		.purgem barrierback
		.purgem unwatched
		.purgem private_write
		.purgem ins_next
		.purgem ins_next1
		.purgem ins_next2
		.purgem ins_next3
		.purgem ins_decode
.Larm_done:
		// Sequential exit: the issuing instruction is PC-4. Don't
		// mistake a loop back to the entry PC for the original entry.
		mov r0, #0
		str r0, [r8, #run_runStart]
.Larm_exit:
)" : "+r" (grant), "+r" (prototype), "+r" (pc), "+r" (base), "=r" (instruction), "=r" (node)
		: "r" (run) : "r0", "r1", "r2", "r3", "r7", "r11", "ip",
#if (__ARM_FP & 12) == 12
		"d0", "d1",
#endif
		"cc", "memory");
	probedSlot = node;
	budget = grant;
	ip = pc;
	code = prototype;
	regs.rebase(base, regs.size());
	return instruction;
}
