R"(
		.macro result cost
		ins_next1 \cost
		lsl r10, r10, #3
		ins_next2
		strd r0, [r9, r10]
		ins_next3
		.endm

		// Chained register words use LuaJIT's unconditional ins_NEXT.
		// Charge the same tariff, but don't test it until the last word.
		.macro reg_result cost, chain
		.if \chain
		ldrb ip, [r6]
		lsl r10, r10, #3
		ldr lr, [r6], #4
		sub r4, r4, #\cost
		strd r0, [r9, r10]
		ins_decode
		.else
		result \cost
		.endif
		.endm
		.macro register_ops chain, prefix
.Larm_\prefix\()MOV:
		lsl r11, r11, #3
		ldrd r0, [r9, r11]
		reg_result cost_MOV, \chain
.Larm_\prefix\()LOADK:
		ldr ip, [r5, #code_k]
		lsl r11, r11, #3
		ldrd r0, [ip, r11]
		reg_result cost_LOADK, \chain
.Larm_\prefix\()GETGL:
		ldr ip, [r8, #run_globals]
		lsl r11, r11, #3
		ldrd r0, [ip, r11]
		reg_result cost_GETGL, \chain
.Larm_\prefix\()GETSGL:
		ldr ip, [r8, #run_systemGlobals]
		lsl r11, r11, #3
		ldrd r0, [ip, r11]
		reg_result cost_GETSGL, \chain
.Larm_\prefix\()KSMI:
		asr r0, lr, #16
		mov r1, #tag_int
		reg_result cost_KSMI, \chain
.Larm_\prefix\()KBOOL:
		cmp r11, #0
		mov r0, #0
		moveq r1, #tag_false
		movne r1, #tag_true
		reg_result cost_KBOOL, \chain
.Larm_\prefix\()LOADNIL:
		add ip, r9, r10, lsl #3
		mov r0, #0
		mov r1, #0
		cmp r11, #0
		beq 2f
1:		subs r11, r11, #1
		strd r0, [ip], #8
		bgt 1b
2:		.if \chain
		ldrb ip, [r6]
		ldr lr, [r6], #4
		sub r4, r4, #cost_LOADNIL
		ins_decode
		.else
		ins_next cost_LOADNIL
		.endif

.Larm_\prefix\()NOT:
		add ip, r9, r11, lsl #3
		ldrb r1, [ip, #4]
		mov r0, #0
		cmp r1, #tag_false
		movls r1, #tag_true
		movhi r1, #tag_false
		reg_result cost_NOT, \chain

		.endm
		register_ops 0
		register_ops 1, chain_
		.purgem register_ops
		.purgem reg_result

.Larm_LEN:
		lsl r11, r11, #3
		ldrd r0, [r9, r11]
		mov r11, #cost_LEN
.Larm_length:
		cmp r1, #tag_string
		beq 3f
		cmp r1, #tag_table
		beq .Larm_table_length
		cmp r1, #tag_rom_table
		bne .Larm_done
		rom_record r0, ip
		ldr r0, [ip, #rom_border]
		b 2f
3:		string_record r0, ip
		ldr r0, [ip, #string_length]
2:		mov r1, #tag_int
		b .Larm_unary_result

		// BC_LEN_Z / lj_tab_len. BLua key k has its tag at array+8*k-4.
.Larm_table_length:
		ldr ip, [r8, #run_ram]
		ubfx r0, r0, #2, #20
		add r2, ip, r0, lsl #2
		uxtb r1, lr
		cmp r1, #op_call
		beq 4f		// rawlen
		check_method r2, r1, mm_length
4:		ldr r0, [r2, #tab_array]
		cmp r0, #0
		beq 5f
		ldr r1, [r2, #tab_values]
		ubfx r1, r1, #2, #20
		add ip, ip, r1, lsl #2
		sub ip, ip, #4
		ldrb r1, [ip, r0, lsl #3]
		cmp r1, #0
		beq 6f
5:		ldr r1, [r2, #tab_hash]
		cmp r1, #0
		bne .Larm_done		// tab_len_slow: continue into the hash
		b 2b
6:		mov r2, #0
7:		sub r3, r0, r2
		cmp r3, #1
		bls 8f
		add r3, r2, r3, lsr #1
		ldrb r1, [ip, r3, lsl #3]
		cmp r1, #0
		moveq r0, r3
		movne r2, r3
		b 7b
8:		mov r0, r2
		b 2b

		.macro retag name, from, to
.Larm_\name:
		lsl r11, r11, #3
		ldrd r0, [r9, r11]
		cmp r1, #\from
		bne .Larm_done
		mov r1, #\to
		result cost_\name
		.endm
		retag MOVIF, tag_int, tag_float
		retag MOVFI, tag_float, tag_int
		.purgem retag

		.macro global set, bank
.Larm_\set:
		lsl r10, r10, #3
		ldrd r0, [r9, r10]
		cmp r1, #tag_float
		bhi .Larm_done
		ldr ip, [r8, #\bank]
		lsl r11, r11, #3
		strd r0, [ip, r11]
		add r0, ip, r11
		private_write
		ins_next cost_\set
		.endm
		global SETGL, run_globals
		global SETSGL, run_systemGlobals
		.purgem global

.Larm_LOADKR:
		// A rodata index names the image pool, not this function's K.
		lsl r11, r11, #3
		ldrd r0, [r9, r11]
		cmp r1, #tag_int
		bne .Larm_done
		// A RAM function inherits its image, not its PC's bank.
		ldr r3, [r5, #code_pc]
		sub r2, r3, #ram_base
		cmp r2, #(cart_base - ram_base)
		blo .Larm_done
		rom_bank r3, ip
		ldr r2, [ip, #bank_poolSize]
		ldr ip, [ip, #bank_pool]
		cmp r0, r2
		bhs .Larm_done
		lsl r11, r0, #3
		ldrd r0, [ip, r11]
		result cost_LOADKR
		// BC_UGET: an open and a closed capture both point to a Value.
		.macro upvalue
		ldrd r0, [r9, #-8]
		ldr ip, [r8, #run_ram]
		uxtb r1, r1
		cmp r1, #tag_rom
		beq .Larm_done
		sub r2, r0, #closure_count
		ubfx r2, r2, #2, #20
		ldr r2, [ip, r2, lsl #2]
		add r0, r0, r11, lsl #2
		add r0, r0, #closure_words
		cmp r11, r2
		bhs .Larm_done
		ubfx r0, r0, #2, #20
		ldr r0, [ip, r0, lsl #2]
		ubfx r0, r0, #3, #19
		add r0, ip, r0, lsl #3
		ldr r2, [r0, #cell_ref]
		.endm
.Larm_GETUP:
		upvalue
		ldrd r0, [ip, r2]
		result cost_GETUP
		// BC_USETV. Only a GC edge into a black, closed cell needs
		// the collector; open cells point directly into the stack.
.Larm_SETUP:
		upvalue
		lsl r3, r10, #3
		ldrd r10, [r9, r3]
		cmp r11, #tag_float
		bls 1f
		ldrb r3, [r0, #gc_color]
		cmp r3, #gc_black
		bne 1f
		cmp r11, #tag_builtin
		beq 1f
		cmp r11, #tag_buffer
		bhi 1f
		ldrb r3, [r0, #cell_flags]
		tst r3, #cell_open
		beq .Larm_done
1:		strd r10, [ip, r2]
		add r0, ip, r2
		private_write
		ins_next cost_SETUP
		.purgem upvalue

		// CALL and the corresponding unary opcode enter with the
		// same operand and destination, but different guest tariffs.
		.macro unary name, math=0
.Larm_\name:
		lsl r11, r11, #3
		ldrd r0, [r9, r11]
		.if \math
		mov r11, #cost_\name
.Larm_math_\name:
		.endif
		cmp r1, #tag_int
		.endm

		unary BNOT
		bne .Larm_done
		mvn r0, r0
		result cost_BNOT
		unary UNM
		rsbeq r0, r0, #0
		beq 1f
		cmp r1, #tag_float
		bne .Larm_done
		eor r0, r0, #0x80000000
1:		result cost_UNM
		unary ABS, 1
		bne 1f
		cmp r0, #0
		rsblt r0, r0, #0
		b 2f
1:		cmp r1, #tag_float
		bne .Larm_done
		bic r0, r0, #0x80000000
2:		b .Larm_unary_result

		// LuaJIT math_round: integers are already the result. For
		// binary32 use truncation and the sign of the discarded fraction.
		.macro rounding name
		unary \name, 1
		beq 2f
		.ifdef floating_point
		cmp r1, #tag_float
		bne .Larm_done
		ubfx ip, r0, #23, #8
		cmp ip, #158
		bhs .Larm_done
		vmov s0, r0
		vcvt.s32.f32 s1, s0
		vmov r0, s1
		vcvt.f32.s32 s1, s1
		mov r1, #tag_int
		.ifc \name,ROUND
		vsub.f32 s0, s0, s1
		vmov r2, s0
		lsl r3, r2, #1
		cmp r3, #0x7e000000
		blo 2f
		cmp r2, #0
		addpl r0, r0, #1
		submi r0, r0, #1
		.else
		vcmp.f32 s0, s1
		vmrs APSR_nzcv, fpscr
		.ifc \name,FLOOR
		submi r0, r0, #1
		.else
		addgt r0, r0, #1
		.endif
		.endif
		.else
		b .Larm_done
		.endif
2:		b .Larm_unary_result
		.endm
		rounding FLOOR
		rounding CEIL
		rounding ROUND
		.purgem rounding
		.purgem unary

		// ins_arithpre: two complete Values in r0:r1 and r2:r3.
		.macro operands form
		.ifnc \form,VV
		ldr ip, [r5, #code_k]
		.endif
		lsr r11, lr, #24
		lsl r11, r11, #3
		.ifc \form,KV
		ldrd r0, [ip, r11]
		.else
		ldrd r0, [r9, r11]
		.endif
		ubfx r11, lr, #16, #8
		lsl r11, r11, #3
		.ifc \form,VK
		ldrd r2, [ip, r11]
		.else
		ldrd r2, [r9, r11]
		.endif
		.endm

		.macro integers
		cmp r1, #tag_int
		cmpeq r3, #tag_int
		bne .Larm_done
		.endm

		.macro shift forward, reverse
		integers
		// ARM only uses the low byte of a shift count. BLua uses all 32 bits.
		cmp r2, #0
		rsblt r2, r2, #0
		\forward\()ge r0, r0, r2
		\reverse\()lt r0, r0, r2
		cmp r2, #32
		movhs r0, #0
		.endm

		.macro divide op
		integers
		cmp r2, #0
		beq .Larm_done
		sdiv ip, r0, r2
		mls r0, ip, r2, r0
		// Adjust truncation toward zero to Lua floor division.
		cmp r0, #0
		teqne r0, r2
		.ifc \op,IDIV
		mov r0, ip
		submi r0, r0, #1
		.else
		addmi r0, r0, r2
		.endif
		.endm

		// ins_arithdn: wrap two integers, otherwise promote to binary32.
		// DIV always operates on floats, including two integer arguments.
		.macro number freg, payload, tag
		vmov \freg, \payload
		cmp \tag, #tag_float
		beq 7f
		cmp \tag, #tag_int
		bne .Larm_done
		vcvt.f32.s32 \freg, \freg
7:
		.endm
		.macro numeric op
		.ifnc \op,div
		cmp r1, #tag_int
		cmpeq r3, #tag_int
		\op\()eq r0, r0, r2
		beq 8f
		.endif
		.ifdef floating_point
		number s0, r0, r1
		number s1, r2, r3
		v\op\().f32 s0, s0, s1
		vmov r0, s0
		mov r1, #tag_float
		canonical_nan
		.else
		b .Larm_done
		.endif
8:
		.endm
		.macro bitwise op
		integers
		\op r0, r0, r2
		.endm

		.macro binary name, body:vararg
		.irp form,VK,KV,VV
.Larm_\name\form:
		operands \form
		\body
		result cost_\name\form
		.endr
		.endm
		binary ADD, numeric add
		binary SUB, numeric sub
		binary MUL, numeric mul
		.ifdef floating_point
		binary DIV, numeric div
		.endif
		.ifdef cost_IDIVVK
		binary IDIV, divide IDIV
		binary MOD, divide MOD
		.endif
		binary BAND, bitwise and
		binary BOR, bitwise orr
		binary BXOR, bitwise eor
		binary SHL, shift lsl, lsr
		binary SHR, shift lsr, lsl
		.purgem binary
		.purgem bitwise
		.purgem numeric
		.purgem number
		.purgem shift
		.purgem divide
		.purgem integers
)"
