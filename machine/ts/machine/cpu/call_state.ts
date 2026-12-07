import type { Thread } from './thread';
import { CLOSURE_CAPTURE_WORDS, captureCount, domain as closureDomain, prototypeAddress } from './closure';
import type { Blua32ExecutionImage, PreparedCode } from './execution_image';
import { ValueSlots } from './value_slots';
import { ValueTag } from './value';

import { writeLE32 } from '../../common/endian';
import { RAM_RECORD_WORD_MASK } from '../../spec/bmsx/memory_map';
import type { Memory } from '../memory/memory';
import type { GcHeap } from './gc_heap';
import { type ExecutionDomainId } from '../../spec/blua32/execution_domain';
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
// How an activation was entered, where its results go and which MULTRES it interrupted are in
// its frame link and the slots below it (FRAME_TYPE_*; C++ call_state.h).
export const enum FrameField { StackBase = 0 }
export type FrameExecutionTarget = { domain: ExecutionDomainId; functionAddress: number; pc: number };
export const FRAME_CONTROL_BYTES = 4;
// A live frame slot is its function's closure with a link in the tag word above the tag byte: two
// type bits, the slot's register in the caller's window (the A operand of the caller's CALL word; 0
// for a frame that no CALL word entered) and the caller's resume position as a word index in the
// caller's function, which MAX_FUNCTION_INSTRUCTIONS bounds (C++ call_state.h). A Value number
// cannot carry these bits: host readers of a suspended frame's registers mask the tag word
// (FRAME_SLOT_TAG_MASK).
export const FRAME_LINK_SHIFT = 8, FRAME_LINK_SLOT_SHIFT = 10, FRAME_LINK_INDEX_SHIFT = 18, FRAME_SLOT_TAG_MASK = 0xff;
export const FRAME_LINK_SLOT_MASK = 0xff << FRAME_LINK_SLOT_SHIFT;
export const FRAME_TYPE_MASK = 3 << FRAME_LINK_SHIFT, FRAME_TYPE_VARG = 1 << FRAME_LINK_SHIFT;
// The frame on a callee register is a protected call's target: the dead register below its frame
// slot keeps its protected record index as an Integer, and it saves no MULTRES (C++
// FRAME_TYPE_PROTECTED, LuaJIT FRAME_PCALL).
export const FRAME_TYPE_PROTECTED = 2 << FRAME_LINK_SHIFT;
// No CALL word entered the activation: a thread's first frame, a host or exception entry and every
// implicit invocation. It reserves FRAME_DETACHED_SLOTS Integer slots at the old top, below its
// frame slot, and its link carries the FRAME_* kind in place of a call register (C++
// FRAME_TYPE_DETACHED; LuaJIT's continuation frame, lj_meta.c mmcall).
export const FRAME_TYPE_DETACHED = 3 << FRAME_LINK_SHIFT;
export const FRAME_DETACHED_SLOTS = 3;
// Slots below a detached frame's slot, as distances down from it (C++ FrameControlSlot). The
// receiver base of a protected target is its protected record index.
export const FRAME_SLOT_RECEIVER_BASE = 3, FRAME_SLOT_RECEIVER_WORD = 2, FRAME_SLOT_ENTRY_MULTRES = 1;
// Below a FRAME_TYPE_PROTECTED slot.
export const FRAME_SLOT_PROTECTED_INDEX = 1;
/** The tag word of a linked frame slot (C++ frameSlotValue). */
export function frameLinkWord(callSlot: number, resumeIndex: number): number {
	return ((resumeIndex << FRAME_LINK_INDEX_SHIFT) | (callSlot << FRAME_LINK_SLOT_SHIFT) | ValueTag.Closure) >>> 0;
}
/** 0 for the tag word of the slot below a fixed window (C++ frameVarargDistance). The distance takes
 * every bit above the type: a call can supply more arguments than a window holds. */
