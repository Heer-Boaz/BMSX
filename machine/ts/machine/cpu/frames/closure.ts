import { ValueTag, valuePayload, valueTag, type Value } from '../../../spec/blua32/value';
import { GC_OBJECT_PREFIX, GC_RECORD_LINK } from '../heap/gc_object';
import { CART_ROM_BASE, RAM_RECORD_WORD_MASK } from '../../../spec/bmsx/memory_map';
import type { Memory } from '../../memory/memory';
import { readLE32 } from '../../../common/endian';
import { romFunctionOffset, readFunctionRecord, type Blua32RomFunctionDirectory } from '../image/execution_image';
import { CART_EXECUTION_DOMAIN_ID, SYSTEM_EXECUTION_DOMAIN_ID, type ExecutionDomainId } from '../../../spec/blua32/execution_domain';

export type FunctionEntry = {
	codeAddress: number;
	codeByteCount: number;
	numParams: number;
	maxStack: number;
	flags: number;
	constantBase: number;
	constantCount: number;
};

// The final capture owns the dense, immutable K array of a RAM chunk.
// It stays a regular GC edge even when a child is its sole remaining user.
export type LatchedEntry = FunctionEntry & { poolCell: number };

export type FunctionPrototype = FunctionEntry & {
	functionAddress: number;
	upvalueTableAddress: number;
	recordUpvalueCount: number;
	executionDomainId: ExecutionDomainId;
};

export const CLOSURE_BINDING_FLAGS = 2;
export const CLOSURE_BINDING_DOMAIN_MASK = 3;
export const CLOSURE_LATCHED_PROTOTYPE = 8;
const CLOSURE_COUNT_BEFORE = GC_OBJECT_PREFIX;
export const CLOSURE_PROTOTYPE_ADDRESS = 8;
export const CLOSURE_CAPTURE_WORDS = 12;
const CLOSURE_LATCHED_PROTOTYPE_BYTES = 9 * 4;
export function closureRecordBytes(captures: number, latched = false): number {
	return CLOSURE_CAPTURE_WORDS + 4 * captures + (latched ? CLOSURE_LATCHED_PROTOTYPE_BYTES : 0);
}

export function domainBits(domain: ExecutionDomainId): number {
	return domain + 1;
}

