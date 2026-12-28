// PCSX-ReARMed's BGR555 -> RGB565 stream, with the green MSB repeated
// instead of leaving bit 5 clear. Process one Cortex-A7 cache line per
// iteration. Source X and the second span of a wrap can be halfword aligned.
.syntax unified
.arch armv7-a
.fpu neon
.thumb
.text

.macro pack_tail src, dst, mask
	vshr.u16	\dst, \src, #4
	vsli.16	\dst, \src, #11
	vadd.i16	\src, \src, \src
	vsri.16	\dst, \src, #11
	vbit	\dst, \src, \mask
.endm

// r0 destination, r1 source, r2 width, r3 rows.
// r4/r5 step from just past the last word to the next row.
.p2align 4
.global gxGpuPackRgb565
.hidden gxGpuPackRgb565
.type gxGpuPackRgb565, %function
.thumb_func
gxGpuPackRgb565:
	pld	[r1]
	push	{r4-r6, lr}
	ldr	r4, [sp, #16]
	ldr	r5, [sp, #20]
	movw	r6, #0x07c0
	vdup.16	q15, r6
	add	r4, r2
	sub	r5, r2
.Lrow:
	subs	r6, r2, #32
	blo	.Ltail
	it	ne
	pldne	[r1, #64]
.Lbulk:
	// C: another full block follows. HI: the block after it has data.
	subs	r6, #32
	it	hi
	pldhi	[r1, #128]
	vld1.16	{d0-d3}, [r1]!
	vld1.16	{d4-d7}, [r1]!
	// Put G[4] in bit 5 and insert red in bits 15:11.
	vshr.u16	q8, q0, #4
	vshr.u16	q9, q1, #4
	vshr.u16	q10, q2, #4
	vshr.u16	q11, q3, #4
	vsli.16	q8, q0, #11
	vsli.16	q9, q1, #11
	vsli.16	q10, q2, #11
	vsli.16	q11, q3, #11
	// Discard the mask, align green, and move blue to bits 4:0.
	vadd.i16	q0, q0, q0
	vadd.i16	q1, q1, q1
	vadd.i16	q2, q2, q2
	vadd.i16	q3, q3, q3
	vsri.16	q8, q0, #11
	vsri.16	q9, q1, #11
	vsri.16	q10, q2, #11
	vsri.16	q11, q3, #11
	vbit	q8, q0, q15
	vbit	q9, q1, q15
	vbit	q10, q2, q15
	vbit	q11, q3, q15
	vst1.16	{d16-d19}, [r0]!
	vst1.16	{d20-d23}, [r0]!
	bhs	.Lbulk
.Ltail:
	adds	r6, #32
	beq	.Lnext
	subs	r6, #8
	blo	.Lfour
.Leight:
	vld1.16	{d0-d1}, [r1]!
	pack_tail q0, q8, q15
	vst1.16	{d16-d17}, [r0]!
	subs	r6, #8
	bhs	.Leight
.Lfour:
	tst	r6, #4
	beq	.Lsingles
	vld1.16	{d0}, [r1]!
	pack_tail d0, d16, d30
	vst1.16	{d16}, [r0]!
.Lsingles:
	ands	r6, #3
	beq	.Lnext
.Lone:
	vld1.16	{d0[]}, [r1]!
	pack_tail d0, d16, d30
	vst1.16	{d16[0]}, [r0]!
	subs	r6, #1
	bne	.Lone
.Lnext:
	subs	r3, #1
	beq	.Ldone
	sub	r0, r0, r4, lsl #1
	add	r1, r1, r5, lsl #1
	pld	[r1]
	b	.Lrow
.Ldone:
	pop	{r4-r6, pc}
.size gxGpuPackRgb565, .-gxGpuPackRgb565
.section .note.GNU-stack,"",%progbits
