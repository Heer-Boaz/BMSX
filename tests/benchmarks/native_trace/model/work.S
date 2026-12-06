/* gem5 ARM m5 work-item ABI. The two uint64_t arguments are zero at the calls. */
.syntax unified
.arm
.text
.macro work name, op
.global \name
.type \name, %function
\name:
	.inst 0xee000110 | (\op << 16)
	bx lr
.size \name, . - \name
.endm
work bmsx_model_begin, 0x5a
work bmsx_model_end, 0x5b
.section .note.GNU-stack,"",%progbits
