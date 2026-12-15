import { INSTRUCTION_BYTES, instructionA } from '../../../spec/blua32/instruction_format';
import { readLE32 } from '../../../common/endian';
import { RAM_BASE, MAIN_RAM_SIZE, CART_ROM_BASE } from '../../../spec/bmsx/memory_map';
import { ValueTag } from '../../../spec/blua32/value';
import type { Thread } from './thread';
import { CLOSURE_CAPTURE_WORDS, functionCaptureCount, functionDomain, functionPrototype } from './closure';
import type { Blua32ExecutionImage, PreparedCode } from '../image/execution_image';
import { ValueSlots } from '../values/value_slots';

import type { Memory } from '../../memory/memory';
import type { GcHeap } from '../heap/gc_heap';
import { type ExecutionDomainId } from '../../../spec/blua32/execution_domain';
import { decodeValueCount, encodeFixedValueCount } from '../../../spec/blua32/opcode';

export const enum ProtectedCallKind {
	PCall,
	XPCallBody,
	XPCallHandler,
	CloseJump,
	CloseUnwind,
	CloseThread,
	ClosingSlot,
}

// lj_frame.h FRAME_FUNC | FRAME_PC. BASE[-1] holds the function
// address and the return link. A normal ROM link names the word
// following CALL. A displaced protected target, writable code and
// entries without a CALL use a delta (C++ call_state.h). The high
// bit distinguishes links from values during linear GC stack scans.
export const FRAME_MARK = 0x80000000, FRAME_DELTA = 0x40000000;
const FRAME_LINK_SLOT_SHIFT = 2, FRAME_LINK_INDEX_SHIFT = 10;
export const FRAME_TYPE_MASK = 3, FRAME_TYPE_VARG = 1;
// FRAME_PCALL. The slot below the real link holds nil for pcall, the
// handler for xpcall, or an Integer for a runtime continuation.
export const FRAME_TYPE_PROTECTED = 2;
// No CALL word entered the activation: a thread's first frame, a host or exception entry and every
// implicit invocation. It reserves FRAME_DETACHED_SLOTS Integer slots at the old top, below its
// frame slot, and its link carries the FRAME_* kind in place of a call register (C++
// FRAME_TYPE_DETACHED; LuaJIT's continuation frame, lj_meta.c mmcall).
export const FRAME_TYPE_DETACHED = 3;
export const FRAME_DETACHED_SLOTS = 4;
// Slots below a detached frame's slot, as distances down from it (C++ FrameControlSlot). The
// receiver base of a protected target is its protected record index.
export const FRAME_SLOT_RECEIVER_BASE = 3, FRAME_SLOT_RECEIVER_WORD = 2, FRAME_SLOT_ENTRY_MULTRES = 1;
// The base of the frame below a detached one, 0 for a thread's first frame (C++
// FrameControlSlot::CallerBase). A Lua frame derives it from A at PC-4.
export const FRAME_SLOT_CALLER_BASE = 4;
// Below a FRAME_TYPE_PROTECTED slot.
export const FRAME_SLOT_PROTECTED = 1;
export function frameFunctionTag(address: number): ValueTag {
	return (address - RAM_BASE >>> 0) < MAIN_RAM_SIZE ? ValueTag.Closure : ValueTag.RomFunction;
}
export function stackSlotTag(header: number, word: number): ValueTag {
	return header & FRAME_MARK ? frameFunctionTag(word) : header;
}
function frameDelta(index: number, slot: number, type: number): number {
	return (FRAME_MARK | FRAME_DELTA | (index << FRAME_LINK_INDEX_SHIFT) | (slot << FRAME_LINK_SLOT_SHIFT) | type) >>> 0;
}
export function frameCallLink(pc: number, firstPc: number, slot: number, type = 0): number {
	return type ? frameDelta((pc - firstPc) / INSTRUCTION_BYTES, slot, type) : (FRAME_MARK | pc) >>> 0;
}
export function frameLinkIndex(link: number, firstPc: number): number {
	return link & FRAME_DELTA ? (link & (FRAME_DELTA - 1)) >>> FRAME_LINK_INDEX_SHIFT
		: ((link & ~FRAME_MARK) - firstPc) / INSTRUCTION_BYTES;
}
export function frameDeltaSlot(link: number): number { return (link >>> FRAME_LINK_SLOT_SHIFT) & 0xff; }
export function frameInstruction(memory: Memory, link: number): number {
	const address = (link & ~FRAME_MARK) - INSTRUCTION_BYTES;
	if ((address - RAM_BASE >>> 0) < MAIN_RAM_SIZE) return memory.readRamRecordWord(address);
	return address < CART_ROM_BASE ? readLE32(memory.systemRomStorage().bytes, address)
		: readLE32(memory.cartridgeController.romStorage()!.bytes, address - CART_ROM_BASE);
}
export function frameLinkRegister(memory: Memory, link: number): number {
	return link & FRAME_DELTA ? frameDeltaSlot(link) : instructionA(frameInstruction(memory, link));
}
export function frameVarargWord(distance: number): number {
	return (FRAME_MARK | (distance << 3) | FRAME_TYPE_VARG) >>> 0;
}
export function frameVarargDistance(link: number): number {
	return (link & FRAME_TYPE_MASK) === FRAME_TYPE_VARG ? (link & ~FRAME_MARK) >>> 3 : 0;
}
// The placement word's top bit marks an implicit invocation (metamethod,
// operator, protected handler): its results go to a fixed receiving slot.
// C++ CallResultPlacement::implicitBit.
export const CALL_RESULT_IMPLICIT = 0x80000000;
// By itself (open count), CALL_RESULT_IMPLICIT names a protected
// continuation by index in the base word. It never writes MULTRES.
// Non-slot result destinations for truth continuations of EQ/LT/LE.
export const CONCAT_RESULT_BASE = 1 << 29;
export const PREDICATE_RESULT_BASE = 1 << 30;
export const SINGLE_CALL_RESULT = CALL_RESULT_IMPLICIT | encodeFixedValueCount(1);
// Fields of a placement word: the selected result count, or an unread
// concat prefix's register and length.
export const RESULT_FIELD_MASK = 0x7fff;
// ThreadField.ReturnCount only: the resumer wants no status prefix.
export const COROUTINE_WRAP = 1 << 15;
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
	return frameDelta(resumeIndex, flags, FRAME_TYPE_DETACHED);
}
/** The FRAME_* kind of the frame whose real slot has this tag word (C++ frameLinkFlags). */
export function frameLinkFlags(tagWord: number): number {
	const type = tagWord & FRAME_TYPE_MASK;
	return type === FRAME_TYPE_DETACHED ? frameDeltaSlot(tagWord) : type === FRAME_TYPE_PROTECTED ? FRAME_PROTECTED : 0;
}

