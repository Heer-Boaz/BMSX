// PCSX-ReARMed gpu_neon-style four-row span setup. Q32 edge pairs
// and GX Q12 interpolants stay in registers for the entire loop.
//
// q8/q9/q10   left/right/lower at (y,y+stride)
// q11/q12/q13 two-row increments for those pairs
// d0/d1/d2    left/right/Y interleaved by vst3
// d3          four-row Y stride
// d8/d9       drawing-area X bounds
// d12/d13/d14 accumulated coverage / bottom / middle
// q14/q15/q5  UVRG origin, vertical and horizontal Q12 increments
// d15         B increments (horizontal, vertical)
.syntax unified
.arch armv7-a
.fpu neon
.thumb
.text

// (x, step) -> (x, x + step), (2 * step, 2 * step)
.macro start_edge low, high, dlo, dhi
	vadd.i64	\dlo, \high, \high
	vadd.i64	\high, \low, \high
	vmov	\dhi, \dlo
.endm

// q2 holds the four aligned X offsets. Prepare two sets of four attributes
// at once so their multiply-adds and stores don't depend on each other.
.macro attribute_pair x
	vmul.i32	q3, q5, \x[0]
	vmul.i32	q0, q5, \x[1]
	vadd.i32	q3, q3, q14
	vadd.i32	q14, q14, q15
	vst1.32	{q3}, [r5:128]!
	vadd.i32	q0, q0, q14
	vadd.i32	q14, q14, q15
	vst1.32	{q0}, [r5:128]!
.endm

.macro spans4 alternate, interpolate
.p2align 3
.Lrows\@:
	vshrn.s64	d4, q8, #32
	vshrn.s64	d6, q9, #32
	vadd.i64	q8, q8, q11
	vadd.i64	q9, q9, q12
	vshrn.s64	d5, q8, #32
	vshrn.s64	d7, q9, #32
	vadd.i64	q8, q8, q11
	vadd.i64	q9, q9, q12
	vmovn.i32	d0, q2
	vmovn.i32	d1, q3
.ifnb \alternate
	vshrn.s64	d4, q10, #32
	vadd.i64	q10, q10, q13
	vcge.u16	d6, d2, d14
	vshrn.s64	d5, q10, #32
	vadd.i64	q10, q10, q13
	vmovn.i32	d7, q2
	vbit	\alternate, d7, d6
.endif
	vmax.s16	d0, d0, d8
	vmax.s16	d1, d1, d8
	vmin.s16	d0, d0, d9
	vmin.s16	d1, d1, d9
	// Count only physical rows, not lanes past the exclusive bottom.
	vclt.u16	d7, d2, d13
	vsub.i16	d6, d1, d0
	vst3.16	{d0-d2}, [r0]!
	vand	d6, d6, d7
	vorr	d12, d12, d6
.if \interpolate
	// The consumer starts at the aligned eight-word VRAM block.
	vbic.i16	d0, #7
	vmovl.u16	q2, d0
	attribute_pair d4
	attribute_pair d5
	vmovl.u16	q3, d2
	vdup.32	q0, r7
	vmla.i32	q0, q3, d15[1]
	vmla.i32	q0, q2, d15[0]
	vst1.32	{q0}, [r6:128]!
.endif
	subs	r4, #4
	vadd.i16	d2, d2, d3
	bhi	.Lrows\@
	b	.Lend
.endm

.p2align 3
.Llanes:
	.short 0, 1, 2, 3

// r0 spans, r1 TriangleEdges, r2 TrianglePlanes (null for flat),
// r3 LowerEdge. Return nonzero if any physical row covers a pixel.
.p2align 4
.global bmsx_gx_setup_spans
.hidden bmsx_gx_setup_spans
.type bmsx_gx_setup_spans, %function
.thumb_func
bmsx_gx_setup_spans:
	push	{r4-r7}
	vpush	{d8-d15}
	vld1.64	{d16-d19}, [r1:64]
	// firstX, lastX, y, bottom, stride follow the three edge records.
	ldr	r4, [r1, #48]
	ldr	r5, [r1, #52]
	ldr	r6, [r1, #56]
	ldr	r7, [r1, #60]
	ldr	r12, [r1, #64]
	vdup.16	d8, r4
	vdup.16	d9, r5
	vdup.16	d2, r6
	vdup.16	d13, r7
	vdup.16	d3, r12
	adr	r7, .Llanes
	vld1.16	{d4}, [r7:64]
	start_edge d16, d17, d22, d23
	start_edge d18, d19, d24, d25
	vmla.i16	d2, d4, d3
	vmov.i32	d12, #0
	vshl.i16	d3, d3, #2
	cmp	r3, #0
	beq	.Lactive
	ldr	r5, [r1, #68]
	vldr	d20, [r1, #32]
	vldr	d21, [r1, #40]
	vdup.16	d14, r5
	start_edge d20, d21, d26, d27
.Lactive:
	// spans.dx, then blueDx, solid and count.
	add	r1, r0, #13312
	ldr	r4, [r1, #24]
	cmp	r2, #0
	beq	.Lsolid
	// Combine the UV and RGB origins and the two vertical slopes.
	vldr	d28, [r2]
	vldr	d29, [r2, #24]
	vldr	d30, [r2, #16]
	vldr	d31, [r2, #48]
	vdup.32	q2, r6
	vdup.32	q3, r12
	ldr	r7, [r2, #32]
	ldr	r12, [r2, #56]
	vmla.i32	q14, q15, q2
	vmul.i32	q15, q15, q3
	vld1.32	{q5}, [r1:128]
	ldr	r2, [r1, #16]
	vmov	d15, r2, r12
	// 512 interleaved edge triples, 512 UVRG vectors, then B.
	add	r5, r0, #3072
	add	r6, r5, #8192
	cmp	r3, #1
	beq	.Lleft
	bhi	.Lright
	spans4 , 1
.Lleft:
	spans4 d0, 1
.Lright:
	spans4 d1, 1
.Lsolid:
	cmp	r3, #1
	beq	.LsolidLeft
	bhi	.LsolidRight
	spans4 , 0
.LsolidLeft:
	spans4 d0, 0
.LsolidRight:
	spans4 d1, 0
.Lend:
	vmov	r0, r1, d12
	vpop	{d8-d15}
	orr	r0, r1
	pop	{r4-r7}
	bx	lr
.size bmsx_gx_setup_spans, .-bmsx_gx_setup_spans
.section .note.GNU-stack,"",%progbits
