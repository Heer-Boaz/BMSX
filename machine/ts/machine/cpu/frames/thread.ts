import { valueFromTag, valuePayload, valueTag, type Value } from '../../../spec/blua32/value';
import { FrameCursor, ThreadField, ThreadStatus, THREAD_CONTROL_COUNT_MASK } from './thread_record';
export { ThreadStatus, THREAD_HEAP_BYTES, THREAD_STACK_SLOT_BYTES, THREAD_INITIAL_VALUES, THREAD_RECORD_KIND } from './thread_record';
import { THREAD_STACK_SLOT_BYTES } from './thread_record';
import { CallFrame, FRAME_LINK_SHIFT, FRAME_SLOT_TAG_MASK, frameVarargDistance, PROTECTED_CALL_BYTES, PROTECTED_CALL_KIND_MASK, PROTECTED_HANDLER_SHIFT, PROTECTED_CALL_PARENT, PROTECTED_NO_CALLER, PROTECTED_VALUE_TAG_SHIFT, ProtectedField, ProtectedCallKind } from './call_state';
import type { GcHeap } from '../heap/gc_heap';
import type { Blua32ExecutionImage } from '../image/execution_image';
import { valueNil } from '../values/value';
import { writeLE32 } from '../../../common/endian';
import { RAM_RECORD_WORD_MASK } from '../../../spec/bmsx/memory_map';
import { ValueSlots } from '../values/value_slots';
import * as Upvalue from './upvalue';

/** Reusable CPU execution bank bound to one raw Thread record; never a guest identity. */
export class Thread {
	/** Null without a frame, else the running view. */
	public currentFrame: CallFrame | null = null;
	/** How many frames the thread has: a walk of the links, for debugger readers and tests. */
	public get frameDepth(): number { return this.counter.count(this.address); }
	public readonly stackRegisters = new ValueSlots(0);
	public get stackTop(): number { return this.read(ThreadField.StackTop); }
	public get multres(): number { return this.read(ThreadField.Multres) | 0; }
	public set multres(top: number) { this.write(ThreadField.Multres, top); }
	// The running frame's position (C++ Thread::pc).
	public get pc(): number { return this.read(ThreadField.Pc); }
	public set pc(word: number) { this.write(ThreadField.Pc, word); }
	public set stackTop(top: number) { this.write(ThreadField.StackTop, top); }
	// The running frame's view, and the view a return hands over to (C++ Thread::m_running,
	// m_handover). A call rebinds the running view in place.
	private readonly running: CallFrame;
	private readonly handover: CallFrame;
	private handoverBound = false;
	private boundProtectedOffset = 0;
	private recordWordOffset = 0;
	private readonly cursor: FrameCursor;
	private readonly counter: FrameCursor;
	public address = 0;
	public constructor(private readonly heap: GcHeap) {
		this.cursor = new FrameCursor(heap.memory);
		this.counter = new FrameCursor(heap.memory);
		this.running = new CallFrame(this, heap);
		this.handover = new CallFrame(this, heap);
	}
	public bindAddress(address: number): void {
		this.detachFrameViews();
		this.stackRegisters.unbind();
		this.boundProtectedOffset = 0;
		this.address = address;
		this.recordWordOffset = (address & RAM_RECORD_WORD_MASK) >>> 2;
	}
	private read(field: ThreadField): number { return this.heap.memory.ramWords[this.recordWordOffset + (field >>> 2)]; }
	private write(field: ThreadField, word: number): void { this.heap.memory.writeRamRecordWord(this.address + field, word); }

	public get status(): ThreadStatus { return this.read(ThreadField.Status); }
	public set status(status: ThreadStatus) { this.write(ThreadField.Status, status); }
	public get resumer(): number {
		const address = this.read(ThreadField.Resumer);
		return address === 0 ? 0 : this.heap.threadRecordAddress(address);
	}
	public set resumer(address: number) { this.write(ThreadField.Resumer, address); }
	/** A new coroutine's function, nil once it runs. */
	public get entry(): Value { return valueFromTag(this.read(ThreadField.EntryTag), this.read(ThreadField.Entry)); }
	public set entry(value: Value) { this.write(ThreadField.Entry, valuePayload(value)); this.write(ThreadField.EntryTag, valueTag(value)); }
	public get callBase(): number { return this.read(ThreadField.CallBase) | 0; }
	public get returnCount(): number { return this.read(ThreadField.ReturnCount); }
	public setReturnWindow(base: number, count: number): void {
		this.heap.memory.writeRamRecordPair(this.address + ThreadField.CallBase, base, count);
	}
	public get error(): Value { return valueFromTag(this.heap.memory.readRamRecordByte(this.address + ThreadField.ErrorKind), this.read(ThreadField.ErrorWord)); }
	public set error(value: Value) {
		this.heap.memory.writeRamRecordPair(this.address + ThreadField.ErrorWord, valuePayload(value), valueTag(value));
	}

