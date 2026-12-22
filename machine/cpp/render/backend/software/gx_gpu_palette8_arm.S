// Raw, unmasked CLUT8 span on a single texture row. The drawing area
// clips X to one VRAM row. A zero palette word leaves the pixel alone.
// r0 indices, r1 palette, r2 destination, r3 pixel count, stack U and dU.
.syntax unified
.arch armv7-a
.fpu neon
.thumb
.text

.macro next_u reg
	ubfx	\reg, ip, #12, #8
	add	ip, lr
.endm

.p2align 4
.global bmsx_gx_palette8_span
.hidden bmsx_gx_palette8_span
.type bmsx_gx_palette8_span, %function
.thumb_func
bmsx_gx_palette8_span:
	push	{r4-r11, lr}
	ldrd	ip, lr, [sp, #36]
	subs	r3, #8
	blo	.Ltail
	next_u	r4
	next_u	r5
	next_u	r6
	next_u	r7

.Lblock:
	// Issue independent byte loads before the dependent palette loads.
	ldrb	r4, [r0, r4]
	next_u	r8
	ldrb	r5, [r0, r5]
	next_u	r9
	ldrb	r6, [r0, r6]
	next_u	r10
	ldrb	r7, [r0, r7]
	next_u	r11
	ldrb	r8, [r0, r8]
	ldrb	r9, [r0, r9]
	ldrb	r10, [r0, r10]
	ldrb	r11, [r0, r11]

	ldrh	r4, [r1, r4, lsl #1]
	ldrh	r5, [r1, r5, lsl #1]
	ldrh	r6, [r1, r6, lsl #1]
	ldrh	r7, [r1, r7, lsl #1]
	ldrh	r8, [r1, r8, lsl #1]
	orr	r4, r4, r5, lsl #16
	ldrh	r9, [r1, r9, lsl #1]
	orr	r6, r6, r7, lsl #16
	ldrh	r10, [r1, r10, lsl #1]
	vmov	d0, r4, r6
	ldrh	r11, [r1, r11, lsl #1]
	orr	r8, r8, r9, lsl #16
	orr	r10, r10, r11, lsl #16
	vmov	d1, r8, r10

	// Prepare the next four coordinates during mask reduction. No
	// speculative texture reads, including at the end of the span.
	vceq.i16 q1, q0, #0
	next_u	r4
	vmovn.i16 d4, q1
	next_u	r5
	next_u	r6
	next_u	r7
	vmov	r8, r9, d4
	orrs	r8, r9
	beq	.Lstore
	vld1.16	{q2}, [r2]
	vbit	q0, q2, q1
.Lstore:
	vst1.16	{q0}, [r2]!
	subs	r3, #8
	bhs	.Lblock

	sub	ip, ip, lr, lsl #2
.Ltail:
	adds	r3, #8
	beq	.Ldone
.Lpixel:
	next_u	r4
	ldrb	r4, [r0, r4]
	ldrh	r4, [r1, r4, lsl #1]
	cmp	r4, #0
	it	ne
	strhne	r4, [r2]
	adds	r2, #2
	subs	r3, #1
	bne	.Lpixel
.Ldone:
	pop	{r4-r11, pc}
.size bmsx_gx_palette8_span, .-bmsx_gx_palette8_span
.section .note.GNU-stack,"",%progbits
