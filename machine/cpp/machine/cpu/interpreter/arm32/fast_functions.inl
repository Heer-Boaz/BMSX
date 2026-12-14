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

		// Like ff_getmetatable: absent or nil protection returns
		// the metatable itself. A metafield miss always returns nil.
		ffunc GetMetatable
		cmp r1, #tag_table
		bne .Larm_resnil
		mvn r10, #0
		movw r1, #meta_key
		b .Larm_meta
		ffunc Metafield, 2
		cmp r1, #tag_string
		bne .Larm_done
		cmp r3, #tag_table
		bne .Larm_resnil
		mov r10, #0
		mov r1, r0
		mov r0, r2
.Larm_meta:
		ldr ip, [r8, #run_ram]
		ubfx r0, r0, #2, #20
		add r0, ip, r0, lsl #2
		ldr r0, [r0, #tab_meta]
		// r10 holds the default result during the probe; restore
		// the destination from the issuing CALL at the join.
		and r10, r0, r10
		cmp r0, #0
		beq 3f
		ubfx r2, r0, #2, #20
		add r2, ip, r2, lsl #2
		string_node r0, 3f, r2
		ldrd r0, [r0]
		uxtb r1, r1
		cmp r1, #0
		bne 4f
3:		movs r0, r10
		movne r1, #tag_table
		moveq r1, #0
4:		ubfx r10, lr, #8, #8
		b .Larm_restv

		// setmetatable(t, mt) on an unprotected fresh table.
		// Regray of black tables stays with the BMSX collector.
		ffunc SetMetatable, 2
		cmp r1, #tag_table
		cmpeq r3, #tag_table
		bne .Larm_done
		ldr ip, [r8, #run_ram]
		ubfx r1, r0, #2, #20
		add r1, ip, r1, lsl #2
		ldr r3, [r1, #tab_meta]
		cmp r3, #0
		bne .Larm_done
		ldrb r3, [r1, #gc_color]
		cmp r3, #gc_black
		beq .Larm_done
		mov r3, r0
		add r0, r1, #tab_meta
		str r2, [r0]
		private_write
		mov r0, r3
		mov r1, #tag_table
		b .Larm_restv

		ffunc RawGet, 2
		cmp r1, #tag_table
		bne .Larm_done
		ldr ip, [r8, #run_ram]
		ubfx r0, r0, #2, #20
		mov r1, r2
		add r2, ip, r0, lsl #2
		cmp r3, #tag_string
		beq 3f
		cmp r3, #tag_int
		bne .Larm_done
		sub r1, r1, #1
		ldr r0, [r2, #tab_array]
		cmp r1, r0
		bhs .Larm_done
		ldr r0, [r2, #tab_values]
		ubfx r0, r0, #2, #20
		add ip, ip, r0, lsl #2
		add r0, ip, r1, lsl #3
		b 4f
3:		string_node r0, .Larm_resnil, r2
4:		ldrd r0, [r0]
		uxtb r1, r1
		b .Larm_restv
		.purgem string_chain
		.purgem string_node

		// lib_base.c select: a numeric index returns the tail of BASE.
		// Copy forward over the function, never through temporary slots.
.Larm_ff_Select:
		cmp r3, #2
		blo .Larm_done
		ldrd r0, [r11, #8]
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
		ubfx r2, lr, #16, #8
		subs r2, r2, #1
		bhs .Larm_res
		ldr r1, [r8, #run_threadRecord]
		ubfx r0, lr, #8, #8
		add r0, r0, r3
		str r0, [r1, #thread_multres]
		mov r2, r3
.Larm_res:
		// fff_res: ip = destination, r10 = source, r3 = produced,
		// r2 = wanted. Both windows were admitted by the CALL.
		cmp r3, r2
		movhi r3, r2
		sub r2, r2, r3
		cmp r3, #0
		beq 2f
1:		ldrd r0, [r10], #8
		strd r0, [ip], #8
		subs r3, r3, #1
		bne 1b
2:		cmp r2, #0
		beq .Larm_ff_next
		b .Larm_fill_nil

		ffunc Type
		ldr ip, [r8, #run_typeNames]
		uxtb r1, r1
		ldr r0, [ip, r1, lsl #2]
		mov r1, #tag_string
		b .Larm_restv
		ffunc ToInteger
		cmp r1, #tag_int
		bne .Larm_done
		b .Larm_restv
		ffunc NumberType
		cmp r1, #tag_int
		movweq r0, #name_integer
		beq 1f
		cmp r1, #tag_float
		bne .Larm_resnil
		movw r0, #name_float
1:		mov r1, #tag_string
		b .Larm_restv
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
		beq .Larm_ff_next
		ldr ip, [r8, #run_threadRecord]
		add r2, r10, #1
		str r2, [ip, #thread_multres]
		b .Larm_store_result
.Larm_pad:
		add ip, r9, r10, lsl #3
		strd r0, [ip], #8
		sub r2, r2, #2
.Larm_fill_nil:
		mov r0, #0
		mov r1, #0
1:		strd r0, [ip], #8
		subs r2, r2, #1
		bne 1b
.Larm_ff_next:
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
