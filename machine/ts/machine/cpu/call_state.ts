import type { Thread } from './thread';
import { CLOSURE_CAPTURE_WORDS, captureCount } from './closure';
import type { Blua32ExecutionImage, DecodedInstructionPage } from './execution_image';
import { ValueSlots } from './value_slots';

import { writeLE32 } from '../../common/endian';
import { RAM_RECORD_WORD_MASK } from '../../spec/bmsx/memory_map';
import type { Memory } from '../memory/memory';
import type { GcHeap } from './gc_heap';
import { SYSTEM_EXECUTION_DOMAIN_ID, type ExecutionDomainId } from '../../spec/blua32/execution_domain';
import { MAX_EXT_REGISTER_BC } from '../../spec/blua32/instruction_format';
import { decodeValueCount, encodeFixedValueCount } from '../../spec/blua32/opcode';

export const enum ProtectedCallKind {
	PCall,
	XPCallBody,
	XPCallHandler,
	CloseJump,
	CloseUnwind,
	CloseThread,
	ClosingSlot,
}

export const enum FrameField { Function = 0, CallSite = 4, Protected = 8, Flags = 12, Pc = 16, VarargBase = 20, VarargCount = 24, ReturnBase = 28, ReturnCount = 32, Top = 36, Closure = 40, StackBase = 44, StackCapacity = 48 }
export type FrameExecutionTarget = { domain: ExecutionDomainId; functionAddress: number; pc: number };
export const FRAME_CONTROL_BYTES = 52;
export const CALL_RESULT_EXTEND_TOP = 0x80000000;
// Non-slot result destinations for truth continuations of EQ/LT/LE.
export const CONCAT_RESULT_BASE = 1 << 29;
export const PREDICATE_RESULT_BASE = 1 << 30;
export const SINGLE_CALL_RESULT = CALL_RESULT_EXTEND_TOP | encodeFixedValueCount(1);
// Only a metamethod with an unread concat prefix uses these placement words.
export function concatResultBase(dest: number, first: number): number { return CONCAT_RESULT_BASE | (dest << 15) | first; }
export function concatResultWord(unread: number, wide: boolean): number { return SINGLE_CALL_RESULT | (unread << 16) | (wide ? 0x8000 : 0); }
export const DISCARD_CALL_RESULT = CALL_RESULT_EXTEND_TOP | encodeFixedValueCount(0);
export function selectedCallResultCount(word: number, available: number): number {
	return decodeValueCount(word & MAX_EXT_REGISTER_BC, available);
}
export const FRAME_COMPLETION = 1;
export const FRAME_EXCEPTION = 2;
export const FRAME_NMI = 4;
const FRAME_BANK_CART = 1 << 3;
const FRAME_BANK_SECOND = 1 << 4;
const FRAME_BANK_MASK = FRAME_BANK_CART | FRAME_BANK_SECOND;
const FRAME_EXTEND_RESULT_TOP = 1 << 5;

export function frameExecutionBank(flags: number): ExecutionDomainId {
	return (flags & FRAME_BANK_CART) === 0 ? SYSTEM_EXECUTION_DOMAIN_ID : ((flags & FRAME_BANK_SECOND) >>> 4) as ExecutionDomainId;
}
function frameBankWord(domain: ExecutionDomainId): number {
	return domain === SYSTEM_EXECUTION_DOMAIN_ID ? 0 : FRAME_BANK_CART | (domain << 4);
}

