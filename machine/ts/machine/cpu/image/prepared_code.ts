import type { FunctionEntry } from '../frames/closure';
import { RAM_BASE } from '../../../spec/bmsx/memory_map';
import type { Memory } from '../../memory/memory';
import { INSTRUCTION_BYTES } from '../../../spec/blua32/instruction_format';
import { BLUA32_FUNCTION_RECORD_SIZE } from '../../../spec/blua32/image_format';
import { DispatchOp, createPreparedCode, RomFunctionLane, type Blua32ExecutionImage, type PreparedCode } from './execution_image';

/** Prepared code of a published ROM function; its words are prepared on first dispatch. */
export function romCode(image: Blua32ExecutionImage, lane: number): PreparedCode {
	const directory = image.romFunctions, index = lane / RomFunctionLane.Count;
	const existing = directory.prepared[index];
	if (existing !== null) return existing;
	const v = directory.versions, firstPc = v[lane + RomFunctionLane.FirstPc];
	const code = createPreparedCode(directory.tableAddress + index * BLUA32_FUNCTION_RECORD_SIZE,
		firstPc, v[lane + RomFunctionLane.EndPc], v[lane + RomFunctionLane.NumParams], v[lane + RomFunctionLane.MaxStack],
		v[lane + RomFunctionLane.Flags], v[lane + RomFunctionLane.ConstantBase], v[lane + RomFunctionLane.ConstantCount], lane,
		directory.textBytes, directory.textByteOffset + firstPc - directory.textAddress);
	directory.prepared[index] = code;
	return code;
}

/**
 * Prepared code of a latched RAM function. Its words stay writable: the
 * write watch sends a store to them to invalidateMappedWords.
 */
export function ramCode(memory: Memory, image: Blua32ExecutionImage, functionAddress: number, entry: Readonly<FunctionEntry>): PreparedCode {
	const { codeAddress, codeByteCount, numParams, maxStack, flags } = entry, endPc = codeAddress + codeByteCount;
	let list = image.ramCode.get(functionAddress);
	if (list !== undefined) {
		for (const code of list) if (code.firstPc === codeAddress && code.endPc === endPc
			&& code.numParams === numParams && code.maxStack === maxStack && code.flags === flags) return code;
	} else image.ramCode.set(functionAddress, list = []);
	const offset = codeAddress - RAM_BASE;
	// Latched RAM functions have no function-local constant table.
	const code = createPreparedCode(functionAddress, codeAddress, endPc, numParams, maxStack, flags, 0, 0, -1, memory.ramData(), offset);
	memory.ramWriteWatches().armCodeRange(offset, codeByteCount);
	list.push(code);
	return code;
}

/** Words [first, end) of a function changed or must select their dispatch again. */
function refreshCodeWords(code: PreparedCode, first: number, end: number): void {
	code.words.fill(DispatchOp.Refresh, first, end);
}

export function refreshAllCode(image: Blua32ExecutionImage): void {
	for (const code of image.romFunctions.prepared) if (code !== null) refreshCodeWords(code, 0, code.words.length);
	for (const list of image.ramCode.values()) for (const code of list) refreshCodeWords(code, 0, code.words.length);
}

/** RAM bytes [address, end) changed: prepare overlapping RAM code again, and a fused predecessor. */
export function invalidateRamCode(images: readonly (Blua32ExecutionImage | null)[], address: number, end: number): void {
	for (const image of images) {
		if (image === null) continue;
		for (const list of image.ramCode.values()) for (const code of list) {
			if (code.firstPc >= end || code.endPc <= address) continue;
			const first = Math.max(0, ((Math.max(address, code.firstPc) - code.firstPc) >>> 2) - 1);
			const last = (Math.min(end, code.endPc) - code.firstPc + INSTRUCTION_BYTES - 1) >>> 2;
			refreshCodeWords(code, first, last);
		}
	}
}
