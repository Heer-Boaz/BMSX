R"(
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
		bne 1f
		barrierback r1, r3, ip, r0
1:		mov r3, r0
		add r0, r1, #tab_meta
		str r2, [r0]
		private_write
		mov r0, r3
		mov r1, #tag_table
		b .Larm_restv

		// rawget and rawset probe identical RAM slots, without the
		// __index / __newindex tests. A new key still needs lj_tab_set.
.Larm_ff_RawGet:
		cmp r3, #3
		blo .Larm_done
		ldrd r0, [r11, #8]
		cmp r1, #tag_rom_table
		beq .Larm_raw_rom
		mov r10, #0
		b 1f
.Larm_ff_RawSet:
		cmp r3, #4
		blo .Larm_done
		ldrd r0, [r11, #8]
		mov r10, r11
1:		cmp r1, #tag_table
		bne .Larm_done
		ldrd r2, [r11, #16]
		ldr ip, [r8, #run_ram]
		ubfx r0, r0, #2, #20
		mov r1, r2
		add r11, ip, r0, lsl #2
		cmp r3, #tag_string
		beq 3f
		cmp r3, #tag_int
		bne .Larm_ram_key
.Larm_raw_integer:
		sub r1, r1, #1
		ldr r0, [r11, #tab_array]
		cmp r1, r0
		bhs .Larm_ram_sparse
		ldr r0, [r11, #tab_values]
		ubfx r0, r0, #2, #20
		add ip, ip, r0, lsl #2
		add r0, ip, r1, lsl #3
		cmp r10, #0
		beq .Larm_raw_value
		ldrd r2, [r10, #24]
		b .Larm_raw_store
3:		string_node r0, .Larm_raw_miss
		cmp r10, #0
		beq .Larm_raw_value
		ldrd r2, [r10, #24]
		ldrb r1, [r0, #4]
		cmp r1, #0
		beq .Larm_revive_raw
		cmp r3, #0
		beq .Larm_remove_field
.Larm_raw_store:
		cmp r3, #tag_float
		bls .Larm_field_store
		ldrb r1, [r11, #gc_color]
		cmp r1, #gc_black
		beq .Larm_black_table
		b .Larm_field_store
.Larm_raw_miss:
		cmp r10, #0
		bne .Larm_done
		mov r0, #0
		mov r1, #0
		b .Larm_raw_result
.Larm_raw_value:
		ldrd r0, [r0]
		uxtb r1, r1
.Larm_raw_result:
		ubfx r10, lr, #8, #8
		mov r11, #cost_ff_RawGet
		b .Larm_restv
.Larm_raw_rom:
		ldrd r2, [r11, #16]
		rom_record r0, r11
		mov r1, r2
		ldr r2, [r11, #rom_array]
		add ip, r11, #rom_header
		cmp r3, #tag_string
		beq .Larm_rom_field
		cmp r3, #tag_int
		beq .Larm_rom_array
		b .Larm_rom_hash_key
.Larm_raw_stored:
		ubfx r10, lr, #8, #8
		add ip, r9, r10, lsl #3
		ldrd r0, [ip, #8]
		mov r11, #cost_ff_RawSet
		b .Larm_restv

		// vm_arm.dasc vmeta_call / lj_meta_call. Insert the receiver
		// before the arguments, then re-enter CALL with the function.
		// Only INS carries the expanded count, never the caller's code.
		// Larger windows and chained events go to the runtime unmodified.
.Larm_vmeta_call:
		lsrs r3, lr, #24
		bne 1f
		ldr ip, [r8, #run_threadRecord]
		ldr r3, [ip, #thread_multres]
		subs r3, r3, r10
		movle r3, #1
1:		cmp r3, #255
		bhs .Larm_done
		ldr ip, [r8, #run_capacity]
		sub ip, ip, r10
		cmp r3, ip
		bhs .Larm_done
		mov r10, r3
		ldr ip, [r8, #run_ram]
		ubfx r0, r0, #2, #20
		add r0, ip, r0, lsl #2
		ldr r2, [r0, #tab_meta]
		cmp r2, #0
		beq .Larm_done
		ubfx r2, r2, #2, #20
		add r2, ip, r2, lsl #2
		movw r1, #call_key
		string_node r0, .Larm_done, r2
		ldrd r2, [r0]
		cmp r3, #tag_rom
		cmpne r3, #tag_closure
		cmpne r3, #tag_builtin
		bne .Larm_done
		add ip, r11, r10, lsl #3
		add r10, r10, #1
		bfi lr, r10, #24, #8
		ubfx r10, lr, #8, #8
1:		ldrd r0, [ip, #-8]
		strd r0, [ip], #-8
		cmp ip, r11
		bhi 1b
		strd r2, [r11]
		mov r0, r2
		mov r1, r3
		b .Larm_check_call

		.purgem rom_string_node
		.purgem string_chain
		.purgem string_node
)"
