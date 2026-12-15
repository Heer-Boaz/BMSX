R"(
		// Keep the source in PC until dispatch commits the destination
		// in r0. Only a grant stop or a fetch that can fault needs the
		// actual predecessor. CALL and RET also switch prototypes.
		.macro branch_next cost, call=0
		subs r4, r4, #\cost
		ldrgtb ip, [r0]
		movle ip, #refresh
		cmp ip, #refresh
		.if \call
		beq .Larm_call_exit
		mov r5, r2
		.else
		beq .Larm_branch_exit
		.endif
		ldr lr, [r0]
		add r6, r0, #4
		ins_decode
		.endm

.Larm_call_exit:
		str r5, [r8, #run_sourceCode]
		mov r5, r2
		b 1f
.Larm_branch_exit:
		str r5, [r8, #run_sourceCode]
1:		sub r6, r6, #4
		str r6, [r8, #run_runSource]
		str r0, [r8, #run_runStart]
		cmp r4, #0
		mov r6, r0
		ldrgt lr, [r6], #4
		b .Larm_exit

		.macro transfer cost
		add r0, r6, r11, lsl #2
		sub r0, r0, #0x20000
		branch_next \cost
		.endm

		// BC_ISLT: widening both types to double preserves every binary32
		// and every int32. Rounding an integer to float first loses bits.
		.macro widen dreg, sreg, payload, tag
		vmov \sreg, \payload
		cmp \tag, #tag_float
		beq 7f
		cmp \tag, #tag_int
		bne .Larm_done
		vcvt.f64.s32 \dreg, \sreg
		b 8f
7:		vcvt.f64.f32 \dreg, \sreg
8:
		.endm
		.macro numeric_compare
		widen d0, s0, r0, r1
		widen d1, s2, r2, r3
		vcmp.f64 d0, d1
		vmrs APSR_nzcv, fpscr
		.endm
		.macro comparison name, condition, fpcondition, equality=0
		.irp form,VK,KV,VV
.Larm_\name\form:
		operands \form
		.if \equality
		// Floats require numeric equality, distinct tables can call __eq.
		cmp r1, #tag_float
		cmpne r3, #tag_float
		beq 6f
		cmp r1, #tag_true
		bls 1f
		cmp r0, r2
		beq 1f
		cmp r1, #tag_table
		cmpeq r3, #tag_table
		bne 2f
		// Lua 5.5 can take __eq from either operand.
		ldr ip, [r8, #run_ram]
		ubfx r1, r0, #2, #20
		ubfx r3, r2, #2, #20
		add r1, ip, r1, lsl #2
		add r3, ip, r3, lsl #2
		check_method r1, r1, mm_equal
		check_method r3, r3, mm_equal
		cmp r0, r2
		b 2f
1:		cmp r1, r3
		.else
		cmp r1, #tag_int
		cmpeq r3, #tag_int
		bne 6f
		cmp r0, r2
		.endif
2:		b\condition 3f
4:		add r0, r6, #4
		branch_next cost_\name\form
3:		// BC_ISLT / BC_ISEQV: the following JMP supplies D. A
		// closing JMP, observer or any other word dispatches normally.
		subs r4, r4, #cost_\name\form
		ble .Larm_done
		ldrh ip, [r6]
		ldr lr, [r6], #4
		cmp ip, #op_jmp
		lsreq r11, lr, #16
		beq .Larm_jump
		uxtb ip, lr
		ins_decode
6:		.ifdef floating_point
		numeric_compare
		b\fpcondition 3b
		b 4b
		.else
		b .Larm_done
		.endif
		.endr
		.endm
		// For unordered operands VFP sets C and V, clears N and Z.
		comparison EQ, eq, eq, 1
		comparison NE, ne, ne, 1
		comparison LT, lt, mi
		comparison NLT, ge, pl
		comparison LE, le, ls
		comparison NLE, gt, hi
		.purgem comparison
		.purgem operands

.Larm_JMP:
		cmp r10, #0
		beq .Larm_jump
		// A closing JMP uses level BASE+A-1, not the published base.
		add r1, r9, r10, lsl #3
		sub r1, r1, #8
		check_open r1, 1
.Larm_jump:
		transfer cost_JMP

		.macro branch name, limit, untaken
.Larm_\name:
		add ip, r9, r10, lsl #3
		ldrb r0, [ip, #4]
		cmp r0, #\limit
		b\untaken 1f
		transfer cost_\name
1:		ins_next cost_\name
		.endm
		branch JMPIF, tag_false, ls
		branch JMPIFNOT, tag_false, hi
		branch ITERL, 0, eq
		.purgem branch

		// BC_FORI / BC_IFORL. The sign of the stride selects the order.
		// Mixed operands need the language conversions in prepareNumericFor.
.Larm_FORPREP:
		add r10, r9, r10, lsl #3
		ldrd r0, [r10]
		ldrd r2, [r10, #8]
		ldrb ip, [r10, #20]
		cmp r1, r3
		cmpeq r1, ip
		bne .Larm_done
		cmp r1, #tag_int
		bne 4f
		ldr r1, [r10, #16]
		cmp r1, #0
		beq .Larm_done
		blt 1f
		cmp r0, r2
		ble 3f
		b 2f
1:		cmp r0, r2
		bge 3f
2:		transfer cost_FORPREP
3:		ins_next cost_FORPREP
4:		.ifdef floating_point
		cmp r1, #tag_float
		bne .Larm_done
		vldr s2, [r10, #16]
		vmov s0, r0
		vmov s1, r2
		vcmp.f32 s2, #0
		vmrs APSR_nzcv, fpscr
		beq .Larm_done
		vcmpgt.f32 s1, s0
		vcmple.f32 s0, s1
		vmrs APSR_nzcv, fpscr
		bmi 2b
		b 3b
		.else
		b .Larm_done
		.endif

		// Integer overflow terminates. BLua has no separate FOR_EXT slot.
.Larm_FORLOOP:
		add r10, r9, r10, lsl #3
		ldrd r0, [r10]
		ldr r2, [r10, #16]
		cmp r1, #tag_int
		bne 4f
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
		transfer cost_FORLOOP
2:		ins_next cost_FORLOOP
4:		.ifdef floating_point
		vmov s0, r0
		vmov s2, r2
		vldr s1, [r10, #8]
		vcmp.f32 s2, #0
		vmrs APSR_nzcv, fpscr
		vadd.f32 s0, s0, s2
		vcmpgt.f32 s0, s1
		vcmple.f32 s1, s0
		vmrs APSR_nzcv, fpscr
		bhi 2b
		vmov r0, s0
		mov r1, #tag_float
		b 3b
		.else
		b .Larm_done
		.endif
)"
