import { ValueTag } from '../../../machine/ts/machine/cpu/value';
import type { Memory } from '../../../machine/ts/machine/memory/memory';
import type { ExecutionDomainId } from '../../../machine/ts/spec/blua32/execution_domain';
import { CART_ROM_BASE, RAM_BASE, RAM_REFERENCE_MASK } from '../../../machine/ts/spec/bmsx/memory_map';
import {
	BLUA32_FUNCTION_NUM_PARAMS_OFFSET, BLUA32_FUNCTION_MAX_STACK_OFFSET, BLUA32_FUNCTION_FLAGS_OFFSET,
	BLUA32_FUNCTION_CAPTURE_COUNT_OFFSET, BLUA32_FUNCTION_CAPTURE_TABLE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_SIGNATURE_ADDRESS_OFFSET, BLUA32_FUNCTION_ENVIRONMENT_TYPE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_SOURCE_ID_OFFSET,
} from '../../../machine/ts/spec/blua32/image_format';
import { StockMetadata } from './stock_metadata';

export type FunctionEntry = { codeAddress: number; numParams: number; maxStack: number; flags: number };
export type FunctionPrototype = FunctionEntry & {
	functionAddress: number;
	captureTableAddress: number;
	captureCount: number;
	signatureAddress: number;
	environmentTypeAddress: number;
	sourceId: number;
	executionDomainId: ExecutionDomainId | null;
};

export const CLOSURE_TYPE_ID = 8;
export const CLOSURE_COUNT_WORD = 12;
export const CLOSURE_PROTOTYPE_ADDRESS = 16;
export const CLOSURE_CODE_ADDRESS = 20;
export const CLOSURE_CAPTURE_WORDS = 24;

export function recordAddress(memory: Memory, reference: number): number {
	const offset = reference & RAM_REFERENCE_MASK;
	return memory.readRamRecordByte(offset) === ValueTag.Closure ? RAM_BASE + offset : 0;
}
export function executionDomain(functionAddress: number): ExecutionDomainId | null {
	const raw = functionAddress & 0x3fffffff;
	return raw < RAM_BASE ? -1 : raw < CART_ROM_BASE ? null : (functionAddress >>> 31) as 0 | 1;
}
export function captureCount(memory: Memory, address: number): number {
	return memory.readRamRecordWord(address + CLOSURE_COUNT_WORD);
}
export function closureRecordBytes(memory: Memory, address: number): number {
	return new StockMetadata(memory).word(memory.readRamRecordWord(address + CLOSURE_TYPE_ID) + 4);
}

/** ROM and resident Functions share one immutable Function48 record.
 * Resident metadata remains alive through the closure's ordinary owner capture. */
export function readStockClosureBinding(memory: Memory, address: number): FunctionPrototype {
	const metadata = new StockMetadata(memory);
	const fn = memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
	return {
		functionAddress: fn, executionDomainId: executionDomain(fn),
		codeAddress: memory.readRamRecordWord(address + CLOSURE_CODE_ADDRESS),
		numParams: metadata.word(fn + BLUA32_FUNCTION_NUM_PARAMS_OFFSET),
		maxStack: metadata.word(fn + BLUA32_FUNCTION_MAX_STACK_OFFSET),
		flags: metadata.word(fn + BLUA32_FUNCTION_FLAGS_OFFSET),
		captureTableAddress: metadata.reference(fn, fn + BLUA32_FUNCTION_CAPTURE_TABLE_ADDRESS_OFFSET),
		captureCount: metadata.word(fn + BLUA32_FUNCTION_CAPTURE_COUNT_OFFSET),
		signatureAddress: metadata.reference(fn, fn + BLUA32_FUNCTION_SIGNATURE_ADDRESS_OFFSET),
		environmentTypeAddress: metadata.reference(fn, fn + BLUA32_FUNCTION_ENVIRONMENT_TYPE_ADDRESS_OFFSET),
		sourceId: metadata.word(fn + BLUA32_FUNCTION_SOURCE_ID_OFFSET),
	};
}
