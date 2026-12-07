import type { Thread } from './thread';
import { CLOSURE_CAPTURE_WORDS, captureCount, prototypeAddress } from './closure';
import type { Blua32ExecutionImage, PreparedCode } from './execution_image';
import { ValueSlots } from './value_slots';

import { writeLE32 } from '../../common/endian';
import { RAM_RECORD_WORD_MASK } from '../../spec/bmsx/memory_map';
import type { Memory } from '../memory/memory';
import type { GcHeap } from './gc_heap';
import { SYSTEM_EXECUTION_DOMAIN_ID, type ExecutionDomainId } from '../../spec/blua32/execution_domain';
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

// A frame's function is its closure's prototype (Closure.prototypeAddress).
// EntryMultres: written only by an activation that can start between a MULTRES producer and its
// consumer: host- or exception-entered, implicit, protected (C++ call_state.h, Lua 5.5 ci->u2.nres).
// A frame's call site is not stored: the word before its caller's resume position, or that position
// itself for an exception frame (CPU.readFrameCallSitePc; LuaJIT reads the CALL at PC-4).
// A variadic window is relocated above its supplied arguments. The slot directly below it is a
// copy of the function with type Varg and the distance down to the frame's real slot, which lies
// below the arguments and carries the link (C++ call_state.h; LuaJIT BC_IFUNCV and BC_RETV2_Z).
// The extras lie between: a frame stores neither their base nor their count.
// A frame's function is not a control word: it is the closure in the frame slot below its window
// (CallFrame.closureAddress; C++ call_state.h, LuaJIT frame_func). A CALL refuses a frame slot that
// is an open capture, so guest code cannot store to a live frame slot.
// A frame's position is not a control word either: the running frame publishes it in its thread
// (ThreadField.Pc); a suspended frame resumes at the link of the activation above it (CPU.framePc;
// C++ call_state.h, LuaJIT frame_pc).
export const enum FrameField { Protected = 0, Flags = 4, ReturnBase = 8, ReturnCount = 12, EntryMultres = 16, StackBase = 20, StackCapacity = 24 }
export type FrameExecutionTarget = { domain: ExecutionDomainId; functionAddress: number; pc: number };
export const FRAME_CONTROL_BYTES = 28;
// A live frame slot is its function's closure with a link in the tag word above the tag byte: three
// type bits (zero for now) and the caller's resume position as a word index in the caller's function
// (C++ call_state.h). A Value number cannot carry these bits: host readers of a suspended frame's
// registers mask the tag word (FRAME_SLOT_TAG_MASK).
export const FRAME_LINK_SHIFT = 8, FRAME_LINK_INDEX_SHIFT = 11, FRAME_LINK_INDEX_LIMIT = 1 << (32 - FRAME_LINK_INDEX_SHIFT), FRAME_SLOT_TAG_MASK = 0xff;
export const FRAME_TYPE_MASK = 7 << FRAME_LINK_SHIFT, FRAME_TYPE_VARG = 1 << FRAME_LINK_SHIFT;
/** 0 for the tag word of the slot below a fixed window (C++ frameVarargDistance). */
export function frameVarargDistance(tagWord: number): number {
	return (tagWord & FRAME_TYPE_MASK) === FRAME_TYPE_VARG ? tagWord >>> FRAME_LINK_INDEX_SHIFT : 0;
}
// The placement word's top bit marks an implicit invocation (metamethod,
// operator, protected handler): its results go to a fixed receiving slot.
// C++ CallResultPlacement::implicitBit.
export const CALL_RESULT_IMPLICIT = 0x80000000;
// Non-slot result destinations for truth continuations of EQ/LT/LE.
export const CONCAT_RESULT_BASE = 1 << 29;
export const PREDICATE_RESULT_BASE = 1 << 30;
export const SINGLE_CALL_RESULT = CALL_RESULT_IMPLICIT | encodeFixedValueCount(1);
// Fields of a placement word: the selected result count, or an unread
// concat prefix's register and length.
export const RESULT_FIELD_MASK = 0x7fff;
// Only a metamethod with an unread concat prefix uses these placement words.
export function concatResultBase(dest: number, first: number): number { return CONCAT_RESULT_BASE | (dest << 15) | first; }
export function concatResultWord(unread: number): number { return SINGLE_CALL_RESULT | (unread << 16); }
export const DISCARD_CALL_RESULT = CALL_RESULT_IMPLICIT | encodeFixedValueCount(0);
export function selectedCallResultCount(word: number, available: number): number {
	return decodeValueCount(word & RESULT_FIELD_MASK, available);
}
export const FRAME_COMPLETION = 1;
export const FRAME_EXCEPTION = 2;
export const FRAME_NMI = 4;
const FRAME_BANK_CART = 1 << 3;
const FRAME_BANK_SECOND = 1 << 4;
const FRAME_BANK_MASK = FRAME_BANK_CART | FRAME_BANK_SECOND;
// The activation was entered by an implicit invocation (C++ FRAME_IMPLICIT_RESULT).
const FRAME_IMPLICIT_RESULT = 1 << 5;
// The activation is a protected call's target; FrameField.Protected is written
// only for such a frame (C++ FRAME_PROTECTED, LuaJIT FRAME_PCALL).
const FRAME_PROTECTED = 1 << 6;
// Frames that leave the ordinary return path and restore EntryMultres: every activation that a
// CALL word did not enter. Only these keep a receiver in ReturnBase/ReturnCount (setReceiver); an
// ordinary frame's receiver is its caller's CALL word (C++ FRAME_SPECIAL_RETURN, CPU::callReceiver).
const FRAME_SPECIAL_RETURN = FRAME_COMPLETION | FRAME_PROTECTED | FRAME_IMPLICIT_RESULT | FRAME_EXCEPTION;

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
	// Prepared code of the frame's function; null until the interpreter binds it.
	public code: PreparedCode | null = null;
	public hotCallEntry = false;
	// Window fields are signed register indices, like C++ CallFrame::readWindow.
	private readWindow(field: FrameField): number {
		return this.controlMemory.readRamRecordWord(this.controlOffset + field) | 0;
	}
	public get stackBase(): number { return this.readWindow(FrameField.StackBase); }
	public get stackCapacity(): number { return this.readWindow(FrameField.StackCapacity); }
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
	public initializeControl(completion: boolean, domain: ExecutionDomainId,
		base: number, capacity: number): void {
		this.hotCallEntry = true;
		const memory = this.controlMemory, ram = memory.ramData(), offset = this.controlOffset;
		const bank = frameBankWord(domain);
		writeLE32(ram, offset + FrameField.Flags, bank | (completion ? FRAME_COMPLETION : 0));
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
	/** The frame slot directly below the bound window. */
	public get closureAddress(): number { return this.registers.getPayload(-1); }
	public set closureAddress(address: number) {
		const below = this.stackBase - 1, distance = this.varargDistance, slots = this.thread.stackRegisters;
		slots.setEncoded(below, slots.getTag(below), address);
		if (distance !== 0) slots.setEncoded(below - distance, slots.getTag(below - distance), address);
	}
	/** The caller's resume position, from this frame's link. */
	public get callerResumeIndex(): number { return this.registers.getTag(-1 - this.varargDistance) >>> FRAME_LINK_INDEX_SHIFT; }
	public get varargDistance(): number { return frameVarargDistance(this.registers.getTag(-1)); }
	public get closure(): number { return this.closureAddress; }
	public get captureCount(): number { return captureCount(this.controlMemory, this.closureAddress); }
	public captureAddress(index: number): number {
		return this.controlMemory.readRamRecordWord(this.closureAddress + CLOSURE_CAPTURE_WORDS + index * 4);
	}
	// The extras start numParams above the real frame slot (LuaJIT BC_VARG reads numparams from
	// the prototype). The frame's code is bound: an executing VARARG belongs to it.
	public get varargBase(): number { return this.stackBase - this.varargDistance + this.code!.numParams; }
	public get varargCount(): number { return Math.max(this.varargDistance - 1 - this.code!.numParams, 0); }
	/** The receiver of an activation that no CALL word entered (C++ CallFrame::setReceiver). */
	public setReceiver(returnBase: number, returnCount: number): void {
		const memory = this.controlMemory, offset = this.controlOffset;
		memory.writeRamRecordWord(offset + FrameField.ReturnBase, returnBase);
		memory.writeRamRecordWord(offset + FrameField.ReturnCount, returnCount & ~CALL_RESULT_IMPLICIT);
		if ((returnCount & CALL_RESULT_IMPLICIT) !== 0)
			memory.writeRamRecordWord(offset + FrameField.Flags, memory.readRamRecordWord(offset + FrameField.Flags) | FRAME_IMPLICIT_RESULT);
	}
	public get returnBase(): number { return this.readWindow(FrameField.ReturnBase); }
	public get returnCount(): number {
		const count = this.readWindow(FrameField.ReturnCount);
		const flags = this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Flags);
		return (flags & FRAME_IMPLICIT_RESULT) !== 0 ? count | CALL_RESULT_IMPLICIT : count;
	}
	// top is LuaJIT's MULTRES (ThreadField.Multres), nothing else (C++ CallFrame::setTop):
	// the end of the open values produced by the last open producer (CALL or
	// VARARG requesting all results, a RET into such a CALL), read only by
	// the open consumer that follows it (CALL with open arguments, open RET,
	// open SETLIST). It is NOT the extent of live registers: register writes
	// never change it, and the GC scans a frame up to its capacity
	// (gc_heap.ts), as LuaJIT scans to framesize (lj_gc.c gc_traverse_frames).
	// Outside an open producer/consumer pair its value is unspecified. Do not
	// reintroduce a per-write "extend top"; it cost every register store.
	// A placement word of 0 is an open request (C++ CallResultPlacement::open).
	public placeResultTop(end: number, word: number): void {
		if (word === 0) this.top = end;
	}
	public get top(): number { return this.thread.multres; }
	public set top(word: number) { this.thread.multres = word; }
	public get entryMultres(): number { return this.readWindow(FrameField.EntryMultres); }
	public set entryMultres(word: number) { this.controlMemory.writeRamRecordWord(this.controlOffset + FrameField.EntryMultres, word); }
	// The running frame's position (C++ CallFrame::pc): the thread's word. A suspended frame's
	// position is CPU.framePc.
	public get pc(): number { return this.thread.pc; }
	public set pc(word: number) { this.thread.pc = word; }
	public get functionAddress(): number { return prototypeAddress(this.controlMemory, this.closureAddress); }
	public get protectedContinuationIndex(): number {
		const memory = this.controlMemory, offset = this.controlOffset;
		return (memory.readRamRecordWord(offset + FrameField.Flags) & FRAME_PROTECTED) !== 0 ? memory.readRamRecordWord(offset + FrameField.Protected) : -1;
	}
	public enterProtected(continuation: number): void {
		const memory = this.controlMemory, offset = this.controlOffset;
		memory.writeRamRecordWord(offset + FrameField.Protected, continuation);
		this.entryMultres = this.thread.multres;
		memory.writeRamRecordWord(offset + FrameField.Flags, memory.readRamRecordWord(offset + FrameField.Flags) | FRAME_PROTECTED);
	}
	public get returnToCompletionLatch(): boolean {
		return (this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Flags) & FRAME_COMPLETION) !== 0;
	}
	public get hasSpecialReturn(): boolean {
		return (this.controlMemory.readRamRecordWord(this.controlOffset + FrameField.Flags) & FRAME_SPECIAL_RETURN) !== 0;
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
