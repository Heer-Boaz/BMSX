R"(
		// vm_arm.dasc .ffunc_1 and .ffunc_2. NARGS in r3 includes
		// the function, BASE for this call is r11+8. A failed admission
		// leaves the CALL word and the entire stack intact.
		.macro ffunc name, args=1
.Larm_ff_\name:
		cmp r3, #(\args+1)
		blo .Larm_done
		ldrd r0, [r11, #8]
		.if \args == 2
		ldrd r2, [r11, #16]
		.endif
		mov r11, #cost_ff_\name
		.endm

		ffunc Abs
		b .Larm_math_ABS
		ffunc Floor
		b .Larm_math_FLOOR
		ffunc Ceil
		b .Larm_math_CEIL
		ffunc Round
		b .Larm_math_ROUND
		ffunc RawLen
		b .Larm_length

)"
#include "machine/cpu/interpreter/arm32/fast_tables.inl"
R"(
		// fff_res: ip = destination, r10 = source, r3 = produced,
		// r2 = wanted. Only an open byte range can grow the frame.
		.macro ff_results bytes=0
		ubfx r2, lr, #16, #8
		subs r2, r2, #1
		bhs 1f
		ubfx r0, lr, #8, #8
		add r0, r0, r3
		.if \bytes
		ldr r1, [r8, #run_capacity]
		cmp r0, r1
		bhi .Larm_done
		.endif
		ldr r1, [r8, #run_threadRecord]
		str r0, [r1, #thread_multres]
		mov r2, r3
1:		cmp r3, r2
		movhi r3, r2
		sub r2, r2, r3
		cmp r3, #0
		beq .Larm_pad_tail
		.if \bytes
		mov r1, #tag_int
2:		ldrb r0, [r10], #1
		.else
2:		ldrd r0, [r10], #8
		.endif
		strd r0, [ip], #8
		subs r3, r3, #1
		bne 2b
		b .Larm_pad_tail
		.endm

		// lib_base.c select: a numeric index returns the tail of BASE.
.Larm_ff_Select:
		cmp r3, #2
		blo .Larm_done
		ldrd r0, [r11, #8]
		cmp r1, #tag_string
		beq 3f
		cmp r1, #tag_int
		bne .Larm_done
		sub r3, r3, #1
		cmp r0, #0
		addlt r0, r0, r3
		cmp r0, #1
		blt .Larm_done
		cmp r0, r3
		movhi r0, r3
		sub r3, r3, r0
		add r1, r11, #8
		add r10, r1, r0, lsl #3
		mov ip, r11
		mov r11, #cost_ff_Select
		ff_results
3:		string_record r0, ip
		ldr r0, [ip, #string_length]
		cmp r0, #0
		beq .Larm_done
		ldrb r0, [ip, #string_data]
		cmp r0, #35
		bne .Larm_done
		sub r0, r3, #2
		mov r1, #tag_int
		mov r11, #cost_ff_Select
		b .Larm_restv

		// vm_arm.dasc ff_string_byte and lib_string.c string_byte.
		// Default stop to the original start before translating indices.
.Larm_ff_StringByte:
		cmp r3, #2
		blo .Larm_done
		ldrd r0, [r11, #8]
		cmp r1, #tag_string
		bne .Larm_done
		string_record r0, ip
		mov r2, #1
		cmp r3, #3
		blo 1f
		ldrb r1, [r11, #20]
		cmp r1, #0
		beq 1f
		cmp r1, #tag_int
		bne .Larm_done
		ldr r2, [r11, #16]
1:		mov r0, r2
		cmp r3, #4
		blo 2f
		ldrb r1, [r11, #28]
		cmp r1, #0
		beq 2f
		cmp r1, #tag_int
		bne .Larm_done
		ldr r0, [r11, #24]
2:		ldr r1, [ip, #string_length]
		add r3, r1, #1
		cmp r2, #0
		addlt r2, r2, r3
		cmp r2, #1
		movlt r2, #1
		cmp r0, #0
		addlt r0, r0, r3
		cmp r0, r1
		movgt r0, r1
		cmp r0, r2
		subge r3, r0, r2
		addge r3, r3, #1
		movlt r3, #0
		add r10, ip, #(string_data-1)
		add r10, r10, r2
		mov ip, r11
		mov r11, #cost_ff_StringByte
		ff_results 1
		.purgem ff_results

		// fff_res with two results in r0:r1 and r2:r3.
.Larm_respair:
		ubfx r10, lr, #8, #8
		ubfx ip, lr, #16, #8
		cmp ip, #2
		beq .Larm_store_result
		cmp ip, #1
		beq .Larm_ff_return
		bhi 1f
		ldr ip, [r8, #run_threadRecord]
		add r10, r10, #2
		str r10, [ip, #thread_multres]
		sub r10, r10, #2
		mov ip, #3
1:		add r10, r9, r10, lsl #3
		strd r0, [r10], #8
		strd r2, [r10], #8
		subs r2, ip, #3
		beq .Larm_ff_return
		mov ip, r10
		b .Larm_fill_nil

		ffunc Type
		ldr ip, [r8, #run_typeNames]
		uxtb r1, r1
		ldr r0, [ip, r1, lsl #2]
		mov r1, #tag_string
		b .Larm_restv
		// lj_obj_equal: primitives compare tags, objects compare
		// identities. Never consult either operand's metatable.
		ffunc RawEqual, 2
		cmp r1, #tag_float
		cmpne r3, #tag_float
		beq 2f
		cmp r1, #tag_true
		bls 1f
		cmp r0, r2
		bne 3f
1:		cmp r1, r3
		b 3f
2:		.ifdef floating_point
		numeric_compare
		.else
		b .Larm_done
		.endif
3:		mov r0, #0
		moveq r1, #tag_true
		movne r1, #tag_false
		b .Larm_restv
		.purgem numeric_compare
		.purgem widen

		ffunc ToInteger
		cmp r1, #tag_int
		beq .Larm_restv
		.ifdef floating_point
		cmp r1, #tag_float
		bne .Larm_done
		// Compare in double: saturated INT_MAX rounds to 2^31 in float.
		vmov s0, r0
		vcvt.s32.f32 s2, s0
		vmov r0, s2
		vcvt.f64.f32 d0, s0
		vcvt.f64.s32 d1, s2
		vcmp.f64 d0, d1
		vmrs APSR_nzcv, fpscr
		bne .Larm_resnil
		mov r1, #tag_int
		b .Larm_restv
		.else
		b .Larm_done
		.endif
		ffunc NumberType
		cmp r1, #tag_int
		movweq r0, #name_integer
		beq 1f
		cmp r1, #tag_float
		bne .Larm_resnil
		movw r0, #name_float
1:		mov r1, #tag_string
		b .Larm_restv
		// A string needs neither conversion nor an allocation.
		.irp name,CheckString,Presentation,StringReplacement
		ffunc \name
		cmp r1, #tag_string
		bne .Larm_done
		b .Larm_restv
		.endr
		ffunc AsString
		cmp r1, #tag_string
		beq .Larm_restv
.Larm_resnil:
		mov r0, #0
		mov r1, #0
.Larm_restv:
		// fff_res1 / fff_res: result count adjustment in the caller's
		// window. A discard leaves the function untouched in BLua32.
		ubfx r2, lr, #16, #8
		cmp r2, #2
		beq .Larm_store_result
		bhi .Larm_pad
		cmp r2, #1
		beq .Larm_ff_return
		ldr ip, [r8, #run_threadRecord]
		add r2, r10, #1
		str r2, [ip, #thread_multres]
		b .Larm_store_result
.Larm_pad:
		add ip, r9, r10, lsl #3
		strd r0, [ip], #8
		sub r2, r2, #2
.Larm_pad_tail:
		cmp r2, #0
		beq .Larm_ff_return
.Larm_fill_nil:
		mov r0, #0
		mov r1, #0
1:		strd r0, [ip], #8
		subs r2, r2, #1
		bne 1b
.Larm_ff_return:
		ins_next r11
.Larm_unary_result:
		uxtb ip, lr
		cmp ip, #op_call
		beq .Larm_restv
.Larm_store_result:
		result r11
		.purgem result
		.purgem ffunc

.Larm_non_lua:
		cmp ip, #tag_builtin
		bne .Larm_done
		uxtb ip, lr
		cmp ip, #op_call
		bne .Larm_done
		lsrs r3, lr, #24
		bne 1f
		ldr ip, [r8, #run_threadRecord]
		ldr r3, [ip, #thread_multres]
		subs r3, r3, r10
		ble .Larm_done
1:		ldr ip, [r8, #run_capacity]
		sub ip, ip, r10
		ubfx r2, lr, #16, #8
		cmp ip, r3
		add ip, ip, #1
		cmphs ip, r2
		blo .Larm_done
		adr ip, .Larm_ff_row
		ldr r2, [ip, r0, lsl #2]
		add pc, ip, r2

		.macro ff_slot name
		.ifdef .Larm_ff_\name
		.word .Larm_ff_\name - .Larm_ff_row
		.else
		.word .Larm_done - .Larm_ff_row
		.endif
		.endm
.Larm_ff_row:
)"
#define BUILTIN(name, cycles) "ff_slot " #name "\n"
#include "spec/blua32/builtin_list.inl"
#undef BUILTIN
R"(
		.purgem ff_slot
)"
