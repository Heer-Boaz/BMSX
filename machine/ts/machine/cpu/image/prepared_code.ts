import type { FunctionEntry } from '../frames/closure';
import { RAM_BASE, RAM_RECORD_WORD_MASK } from '../../../spec/bmsx/memory_map';
import * as Upvalue from '../frames/upvalue';
import type { GcHeap } from '../heap/gc_heap';
import { LuaExecutionError } from '../errors';
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { ValueTag, valueTag, valuePayload } from '../../../spec/blua32/value';
import { INSTRUCTION_BYTES } from '../../../spec/blua32/instruction_format';
import { readLE32 } from '../../../common/endian';
import {
	BLUA32_FUNCTION_RECORD_SIZE, BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET,
	BLUA32_FUNCTION_CONSTANT_BASE_OFFSET, BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET,
	BLUA32_FUNCTION_NUM_PARAMS_OFFSET, BLUA32_FUNCTION_MAX_STACK_OFFSET, BLUA32_FUNCTION_FLAGS_OFFSET,
} from '../../../spec/blua32/image_format';
import { DispatchOp, createPreparedCode, type Blua32ExecutionImage, type PreparedCode } from './execution_image';

/** Prepared code of a published ROM function; its words are prepared on first dispatch. */
export function romCode(image: Blua32ExecutionImage, address: number): PreparedCode | null {
	const directory = image.romFunctions, records = directory.records;
	const offset = (address - directory.tableAddress) >>> 0;
	if (offset >= records.length) return null;
	const index = offset / BLUA32_FUNCTION_RECORD_SIZE;
	const existing = directory.prototypes[index];
	if (existing !== null) return existing;
	const firstPc = readLE32(records, offset + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
	const start = readLE32(records, offset + BLUA32_FUNCTION_CONSTANT_BASE_OFFSET);
	const count = readLE32(records, offset + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET);
	const code = createPreparedCode(address, firstPc, firstPc + readLE32(records, offset + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET),
		readLE32(records, offset + BLUA32_FUNCTION_NUM_PARAMS_OFFSET), readLE32(records, offset + BLUA32_FUNCTION_MAX_STACK_OFFSET),
		readLE32(records, offset + BLUA32_FUNCTION_FLAGS_OFFSET), start, count, image.constSlots.subarray(2 * start, 2 * (start + count)), 0,
		directory.textBytes, directory.textByteOffset + firstPc - directory.textAddress);
	directory.prototypes[index] = code;
	return code;
}

/**
 * Prepared code of a latched RAM function. Its words stay writable: the
 * write watch sends a store to them to invalidateMappedWords.
 */
export function ramCode(heap: GcHeap, image: Blua32ExecutionImage, functionAddress: number, entry: Readonly<FunctionEntry>, poolCell: number): PreparedCode {
	const memory = heap.memory;
	const { constantBase, constantCount } = entry;
	const { codeAddress, codeByteCount, numParams, maxStack, flags } = entry, endPc = codeAddress + codeByteCount;
	let list = image.ramCode.get(functionAddress);
	if (list !== undefined) {
		for (const code of list) if (code.firstPc === codeAddress && code.endPc === endPc
			&& code.numParams === numParams && code.maxStack === maxStack && code.flags === flags
			&& code.constantBase === constantBase && code.constantCount === constantCount && code.poolCell === poolCell) return code;
	} else image.ramCode.set(functionAddress, list = []);
	const offset = codeAddress - RAM_BASE;
	let start = 0;
	if (constantCount) {
		if (!poolCell) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const owner = Upvalue.load(memory, poolCell);
		if (valueTag(owner) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const pool = valuePayload(owner);
		if (constantBase + constantCount > heap.tables.arrayCapacity(pool)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		start = ((heap.tables.arrayAddress(pool) & RAM_RECORD_WORD_MASK) >>> 2) + 2 * constantBase;
	}
	const code = createPreparedCode(functionAddress, codeAddress, endPc, numParams, maxStack, flags,
		constantBase, constantCount, memory.ramWords.subarray(start, start + 2 * constantCount), poolCell, memory.ramData(), offset);
	memory.ramWriteWatches().armCodeRange(offset, codeByteCount);
	list.push(code);
	return code;
}

/** Words [first, end) of a function changed or must select their dispatch again. */
function refreshCodeWords(code: PreparedCode, first: number, end: number): void {
	code.words.fill(DispatchOp.Refresh, first, end);
}

export function refreshAllCode(image: Blua32ExecutionImage): void {
	for (const code of image.romFunctions.prototypes) if (code !== null) refreshCodeWords(code, 0, code.words.length);
	for (const list of image.ramCode.values()) for (const code of list) refreshCodeWords(code, 0, code.words.length);
}

/** RAM bytes [address, end) changed: prepare overlapping RAM code again. */
export function invalidateRamCode(images: readonly (Blua32ExecutionImage | null)[], address: number, end: number): void {
	for (const image of images) {
		if (image === null) continue;
		for (const list of image.ramCode.values()) for (const code of list) {
			if (code.firstPc >= end || code.endPc <= address) continue;
			const first = (Math.max(address, code.firstPc) - code.firstPc) >>> 2;
			const last = (Math.min(end, code.endPc) - code.firstPc + INSTRUCTION_BYTES - 1) >>> 2;
			refreshCodeWords(code, first, last);
		}
	}
}