export class CallFrame {
	public next: CallFrame | null = null;
	public readonly registers = new ValueSlots(0);
	public executionImage: Blua32ExecutionImage = null!;
	public decodedPage: DecodedInstructionPage | null = null;
	/** Host translation admission for the next PC, not checkpoint state. */
	public compilationEntry = true;
	public hotCallEntry = false;
	public get stackBase(): number { return this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.StackBase); }
	public get stackCapacity(): number { return this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.StackCapacity); }
	public controlOffset = 0;

	public readonly controlMemory: Memory;
	public constructor(public readonly thread: Thread, public previous: CallFrame | null, heap: GcHeap) {
		this.controlMemory = heap.memory;
	}

	public get savedExecutionBank(): ExecutionDomainId {
		const flags = this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Flags);
		return frameExecutionBank(flags);
	}
	public set savedExecutionBank(domain: ExecutionDomainId) {
		const bank = frameBankWord(domain);
		const address = this.controlOffset + FrameField.Flags;
		this.controlMemory.writeRamRecordWord(address, (this.controlMemory.readRamRecordWord(address) & ~FRAME_BANK_MASK) | bank);
	}

	public bindControl(offset: number): void { this.controlOffset = offset & RAM_RECORD_WORD_MASK; }
	public initializeControl(fn: number, pc: number, callSite: number, completion: boolean, domain: ExecutionDomainId,
		varargBase: number, varargCount: number, returnBase: number, returnCount: number, top: number, closureAddress: number, base: number, capacity: number): void {
		this.hotCallEntry = true;
		const memory = this.controlMemory, ram = memory.ramData(), offset = this.controlOffset;
		writeLE32(ram, offset + FrameField.Function, fn);
		writeLE32(ram, offset + FrameField.CallSite, callSite);
		writeLE32(ram, offset + FrameField.Protected, -1);
		const bank = frameBankWord(domain);
		const placement = (returnCount & CALL_RESULT_EXTEND_TOP) !== 0 ? FRAME_EXTEND_RESULT_TOP : 0;
		writeLE32(ram, offset + FrameField.Flags, bank | placement | (completion ? FRAME_COMPLETION : 0));
		writeLE32(ram, offset + FrameField.Pc, pc);
		writeLE32(ram, offset + FrameField.VarargBase, varargBase);
		writeLE32(ram, offset + FrameField.VarargCount, varargCount);
		writeLE32(ram, offset + FrameField.ReturnBase, returnBase);
		writeLE32(ram, offset + FrameField.ReturnCount, returnCount & ~CALL_RESULT_EXTEND_TOP);
		writeLE32(ram, offset + FrameField.Top, top);
		writeLE32(ram, offset + FrameField.Closure, closureAddress);
		writeLE32(ram, offset + FrameField.StackBase, base);
		writeLE32(ram, offset + FrameField.StackCapacity, capacity);
		this.registers.rebind(this.thread.stackRegisters, base, capacity);
		memory.invalidateRamWrite(offset, FRAME_CONTROL_BYTES);
	}
	public growRegisterWindow(capacity: number): void {
		const memory = this.controlMemory, address = this.controlOffset + FrameField.StackCapacity;
		writeLE32(memory.ramData(), address, capacity);
		const base = this.stackBase;
		this.registers.rebind(this.thread.stackRegisters, base, capacity);
		if (this === this.thread.currentFrame) this.thread.stackTop = base + capacity;
		memory.invalidateRamWrite(address, 4);
	}
	public get closureAddress(): number { return this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Closure); }
	public set closureAddress(address: number) { this.controlMemory.writeRamRecordWord(this.controlOffset + FrameField.Closure, address); }
	public get closure(): number { return this.closureAddress; }
	public get captureCount(): number { return captureCount(this.controlMemory, this.closureAddress); }
	public captureAddress(index: number): number {
		return this.controlMemory.readRamRecordWord(this.closureAddress + CLOSURE_CAPTURE_WORDS + index * 4);
	}
	public get varargBase(): number { return this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.VarargBase); }
	public get varargCount(): number { return this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.VarargCount); }
	public get returnBase(): number { return this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.ReturnBase); }
	public get returnCount(): number {
		const count = this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.ReturnCount);
		const flags = this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Flags);
		return (flags & FRAME_EXTEND_RESULT_TOP) !== 0 ? count | CALL_RESULT_EXTEND_TOP : count;
	}
	public setCallResultTop(end: number, word: number): void {
		if ((word & CALL_RESULT_EXTEND_TOP) === 0 || end > this.top) this.top = end;
	}
	public get top(): number { return this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Top); }
	public set top(word: number) {
		this.controlMemory.writeRamRecordWord(this.controlOffset + FrameField.Top, word);
	}
	public get pc(): number { return this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Pc); }
	public set pc(word: number) { this.controlMemory.writeRamRecordWord(this.controlOffset + FrameField.Pc, word); }
	public get functionAddress(): number { return this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Function); }
	public set functionAddress(word: number) { this.controlMemory.writeRamRecordWord(this.controlOffset + FrameField.Function, word); }
	public get callSitePc(): number { return this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.CallSite); }
	public set callSitePc(word: number) { this.controlMemory.writeRamRecordWord(this.controlOffset + FrameField.CallSite, word); }
	public get protectedContinuationIndex(): number { return this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Protected) | 0; }
	public set protectedContinuationIndex(word: number) { this.controlMemory.writeRamRecordWord(this.controlOffset + FrameField.Protected, word); }
	public get returnToCompletionLatch(): boolean {
		return (this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Flags) & FRAME_COMPLETION) !== 0;
	}
	public get isExceptionFrame(): boolean {
		return (this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Flags) & FRAME_EXCEPTION) !== 0;
	}
	public get isNonMaskableExceptionFrame(): boolean {
		return (this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Flags) & FRAME_NMI) !== 0;
	}
	public enterException(nmi: boolean): void {
		const memory = this.controlMemory, address = this.controlOffset + FrameField.Flags;
		memory.writeRamRecordWord(address, memory.readRamRecordWord(address) | (FRAME_EXCEPTION | (nmi ? FRAME_NMI : 0)));
	}
}

export const enum ProtectedField { Flags = 0, Caller = 4, Base = 8, Wanted = 12, ValueWord = 16 }
export const PROTECTED_CALL_BYTES = 20;
// Low byte: call kind and, only while running an xpcall handler, its nesting depth.
export const PROTECTED_HANDLER_SHIFT = 3;
export const PROTECTED_CALL_KIND_MASK = (1 << PROTECTED_HANDLER_SHIFT) - 1;
export const MAX_MESSAGE_HANDLER_DEPTH = 0xff >>> PROTECTED_HANDLER_SHIFT;
export const PROTECTED_CALL_PARENT = 1 << 8;
export const PROTECTED_VALUE_TAG_SHIFT = 9;
