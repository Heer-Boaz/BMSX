import {
	INSTRUCTION_BYTES,
	INSTRUCTION_JUMP_BIAS,
	MAX_FUNCTION_SLOTS,
	MAX_INSTRUCTION_C,
	MAX_INSTRUCTION_D,
	MAX_INSTRUCTION_SD,
	MIN_INSTRUCTION_SD,
} from '../../../machine/ts/spec/blua32/instruction_format';
import { BLUA32_MAX_UPVALUES, BLUA32_UV_IMMUTABLE, BLUA32_UV_LOCAL } from '../../../machine/ts/spec/blua32/image_format';
import { BC_ARITH_COUNT, TNEW_ARRAY_BITS, TNEW_ARRAY_MAX } from '../../../machine/ts/spec/blua32/bytecode';
import { BC_NAMES } from '../lua/opcode_metadata';
import { ValueTag } from '../../../machine/ts/spec/blua32/value';

// The BIOS compiler's view of the instruction set: every opcode of
// bytecode.ts as op_<name>, and the operand limits.
export const BLUA32_FIRMWARE_MODULE_SOURCE = [
	'module<const>',
	'',
	'return {',
	`\tinstruction_bytes = ${INSTRUCTION_BYTES},`,
	`\tjump_bias = ${INSTRUCTION_JUMP_BIAS},`,
	`\tmax_function_slots = ${MAX_FUNCTION_SLOTS},`,
	`\tmax_short_operand = ${MAX_INSTRUCTION_C},`,
	`\tmin_signed_d = ${MIN_INSTRUCTION_SD},`,
	`\tmax_signed_d = ${MAX_INSTRUCTION_SD},`,
	`\tmax_d = ${MAX_INSTRUCTION_D},`,
	`\tarithmetic_kind_stride = ${BC_ARITH_COUNT},`,
	`\ttnew_array_bits = ${TNEW_ARRAY_BITS},`,
	`\ttnew_array_max = ${TNEW_ARRAY_MAX},`,
	`\tmax_upvalues = ${BLUA32_MAX_UPVALUES},`,
	`\tuv_local = 0x${BLUA32_UV_LOCAL.toString(16)},`,
	`\tuv_immutable = 0x${BLUA32_UV_IMMUTABLE.toString(16)},`,
	`\tpri_nil = ${ValueTag.Nil},`,
	`\tpri_false = ${ValueTag.False},`,
	`\tpri_true = ${ValueTag.True},`,
	...BC_NAMES.map((name, bc) => `\top_${name.toLowerCase()} = ${bc},`),
	'}',
	'',
].join('\n');
