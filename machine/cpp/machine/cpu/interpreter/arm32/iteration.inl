R"(
.Larm_TBC:
		add ip, r9, r10, lsl #3
		ldrb r0, [ip, #4]
		cmp r0, #tag_false
		bhi .Larm_done
		ins_next cost_TBC
.Larm_ERRNNIL:
		add ip, r9, r10, lsl #3
		ldrb r0, [ip, #4]
		cmp r0, #0
		bne .Larm_done
		ins_next cost_ERRNNIL

		// BC_ISNEXT with the Lua 5.5 closing slot. Swap it with the
		// control value; only next(table, nil) can use it for the cursor.
.Larm_ISNEXT:
		add r10, r9, r10, lsl #3
		ldrd r0, [r10]
		ldrd r2, [r10, #-8]
		cmp r1, #tag_false
		bhi .Larm_done
		strd r2, [r10]
		orrs ip, r1, r3
		bne 1f
		ldrd r2, [r10, #-24]
		cmp r3, #tag_builtin
		cmpeq r2, #next_builtin
		bne 1f
		ldrb r3, [r10, #-12]
		cmp r3, #tag_table
		cmpne r3, #tag_rom_table
		moveq r0, #0
		moveq r1, #tag_key
1:		strd r0, [r10, #-8]
		transfer
		ins_next cost_ISNEXT
		.purgem transfer

		// BC_ITERN: the cursor spans the array followed by the hash
		// nodes. ITERL is a separate issue and may get the next grant.
		// ROM has inline parts but the same cursor and node layout.
.Larm_ITERN:
		add r10, r9, r10, lsl #3
		ldrd r0, [r10, #-8]
		ldrd r2, [r10, #-16]
		cmp r1, #tag_key
		bne .Larm_iterator_call
		cmp r3, #tag_table
		beq .Larm_iter_ram
		cmp r3, #tag_rom_table
		bne .Larm_done
		rom_record r2, r11
		ldr r1, [r11, #rom_array]
		cmp r0, r1
		bhs .Larm_iter_rom_nodes
		add ip, r11, #rom_header
		b .Larm_iter_array
.Larm_iter_ram:
		ldr ip, [r8, #run_ram]
		ubfx r2, r2, #2, #20
		add r11, ip, r2, lsl #2
		ldr r1, [r11, #tab_array]
		cmp r0, r1
		bhs 2f
		ldr r2, [r11, #tab_values]
		ubfx r2, r2, #2, #20
		add ip, ip, r2, lsl #2
.Larm_iter_array:
		add ip, ip, r0, lsl #3
1:		ldrd r2, [ip], #8
		add r0, r0, #1
		uxtb r3, r3
		cmp r3, #0
		movne r1, #tag_int
		bne 5f
		cmp r0, r1
		blo 1b
		ldrb r2, [r10, #-12]
		cmp r2, #tag_table
		beq 2f
.Larm_iter_rom_nodes:
		ldr r3, [r11, #rom_hash]
		add ip, r11, #rom_header
		add ip, ip, r1, lsl #3
		b .Larm_iter_nodes
2:		ldr ip, [r8, #run_ram]
		ldr r2, [r11, #tab_nodes]
		ldr r3, [r11, #tab_hash]
		ubfx r2, r2, #2, #20
		add ip, ip, r2, lsl #2
.Larm_iter_nodes:
		add r3, r1, r3
		add r2, r1, r1, lsl #1
		sub ip, ip, r2, lsl #3
3:		cmp r0, r3
		bhs 6f
		add r2, r0, r0, lsl #1
		add r11, ip, r2, lsl #3
		ldrb r1, [r11, #4]
		add r0, r0, #1
		cmp r1, #0
		beq 3b
		str r0, [r10, #-8]
		ldrd r0, [r11, #node_key]
		ldrd r2, [r11]
		b 7f
5:		str r0, [r10, #-8]
		b 7f
6:		mov r0, #0
		mov r1, #0
		mov r2, #0
		mov r3, #0
		str r0, [r10, #-8]
7:		strd r0, [r10]
		ubfx ip, lr, #16, #8
		cmp ip, #3
		blo 9f
		strd r2, [r10, #8]
		beq 9f
		mov r0, #0
		mov r1, #0
		add r10, r10, #16
8:		strd r0, [r10], #8
		sub ip, ip, #1
		cmp ip, #3
		bhi 8b
9:		ins_next cost_ITERN

		// BC_ITERC: the function lives below the state, closing slot
		// and control variable. Leave all three in place until admission.
.Larm_iterator_call:
		mov r11, r10
		ubfx r10, lr, #8, #8
		ldrd r0, [r11, #-24]
		b .Larm_check_call
)"