	public stackOffset(): number { return this.stackRegisters.ramOffset(); }
	private get protectedCapacity(): number { return this.read(ThreadField.ProtectedCapacity) & THREAD_CONTROL_COUNT_MASK; }
	public get protectedDepth(): number { return this.read(ThreadField.ProtectedDepth) & THREAD_CONTROL_COUNT_MASK; }
	public set protectedDepth(depth: number) { this.write(ThreadField.ProtectedDepth, depth); }
	private protectedAddress(index: number): number {
		return this.boundProtectedOffset + index * PROTECTED_CALL_BYTES;
	}
	public protectedWord(index: number, field: ProtectedField): number {
		return this.heap.memory.readRamRecordWord(this.protectedAddress(index) + field);
	}
	public setMessageHandlerDepth(index: number, depth: number): void {
		const kind = depth ? ProtectedCallKind.XPCallHandler : ProtectedCallKind.XPCallBody;
		this.heap.memory.writeRamRecordByte(this.protectedAddress(index) + ProtectedField.Flags, kind | (depth << PROTECTED_HANDLER_SHIFT));
	}
	public protectedCaller(index: number): CallFrame | null {
		const caller = this.protectedWord(index, ProtectedField.Caller);
		// The issuer runs, or a return is handing over to it.
		if (this.currentFrame !== null && this.running.stackBase === caller) return this.running;
		if (this.handoverBound && this.handover.stackBase === caller) return this.handover;
		return null;
	}
	public closingIndex(base: number, level: number): number {
		const index = this.protectedDepth - 1;
		return index >= 0 && (this.protectedWord(index, ProtectedField.Flags) & PROTECTED_CALL_KIND_MASK) === ProtectedCallKind.ClosingSlot
			&& this.protectedWord(index, ProtectedField.Caller) === base
			&& this.protectedWord(index, ProtectedField.Base) >= level ? index : -1;
	}
	public protectedValue(index: number): Value {
		const flags = this.protectedWord(index, ProtectedField.Flags);
		const tag = flags >>> PROTECTED_VALUE_TAG_SHIFT;
		return valueFromTag(tag, this.protectedWord(index, ProtectedField.ValueWord));
	}
	public pushProtectedCall(kind: ProtectedCallKind, parent: boolean, base: number, wanted: number, value: Value): number {
		const index = this.protectedDepth;
		const reserved = this.protectedCapacity;
		if (index === reserved) {
			const capacity = reserved === 0 ? 1 : reserved * 2;
			const block = this.heap.budget.reserveThreadProtected(this.address, capacity, reserved, value);
			this.boundProtectedOffset = block & RAM_RECORD_WORD_MASK;
		}
		const address = this.protectedAddress(index);
		const memory = this.heap.memory, ram = memory.ramData();
		const valueFlag = valueTag(value) << PROTECTED_VALUE_TAG_SHIFT;
		writeLE32(ram, address + ProtectedField.Flags, kind | (parent ? PROTECTED_CALL_PARENT : 0) | valueFlag);
		writeLE32(ram, address + ProtectedField.Caller, this.callerKey);
		writeLE32(ram, address + ProtectedField.Base, base);
		writeLE32(ram, address + ProtectedField.Wanted, wanted);
		writeLE32(ram, address + ProtectedField.ValueWord, valuePayload(value));
		memory.invalidateRamWrite(address, PROTECTED_CALL_BYTES);
		this.protectedDepth = index + 1;
		return index;
	}

	public bindStack(): void {
		const capacity = this.read(ThreadField.StackCapacity);
		const block = this.read(ThreadField.StackBlock) & RAM_RECORD_WORD_MASK;
		this.boundProtectedOffset = this.read(ThreadField.ProtectedBlock) & RAM_RECORD_WORD_MASK;
		this.stackRegisters.bindRam(this.heap.memory, block, capacity);
		this.rebindFrames();
	}

