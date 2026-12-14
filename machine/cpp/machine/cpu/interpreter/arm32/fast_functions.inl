R"(
		// vm_arm.dasc .ffunc_1 / fff_restv. A fixed unary call with
		// one result needs neither a link nor result adjustment. r0:r1
		// is the argument, r10 the callee slot, r11 the combined debit.
		// No debit or writes before a transfer to the runtime.
		.macro ffunc name
.Larm_ff_\name:
		mov r11, #cost_ff_\name
		.endm
		ffunc Abs
		b .Larm_math_ABS
		ffunc Floor
		b .Larm_math_FLOOR
		ffunc Ceil
		b .Larm_math_CEIL
		ffunc Round
		b .Larm_math_ROUND
		ffunc RawLen
		b .Larm_string_length

		ffunc Type
		ldr ip, [r8, #run_typeNames]
		uxtb r1, r1
		ldr r0, [ip, r1, lsl #2]
		mov r1, #tag_string
		b .Larm_restv
		ffunc ToInteger
		cmp r1, #tag_int
		bne .Larm_done
		b .Larm_restv
		ffunc NumberType
		cmp r1, #tag_int
		movweq r0, #name_integer
		beq 1f
		cmp r1, #tag_float
		bne .Larm_resnil
		movw r0, #name_float
1:		mov r1, #tag_string
		b .Larm_restv
		ffunc AsString
		cmp r1, #tag_string
		beq .Larm_restv
.Larm_resnil:
		mov r0, #0
		mov r1, #0
.Larm_restv:
		result r11
		.purgem result
		.purgem ffunc

.Larm_non_lua:
		cmp ip, #tag_builtin
		bne .Larm_done
		movw ip, #0x0202
		cmp ip, lr, lsr #16
		bne .Larm_done
		ldr r2, [r8, #run_capacity]
		add ip, r10, #1
		cmp ip, r2
		bhs .Larm_done
		adr ip, .Larm_ff_row
		ldr r2, [ip, r0, lsl #2]
		ldrd r0, [r11, #8]
		add pc, ip, r2

		.macro ff_slot name
		.ifdef .Larm_ff_\name
		.word .Larm_ff_\name - .Larm_ff_row
		.else
		.word .Larm_done - .Larm_ff_row
		.endif
		.endm
.Larm_ff_row:
)"
#define BUILTIN(name, cycles) "ff_slot " #name "\n"
#include "spec/blua32/builtin_list.inl"
#undef BUILTIN
R"(
		.purgem ff_slot
)"
