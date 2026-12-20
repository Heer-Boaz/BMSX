import {
	INSTRUCTION_BYTES,
	INSTRUCTION_JUMP_BIAS,
	MAX_FUNCTION_SLOTS,
	MAX_INSTRUCTION_C,
	MAX_INSTRUCTION_D,
	MAX_INSTRUCTION_SD,
	MIN_INSTRUCTION_SD,
} from 'bmsx-spec/blua32/instruction_format';
import { BLUA32_MAX_UPVALUES, BLUA32_UV_IMMUTABLE, BLUA32_UV_LOCAL } from 'bmsx-spec/blua32/image_format';
import { PRIMITIVE_STRUCT_TYPES } from '../lua/static/struct_types';
import { memoryStoreKind } from '../lua/memory_access_syntax';
import { BC_LOAD_FIRST, BC_STORE_FIRST, BC_ARITH_COUNT, TNEW_ARRAY_BITS, TNEW_ARRAY_MAX } from 'bmsx-spec/blua32/bytecode';
import { BC_NAMES } from '../lua/opcode_metadata';
import { ValueTag } from 'bmsx-spec/blua32/value';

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
	'\tpointer_types = {',
	...Array.from(PRIMITIVE_STRUCT_TYPES, ([name, type]) => {
		if (type.access.kind !== 'memory') return '';
		const kind = type.access.memoryKind;
		return `\t\t${name} = { shift = ${Math.log2(type.size)}, load = ${BC_LOAD_FIRST + kind}, store = ${BC_STORE_FIRST + memoryStoreKind(kind)} },`;
	}),
	'\t},',
	...BC_NAMES.map((name, bc) => `\top_${name.toLowerCase()} = ${bc},`),
	'}',
	'',
].join('\n');
