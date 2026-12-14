R"(
		// The data bus, not the private record port. The exposed RAM
		// range ends at the live heap floor. Resolve a complete access or
		// leave it unissued for the bus (including faults and MMIO).
		.macro address width
		lsr r11, lr, #24
		lsl r11, r11, #3
		ldrd r0, [r9, r11]
		ubfx r2, lr, #16, #8
		cmp r1, #tag_int
		bne .Larm_done
		add r0, r0, r2, lsl #2
		.if \width > 1
		tst r0, #((\width - 1) & 3)
		bne .Larm_done
		.endif
		.endm

		.macro load name, width, tag
.Larm_\name:
		address \width
		cmp r0, #ram_base
		blo 1f
		cmp r0, #cart_base
		bhs 2f
		ldr r1, [r8, #run_ramEnd]
		ldr ip, [r8, #run_ram]
		sub r1, r1, #\width
		cmp r0, r1
		bhi .Larm_done
		sub r0, r0, #ram_base
		b 4f
1:		cmp r0, #bios_size
		bhs .Larm_done
		ldr r2, [r8, #run_bios]
		b 3f
2:		ldr r2, [r8, #run_cart]
		sub r0, r0, #cart_base
3:		ldr r1, [r2, #span_length]
		ldr ip, [r2, #span_data]
		add r2, r0, #\width
		cmp r2, r1
		bhi .Larm_done
4:		.if \width == 8
		// F64 is two word transfers, only word-aligned. The ROM
		// owner's host byte span itself need not be double aligned.
		add ip, ip, r0
		ldr r0, [ip]
		ldr r1, [ip, #4]
		vmov d0, r0, r1
		vcvt.f32.f64 s0, d0
		vmov r0, s0
		lsl ip, r0, #1
		cmp ip, #0xff000000
		movhi r0, #(float_nan >> 22)
		lslhi r0, r0, #22
		.elseif \width == 4
		ldr r0, [ip, r0]
		.elseif \width == 2
		ldrh r0, [ip, r0]
		.else
		ldrb r0, [ip, r0]
		.endif
		mov r1, #\tag
		lsl r10, r10, #3
		strd r0, [r9, r10]
		ins_next cost_\name
		.endm

		.macro store name, width, fp=0
.Larm_\name:
		address \width
		ldr r1, [r8, #run_ramEnd]
		cmp r0, #ram_base
		blo .Larm_done
		sub r1, r1, #\width
		cmp r0, r1
		bhi .Larm_done
		sub r0, r0, #ram_base
		// A nonzero watch group means code or a clean rewind page.
		// The C++ store must see the first write, never a partial one.
		ldr ip, [r8, #run_watches]
		lsr r1, r0, #page_shift
		ldr r2, [ip, r1, lsl #2]
		.if \width == 8
		add r3, r0, #4
		cmp r1, r3, lsr #page_shift
		bne .Larm_done
		.endif
		cmp r2, #0
		bne .Larm_done
		ldr r1, [r8, #run_capacity]
		cmp r10, r1
		bhs .Larm_done
		lsl r10, r10, #3
		ldrd r2, [r9, r10]
		ldr ip, [r8, #run_ram]
		.if \fp
		cmp r3, #tag_float
		beq 1f
		.endif
		cmp r3, #tag_int
		bne .Larm_done
		.if \width == 8
		vmov s0, r2
		vcvt.f64.s32 d0, s0
		b 2f
1:		vmov s0, r2
		vcvt.f64.f32 d0, s0
2:		add ip, ip, r0
		vstr d0, [ip]
		.elseif \width == 4
		.if \fp
		.ifdef floating_point
		vmov s0, r2
		vcvt.f32.s32 s0, s0
		vmov r2, s0
		.else
		b .Larm_done
		.endif
		.endif
1:		str r2, [ip, r0]
		.elseif \width == 2
		strh r2, [ip, r0]
		.else
		strb r2, [ip, r0]
		.endif
		ins_next cost_\name
		.endm
		load LDW, 4, tag_int
		load LDU8, 1, tag_int
		load LDU16, 2, tag_int
		load LDU32, 4, tag_int
		load LDF32, 4, tag_float
		store STW, 4
		store STU8, 1
		store STU16, 2
		store STU32, 4
		store STF32, 4, 1
		.ifdef floating_point
		load LDF64, 8, tag_float
		store STF64, 8, 1
		.endif
		.purgem load
		.purgem store
		.purgem address
)"
