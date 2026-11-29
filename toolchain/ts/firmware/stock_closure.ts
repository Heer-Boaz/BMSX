import { ValueTag } from '../../../machine/ts/machine/cpu/value';
import { readLE32 } from '../../../machine/ts/common/endian';
import type { Memory, MemoryByteView } from '../../../machine/ts/machine/memory/memory';
import type { ExecutionDomainId } from '../../../machine/ts/spec/blua32/execution_domain';
import { RAM_BASE, RAM_REFERENCE_MASK } from '../../../machine/ts/spec/bmsx/memory_map';
import {
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_NUM_PARAMS_OFFSET, BLUA32_FUNCTION_MAX_STACK_OFFSET, BLUA32_FUNCTION_FLAGS_OFFSET, BLUA32_FUNCTION_RECORD_SIZE, BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET,
	BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET,
} from '../../../machine/ts/spec/blua32/image_format';

export type FunctionEntry = {
	codeAddress: number;
	numParams: number;
	maxStack: number;
	flags: number;
};

export type FunctionPrototype = FunctionEntry & {
	functionAddress: number;
	upvalueTableAddress: number;
	recordUpvalueCount: number;
	executionDomainId: ExecutionDomainId;
};

export const CLOSURE_BINDING_FLAGS = 2;
export const CLOSURE_BINDING_DOMAIN_MASK = 3;
export const CLOSURE_LATCHED_PROTOTYPE = 8;
const CLOSURE_COUNT_HIGH_BYTE = 3;
export const CLOSURE_COUNT_WORD = 4;
export const CLOSURE_COUNT_SHIFT = 19;
export const CLOSURE_COUNT_LOW_BITS = 32 - CLOSURE_COUNT_SHIFT;
export const CLOSURE_PROTOTYPE_ADDRESS = 8;
export const CLOSURE_CAPTURE_WORDS = 12;
const CLOSURE_LATCHED_PROTOTYPE_BYTES = 6 * 4;

export function recordAddress(memory: Memory, reference: number): number {
	const offset = reference & RAM_REFERENCE_MASK;
	return memory.readRamRecordByte(offset) === ValueTag.Closure ? RAM_BASE + offset : 0;
}

export function closureRecordBytes(captures: number, latched = false): number {
	return CLOSURE_CAPTURE_WORDS + 4 * captures + (latched ? CLOSURE_LATCHED_PROTOTYPE_BYTES : 0);
}

export function executionDomain(flags: number): ExecutionDomainId {
	const bank = flags & CLOSURE_BINDING_DOMAIN_MASK;
	return (bank >= 2 ? 1 : bank - 1) as ExecutionDomainId;
}
export function captureCount(memory: Memory, address: number): number {
	const low = memory.readRamRecordWord(address + CLOSURE_COUNT_WORD) >>> CLOSURE_COUNT_SHIFT;
	const high = memory.readRamRecordByte(address + CLOSURE_COUNT_HIGH_BYTE) & 0x7f;
	return low | (high << CLOSURE_COUNT_LOW_BITS);
}
export function captureAddress(memory: Memory, address: number, index: number): number {
	return memory.readRamRecordWord(address + CLOSURE_CAPTURE_WORDS + index * 4);
}
function readLatchedEntry(memory: Memory, address: number, target: FunctionEntry): number {
	const tail = address + CLOSURE_CAPTURE_WORDS + captureCount(memory, address) * 4;
	target.codeAddress = memory.readRamRecordWord(tail);
	target.numParams = memory.readRamRecordWord(tail + 4);
	target.maxStack = memory.readRamRecordWord(tail + 8);
	target.flags = memory.readRamRecordWord(tail + 12);
	return tail;
}

// Inspect firmware-owned records without selecting a CPU execution image.
export function readStockClosureBinding(memory: Memory, address: number): FunctionPrototype {
	const flags = memory.readRamRecordByte(address + CLOSURE_BINDING_FLAGS);
	const target: FunctionPrototype = {
		functionAddress: memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS),
		executionDomainId: executionDomain(flags),
		codeAddress: 0, numParams: 0, maxStack: 0, flags: 0, upvalueTableAddress: 0, recordUpvalueCount: 0,
	};
	if ((flags & CLOSURE_LATCHED_PROTOTYPE) !== 0) {
		const tail = readLatchedEntry(memory, address, target);
		target.upvalueTableAddress = memory.readRamRecordWord(tail + 16);
		target.recordUpvalueCount = memory.readRamRecordWord(tail + 20);
	} else {
		const recordView: MemoryByteView = { bytes: memory.ramData(), byteOffset: 0, byteLength: 0 };
		if (!memory.bindRomByteView(target.functionAddress, BLUA32_FUNCTION_RECORD_SIZE, target.executionDomainId === 1 ? 1 : 0, recordView)) return target;
		const { bytes, byteOffset } = recordView;
		target.codeAddress = readLE32(bytes, byteOffset + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
		target.numParams = readLE32(bytes, byteOffset + BLUA32_FUNCTION_NUM_PARAMS_OFFSET);
		target.maxStack = readLE32(bytes, byteOffset + BLUA32_FUNCTION_MAX_STACK_OFFSET);
		target.flags = readLE32(bytes, byteOffset + BLUA32_FUNCTION_FLAGS_OFFSET);
		target.upvalueTableAddress = readLE32(bytes, byteOffset + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET);
		target.recordUpvalueCount = readLE32(bytes, byteOffset + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET);
	}
	return target;
}
