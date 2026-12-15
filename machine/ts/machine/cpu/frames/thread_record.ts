import { ValueTag, valueFromTag, valuePayload, valueTag, type Value } from '../../../spec/blua32/value';
import type { Memory } from '../../memory/memory';
import type { HeapAllocator } from '../heap/heap_allocator';
import { FRAME_COMPLETION, FRAME_DETACHED_SLOTS, FRAME_EXCEPTION, FRAME_PROTECTED, FRAME_TYPE_DETACHED, FRAME_TYPE_PROTECTED, FRAME_SLOT_PROTECTED, FRAME_TYPE_MASK, FRAME_LINK_INDEX_SHIFT, FRAME_LINK_SLOT_SHIFT, FRAME_SLOT_CALLER_BASE, FRAME_SLOT_TAG_MASK, PROTECTED_CALL_BYTES, frameLinkFlags, frameVarargDistance } from './call_state';
import { MAIN_RAM_SIZE, RAM_RECORD_WORD_MASK } from '../../../spec/bmsx/memory_map';
import { writeLE32 } from '../../../common/endian';
import { ValueSlots } from '../values/value_slots';
import { VALUE_SLOT_BYTES } from '../values/value_storage';
import { BuiltinFunctionId } from '../../../spec/blua32/builtin';
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { INSTRUCTION_BYTES } from '../../../spec/blua32/instruction_format';
import type { BuiltinArgsView, BuiltinResults } from '../builtins/builtin_values';
import type { GcHeap } from '../heap/gc_heap';
import type { LuaHeap } from '../heap/lua_heap';
import * as Closure from './closure';
import * as Upvalue from './upvalue';
import { LuaExecutionError } from '../errors';
import { valueBool, valueInteger } from '../values/value';
import { integerOperand } from '../values/value_arithmetic';

import { GC_OBJECT_PREFIX, GC_RECORD_LINK } from '../heap/gc_object';

// Main-RAM Thread header lanes also consumed by the raw capture datapath.
export const enum ThreadField {
	Header = 0, Gray = GC_RECORD_LINK, Status = 8, Resumer = 12, Entry = 16, StackTop = 20, StackBlock = 24, StackCapacity = 28,
	// The running frame's base: LuaJIT's L->base. No frame stores its own; a frame below is found
	// from the link of the one above it (FrameCursor; C++ ThreadField::Base).
	Base = 32,
	ProtectedCapacity = 36, ErrorWord = 40, ErrorKind = 44, CallBase = 48, ReturnCount = 52,
	ProtectedDepth = 56,
	// The running frame's position; a suspended frame's is the link above it (C++ ThreadField::Pc).
	Pc = 60,
	ProtectedBlock = 64, OpenHead = 68, OpenThreadsNext = 72,
	// LuaJIT's MULTRES (C++ ThreadField::Multres): one word per thread, not per frame.
	Multres = 76,
	// The tag of Entry: a coroutine's function is a Closure or a RomFunction (C++ ThreadField::EntryTag).
	EntryTag = 80,
}

export const enum ThreadStatus { New, Running, Normal, Suspended, Dead, Failed }
export const THREAD_HEAP_BYTES = 84;
export const THREAD_STACK_SLOT_BYTES = VALUE_SLOT_BYTES;
export const MAX_THREAD_VALUE_SLOTS = (MAIN_RAM_SIZE / THREAD_STACK_SLOT_BYTES) | 0;
export const THREAD_INITIAL_VALUES = 8;
export const THREAD_RECORD_KIND = 4;
export const THREAD_CONTROL_COUNT_MASK = (1 << 18) - 1;
export interface FrameCapacities { functionValueRegisterCapacity(tag: number, word: number): number; }
export class ThreadLayout {
	public block = 0;
	public offset = 0;
	public capacity = 0;
	public continuations = 0;
	/** The running frame's base; 0 without a frame. */
	public base = 0;
	public protectedDepth = 0;
	public top = 0;
	public protectedBlock = 0;
	public protectedOffset = 0;
}
/**
 * One frame of a thread that is read from its stack alone, and the step to the frame below it
 * (C++ FrameCursor). LuaJIT walks the same way (lj_frame.h frame_prevl, frame_prevd). A frame that
 * a CALL word entered finds its caller's base from the call register in its link. A detached frame
 * was placed above its caller's whole extent, which no link field spans, so it keeps the caller's
 * base in a control slot (FRAME_SLOT_CALLER_BASE).
 * A walk starts at the running frame (ThreadField.Base, StackTop) and ends at the thread's first
 * frame, whose detached link has caller base 0: one step further the cursor's base is 0, which no
 * frame has. No count is kept (LuaJIT's lj_debug_frame walks to the stack bottom the same way).
 * Reading frame `index` is a walk: a loop over all frames advances one cursor.
 */
