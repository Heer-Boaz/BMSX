R"(
		// The host prototype and its guest record have the same stride.
		// ROM address selects the bank. RAM records lie outside both
		// directories and need their latched entry. r2 = prototype, r1 = PC.
		.macro lookup
		rom_bank r0, r2
		ldr r1, [r2, #bank_table]
		ldr ip, [r2, #bank_bytes]
		sub r0, r0, r1
		ldr r2, [r2, #bank_prototypes]
		cmp r0, ip
		bhs .Larm_done
		add r2, r2, r0
		ldr r1, [r2, #code_words]
		cmp r1, #0
		beq .Larm_done
		.endm

		// BC_CALL / BC_IFUNCF / BC_IFUNCV. r11 = real frame slot,
		// r3 = distance across supplied arguments including their link.
		// Admit before writing either link or moving any argument.
.Larm_CALL:
		ldr r0, [r8, #run_capacity]
		cmp r10, r0
		bhs .Larm_done
		add r11, r9, r10, lsl #3
		ldrd r0, [r11]
.Larm_check_call:
		uxtb ip, r1
		cmp ip, #tag_rom
		beq 1f
		cmp ip, #tag_closure
		bne .Larm_non_lua
		add r0, r0, #closure_proto
		ldr r2, [r8, #run_ram]
		ubfx r0, r0, #2, #20
		ldr r0, [r2, r0, lsl #2]
1:		lookup
		add r1, r11, #8
		// JMP can close captures without leaving scalar dispatch. Test
		// the current head; the chain is ordered by descending stack slot.
		ldr ip, [r8, #run_threadRecord]
		ldr ip, [ip, #thread_open]
		cmp ip, #0
		beq 3f
		ldr r0, [r8, #run_ram]
		add ip, ip, #cell_ref
		ubfx ip, ip, #2, #20
		ldr ip, [r0, ip, lsl #2]
		sub r0, r11, r0
		cmp r0, ip
		bls .Larm_done
3:		lsrs r3, lr, #24
		bne 2f
		ldr ip, [r8, #run_threadRecord]
		ldr r3, [ip, #thread_multres]
		subs r3, r3, r10
		movle r3, #1
2:		ldr r0, [r2, #code_flags]
		ldr ip, [r2, #code_capacity]
		tst r0, #vararg
		addne r1, r1, r3, lsl #3
		ldr r0, [r8, #run_stackEnd]
		add ip, r1, ip, lsl #3
		cmp ip, r0
		bhi .Larm_done

		mov r9, r1
		uxtb ip, lr
		cmp ip, #iter_call
		beq .Larm_place_iterator
		sub r4, r4, #cost_CALL
.Larm_link:
		// The link in the real slot holds the caller's return index.
		ldr ip, [r5, #code_words]
		ldr r0, [r11, #4]
		sub r1, r6, ip
		orr r0, r0, r10, lsl #10
		orr r0, r0, r1, lsl #16
		str r0, [r11, #4]
		ldr r10, [r2, #code_params]
		add ip, r11, #8
		cmp ip, r9
		bne .Larm_relocate
		cmp r10, r3
		blo .Larm_enter
		sub r3, r3, #1
		add lr, r9, r3, lsl #3
		sub r10, r10, r3
		b .Larm_missing

.Larm_relocate:
		// Move formals above the extras, clearing their old GC roots.
		// The upper link holds the distance back to the real one.
		ldrd r0, [r11]
		uxtb r1, r1
		orr r1, r1, #frame_varg
		orr r1, r1, r3, lsl #10
		strd r0, [r9, #-8]
		mov lr, r9
		mov r3, #0
		sub r11, r9, #8
1:		cmp r10, #0
		beq .Larm_enter
		cmp ip, r11
		bhs .Larm_missing
		ldrd r0, [ip]
		str r3, [ip], #4
		str r3, [ip], #4
		strd r0, [lr], #8
		sub r10, r10, #1
		b 1b
.Larm_missing:
		mov r0, #0
		mov r1, #0
1:		strd r0, [lr], #8
		subs r10, r10, #1
		bne 1b
.Larm_enter:
		ldr r3, [r2, #code_capacity]
		ldr r0, [r2, #code_words]
		b .Larm_transfer

.Larm_place_iterator:
		// ITERN owns A..A+2 and supplies two arguments. Copy control
		// before overwriting it with the iterator, then link as usual.
		ldrd r0, [r11]
		strd r0, [r11, #16]
		ldrd r0, [r11, #-16]
		strd r0, [r11, #8]
		ldrd r0, [r11, #-24]
		strd r0, [r11]
		sub r4, r4, #cost_ITERN
		b .Larm_link

		// BC_VARG: r3 is the end of the extras; r2 their first slot.
		// An open producer sets MULTRES even when it copies no values.
.Larm_VARARG:
		ldr r0, [r9, #-4]
		ldr r1, [r5, #code_params]
		and ip, r0, #frame_type
		cmp ip, #frame_varg
		bne .Larm_done
		lsr r0, r0, #10
		sub r2, r9, r0, lsl #3
		add r2, r2, r1, lsl #3
		sub r3, r9, #8
		subs r0, r3, r2
		movlo r0, #0
		lsr r0, r0, #3
		movw ip, #vararg_count
		cmp r11, ip
		beq 4f
		subs ip, r11, #1
		movlo ip, r0
		add ip, ip, r10
		ldr r1, [r8, #run_capacity]
		cmp ip, r1
		bhi .Larm_done
		cmp r11, #0
		bne 1f
		ldr r1, [r8, #run_threadRecord]
		str ip, [r1, #thread_multres]
1:		add r10, r9, r10, lsl #3
		add ip, r9, ip, lsl #3
2:		cmp r10, ip
		bhs 5f
		cmp r2, r3
		bhs 3f
		ldrd r0, [r2], #8
		strd r0, [r10], #8
		b 2b
3:		mov r0, #0
		mov r1, #0
		strd r0, [r10], #8
		b 2b
4:		mov r1, #tag_int
		lsl r10, r10, #3
		strd r0, [r9, r10]
5:		ins_next cost_VARARG

		// BC_RET / BC_RETV2: follow the upper link without moving BASE.
		// A protected or detached link must still publish the callee.
.Larm_RET:
		ldr r3, [r9, #-4]
		sub r11, r9, #8
		ands ip, r3, #frame_type
		beq 1f
		cmp ip, #frame_varg
		bne .Larm_done
		lsr ip, r3, #10
		sub r11, r11, ip, lsl #3
		ldr r3, [r11, #4]
		tst r3, #frame_type
		bne .Larm_done
1:		ubfx ip, r3, #10, #8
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
		// r11 = caller BASE, r3 = receiver, r1 = resume PC. C selects
		// the result count; discarding must not read any source register.
		ubfx ip, r0, #16, #8
		cmp ip, #1
		beq .Larm_discard
		cmp ip, #2
		cmpeq ip, lr, lsr #16
		bne .Larm_results
		ldr r0, [r8, #run_capacity]
		cmp r10, r0
		bhs .Larm_done
		ldr r0, [r2, #code_capacity]
		cmp r3, r0
		bhs .Larm_done
		add r3, r11, r3, lsl #3
		mov ip, r1
		lsl r10, r10, #3
		ldrd r0, [r9, r10]
		strd r0, [r3], #8
		b .Larm_results_end
.Larm_discard:
		mov ip, r1
		add r3, r11, r3, lsl #3
		b .Larm_restore_function

.Larm_results:
		// r0 = placed count, ip = copied count. Both windows must fit
		// before MULTRES or any part of either frame can change.
		lsrs r0, lr, #16
		subne r0, r0, #1
		bne 1f
		ldr r1, [r8, #run_threadRecord]
		ldr r0, [r1, #thread_multres]
		subs r0, r0, r10
		movlt r0, #0
1:		subs ip, ip, #1
		movlo ip, r0
		cmp r0, ip
		movhi r0, ip
		ldr r1, [r8, #run_capacity]
		add r10, r10, r0
		cmp r10, r1
		bhi .Larm_done
		ldr r1, [r2, #code_capacity]
		add r10, r3, ip
		cmp r10, r1
		bhi .Larm_done
		add r3, r11, r3, lsl #3
		ldr r1, [r3, #4]
		lsr r1, r1, #18
		ldr ip, [r2, #code_words]
		add ip, ip, r1, lsl #2
		ldrb r1, [ip, #-2]
		cmp r1, #0
		ldreq r1, [r8, #run_threadRecord]
		streq r10, [r1, #thread_multres]
		add r10, r11, r10, lsl #3
		cmp r3, r10
		beq .Larm_restore_function
		ubfx lr, lr, #8, #8
		add lr, r9, lr, lsl #3
		add r0, lr, r0, lsl #3
		str ip, [r8, #run_runStart]
		mov ip, r0
2:		cmp lr, ip
		bhs 3f
		ldrd r0, [lr], #8
		strd r0, [r3], #8
		b 2b
3:		ldr ip, [r8, #run_runStart]
		mov r0, #0
		mov r1, #0
4:		cmp r3, r10
		bhs .Larm_results_end
		strd r0, [r3], #8
		b 4b

		// Discarded results leave a plain function in the real link.
		// So does a variadic link not overwritten by the result range.
.Larm_restore_function:
		ldrb r0, [r3, #4]
		str r0, [r3, #4]
		add r3, r3, #8
.Larm_results_end:
		cmp r3, r9
		bhs 1f
		ldrb r0, [r9, #-4]
		str r0, [r9, #-4]
1:
		ldr r3, [r2, #code_capacity]
		mov r0, ip
		mov r9, r11
		sub r4, r4, #cost_RET

		// The outgoing word is the predecessor of the incoming run.
.Larm_transfer:
		sub r6, r6, #4
		str r5, [r8, #run_sourceCode]
		str r6, [r8, #run_runSource]
		mov r5, r2
		mov r6, r0
		str r3, [r8, #run_capacity]
		str r6, [r8, #run_runStart]
		ins_next 0
		.purgem lookup
)"