export function frameVarargDistance(tagWord: number): number {
	return (tagWord & FRAME_TYPE_MASK) === FRAME_TYPE_VARG ? tagWord >>> FRAME_LINK_SLOT_SHIFT : 0;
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
// The kind of a detached activation, in its link (C++ call_state.h).
export const FRAME_COMPLETION = 1;
export const FRAME_EXCEPTION = 2;
export const FRAME_NMI = 4;
// The activation was entered by an implicit invocation: its results go to a fixed receiving slot.
export const FRAME_IMPLICIT_RESULT = 1 << 3;
// The activation is a protected call's target, on a callee register or detached.
export const FRAME_PROTECTED = 1 << 4;
// Kinds that put the interrupted MULTRES back (C++ FRAME_SPECIAL_RETURN).
export const FRAME_SPECIAL_RETURN = FRAME_COMPLETION | FRAME_PROTECTED | FRAME_IMPLICIT_RESULT | FRAME_EXCEPTION;
/** The tag word of a detached frame's slot (C++ frameDetachedSlotValue). */
export function frameDetachedWord(flags: number, resumeIndex: number): number {
	return ((resumeIndex << FRAME_LINK_INDEX_SHIFT) | (flags << FRAME_LINK_SLOT_SHIFT) | FRAME_TYPE_DETACHED | ValueTag.Closure) >>> 0;
}
/** The FRAME_* kind of the frame whose real slot has this tag word (C++ frameLinkFlags). */
export function frameLinkFlags(tagWord: number): number {
	const type = tagWord & FRAME_TYPE_MASK;
	return type === FRAME_TYPE_DETACHED ? (tagWord >>> FRAME_LINK_SLOT_SHIFT) & 0xff : type === FRAME_TYPE_PROTECTED ? FRAME_PROTECTED : 0;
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
	/** The registers the stack alone gives this frame (C++ CallFrame::registerCount): the running
	 * frame ends at StackTop, a suspended one below the activation above it. No control word
	 * stores the extent; `registers` holds it for the running frame and a return sets it again
	 * (CPU.publishCaller). */
	public get registerCount(): number {
		if (this === this.thread.currentFrame) return this.thread.stackTop - this.stackBase;
		const above = this.next!;
		return above.stackBase - 1 - above.varargDistance - (above.isDetached ? FRAME_DETACHED_SLOTS : 0) - this.stackBase;
	}
	public controlOffset = 0;

	public readonly controlMemory: Memory;
	public constructor(public readonly thread: Thread, public previous: CallFrame | null, heap: GcHeap) {
		this.controlMemory = heap.memory;
	}

	/** A frame executes in its closure's domain: the record keeps no copy (C++ CallFrame::executionDomain). */
	public get executionDomain(): ExecutionDomainId { return closureDomain(this.controlMemory, this.closureAddress); }

	public bindControl(offset: number): void { this.controlOffset = offset & RAM_RECORD_WORD_MASK; }
	public initializeControl(base: number, capacity: number): void {
		this.hotCallEntry = true;
		const memory = this.controlMemory, ram = memory.ramData(), offset = this.controlOffset;
		writeLE32(ram, offset + FrameField.StackBase, base);
		this.registers.rebind(this.thread.stackRegisters, base, capacity);
		memory.invalidateRamWrite(offset, FRAME_CONTROL_BYTES);
	}
	public growRegisterWindow(capacity: number): void {
		const base = this.stackBase;
		this.registers.rebind(this.thread.stackRegisters, base, capacity);
		if (this === this.thread.currentFrame) this.thread.stackTop = base + capacity;
	}
	/** The frame slot directly below the bound window. */
	public get closureAddress(): number { return this.registers.getPayload(-1); }
	public set closureAddress(address: number) {
		const below = this.stackBase - 1, distance = this.varargDistance, slots = this.thread.stackRegisters;
		slots.setEncoded(below, slots.getTag(below), address);
		if (distance !== 0) slots.setEncoded(below - distance, slots.getTag(below - distance), address);
	}
	/** The tag word of the frame's real slot: below a variadic window's supplied arguments. */
	public get linkWord(): number { return this.registers.getTag(-1 - this.varargDistance); }
	/** The caller's resume position, from this frame's link. */
	public get callerResumeIndex(): number { return this.linkWord >>> FRAME_LINK_INDEX_SHIFT; }
	public get controlFlags(): number { return frameLinkFlags(this.linkWord); }
	public get isDetached(): boolean { return (this.linkWord & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED; }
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
	/** The receiver of a detached activation (C++ CallFrame::receiver). */
	public get returnBase(): number { return this.registers.getInteger(-1 - this.varargDistance - FRAME_SLOT_RECEIVER_BASE); }
	public get returnCount(): number {
		const count = this.registers.getPayload(-1 - this.varargDistance - FRAME_SLOT_RECEIVER_WORD);
		return (this.controlFlags & FRAME_IMPLICIT_RESULT) !== 0 ? count | CALL_RESULT_IMPLICIT : count;
	}
	// top is LuaJIT's MULTRES (ThreadField.Multres), nothing else (C++ CallFrame::setTop):
	// the end of the open values produced by the last open producer (CALL or
	// VARARG requesting all results, a RET into such a CALL), read only by
	// the open consumer that follows it (CALL with open arguments, open RET,
	// open SETLIST). It is NOT the extent of live registers: register writes
	// never change it, and the GC scans the stack up to StackTop
	// (gc_heap.ts), as LuaJIT scans to th->top (lj_gc.c gc_traverse_thread).
	// Outside an open producer/consumer pair its value is unspecified. Do not
	// reintroduce a per-write "extend top"; it cost every register store.
	// A placement word of 0 is an open request (C++ CallResultPlacement::open).
	public placeResultTop(end: number, word: number): void {
		if (word === 0) this.top = end;
	}
	public get top(): number { return this.thread.multres; }
	public set top(word: number) { this.thread.multres = word; }
	/** The MULTRES a detached activation interrupted. */
	public get entryMultres(): number { return this.registers.getInteger(-1 - this.varargDistance - FRAME_SLOT_ENTRY_MULTRES); }
	// The running frame's position (C++ CallFrame::pc): the thread's word. A suspended frame's
	// position is CPU.framePc.
	public get pc(): number { return this.thread.pc; }
	public set pc(word: number) { this.thread.pc = word; }
	public get functionAddress(): number { return prototypeAddress(this.controlMemory, this.closureAddress); }
	/** The record of a protected target, or -1 (C++ CallFrame::protectedIndex). */
	public get protectedContinuationIndex(): number {
		const link = this.linkWord, type = link & FRAME_TYPE_MASK, slot = -1 - this.varargDistance;
		if (type === FRAME_TYPE_PROTECTED) return this.registers.getPayload(slot - FRAME_SLOT_PROTECTED_INDEX);
		return type === FRAME_TYPE_DETACHED && (frameLinkFlags(link) & FRAME_PROTECTED) !== 0 ? this.registers.getPayload(slot - FRAME_SLOT_RECEIVER_BASE) : -1;
	}
	public enterProtected(continuation: number): void {
		const slots = this.thread.stackRegisters, slot = this.stackBase - 1 - this.varargDistance, link = slots.getTag(slot);
		const detached = (link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED;
		slots.setInteger(slot - (detached ? FRAME_SLOT_RECEIVER_BASE : FRAME_SLOT_PROTECTED_INDEX), continuation);
		slots.setEncoded(slot, (detached ? link | (FRAME_PROTECTED << FRAME_LINK_SLOT_SHIFT) : link | FRAME_TYPE_PROTECTED) >>> 0, slots.getPayload(slot));
	}
	public get returnToCompletionLatch(): boolean { return (this.controlFlags & FRAME_COMPLETION) !== 0; }
	/** A detached activation of a kind that puts the interrupted MULTRES back (C++ CPU::restoreEntryMultres). */
	public get restoresEntryMultres(): boolean {
		const link = this.linkWord;
		return (link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED && (frameLinkFlags(link) & FRAME_SPECIAL_RETURN) !== 0;
	}
	public get isExceptionFrame(): boolean { return (this.controlFlags & FRAME_EXCEPTION) !== 0; }
	public get isNonMaskableExceptionFrame(): boolean { return (this.controlFlags & FRAME_NMI) !== 0; }
}

export const enum ProtectedField { Flags = 0, Caller = 4, Base = 8, Wanted = 12, ValueWord = 16 }
export const PROTECTED_CALL_BYTES = 20;
// Low byte: call kind and, only while running an xpcall handler, its nesting depth.
export const PROTECTED_HANDLER_SHIFT = 3;
export const PROTECTED_CALL_KIND_MASK = (1 << PROTECTED_HANDLER_SHIFT) - 1;
export const MAX_MESSAGE_HANDLER_DEPTH = 0xff >>> PROTECTED_HANDLER_SHIFT;
export const PROTECTED_CALL_PARENT = 1 << 8;
export const PROTECTED_VALUE_TAG_SHIFT = 9;