export class FrameCursor {
	public base = 0;
	/** One past the frame's registers: StackTop for the running frame, else the frame slot of the
	 * activation above it, or the lowest control slot of a detached one. */
	public end = 0;
	private stack = 0;
	public constructor(private readonly memory: Memory) {}
	/** Start at the running frame (base zero for an empty thread). */
	public toRunning(address: number): this {
		const memory = this.memory;
		this.stack = memory.readRamRecordWord(address + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK;
		this.base = memory.readRamRecordWord(address + ThreadField.Base);
		this.end = memory.readRamRecordWord(address + ThreadField.StackTop);
		return this;
	}
	public hasFrameKind(address: number, mask: number): boolean {
		for (this.toRunning(address); this.base !== 0; this.toCaller())
			if (this.flags & mask) return true;
		return false;
	}
	/** How many frames a thread has: a walk, for the debugger readers. Moves this cursor. */
	public count(address: number): number {
		let frames = 0;
		for (this.toRunning(address); this.base !== 0; this.toCaller()) ++frames;
		return frames;
	}
	/** Frame `index` of `depth`, counted from the thread's first frame. */
	public toFrame(address: number, index: number, depth: number): this {
		this.toRunning(address);
		for (let above = depth - 1; above > index; --above) this.toCaller();
		return this;
	}
	private tag(slot: number): number { return this.memory.readRamRecordWord(this.stack + slot * THREAD_STACK_SLOT_BYTES + 4); }
	/** 0, or a variadic window's distance from the slot below it to its real frame slot. */
	public get varargDistance(): number { return frameVarargDistance(this.tag(this.base - 1)); }
	/** The frame's real slot: below a variadic window's supplied arguments. */
	public get linkIndex(): number { return this.base - 1 - this.varargDistance; }
	public get linkWord(): number { return this.tag(this.linkIndex); }
	/** The frame's function: the value in the slot below its window. */
	public get functionWord(): number { return this.memory.readRamRecordWord(this.stack + (this.base - 1) * THREAD_STACK_SLOT_BYTES); }
	public get functionTag(): number { return this.tag(this.base - 1) & FRAME_SLOT_TAG_MASK; }
	/** The FRAME_* kind, from the link. */
	public get flags(): number { return frameLinkFlags(this.linkWord); }
	/** Where the frame below resumes, a word index in its function. */
	public get callerResumeIndex(): number { return this.linkWord >>> FRAME_LINK_INDEX_SHIFT; }
	public toCaller(): void {
		const slot = this.linkIndex, link = this.tag(slot);
		if ((link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED) {
			this.end = slot - FRAME_DETACHED_SLOTS;
			this.base = this.memory.readRamRecordWord(this.stack + (slot - FRAME_SLOT_CALLER_BASE) * THREAD_STACK_SLOT_BYTES);
		} else {
			this.end = (link & FRAME_TYPE_MASK) === FRAME_TYPE_PROTECTED ? slot - FRAME_SLOT_PROTECTED : slot;
			this.base = slot - ((link >>> FRAME_LINK_SLOT_SHIFT) & 0xff);
		}
	}
}
/** Physical Thread stack/control datapaths. Host execution views do not own these words. */
export class ThreadRecords {
	private readonly layout = new ThreadLayout();
	private readonly values = new ValueSlots(0);
	private readonly cursor: FrameCursor;
	public constructor(private readonly memory: Memory, private readonly arena: HeapAllocator, private readonly budget: LuaHeap) {
		this.cursor = new FrameCursor(memory);
	}
	/** `positions` reads a frame's position: its function's code address is the CPU's (CPU.readThreadFramePc). */
	public invokeDiagnostic(heap: GcHeap, positions: (thread: number, index: number) => number, id: BuiltinFunctionId, args: BuiltinArgsView, out: BuiltinResults): void {
		const { registers, base, length } = args, memory = this.memory;
		if (length === 0 || registers.getTag(base) !== ValueTag.Thread)
			throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const thread = registers.getThread(base, heap);
		const depth = this.cursor.count(thread);
		if (id === BuiltinFunctionId.FrameCount) {
			out.push(valueInteger(depth));
			return;
		}

		if (length < 2) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const index = integerOperand(registers.get(base + 1)) >>> 0;
		if (index >= depth) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const layout = this.layout;
		this.readLayout(thread, layout);
		const frame = this.cursor.toFrame(thread, index, depth);
		if (id === BuiltinFunctionId.FrameHeader) {
			const flags = frame.flags, tag = frame.functionTag, word = frame.functionWord;
			out.push(valueInteger(Closure.functionPrototype(memory, tag, word)));
			out.push(valueInteger(positions(thread, index)));
			// Derived as CPU.readFrameCallSitePc (C++ thread_record.cpp).
			const callerPc = index ? positions(thread, index - 1) : 0;
			out.push(valueInteger(!index || (flags & FRAME_EXCEPTION) !== 0 ? callerPc : callerPc - INSTRUCTION_BYTES));
			out.push(valueBool((flags & FRAME_COMPLETION) !== 0));
			out.push(valueInteger(Closure.functionDomain(memory, tag, word) >>> 0));
			out.push(valueBool((flags & FRAME_EXCEPTION) !== 0));
			out.push(valueBool((flags & FRAME_PROTECTED) !== 0));
			out.push(valueInteger(frame.end - frame.base));
			out.push(valueInteger(Closure.functionCaptureCount(memory, tag, word)));
			return;
		}

		const writing = id === BuiltinFunctionId.SetFrameRegister || id === BuiltinFunctionId.SetFrameUpvalue;
		if (length < (writing ? 4 : 3)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const operand = integerOperand(registers.get(base + 2)) >>> 0;
		if (id === BuiltinFunctionId.GetFrameRegister || id === BuiltinFunctionId.SetFrameRegister) {
			if (operand >= frame.end - frame.base) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const slot = frame.base + operand;
			this.values.bindRam(memory, layout.offset, layout.capacity);
			// A later activation's frame and control slots are not this frame's
			// variables: they lie at or above this frame's end.
			if (writing) this.values.set(slot, registers.get(base + 3));
			// A live frame slot reads as its function, without the link.
			else out.push(valueFromTag(this.values.getTag(slot) & FRAME_SLOT_TAG_MASK, this.values.getPayload(slot)));
		} else {
			if (operand >= Closure.functionCaptureCount(memory, frame.functionTag, frame.functionWord)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const cell = Closure.captureAddress(memory, frame.functionWord, operand);
			if (writing) Upvalue.store(heap, cell, registers.getTag(base + 3), registers.getPayload(base + 3));
			else out.push(Upvalue.load(memory, cell));
		}
	}
	public initializeRecord(address: number, block: number, entry: Value, white: number): void {
		const memory = this.memory, ram = memory.ramData(), offset = address & RAM_RECORD_WORD_MASK;
		const start = block & RAM_RECORD_WORD_MASK;
		ram.fill(0, offset, offset + THREAD_HEAP_BYTES);
		writeLE32(ram, offset + ThreadField.Header, THREAD_RECORD_KIND | (white << 8));
		writeLE32(ram, offset + ThreadField.Entry, valuePayload(entry));
		writeLE32(ram, offset + ThreadField.EntryTag, valueTag(entry));
		writeLE32(ram, offset + ThreadField.OpenThreadsNext, address);
		writeLE32(ram, offset + ThreadField.StackBlock, block);
		writeLE32(ram, offset + ThreadField.StackCapacity, THREAD_INITIAL_VALUES);
		memory.invalidateRamWrite(offset, THREAD_HEAP_BYTES);
		ram.fill(0, start, start + THREAD_INITIAL_VALUES * THREAD_STACK_SLOT_BYTES);
		memory.invalidateRamWrite(start, THREAD_INITIAL_VALUES * THREAD_STACK_SLOT_BYTES);
	}
	public readLayout(address: number, target: ThreadLayout): void {
		const memory = this.memory;
		target.block = memory.readRamRecordWord(address + ThreadField.StackBlock);
		target.offset = target.block & RAM_RECORD_WORD_MASK;
		target.capacity = memory.readRamRecordWord(address + ThreadField.StackCapacity);
		target.continuations = memory.readRamRecordWord(address + ThreadField.ProtectedCapacity) & THREAD_CONTROL_COUNT_MASK;
		target.base = memory.readRamRecordWord(address + ThreadField.Base);
		target.protectedDepth = memory.readRamRecordWord(address + ThreadField.ProtectedDepth) & THREAD_CONTROL_COUNT_MASK;
		target.top = memory.readRamRecordWord(address + ThreadField.StackTop);
		target.protectedBlock = memory.readRamRecordWord(address + ThreadField.ProtectedBlock);
		target.protectedOffset = target.protectedBlock & RAM_RECORD_WORD_MASK;
	}
	public openSlotTop(address: number): number {
		const head = this.memory.readRamRecordWord(address + ThreadField.OpenHead);
		return head ? (this.memory.readRamRecordWord(head + Upvalue.UPVALUE_REF) - (this.memory.readRamRecordWord(address + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK)) / THREAD_STACK_SLOT_BYTES + 1 : 0;
	}
	/** A frame slot that is an open capture (C++ Thread::capturesFrameSlot). */
	public capturesFrameSlot(address: number, argumentBase: number, frameSlot: number): boolean {
		if (this.openSlotTop(address) < argumentBase) return false;
		return this.hasOpenCapture(address, argumentBase - 1) || (frameSlot !== argumentBase - 1 && this.hasOpenCapture(address, frameSlot));
	}
	public hasOpenCapture(address: number, slot: number): boolean {
		const memory = this.memory;
		const word = (memory.readRamRecordWord(address + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK) + slot * THREAD_STACK_SLOT_BYTES;
		for (let cell = memory.readRamRecordWord(address + ThreadField.OpenHead); cell; cell = memory.readRamRecordWord(cell + Upvalue.UPVALUE_NEXT)) {
			const open = memory.readRamRecordWord(cell + Upvalue.UPVALUE_REF);
			if (open <= word) return open === word;
		}
		return false;
	}
	public allocationBytes(address: number): number {
		const layout = this.layout;
		this.readLayout(address, layout);
		return this.arena.allocationBytes(address - GC_OBJECT_PREFIX)
			+ this.arena.allocationBytes(layout.block)
			+ (layout.protectedBlock !== 0 ? this.arena.allocationBytes(layout.protectedBlock) : 0);
	}
	public clearStackRange(layout: ThreadLayout, first: number, end: number): void {
		const start = layout.offset + first * THREAD_STACK_SLOT_BYTES, bytes = (end - first) * THREAD_STACK_SLOT_BYTES;
		this.memory.ramData().fill(0, start, start + bytes);
		this.memory.invalidateRamWrite(start, bytes);
	}
	public resizeStackBacking(address: number, capacity: number): boolean {
		const memory = this.memory;
		const old = memory.readRamRecordWord(address + ThreadField.StackBlock);
		const previous = memory.readRamRecordWord(address + ThreadField.StackCapacity);
		const bytes = capacity * THREAD_STACK_SLOT_BYTES;
		const block = capacity > previous ? this.arena.resizeBacking(old, bytes) : old;
		if (block === 0) return false;
		const offset = block & RAM_RECORD_WORD_MASK;
		// realloc keeps the slots; new ones are nil (the all-zero Value).
		if (capacity > previous) {
			const added = offset + previous * THREAD_STACK_SLOT_BYTES;
			memory.ramData().fill(0, added, offset + bytes);
			memory.invalidateRamWrite(added, offset + bytes - added);
		}
		if (capacity < previous) this.arena.shrinkInPlace(old, bytes);
		// A moved block moves the open cells' slots with it.
		if (block !== old) {
			for (let cell = memory.readRamRecordWord(address + ThreadField.OpenHead); cell; cell = memory.readRamRecordWord(cell + Upvalue.UPVALUE_NEXT)) {
				const slot = (memory.readRamRecordWord(cell + Upvalue.UPVALUE_REF) - (old & RAM_RECORD_WORD_MASK)) / THREAD_STACK_SLOT_BYTES;
				memory.writeRamRecordWord(cell + Upvalue.UPVALUE_REF, offset + slot * THREAD_STACK_SLOT_BYTES);
			}
		}
		memory.writeRamRecordPair(address + ThreadField.StackBlock, block, capacity);
		this.budget.resizeRecordCharge(previous * THREAD_STACK_SLOT_BYTES, bytes);
		return true;
	}
	/** The protected-call records: the only control block a thread still has (C++ growProtected). */
	public growProtected(address: number, capacity: number): number {
		const memory = this.memory, ram = memory.ramData();
		const oldBlock = memory.readRamRecordWord(address + ThreadField.ProtectedBlock);
		const bytes = capacity * PROTECTED_CALL_BYTES;
		const block = oldBlock !== 0 ? this.arena.resizeBacking(oldBlock, bytes) : this.arena.allocate(bytes, true);
		if (block === 0) return 0;
		const offset = block & RAM_RECORD_WORD_MASK;
		const oldCapacity = memory.readRamRecordWord(address + ThreadField.ProtectedCapacity) & THREAD_CONTROL_COUNT_MASK;
		const occupied = (memory.readRamRecordWord(address + ThreadField.ProtectedDepth) & THREAD_CONTROL_COUNT_MASK) * PROTECTED_CALL_BYTES;
		ram.fill(0, offset + occupied, offset + bytes);
		memory.invalidateRamWrite(offset + occupied, bytes - occupied);
		memory.writeRamRecordWord(address + ThreadField.ProtectedBlock, block);
		memory.writeRamRecordWord(address + ThreadField.ProtectedCapacity, capacity);
		this.budget.resizeRecordCharge(oldCapacity * PROTECTED_CALL_BYTES, bytes);
		return block;
	}
	private shrinkProtected(address: number, block: number, capacity: number, depth: number): number {
		const stride = PROTECTED_CALL_BYTES;
		if (capacity <= 4 || depth * 3 >= capacity) return 0;
		const next = capacity >>> 1, bytes = next * stride;
		const start = block & RAM_RECORD_WORD_MASK, spare = start + depth * stride;
		this.memory.ramData().fill(0, spare, start + bytes);
		this.memory.invalidateRamWrite(spare, bytes - depth * stride);
		this.arena.shrinkInPlace(block, bytes);
		this.memory.writeRamRecordWord(address + ThreadField.ProtectedCapacity, next);
		this.budget.resizeRecordCharge(capacity * stride, bytes);
		return bytes;
	}
	/** A return gives a suspended frame its function's registers again (CPU.publishCaller), so the
	 * stack keeps room for them, as lj_state_shrinkstack keeps the largest frame + framesize. The
	 * function record belongs to the CPU's published images (C++ FrameCapacities). */
	public shrinkStack(address: number, layout: ThreadLayout, capacities: FrameCapacities): number {
		let retained = 0;
		if (layout.capacity > 16) {
			let used = layout.top;
			if (layout.base !== 0) {
				const frame = this.cursor.toRunning(address);
				for (frame.toCaller(); frame.base !== 0 && used * 3 < layout.capacity; frame.toCaller())
					used = Math.max(used, frame.base + capacities.functionValueRegisterCapacity(frame.functionTag, frame.functionWord));
			}
			if (used * 3 < layout.capacity && this.openSlotTop(address) <= (layout.capacity >>> 1)) {
				const next = layout.capacity >>> 1, bytes = next * THREAD_STACK_SLOT_BYTES;
				this.resizeStackBacking(address, next);
				retained = bytes;
			}
		}
		retained += this.shrinkProtected(address, layout.protectedBlock, layout.continuations, layout.protectedDepth);
		return retained;
	}
}
