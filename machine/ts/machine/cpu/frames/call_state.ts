import { INSTRUCTION_BYTES } from '../../../spec/blua32/instruction_format';
import { RAM_BASE, MAIN_RAM_SIZE } from '../../../spec/bmsx/memory_map';
import { ValueTag } from '../../../spec/blua32/value';
import type { Thread } from './thread';
import { CLOSURE_CAPTURE_WORDS, functionCaptureCount, functionPc, protoNumParams } from './closure';
import { ValueSlots } from '../values/value_slots';

import type { Memory } from '../../memory/memory';
import type { GcHeap } from '../heap/gc_heap';

// lj_frame.h FRAME_FUNC | FRAME_PC. BASE[-1] holds the function
// address and the return link. A normal ROM link names the word
// following CALL. A displaced protected target, writable code and
// entries without a CALL use a delta (C++ call_state.h). The high
// bit distinguishes links from values during linear GC stack scans.
export const FRAME_MARK = 0x80000000, FRAME_DELTA = 0x40000000;
const FRAME_LINK_SLOT_SHIFT = 2, FRAME_LINK_INDEX_SHIFT = 10;
export const FRAME_TYPE_MASK = 3, FRAME_TYPE_VARG = 1;
// FRAME_PCALL / FRAME_PCALLH (lj_frame.h): the target of pcall or xpcall. The link is the distance
// from the target's base down to the base of the pcall builtin's own frame: 1 for pcall, 2 for
// xpcall, whose handler lies in that frame's first slot with the function swapped above it
// (vm_arm.dasc ff_xpcall; C++ FRAME_TYPE_PROTECTED).
export const FRAME_TYPE_PROTECTED = 2;
// frame_isff: a builtin's frame slot holds its id. No bc[0] lies that low (C++ FRAME_BUILTIN_LIMIT).
export const FRAME_BUILTIN_LIMIT = 256;
export function frameIsBuiltin(word: number): boolean { return word < FRAME_BUILTIN_LIMIT; }
// No CALL word entered the activation: a thread's first frame, a host or exception entry and every
// implicit invocation. It is LuaJIT's continuation frame (lj_meta.c mmcall, lj_frame.h frame_prevd,
// frame_contpc): the slot below the frame slot is [cont|PC], the link is the distance down to the
// caller's base and carries the FRAME_* kind. A thread's first frame has distance 0 and no PC
// (C++ FRAME_TYPE_DETACHED).
export const FRAME_TYPE_DETACHED = 3;
export const FRAME_DETACHED_SLOTS = 2;
// Slots below a detached frame's slot, as distances down from it (C++ FrameControlSlot).
// [cont|PC]: the payload is the continuation of an implicit invocation, the header is
// FRAME_MARK | the caller's resume PC. Below it the MULTRES the activation interrupted (Lua 5.5
// __close; LuaJIT has no counterpart). An unwinding continuation (ErrHandler, CloseUnwind,
// CloseThread) keeps the error in flight there instead: MULTRES is dead while frames are discarded.
export const FRAME_SLOT_CONT = 1, FRAME_SLOT_ENTRY_MULTRES = 2;
// vm_arm.dasc ->cont_nop, ->cont_ra, ->cont_condt, ->cont_condf, ->cont_cat. Each reads its
// operands from the caller's instruction at PC-4. A __concat frame lies on its operand pair
// (lj_meta.c lj_meta_cat), so cont_cat takes the unread prefix from the frame's position.
// LuaJIT runs an xpcall message handler and (Lua 5.5) a __close method by recursing on the host
// stack (lj_err.c, lfunc.c). Here each is a frame whose continuation goes on with the unwind:
// ErrHandler takes the handler's result as the error, CloseUnwind goes on to the catching pcall,
// CloseThread to the end of the thread (coroutine.close) (C++ FrameCont).
export const FRAME_CONT_NOP = 0, FRAME_CONT_RA = 1, FRAME_CONT_CONDT = 2, FRAME_CONT_CONDF = 3, FRAME_CONT_CAT = 4,
	FRAME_CONT_ERRHANDLER = 5, FRAME_CONT_CLOSEUNWIND = 6, FRAME_CONT_CLOSETHREAD = 7;
