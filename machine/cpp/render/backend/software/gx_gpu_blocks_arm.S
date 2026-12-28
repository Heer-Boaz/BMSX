// Texture the packed addresses of each 64-byte GX block in place. Cortex-A7
// has no vector gather: keep all eight addresses in integer registers until
// the CLUT4 table lookup or the four paired RGB555 stores.
//
// r0 blocks, r1 block count, r2 page, r3 palette (indexed modes)
.syntax unified
.arch armv7-a
.fpu neon
.thumb
.text

// Each word holds two tile offsets. Even lanes stay in r4-r7, odd in r8-r11.
.macro index_lanes
	ldm	r0, {r4-r7}
	lsr	r8, r4, #16
	lsr	r9, r5, #16
	lsr	r10, r6, #16
	lsr	r11, r7, #16
	uxth	r4, r4
	uxth	r5, r5
	uxth	r6, r6
	uxth	r7, r7
	ldrb	r8, [r2, r8]
	ldrb	r9, [r2, r9]
	ldrb	r10, [r2, r10]
	ldrb	r11, [r2, r11]
	ldrb	r4, [r2, r4]
	ldrb	r5, [r2, r5]
	ldrb	r6, [r2, r6]
	ldrb	r7, [r2, r7]
.endm

// Gather from a halfword table after the addresses have all been issued.
.macro fetch_words table, sequential
	ldrh	r8, [\table, r8, lsl #1]
	ldrh	r4, [\table, r4, lsl #1]
	ldrh	r9, [\table, r9, lsl #1]
	ldrh	r5, [\table, r5, lsl #1]
	ldrh	r10, [\table, r10, lsl #1]
	ldrh	r6, [\table, r6, lsl #1]
	ldrh	r11, [\table, r11, lsl #1]
	ldrh	r7, [\table, r7, lsl #1]
.if \sequential
	orr	r4, r4, r5, lsl #16
	orr	r5, r6, r7, lsl #16
	orr	r6, r8, r9, lsl #16
	orr	r7, r10, r11, lsl #16
.else
	orr	r4, r4, r8, lsl #16
	orr	r5, r5, r9, lsl #16
	orr	r6, r6, r10, lsl #16
	orr	r7, r7, r11, lsl #16
.endif
	stm	r0, {r4-r7}
.endm

.p2align 4
.global bmsx_gx_texture4
.hidden bmsx_gx_texture4
.type bmsx_gx_texture4, %function
.thumb_func
bmsx_gx_texture4:
	push	{r4-r11}
	vld2.8	{d0-d3}, [r3]
	mov	ip, #64
.Lclut4:
	index_lanes
	orr	r4, r4, r8, lsl #8
	orr	r5, r5, r9, lsl #8
	orr	r6, r6, r10, lsl #8
	orr	r7, r7, r11, lsl #8
	orr	r4, r4, r5, lsl #16
	orr	r6, r6, r7, lsl #16
	vmov	d4, r4, r6
	subs	r1, #1
	vtbl.8	d6, {d0, d1}, d4
	vtbl.8	d7, {d2, d3}, d4
	vst2.8	{d6, d7}, [r0:128], ip
	bne	.Lclut4
	pop	{r4-r11}
	bx	lr
.size bmsx_gx_texture4, .-bmsx_gx_texture4

.p2align 4
.global bmsx_gx_texture8
.hidden bmsx_gx_texture8
.type bmsx_gx_texture8, %function
.thumb_func
bmsx_gx_texture8:
	push	{r4-r11}
.Lclut8:
	index_lanes
	fetch_words r3, 0
	add	r0, #64
	subs	r1, #1
	bne	.Lclut8
	pop	{r4-r11}
	bx	lr
.size bmsx_gx_texture8, .-bmsx_gx_texture8

// A single integer load gets all eight word offsets directly from setup.
.p2align 4
.global bmsx_gx_texture16
.hidden bmsx_gx_texture16
.type bmsx_gx_texture16, %function
.thumb_func
bmsx_gx_texture16:
	push	{r4-r11}
.Ldirect:
	ldm	r0, {r4-r11}
	fetch_words r2, 1
	add	r0, #64
	subs	r1, #1
	bne	.Ldirect
	pop	{r4-r11}
	bx	lr
.size bmsx_gx_texture16, .-bmsx_gx_texture16

// r2 points to the CLUT and r3 to the first block's eight palette indices.
// Read the two index words before writing RGB555 back into the sample plane.
.p2align 4
.global bmsx_gx_sprite8
.hidden bmsx_gx_sprite8
.type bmsx_gx_sprite8, %function
.thumb_func
bmsx_gx_sprite8:
	push	{r4-r11}
.Lsprite8:
	ldrd	r4, r6, [r3]
	add	r3, #64
	uxtb	r8, r4, ror #8
	uxtb	r10, r6, ror #8
	uxtb	r5, r4, ror #16
	uxtb	r7, r6, ror #16
	uxtb	r9, r4, ror #24
	uxtb	r11, r6, ror #24
	uxtb	r4, r4
	uxtb	r6, r6
	fetch_words r2, 0
	add	r0, #64
	subs	r1, #1
	bne	.Lsprite8
	pop	{r4-r11}
	bx	lr
.size bmsx_gx_sprite8, .-bmsx_gx_sprite8

.section .note.GNU-stack,"",%progbits