/** A host view of one activation's window. A thread has one for its running frame (C++
 * CallFrame); a frame below it has none and is read from the stack (thread_record.ts FrameCursor),
 * as LuaJIT keeps only BASE/KBASE/PC for the running function and re-derives a caller from its
 * frame slot on return (vm_arm.dasc ->BC_RET_Z). A frame is identified by its thread and base,
 * never by a view. */
export class CallFrame {
	public readonly registers = new ValueSlots(0);
	public executionImage: Blua32ExecutionImage = null!;
	// Prepared code of the frame's function; null until the interpreter binds it.
	public code: PreparedCode | null = null;
	// Where the bound window starts in the thread's stack. A host view only: the guest record is
	// ThreadField.Base for the running frame and the frame links for the ones below it
	// (thread_record.ts FrameCursor; C++ CallFrame::stackBaseSlot).
	public stackBase = 0;
	public readonly controlMemory: Memory;
	public constructor(public readonly thread: Thread, heap: GcHeap) {
		this.controlMemory = heap.memory;
	}

	/** A frame executes in its function's domain: the record keeps no copy (C++ CallFrame::executionDomain). */
	public get executionDomain(): ExecutionDomainId { return functionDomain(this.controlMemory, this.functionTag, this.functionWord); }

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
	// position is CPU.readThreadFramePc.
	public get pc(): number { return this.thread.pc; }
	public set pc(word: number) { this.thread.pc = word; }
	public get functionAddress(): number { return functionPrototype(this.controlMemory, this.functionTag, this.functionWord); }
	/** The record of a protected target, or -1 (C++ CallFrame::protectedIndex). */
	public get protectedContinuationIndex(): number {
		const link = this.linkWord, type = link & FRAME_TYPE_MASK, slot = -1 - this.varargDistance;
		if (type === FRAME_TYPE_PROTECTED) return this.registers.getPayload(slot - FRAME_SLOT_PROTECTED);
		return type === FRAME_TYPE_DETACHED && (frameLinkFlags(link) & FRAME_PROTECTED) !== 0 ? this.registers.getPayload(slot - FRAME_SLOT_RECEIVER_BASE) : -1;
	}
	/** A thread's first frame: its detached link names no caller (caller base 0). */
	public get isFirstFrame(): boolean {
		const slot = -1 - this.varargDistance;
		return (this.registers.getTag(slot) & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED
			&& this.registers.getPayload(slot - FRAME_SLOT_CALLER_BASE) === 0;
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
// ProtectedField.Caller names the frame that issued the record by its base: a base identifies a
// live frame and grows with depth. A record issued without a frame has none (C++ PROTECTED_NO_CALLER).
export const PROTECTED_NO_CALLER = 0xffffffff;
export const PROTECTED_VALUE_TAG_SHIFT = 9;