export function frameFunctionTag(address: number): ValueTag {
	return address < FRAME_BUILTIN_LIMIT ? ValueTag.BuiltinFunction
		: (address - RAM_BASE >>> 0) < MAIN_RAM_SIZE ? ValueTag.Closure : ValueTag.RomFunction;
}
export function stackSlotTag(header: number, word: number): ValueTag {
	return header & FRAME_MARK ? frameFunctionTag(word) : header;
}
function frameDelta(index: number, slot: number, type: number): number {
	return (FRAME_MARK | FRAME_DELTA | (index << FRAME_LINK_INDEX_SHIFT) | (slot << FRAME_LINK_SLOT_SHIFT) | type) >>> 0;
}
export function framePcallWord(delta: number): number { return frameDelta(delta, 0, FRAME_TYPE_PROTECTED); }
export function frameDeltaSlot(link: number): number { return (link >>> FRAME_LINK_SLOT_SHIFT) & 0xff; }
export function frameInstruction(memory: Memory, link: number): number {
	return memory.guestWords[((link & ~FRAME_MARK) - INSTRUCTION_BYTES) >>> 2];
}
export function frameVarargWord(distance: number): number {
	return (FRAME_MARK | (distance << 3) | FRAME_TYPE_VARG) >>> 0;
}
export function frameVarargDistance(link: number): number {
	return (link & FRAME_TYPE_MASK) === FRAME_TYPE_VARG ? (link & ~FRAME_MARK) >>> 3 : 0;
}
// The kind of a detached activation, in its link (C++ call_state.h).
export const FRAME_COMPLETION = 1;
export const FRAME_EXCEPTION = 2;
export const FRAME_NMI = 4;
// The activation has a continuation (FRAME_CONT_*) that receives its results.
export const FRAME_IMPLICIT_RESULT = 1 << 3;
/** The tag word of a detached frame's slot (C++ frameDetachedSlotValue). */
export function frameDetachedWord(flags: number, delta: number): number {
	return frameDelta(delta, flags, FRAME_TYPE_DETACHED);
}
/** frame_prevd: the distance from a detached frame's slot down to its caller's base. */
export function frameLinkDelta(link: number): number { return (link & (FRAME_DELTA - 1)) >>> FRAME_LINK_INDEX_SHIFT; }
/** The FRAME_* kind of the frame whose real slot has this tag word (C++ frameLinkFlags). */
export function frameLinkFlags(tagWord: number): number {
	return (tagWord & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED ? frameDeltaSlot(tagWord) : 0;
}

/** A host view of one activation's window. A thread has one for its running frame (C++
 * CallFrame); a frame below it has none and is read from the stack (thread_record.ts FrameCursor),
 * as LuaJIT keeps only BASE/KBASE/PC for the running function and re-derives a caller from its
 * frame slot on return (vm_arm.dasc ->BC_RET_Z). A frame is identified by its thread and base,
 * never by a view. */
export class CallFrame {
	public readonly registers = new ValueSlots(0);
	// Where the bound window starts in the thread's stack. A host view only: the guest record is
	// ThreadField.Base for the running frame and the frame links for the ones below it
	// (thread_record.ts FrameCursor; C++ CallFrame::stackBaseSlot).
	public stackBase = 0;
	public readonly controlMemory: Memory;
	public constructor(public readonly thread: Thread, heap: GcHeap) {
		this.controlMemory = heap.memory;
	}

	public bindWindow(base: number, capacity: number): void {
		this.stackBase = base;
		this.registers.rebind(this.thread.stackRegisters, base, capacity);
	}
	public growRegisterWindow(capacity: number): void {
		const base = this.stackBase;
		this.registers.rebind(this.thread.stackRegisters, base, capacity);
		if (this === this.thread.currentFrame) this.thread.stackTop = base + capacity;
	}
	/** FRAME_FUNC is an address. Only a value consumer needs its tag. */
	public get functionWord(): number { return this.registers.getPayload(-1); }
	public get functionTag(): ValueTag { return frameFunctionTag(this.functionWord); }
	/** The tag word of the frame's real slot: below a variadic window's supplied arguments. */
	public get linkWord(): number { return this.registers.getTag(-1 - this.varargDistance); }
	public get controlFlags(): number { return frameLinkFlags(this.linkWord); }
	public get isDetached(): boolean { return (this.linkWord & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED; }
	public get varargDistance(): number { return frameVarargDistance(this.registers.getTag(-1)); }
	// BC_CALLT keeps the real slot's link, including a protected or detached
	// receiver. Retire a vararg link even if no argument overwrites it.
	public replaceTailFrame(base: number, source: number, count: number, word: number): void {
		const slots = this.thread.stackRegisters;
		if (base !== this.stackBase) slots.clear(1, this.stackBase - 1);
		slots.setEncoded(base - 1, slots.getTag(base - 1), word);
		slots.copyWithin(base, source, count);
	}
	public get captureCount(): number { return functionCaptureCount(this.controlMemory, this.functionTag, this.functionWord); }
	/** Below captureCount, so the function is a closure. */
	public captureAddress(index: number): number {
		return this.controlMemory.readRamRecordWord(this.functionWord + CLOSURE_CAPTURE_WORDS + index * 4);
	}
	// The extras start numParams above the real frame slot (LuaJIT BC_VARG reads numparams from
	// the prototype).
	public get numParams(): number { return protoNumParams(this.controlMemory.guestBytes, this.functionPc); }
	public get varargBase(): number { return this.stackBase - this.varargDistance + this.numParams; }
	public get varargCount(): number { return Math.max(this.varargDistance - 1 - this.numParams, 0); }
	// MULTRES (ThreadField.Multres, as LuaJIT's SAVE_MULTRES; C++ CallFrame::setMultres): how
	// many open values the last open producer left (CALL or VARG requesting all results, a RET
	// into such a CALL), read only by the open consumer that follows it: CALLM/CALLMT, RETM and
	// TSETM add it to the fixed count in their word. It is NOT the extent of live registers:
	// register writes never change it, and the GC scans the stack up to StackTop (gc_heap.ts),
	// as LuaJIT scans to th->top (lj_gc.c gc_traverse_thread).
	public get multres(): number { return this.thread.multres; }
	public set multres(count: number) { this.thread.multres = count; }
	// The running frame's position (C++ CallFrame::pc): the thread's word. A suspended frame's
	// position is CPU.readThreadFramePc.
	public get pc(): number { return this.thread.pc; }
	public set pc(word: number) { this.thread.pc = word; }
	/** The frame's function: the guest address of its bc[0] (LFUNC->pc). */
	public get functionPc(): number { return functionPc(this.controlMemory, this.functionTag, this.functionWord); }
	/** A thread's first frame: its detached link names no caller (distance 0). */
	public get isFirstFrame(): boolean {
		const link = this.linkWord;
		return (link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED && frameLinkDelta(link) === 0;
	}
	public get returnToCompletionLatch(): boolean { return (this.controlFlags & FRAME_COMPLETION) !== 0; }
	public get isExceptionFrame(): boolean { return (this.controlFlags & FRAME_EXCEPTION) !== 0; }
	public get isNonMaskableExceptionFrame(): boolean { return (this.controlFlags & FRAME_NMI) !== 0; }
}

// One to-be-closed value (Lua 5.5 tbclist): the frame that owns it, by its base, the register it
// lives in and the value. The value's tag is the high part of Flags (C++ ProtectedField).
export const enum ProtectedField { Flags = 0, Caller = 4, Base = 8, Wanted = 12, ValueWord = 16 }
export const PROTECTED_CALL_BYTES = 20;
// lj_err.c: an error inside a message handler runs the handler again, this many deep.
export const MAX_MESSAGE_HANDLER_DEPTH = 31;
export const PROTECTED_VALUE_TAG_SHIFT = 9;