	private rebindFrames(): void {
		if (this.currentFrame !== null) this.running.registers.rebind(this.stackRegisters, this.running.stackBase, this.running.registers.capacity());
		// A return in progress: its caller's view moves with the stack as well.
		if (this.handoverBound) this.handover.registers.rebind(this.stackRegisters, this.handover.stackBase, this.handover.registers.capacity());
	}

	public reserveFrame(valueEnd: number, root: Value): void {
		if (valueEnd > this.stackRegisters.capacity()) this.resizeStack(Math.max(8, 1 << (32 - Math.clz32(valueEnd - 1))), root);
	}

	public reserveRegisterWindow(base: number, needed: number, root: Value): number {
		const capacity = Math.max(8, 1 << (32 - Math.clz32(needed - 1)));
		this.reserveFrame(base + capacity, root);
		return capacity;
	}

	public resizeStack(capacity: number, root = valueNil()): void {
		const previous = this.stackRegisters.capacity();
		if (capacity === previous) return;
		if (capacity < previous) this.heap.threads.resizeStackBacking(this.address, capacity);
		else this.heap.budget.reserveThreadStack(this.address, capacity, root);
		this.stackRegisters.bindRam(this.heap.memory, this.read(ThreadField.StackBlock) & RAM_RECORD_WORD_MASK, capacity);
		this.rebindFrames();
	}

	/** The view of the activation being entered: a call rebinds the running view in place. */
	public acquireFrame(): CallFrame { return this.running; }

	/** The frame a return hands over to: the caller's window, read from the leaving frame's link
	 * (CPU.publishCaller). Its code is bound when needed. */
	/** No caller takes over: the frame about to leave is the thread's first, or every frame is
	 * discarded. Also drops a view a faulting return left bound (C++ Thread::releaseHandover). */
	public releaseHandover(): void {
		Thread.releaseFrameView(this.handover);
		this.handoverBound = false;
	}
	public bindHandover(base: number, extent: number, image: Blua32ExecutionImage): CallFrame {
		const view = this.handover;
		view.stackBase = base;
		view.registers.rebind(this.stackRegisters, base, extent);
		view.executionImage = image;
		view.code = null;
		this.handoverBound = true;
		return view;
	}

	private installHandover(): void {
		const running = this.running, view = this.handover;
		running.stackBase = view.stackBase;
		running.registers.rebind(this.stackRegisters, view.stackBase, view.registers.capacity());
		running.executionImage = view.executionImage;
		running.code = view.code;
		Thread.releaseFrameView(view);
		this.handoverBound = false;
	}

	// Inactive views must not keep retired image catalogs alive.
	private static releaseFrameView(frame: CallFrame): void {
		frame.registers.unbind();
		frame.executionImage = null!;
		frame.code = null;
	}

	/** The running frame: its base is the thread's, as LuaJIT's L->base (C++ Thread::publishFrame). */
	public enterFrame(frame: CallFrame): void {
		this.currentFrame = frame;
		this.publishFrame(frame.stackBase + frame.registers.capacity(), frame.stackBase);
	}

	private publishFrame(top: number, base: number): void {
		this.stackTop = top;
		const memory = this.heap.memory, ram = memory.ramData(), record = this.address & RAM_RECORD_WORD_MASK;
		writeLE32(ram, record + ThreadField.Base, base);
		memory.invalidateRamWrite(record + ThreadField.Base, 4);
	}

	public detachFrameViews(): void {
		this.currentFrame = null;
		Thread.releaseFrameView(this.running);
		Thread.releaseFrameView(this.handover);
		this.handoverBound = false;
	}

	/** No frame stores its base or extent: the record gives the running view its own
	 * (ThreadField.Base, StackTop). Frames below it have no view (C++ Thread::bindFrameViews). */
	public bindFrameViews(): void {
		this.detachFrameViews();
		this.bindStack();
		if (this.base === 0) return;
		const cursor = this.cursor.toRunning(this.address), running = this.running;
		running.stackBase = cursor.base;
		running.registers.rebind(this.stackRegisters, cursor.base, cursor.end - cursor.base);
		this.currentFrame = running;
	}

