import { ValueTag, valuePayload, valueTag, type Value } from '../../../spec/blua32/value';
import { GC_OBJECT_PREFIX, GC_RECORD_LINK } from '../heap/gc_object';
import { CART_ROM_BASE, RAM_RECORD_WORD_MASK } from '../../../spec/bmsx/memory_map';
import type { Memory } from '../../memory/memory';
import {
	BLUA32_PROTO_FLAGS_OFFSET, BLUA32_PROTO_FRAMESIZE_OFFSET, BLUA32_PROTO_K_OFFSET, BLUA32_PROTO_NUMPARAMS_OFFSET,
	BLUA32_PROTO_SIZE, BLUA32_PROTO_SIZEBC_OFFSET, BLUA32_PROTO_SIZEKGC_OFFSET, BLUA32_PROTO_SIZEPT_OFFSET, BLUA32_PROTO_SIZEUV_OFFSET,
	BLUA32_PROTO_UV_OFFSET, BLUA32_PROTO_VARARG,
} from '../../../spec/blua32/image_format';
import { CART_EXECUTION_DOMAIN_ID, SYSTEM_EXECUTION_DOMAIN_ID, type ExecutionDomainId } from '../../../spec/blua32/execution_domain';

// lj_obj.h GCproto, read in place. A function names its prototype by the
// guest address of bc[0] (GCfuncL.pc): the header lies BLUA32_PROTO_SIZE
// below it, in ROM or in the heap alike. `bytes` and `words` are Memory's
// guestBytes and guestWords.
export function protoNumParams(bytes: Uint8Array, pc: number): number { return bytes[pc - BLUA32_PROTO_SIZE + BLUA32_PROTO_NUMPARAMS_OFFSET]; }
export function protoFrameSize(bytes: Uint8Array, pc: number): number { return bytes[pc - BLUA32_PROTO_SIZE + BLUA32_PROTO_FRAMESIZE_OFFSET]; }
export function protoFlags(bytes: Uint8Array, pc: number): number { return bytes[pc - BLUA32_PROTO_SIZE + BLUA32_PROTO_FLAGS_OFFSET]; }
export function protoVararg(bytes: Uint8Array, pc: number): boolean { return (protoFlags(bytes, pc) & BLUA32_PROTO_VARARG) !== 0; }
export function protoSizeUv(bytes: Uint8Array, pc: number): number { return bytes[pc - BLUA32_PROTO_SIZE + BLUA32_PROTO_SIZEUV_OFFSET]; }
export function protoSizeBc(words: Uint32Array, pc: number): number { return words[(pc - BLUA32_PROTO_SIZE + BLUA32_PROTO_SIZEBC_OFFSET) >>> 2]; }
export function protoSizeKgc(words: Uint32Array, pc: number): number { return words[(pc - BLUA32_PROTO_SIZE + BLUA32_PROTO_SIZEKGC_OFFSET) >>> 2]; }
export function protoSizePt(words: Uint32Array, pc: number): number { return words[(pc - BLUA32_PROTO_SIZE + BLUA32_PROTO_SIZEPT_OFFSET) >>> 2]; }
// KBASE as a word index: kgc entry i is word k - 1 - i, kn Value i the words k + 2i (payload) and k + 2i + 1 (tag).
export function protoK(words: Uint32Array, pc: number): number { return words[(pc - BLUA32_PROTO_SIZE + BLUA32_PROTO_K_OFFSET) >>> 2] >>> 2; }
// The guest address of the upvalue list (u16 records).
export function protoUv(words: Uint32Array, pc: number): number { return words[(pc - BLUA32_PROTO_SIZE + BLUA32_PROTO_UV_OFFSET) >>> 2]; }

// lj_obj.h GCfuncL: header, upvalue count, pc, then the upvalue references.
const CLOSURE_COUNT_BEFORE = GC_OBJECT_PREFIX;
export const CLOSURE_PC = 8;
export const CLOSURE_CAPTURE_WORDS = 12;
export function closureRecordBytes(captures: number): number {
	return CLOSURE_CAPTURE_WORDS + 4 * captures;
}

export function closurePc(memory: Memory, address: number): number {
	return memory.readRamRecordWord(address + CLOSURE_PC);
}
export function captureCount(memory: Memory, address: number): number {
	return memory.readRamRecordWord(address - CLOSURE_COUNT_BEFORE);
}
export function captureAddress(memory: Memory, address: number, index: number): number {
	return memory.readRamRecordWord(address + CLOSURE_CAPTURE_WORDS + index * 4);
}
export function setCaptureAddress(memory: Memory, address: number, index: number, reference: number): void {
	memory.writeRamRecordWord(address + CLOSURE_CAPTURE_WORDS + index * 4, reference);
}
export function initializeRecord(memory: Memory, address: number, pc: number, white: number, count: number): void {
	memory.writeRamRecordWord(address, ValueTag.Closure | (white << 8));
	memory.writeRamRecordWord(address + GC_RECORD_LINK, 0);
	memory.writeRamRecordWord(address - CLOSURE_COUNT_BEFORE, count);
	memory.writeRamRecordWord(address + CLOSURE_PC, pc);
	// Emergency collection may trace the closure before the last cell is bound.
	if (count) {
		const slots = (address + CLOSURE_CAPTURE_WORDS) & RAM_RECORD_WORD_MASK;
		memory.ramData().fill(0, slots, slots + count * 4);
		memory.invalidateRamWrite(slots, count * 4);
	}
}

// A Lua function value is a Closure record in RAM or a RomFunction: the pc of
// a ROM prototype without upvalues.
export function functionPc(memory: Memory, tag: ValueTag, word: number): number {
	return tag === ValueTag.RomFunction ? word : closurePc(memory, word);
}
export function functionValuePc(memory: Memory, value: Value): number {
	return functionPc(memory, valueTag(value), valuePayload(value));
}
export function functionCaptureCount(memory: Memory, tag: ValueTag, word: number): number {
	return tag === ValueTag.RomFunction ? 0 : captureCount(memory, word);
}
// Code executes in the domain of the memory it lies in: cart ROM is the
// cart's, system ROM and compiled code in RAM the system's.
export function pcDomain(pc: number): ExecutionDomainId {
	return pc >= CART_ROM_BASE ? CART_EXECUTION_DOMAIN_ID : SYSTEM_EXECUTION_DOMAIN_ID;
}
