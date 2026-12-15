R"(
		// BC_TGETS / BC_TSETS. Table record in r11, RAM in ip. Never
		// modify BASE (including SELF's receiver) on a path to the runtime.
		.macro table_base store
		.if \store
		lsl r11, r10, #3
		.else
		lsr r11, lr, #24
		lsl r11, r11, #3
		.endif
		ldrd r0, [r9, r11]
		ldr ip, [r8, #run_ram]
		cmp r1, #tag_table
		.if \store
		bne .Larm_done
		.else
		bne .Larm_read_rom
		.endif
		ubfx r0, r0, #2, #20
		add r11, ip, r0, lsl #2
		.endm

		.macro string_chain index, miss
1:		add r0, \index, \index, lsl #1
		add r0, ip, r0, lsl #3
		ldrd r2, [r0, #node_key]
		cmp r3, #tag_string
		cmpeq r2, r1
		beq 2f
		ldr \index, [r0, #node_next]
		cmp \index, #0
		bge 1b
		b \miss
2:
		.endm

		// r1 = string, ip = RAM base.
		.macro string_node index, miss, table=r11
		ldr \index, [\table, #tab_hash]
		ldr r3, [\table, #tab_nodes]
		subs \index, \index, #1
		blo \miss
		ubfx r3, r3, #2, #20
		and \index, \index, r1, lsr #string_shift
		add ip, ip, r3, lsl #2
		string_chain \index, \miss
		.endm

		// ip = inline array, r2 = array size, r1 = string.
		.macro rom_string_node index, miss
		add ip, ip, r2, lsl #3
		ldr \index, [r11, #rom_hash]
		subs \index, \index, #1
		blo \miss
		and \index, \index, r1, lsr #string_shift
		string_chain \index, \miss
		.endm

		// Find the complete string key, following signed node indices.
		// r0 = address of the Value, identical for array slots and nodes.
		// Reads can consume the index. Stores keep it in r10 for
		// __newindex, a barrier or a key mutation at the runtime boundary.
		.macro field name, store, miss, index=r0
		table_base \store
		ldr r2, [r5, #code_k]
		.if \store
		lsr r1, lr, #24
		.else
		ubfx r1, lr, #16, #8
		.endif
		ldr r1, [r2, r1, lsl #3]
.Larm_\name\()_key:
		string_node \index, \miss
		.endm

		// BC_TGETV / BC_TSETV. BLua indexes its array from one.
		.macro array name, store, immediate
		table_base \store
		.if \store
		lsr r1, lr, #24
		.else
		ubfx r1, lr, #16, #8
		.endif
		.if !\immediate
		lsl r1, r1, #3
		ldrd r2, [r9, r1]
		// BC_TGETV -> BC_TGETS_Z (and the corresponding store).
		mov r1, r2
		cmp r3, #tag_string
		.ifc \name,GETT
		beq .Larm_GETFIELD_key
		.endif
		.ifc \name,SETT
		beq .Larm_SETFIELD_key
		.endif
		.ifc \name,SETTK
		beq .Larm_SETFIELDK_key
		.endif
		cmp r3, #tag_int
		bne .Larm_ram_key
		.endif
.Larm_\name\()_integer:
		ldr r2, [r11, #tab_array]
		ldr r3, [r11, #tab_values]
		sub r1, r1, #1
		cmp r1, r2
		bhs .Larm_ram_sparse
		ubfx r3, r3, #2, #20
		add ip, ip, r3, lsl #2
		add r0, ip, r1, lsl #3
		.endm

		.macro read_slot name, hash=0, self=0, immediate=0
.Larm_\name:
		.if \hash
		field \name, 0, 3f
		ldrd r2, [r0]
		uxtb r3, r3
		b 4f
3:		mov r2, #0
		mov r3, #0
		.else
		array \name, 0, \immediate
		ldrd r2, [r0]
		.endif
4:		tst r3, #255
		bne .Larm_\name\()_place
		check_method r11, r0, mm_index
.Larm_\name\()_place:
		add r10, r9, r10, lsl #3
		.if \self
		lsr r11, lr, #24
		lsl r11, r11, #3
		ldrd r0, [r9, r11]
		strd r0, [r10, #8]
		.endif
		ins_next1 cost_\name
		ins_next2
		strd r2, [r10]
		ins_next3
		.endm
		read_slot GETFIELD, 1
		read_slot SELF, 1, 1
		read_slot GETT
		read_slot GETI, 0, 0, 1
		.purgem read_slot

		// Static tables have no metatable. Values and nodes follow the
		// record header in ROM; there is no RAM table or lookup cache.
.Larm_read_rom:
		cmp r1, #tag_rom_table
		bne .Larm_done
		rom_record r0, r11
		uxtb r0, lr
		ubfx r1, lr, #16, #8
		ldr r2, [r11, #rom_array]
		add ip, r11, #rom_header
		cmp r0, #get_immediate
		beq .Larm_rom_array
		cmp r0, #get_index
		beq .Larm_rom_key
		ldr r3, [r5, #code_k]
		ldr r1, [r3, r1, lsl #3]
		b .Larm_rom_field
.Larm_rom_key:
		lsl r3, r1, #3
		ldrd r0, [r9, r3]
		cmp r1, #tag_string
		moveq r1, r0
		beq .Larm_rom_field
		mov r3, r1
		mov r1, r0
		cmp r3, #tag_int
		bne .Larm_rom_hash_key
.Larm_rom_array:
		sub r1, r1, #1
		cmp r1, r2
		bhs .Larm_rom_sparse
		lsl r1, r1, #3
		ldrd r2, [ip, r1]
		uxtb ip, lr
		cmp ip, #op_call
		beq .Larm_raw_pair
		b .Larm_GETI_place
.Larm_rom_field:
		rom_string_node r0, 3f
		ldrd r2, [r0]
		b 4f
3:		mov r2, #0
		mov r3, #0
4:		uxtb ip, lr
		cmp ip, #op_call
		beq .Larm_raw_pair
		cmp ip, #get_self
		beq .Larm_SELF_place
		b .Larm_GETFIELD_place
.Larm_raw_pair:
		mov r0, r2
		mov r1, r3
		b .Larm_raw_result

		// BC_TSETS: keep the node address even when the value is nil.
		.macro write_slot name, hash, constant, immediate=0
.Larm_\name:
		.if \hash
		field \name, 1, .Larm_done, r10
.Larm_\name\()_value:
		.else
		array \name, 1, \immediate
		.endif
		ubfx r1, lr, #16, #8
		.if \constant
		ldr ip, [r5, #code_k]
		.else
		mov ip, r9
		.endif
		lsl r1, r1, #3
		ldrd r2, [ip, r1]
		ldrb r1, [r0, #4]
		cmp r1, #0
		.if \hash
		beq .Larm_revive_field
		cmp r3, #0
		beq .Larm_remove_field
		.else
		bne 3f
		check_method r11, r1, mm_newindex
3:
		.endif
		cmp r3, #tag_float
		bls 4f
		ldrb r1, [r11, #gc_color]
		cmp r1, #gc_black
		beq .Larm_black_table
4:		strd r2, [r0]
		private_write
		ins_next cost_\name
		.endm
		write_slot SETFIELD, 1, 0
		write_slot SETFIELDK, 1, 1
		write_slot SETT, 0, 0
		write_slot SETTK, 0, 1
		write_slot SETI, 0, 0, 1
		write_slot SETIK, 0, 1, 1
		.purgem write_slot
		.purgem table_base
		.purgem field
		.purgem array

		// BC_TSETS label 4: a removed or template key becomes live
		// again. The key itself needs the barrier even for a scalar value.
.Larm_revive_field:
		check_method r11, r1, mm_newindex
.Larm_revive_raw:
		cmp r3, #0
		beq .Larm_field_done
		ldrb r1, [r11, #gc_color]
		cmp r1, #gc_black
		bne 1f
		barrierback r11, r1, ip, field
		b 2f
1:		ldrb r1, [r11, #tab_nomm]
		cmp r1, #0
		beq .Larm_field_store
		unwatched r11, r1, ip
2:		mov r1, #0
		strb r1, [r11, #tab_nomm]
		b .Larm_field_store

.Larm_remove_field:
		// Retire only the value tag. next still needs the old key.
		unwatched r0, r1, ip
		strb r3, [r0, #4]
		b .Larm_field_done

		// Only the changed edge matters for overwrites. ROM values
		// and builtins aren't tracked, as in valueTagHasGcEdge.
.Larm_black_table:
		cmp r3, #tag_builtin
		beq .Larm_field_store
		cmp r3, #tag_buffer
		bhi .Larm_field_store
		barrierback r11, r1, ip, field
.Larm_field_store:
		strd r2, [r0]
		private_write
.Larm_field_done:
		uxtb ip, lr
		cmp ip, #op_call
		beq .Larm_raw_stored
		ins_next cost_SETT

		// BC_TSETM: copy the open results without consuming MULTRES.
		// Resize, barrierback and bulk rewind tracking must see the
		// original array, so admit the whole range before any store.
.Larm_SETLIST:
		ldr ip, [r8, #run_threadRecord]
		ldr r3, [ip, #thread_multres]
		add r10, r9, r10, lsl #3
		ldrd r0, [r10], #8
		cmp r1, #tag_table
		bne .Larm_done
		add r3, r9, r3, lsl #3
		subs r2, r3, r10
		bls 2f
		ldr ip, [r8, #run_ram]
		ubfx r0, r0, #2, #20
		add r0, ip, r0, lsl #2
		ldr r1, [r0, #tab_array]
		add r2, r11, r2, lsr #3
		cmp r2, r1
		bhi .Larm_done
		ldrb r1, [r0, #gc_color]
		ldr r2, [r8, #run_history]
		cmp r2, #0
		bne .Larm_done
		cmp r1, #gc_black
		bne 3f
		barrierback r0, r1, r2, list
3:		ldr r1, [r0, #tab_values]
		ubfx r1, r1, #2, #20
		add ip, ip, r1, lsl #2
		add ip, ip, r11, lsl #3
1:		ldrd r0, [r10], #8
		strd r0, [ip], #8
		cmp r10, r3
		blo 1b
2:		ins_next cost_SETLIST
)"
