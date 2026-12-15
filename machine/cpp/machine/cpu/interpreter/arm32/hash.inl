R"(
		// lj_tab_get / lj_tab_set: integer-valued floats use the same
		// slot as integers, including -0. Widen before checking INT_MAX.
		.macro integer_key hash
		cmp r3, #tag_float
		bne \hash
		.ifdef floating_point
		exact_integer r1
		bne \hash
		mov r1, r0
		.else
		mvn r10, #hash_unprobed
		b .Larm_done
		.endif
		.endm
.Larm_ram_key:
		integer_key .Larm_ram_hash
		uxtb r0, lr
		cmp r0, #op_call
		beq .Larm_raw_integer
		cmp r0, #get_index
		beq .Larm_GETT_integer
		cmp r0, #set_index_k
		beq .Larm_SETTK_integer
		b .Larm_SETT_integer
.Larm_ram_sparse:
		add r1, r1, #1
		mov r3, #tag_int
.Larm_ram_hash:
		ldr r0, [r11, #tab_hash]
		ldr r2, [r11, #tab_nodes]
		ubfx r2, r2, #2, #20
		add ip, ip, r2, lsl #2
		b .Larm_hash

.Larm_rom_hash_key:
		integer_key .Larm_rom_hash
		b .Larm_rom_array
		.purgem integer_key
.Larm_rom_sparse:
		add r1, r1, #1
		mov r3, #tag_int
.Larm_rom_hash:
		ldr r0, [r11, #rom_hash]
		add ip, ip, r2, lsl #3

		// lj_asm_arm.h asm_href. r1:r3 is the canonical key, ip the
		// node base. Keep r10 as a node index for a slow store.
		.macro hash_word reg, name
		movw \reg, #\name\()_lo
		movt \reg, #\name\()_hi
		.endm
.Larm_hash:
		subs r0, r0, #1
		blo .Larm_hash_missing
		cmp r3, #tag_true
		bls .Larm_hash_primitive
		cmp r3, #tag_float
		cmpne r3, #tag_int
		cmpne r3, #tag_key
		beq .Larm_hash_number
		cmp r3, #tag_builtin
		beq .Larm_hash_builtin

		// lj_tab.h hashgcref / hashrot, ARM three-operand variant.
		hash_word r2, ref_bias
		add r2, r2, r1
		eor r10, r1, r2
		sub r10, r10, r2, ror #ref_rot1
		eor r2, r10, r2, ror #ref_rot12
		sub r10, r2, r10, ror #ref_rot3
		b .Larm_href
.Larm_hash_number:
		hash_word r2, hash_mul
		eor r10, r1, r1, ror #hash_rot
		mul r10, r2, r10
		eor r10, r10, r10, lsr #hash_shift
		b .Larm_href
.Larm_hash_builtin:
		hash_word r2, hash_builtin
		add r10, r1, #1
		mul r10, r2, r10
		b .Larm_href
.Larm_hash_primitive:
		cmp r3, #0
		beq .Larm_hash_missing
		mov r1, #0
		cmp r3, #tag_true
		hash_word r10, hash_true
		beq .Larm_href
		hash_word r10, hash_false
		.purgem hash_word
.Larm_href:
		and r10, r10, r0
1:		add r0, r10, r10, lsl #1
		add r0, ip, r0, lsl #3
		ldr r2, [r0, #(node_key+4)]
		cmp r2, r3
		ldreq r2, [r0, #node_key]
		cmpeq r2, r1
		beq .Larm_hash_found
		ldr r10, [r0, #node_next]
		cmp r10, #0
		bge 1b
.Larm_hash_missing:
		mvn r10, #0
		mov r2, #0
		mov r3, #0
		b .Larm_hash_access
.Larm_hash_found:
		ldrd r2, [r0]
.Larm_hash_access:
		uxtb ip, lr
		cmp ip, #op_call
		beq .Larm_hash_call
		cmp ip, #get_index
		cmpne ip, #get_immediate
		beq .Larm_hash_read
		// Keep the probed node for insertion or revival. In particular,
		// a non-string key cannot invalidate the metamethod cache.
		cmp r3, #0
		beq .Larm_done
		cmp ip, #set_index_k
		cmpne ip, #set_immediate_k
		beq .Larm_SETFIELDK_value
		b .Larm_SETFIELD_value
		// CALL uses this same probe for next, rawget and rawset.
		// next consumes the position even when the value was deleted.
.Larm_hash_call:
		ubfx r1, lr, #8, #8
		add r1, r9, r1, lsl #3
		ldr ip, [r1]
		cmp ip, #rawget_builtin
		beq .Larm_raw_pair
		cmp ip, #next_builtin
		beq .Larm_next_position
		cmp r3, #0
		beq .Larm_done
		ldrd r2, [r1, #24]
		cmp r3, #0
		beq .Larm_remove_field
		b .Larm_raw_store
.Larm_hash_read:
		ubfx r10, lr, #8, #8
		cmp r3, #0
		bne .Larm_GETT_place
		lsr r0, lr, #24
		add r0, r9, r0, lsl #3
		ldrb r0, [r0, #4]
		cmp r0, #tag_rom_table
		beq .Larm_GETT_place
		check_method r11, r0, mm_index
		b .Larm_GETT_place
)"
