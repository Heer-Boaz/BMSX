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

		// ff_next / lj_tab_keyindex. Give ITERN the same relative
		// table slot, but no cursor: the result belongs at CALL's A.
.Larm_ff_Next:
		cmp r3, #2
		blo .Larm_done
		ldrd r0, [r11, #8]
		cmp r1, #tag_table
		beq 1f
		cmp r1, #tag_rom_table
		bne .Larm_done
		rom_record r0, ip
		ldr r1, [ip, #rom_array]
		b 2f
1:		ldr ip, [r8, #run_ram]
		ubfx r0, r0, #2, #20
		add ip, ip, r0, lsl #2
		ldr r1, [ip, #tab_array]
2:		add r10, r11, #24
		mov r11, ip
		mov r0, #0
		cmp r3, #3
		blo 4f
		ldrd r2, [r10, #-8]
		cmp r3, #0
		beq 4f
		cmp r3, #tag_string
		beq 5f
		cmp r3, #tag_int
		beq 3f
		cmp r3, #tag_float
		bne .Larm_next_hash
		.ifdef floating_point
		exact_integer r2
		bne .Larm_next_hash
		mov r2, r0
		mov r3, #tag_int
		.else
		b .Larm_done
		.endif
3:		sub r0, r2, #1
		cmp r0, r1
		bhs .Larm_next_hash
		mov r0, r2
4:		ldrb r3, [r10, #-12]
		cmp r3, #tag_table
		ldreq ip, [r8, #run_ram]
		beq .Larm_iter_ram_start
		b .Larm_iter_rom_start
5:		ldrb r3, [r10, #-12]
		cmp r3, #tag_table
		mov r1, r2
		beq 6f
		ldr r2, [r11, #rom_array]
		add ip, r11, #rom_header
		rom_string_node r10, .Larm_done
.Larm_next_rom_node:
		ldr r1, [r11, #rom_array]
		add r0, r10, #1
		add r0, r0, r1
		b .Larm_iter_rom_nodes
6:		ldr ip, [r8, #run_ram]
		string_node r10, .Larm_done
.Larm_next_ram_node:
		ldr r1, [r11, #tab_array]
		add r0, r10, #1
		add r0, r0, r1
		b .Larm_iter_ram_nodes

.Larm_next_hash:
		ldrb r0, [r10, #-12]
		cmp r0, #tag_table
		mov r0, r1
		mov r1, r2
		ldreq ip, [r8, #run_ram]
		beq .Larm_ram_hash
		mov r2, r0
		add ip, r11, #rom_header
		b .Larm_rom_hash
.Larm_next_position:
		cmp r10, #0
		blt .Larm_done
		ldrb r1, [r1, #12]
		cmp r1, #tag_table
		beq .Larm_next_ram_node
		b .Larm_next_rom_node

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
		bne .Larm_iterator_call
		rom_record r2, r11
		ldr r1, [r11, #rom_array]
.Larm_iter_rom_start:
		cmp r0, r1
		bhs .Larm_iter_rom_nodes
		add ip, r11, #rom_header
		b .Larm_iter_array
.Larm_iter_ram:
		ldr ip, [r8, #run_ram]
		ubfx r2, r2, #2, #20
		add r11, ip, r2, lsl #2
		ldr r1, [r11, #tab_array]
.Larm_iter_ram_start:
		cmp r0, r1
		bhs .Larm_iter_ram_nodes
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
		beq .Larm_iter_ram_nodes
.Larm_iter_rom_nodes:
		ldr r3, [r11, #rom_hash]
		add ip, r11, #rom_header
		add ip, ip, r1, lsl #3
		b .Larm_iter_nodes
.Larm_iter_ram_nodes:
		ldr ip, [r8, #run_ram]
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
		uxtb ip, lr
		cmp ip, #op_call
		strne r0, [r10, #-8]
		ldrd r0, [r11, #node_key]
		ldrd r2, [r11]
		b 4f
5:		uxtb ip, lr
		cmp ip, #op_call
		strne r0, [r10, #-8]
4:		movweq r11, #cost_ff_Next
		beq .Larm_respair
		b 7f
6:		uxtb ip, lr
		cmp ip, #op_call
		ubfxeq r10, lr, #8, #8
		movweq r11, #cost_ff_Next
		beq .Larm_resnil
		mov r0, #0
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

		// vm_arm.dasc BC_ITERC. ITERN owns A..A+2. Lay out a regular
		// call once, including when a metamethod or the runtime takes it.
.Larm_iterator_call:
		mov r11, r10
		ubfx r10, lr, #8, #8
		ldrd r0, [r11]
		strd r2, [r11, #8]
		strd r0, [r11, #16]
		ldrd r0, [r11, #-24]
		strd r0, [r11]
		b .Larm_check_call
)"