	/** A closing JMP has work when the thread holds a protected record or a capture is open at
	 * or above the closed level. The open list runs from the highest slot down, so its head
	 * decides alone (ARM check_open). */
	public hasScopeExitWork(firstSlot: number): boolean {
		if (this.protectedDepth !== 0) return true;
		const head = this.read(ThreadField.OpenHead);
		return head !== 0
			&& this.heap.memory.readRamRecordWord(head + Upvalue.UPVALUE_REF) >= this.stackOffset() + firstSlot * THREAD_STACK_SLOT_BYTES;
	}
	public closeUpvalues(firstSlot: number): void {
		const head = this.read(ThreadField.OpenHead);
		if (head) this.closeOpenPrefix(head, firstSlot);
	}
	/** Close the captures of every frame above the one with this base (0: of all frames). */
	public closeUpvaluesAbove(base: number): void {
		const head = this.read(ThreadField.OpenHead);
		if (head) {
			// The lowest frame above that base: its window and everything above it.
			let first = 0;
			if (this.base !== 0) for (const frame = this.cursor.toRunning(this.address); frame.base > base; frame.toCaller()) first = frame.base;
			this.closeOpenPrefix(head, first);
		}
	}
	/** The running frame's base (ThreadField.Base); 0 without a frame. */
	public get base(): number { return this.read(ThreadField.Base); }
	/** How a protected record names the frame that issues it. */
	public get callerKey(): number { return this.currentFrame !== null ? this.base : PROTECTED_NO_CALLER; }
	private closeOpenPrefix(head: number, firstSlot: number): void {
		const memory = this.heap.memory;
		const level = this.stackOffset() + firstSlot * THREAD_STACK_SLOT_BYTES;
		let cell = head;
		do {
			if (memory.readRamRecordWord(cell + Upvalue.UPVALUE_REF) < level) break;
			const next = memory.readRamRecordWord(cell + Upvalue.UPVALUE_NEXT);
			Upvalue.close(this.heap, cell);
			cell = next;
		} while (cell);
		if (head !== cell) {
			const link = this.address + ThreadField.OpenHead;
			memory.writeRamRecordWord(link, cell);
			if (cell) memory.writeRamRecordWord(cell - Upvalue.UPVALUE_PREV_LINK_BEFORE, link);
		}
	}

	/** Clear the link bits of a discarded frame's slots: they become plain closures again. A
	 * result already placed on one has no link bits. */
	private unlinkFrameSlot(slot: number): void {
		const slots = this.stackRegisters, linked = slots.getTag(slot);
		if (linked >>> FRAME_LINK_SHIFT === 0) return;
		slots.setEncoded(slot, linked & FRAME_SLOT_TAG_MASK, slots.getPayload(slot));
		// A variadic window: the real slot below its arguments as well.
		const distance = frameVarargDistance(linked);
		if (distance !== 0) {
			const real = slots.getTag(slot - distance);
			if (real >>> FRAME_LINK_SHIFT !== 0) slots.setEncoded(slot - distance, real & FRAME_SLOT_TAG_MASK, slots.getPayload(slot - distance));
		}
	}

	/** The hand-over view (the survivor) becomes the running one, or none when no frame is left. */
	private retire(): void {
		// A thread's first frame has no caller to hand over to (CPU.publishCaller), and an unwind
		// of every frame binds none (CPU.unwindToBase).
		if (!this.handoverBound) {
			this.currentFrame = null;
			this.publishFrame(0, 0);
			Thread.releaseFrameView(this.running);
			return;
		}
		// The caller's view was derived, and its registers set, before the results were placed
		// (CPU.publishCaller).
		this.installHandover();
		this.publishFrame(this.running.stackBase + this.running.registers.capacity(), this.running.stackBase);
	}

	/** A departed activation leaves nothing to retire but its frame slot. Scope exits close
	 * upvalues; RET consumes its results before this. */
	public leaveFrame(): void {
		this.unlinkFrameSlot(this.running.stackBase - 1);
		this.retire();
	}

	/** Discard `count` frames whose results nobody takes (C++ Thread::discardFrames). */
	public discardFrames(count: number): void {
		const frame = this.cursor.toRunning(this.address);
		for (let left = count; left !== 0; --left) {
			const slot = frame.base - 1;
			// Follow the link before unlinking erases the caller and vararg distance.
			if (left > 1) frame.toCaller();
			this.unlinkFrameSlot(slot);
		}
		this.retire();
	}

}
