.syntax unified
.arch armv7-a
.fpu neon
.thumb
.text

// gpu_neon shaded texture setup. One call for the triangle; a row is
// indivisible even when it exceeds the normal 64-block batch. The C++ flush
// consumes a complete batch, preserving the gradient registers d8-d15.
// r0 software, r1 queue, r2 spans, r3 VRAM word mask
// q0 direct X, pitch, window AND X, window AND Y
.hidden bmsx_gx_flush_blocks
.p2align 4
.Llanes:
	.word	0, 1, 2, 3

.macro setup_gouraud name, indexed
.p2align 4
.global \name
.hidden \name
.type \name, %function
.thumb_func
\name:
	push	{r4-r11, ip, lr}
	vpush	{d8-d15}
	mov	r4, r0
	add	r5, r1, #8192		// queue.count at +4
	mov	r6, r2			// left, right, y
	add	r7, r2, #3072		// UVRG origins
	add	r8, r7, #8192		// B origins
	add	r2, r8, #2048		// UVRG dx, B dx, solid, count
	mov	r11, r3
	vmovn.u32 d10, q0
	vld1.32	{d8,d9}, [r2:128]!
	ldr	r10, [r5, #4]
	vld1.32	{d11[]}, [r2]
	ldr	r9, [r2, #8]
	// GX keeps bits 12..19. Align them once to bits 16..23 so VADDHN
	// can both advance four pixels and extract the second half.
	vshl.i32 q4, q4, #4
	vshl.i32 d11, d11, #4
	vshl.i32 q6, q4, #2		// packed UVRG dx4
	vshl.i32 q7, q4, #3		// packed UVRG dx8
.Lbatch\@:
	adr	lr, .Llanes
	sub	r0, r5, #8192
	vld1.32	{d30,d31}, [lr:128]
	vdup.8	d18, d10[4]
	vdup.8	d19, d10[6]
.if !\indexed
	vdup.16	q10, d10[0]
	vdup.16	d22, d10[1]
.endif
	vshl.u32 d23, d11, d31		// lane indices 2,3 give B dx4, dx8
	add	r0, r0, r10, lsl #6
.Lspan\@:
	ldrh	r2, [r6]
	ldrh	r3, [r6, #2]
	cmp	r2, r3
	beq	.Lnext\@
	bic	r1, r2, #7
	sub	ip, r3, r1
	add	ip, #7
	lsr	ip, #3
	add	r10, ip
	cmp	r10, #64
	bls	.Lstart\@
	cmp	r10, ip
	bne	.Lflush\@
.Lstart\@:
	// The span producer has already applied aligned X to all five origins.
	vld1.32	{d24,d25}, [r7:128]
	ldrh	lr, [r6, #4]
	vld1.32	{d16[],d17[]}, [r8]
	vshl.i32 q12, q12, #4
	add	r1, r1, lr, lsl #10
	and	r1, r11
	vshl.i32 q8, q8, #4
	vdup.32	q0, d24[0]
	and	r2, #7
	vdup.32	q1, d24[1]
	mov	lr, #1
	vdup.32	q2, d25[0]
	lsl	r2, lr, r2
	vdup.32	q3, d25[1]
	subs	r2, #1
	rsb	r3, r3, #0
	vmla.i32 q0, q15, d8[0]
	and	r3, #7
	vmla.i32 q1, q15, d8[1]
	mov	lr, #255
	vmla.i32 q2, q15, d9[0]
	lsr	r3, lr, r3
	vmla.i32 q3, q15, d9[1]
	eor	r3, #255
	vmla.i32 q8, q15, d11[0]
.if \indexed
	mov	lr, #32
.endif
.Lblock\@:
	// UV. The same scratch vector supplies each replicated delta in turn.
	vshrn.i32 d24, q0, #16
	vdup.32	q14, d12[0]
	vshrn.i32 d26, q1, #16
	vaddhn.i32 d25, q0, q14
	vdup.32	q14, d12[1]
	subs	ip, #1
	vaddhn.i32 d27, q1, q14
	vdup.32	q14, d14[0]
	vmovn.i16 d24, q12
	vadd.i32 q0, q0, q14
	vmovn.i16 d25, q13
	vdup.32	q14, d14[1]
	vand	q12, q12, q9
	vadd.i32 q1, q1, q14
	it	eq
	orreq	r2, r3
.if \indexed
	// Interleave the 4-bit tile coordinates with their in-tile offsets.
	vmov	d26, d24
	vsli.8	d24, d25, #4
	vsri.8	d25, d26, #4
	vst2.8	{d24,d25}, [r0:128], lr
.else
	// RGB555 pages wrap horizontally. A latched overlapping page has
	// 256 words per row, a physical page has 1024.
	vaddw.u8 q14, q10, d24
	vmovl.u8 q13, d25
	vbic.i16 q14, #0xfc00
	vmull.u16 q12, d26, d22
	vmull.u16 q13, d27, d22
	vaddw.u16 q12, q12, d28
	vaddw.u16 q13, q13, d29
	vst1.32	{d24-d27}, [r0:128]!
.endif
	// RGB plus coverage and target fill the second half of the cache line.
	vshrn.i32 d24, q2, #16
	vdup.32	q14, d13[0]
	vshrn.i32 d26, q3, #16
	vaddhn.i32 d25, q2, q14
	vdup.32	q14, d13[1]
	vmovn.i16 d24, q12
	vaddhn.i32 d27, q3, q14
	vdup.32	q14, d23[0]
	vmovn.i16 d25, q13
	vshrn.i32 d26, q8, #16
	vaddhn.i32 d27, q8, q14
	vdup.32	q14, d15[0]
	vmovn.i16 d26, q13
	vadd.i32 q2, q2, q14
	vdup.32	q14, d15[1]
	vmov	d27, r2, r1
	vadd.i32 q3, q3, q14
	mov	r2, #0
	vdup.32	q14, d23[1]
	add	r1, #8
	vst1.32	{d24-d27}, [r0:128]!
	vadd.i32 q8, q8, q14
	bne	.Lblock\@
.Lnext\@:
	add	r6, #6
	add	r7, #16
	add	r8, #4
	subs	r9, #1
	bne	.Lspan\@
	str	r10, [r5, #4]
	vpop	{d8-d15}
	pop	{r4-r11, ip, pc}
.Lflush\@:
	sub	r10, ip
	sub	r0, r5, #8192
	str	r10, [r5, #4]
	mov	r1, r4
	bl	bmsx_gx_flush_blocks
	mov	r10, #0
	b	.Lbatch\@
.size \name, .-\name
.endm

setup_gouraud bmsx_gx_setup_indexed, 1
setup_gouraud bmsx_gx_setup_direct, 0

// Texture the packed addresses of each 64-byte GX block in place. Cortex-A7
// has no vector gather: keep all eight addresses in integer registers until
// the CLUT4 table lookup or the four paired RGB555 stores.
// r0 blocks, r1 block count, r2 page, r3 palette (indexed modes)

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