export function executionDomain(flags: number): ExecutionDomainId {
	const bank = flags & CLOSURE_BINDING_DOMAIN_MASK;
	return (bank >= 2 ? 1 : bank - 1) as ExecutionDomainId;
}
// The closure's function record: a frame's function, never stored per frame.
/** The closure's execution domain: a frame's domain, never stored per frame (C++ ClosureRecord::domain). */
export function domain(memory: Memory, address: number): ExecutionDomainId {
	return executionDomain(memory.readRamRecordByte(address + CLOSURE_BINDING_FLAGS));
}
// A Lua function value is a Closure record in RAM or a RomFunction: the published record of a
// function without captures (C++ closure.h functionDomain).
/** A RomFunction runs in the domain of the ROM its record lies in. */
export function romFunctionDomain(record: number): ExecutionDomainId {
	return record >= CART_ROM_BASE ? CART_EXECUTION_DOMAIN_ID : SYSTEM_EXECUTION_DOMAIN_ID;
}
export function functionDomain(memory: Memory, tag: ValueTag, word: number): ExecutionDomainId {
	return tag === ValueTag.RomFunction ? romFunctionDomain(word) : domain(memory, word);
}
export function functionPrototype(memory: Memory, tag: ValueTag, word: number): number {
	return tag === ValueTag.RomFunction ? word : prototypeAddress(memory, word);
}
/** The function record of a Lua function value (host inspection). */
export function functionValuePrototype(memory: Memory, value: Value): number {
	return functionPrototype(memory, valueTag(value), valuePayload(value));
}
export function functionValueDomain(memory: Memory, value: Value): ExecutionDomainId {
	return functionDomain(memory, valueTag(value), valuePayload(value));
}
export function functionCaptureCount(memory: Memory, tag: ValueTag, word: number): number {
	return tag === ValueTag.RomFunction ? 0 : captureCount(memory, word);
}
export function prototypeAddress(memory: Memory, address: number): number {
	return memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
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
export function initializeRecord(memory: Memory, address: number, prototype: Readonly<FunctionPrototype>, white: number, count: number, latched: boolean): void {
	const flags = domainBits(prototype.executionDomainId) | (latched ? CLOSURE_LATCHED_PROTOTYPE : 0);
	memory.writeRamRecordWord(address, ValueTag.Closure | (white << 8) | (flags << 16));
	memory.writeRamRecordWord(address + GC_RECORD_LINK, 0);
	memory.writeRamRecordWord(address - CLOSURE_COUNT_BEFORE, count);
	writePrototypeWords(memory, address, prototype, latched, count);
	// Emergency collection may trace the closure before the last cell is bound.
	if (count) {
		const slots = (address + CLOSURE_CAPTURE_WORDS) & RAM_RECORD_WORD_MASK;
		memory.ramData().fill(0, slots, slots + count * 4);
		memory.invalidateRamWrite(slots, count * 4);
	}
}
function writePrototypeWords(memory: Memory, address: number, prototype: Readonly<FunctionPrototype>, latched: boolean, count: number): void {
	memory.writeRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS, prototype.functionAddress);
	if (latched) {
		const tail = address + CLOSURE_CAPTURE_WORDS + count * 4;
		memory.writeRamRecordWord(tail, prototype.codeAddress);
		memory.writeRamRecordWord(tail + 4, prototype.numParams);
		memory.writeRamRecordWord(tail + 8, prototype.maxStack);
		memory.writeRamRecordWord(tail + 12, prototype.flags);
		memory.writeRamRecordWord(tail + 16, prototype.upvalueTableAddress);
		memory.writeRamRecordWord(tail + 20, prototype.recordUpvalueCount);
		memory.writeRamRecordWord(tail + 24, prototype.codeByteCount);
		memory.writeRamRecordWord(tail + 28, prototype.constantBase);
		memory.writeRamRecordWord(tail + 32, prototype.constantCount);
	}
}
function readEntryTail(memory: Memory, tail: number, target: FunctionEntry): void {
	target.codeAddress = memory.readRamRecordWord(tail);
	target.numParams = memory.readRamRecordByte(tail + 4);
	target.maxStack = memory.readRamRecordByte(tail + 8);
	target.flags = memory.readRamRecordWord(tail + 12);
	target.codeByteCount = memory.readRamRecordWord(tail + 24);
	target.constantBase = memory.readRamRecordWord(tail + 28);
	target.constantCount = memory.readRamRecordWord(tail + 32);
}

export function readLatchedEntry(memory: Memory, address: number, target: LatchedEntry): void {
	const count = captureCount(memory, address);
	readEntryTail(memory, address + CLOSURE_CAPTURE_WORDS + count * 4, target);
	target.poolCell = target.constantCount && count ? captureAddress(memory, address, count - 1) : 0;
}

// Inspection also consumes the upvalue descriptor words.
export function readBinding(memory: Memory, address: number, flags: number, directory: Blua32RomFunctionDirectory, target: FunctionPrototype): void {
	target.functionAddress = memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
	target.executionDomainId = executionDomain(flags);
	if ((flags & CLOSURE_LATCHED_PROTOTYPE) !== 0) {
		const tail = address + CLOSURE_CAPTURE_WORDS + captureCount(memory, address) * 4;
		readEntryTail(memory, tail, target);
		target.upvalueTableAddress = memory.readRamRecordWord(tail + 16);
		target.recordUpvalueCount = memory.readRamRecordWord(tail + 20);
		return;
	}
	readFunctionRecord(directory.records, romFunctionOffset(directory, target.functionAddress),
		readLE32(directory.pcs, target.functionAddress - directory.tableAddress), target);
}
