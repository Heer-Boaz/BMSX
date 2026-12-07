import { ThreadField, ThreadStatus, THREAD_INITIAL_FRAMES, THREAD_CONTROL_COUNT_MASK } from './thread_record';
export { ThreadStatus, THREAD_HEAP_BYTES, THREAD_STACK_SLOT_BYTES, THREAD_INITIAL_VALUES, THREAD_INITIAL_FRAMES, THREAD_RECORD_KIND } from './thread_record';
import { THREAD_STACK_SLOT_BYTES } from './thread_record';
import { CallFrame, FrameField, FRAME_CONTROL_BYTES, FRAME_LINK_SHIFT, FRAME_SLOT_TAG_MASK, frameVarargDistance, PROTECTED_CALL_BYTES, PROTECTED_CALL_KIND_MASK, PROTECTED_HANDLER_SHIFT, PROTECTED_CALL_PARENT, PROTECTED_VALUE_TAG_SHIFT, ProtectedField, ProtectedCallKind } from './call_state';
import type { GcHeap } from './gc_heap';
import { valueFromTag, valueNil, valuePayload, valueTag, type Value } from './value';
import { writeLE32 } from '../../common/endian';
import { RAM_RECORD_WORD_MASK } from '../../spec/bmsx/memory_map';
import { ValueSlots } from './value_slots';
import * as Upvalue from './upvalue';

/** Reusable CPU execution bank bound to one raw Thread record; never a guest identity. */
export class Thread {
	public firstFrame: CallFrame | null = null;
	public currentFrame: CallFrame | null = null;
	public get frameDepth(): number { return this.read(ThreadField.FrameDepth) & THREAD_CONTROL_COUNT_MASK; }
	public readonly stackRegisters = new ValueSlots(0);
	public get stackTop(): number { return this.read(ThreadField.StackTop); }
	public get multres(): number { return this.read(ThreadField.Multres) | 0; }
	public set multres(top: number) { this.write(ThreadField.Multres, top); }
	// The running frame's position (C++ Thread::pc).
	public get pc(): number { return this.read(ThreadField.Pc); }
	public set pc(word: number) { this.write(ThreadField.Pc, word); }
	public set stackTop(top: number) { this.write(ThreadField.StackTop, top); }
	// Only the attached prefix is visible to the CPU and its observers.
	private lastBoundFrame: CallFrame | null = null;
	private parkedFrameViews: CallFrame | null = null;
	private boundFrameOffset = 0;
	private boundProtectedOffset = 0;
	private boundFrameCapacity = 0;
	private recordWordOffset = 0;
	public address = 0;
	public constructor(private readonly heap: GcHeap) {}
	public bindAddress(address: number): void {
		if (this.lastBoundFrame !== null) {
			this.lastBoundFrame.next = this.parkedFrameViews;
			this.parkedFrameViews = this.firstFrame;
			this.firstFrame = this.lastBoundFrame = null;
		}
		this.currentFrame = null;
		this.stackRegisters.unbind();
		this.boundFrameOffset = this.boundProtectedOffset = this.boundFrameCapacity = 0;
		this.address = address;
		this.recordWordOffset = (address & RAM_RECORD_WORD_MASK) >>> 2;
	}
	// Parked host references must not keep retired image catalogs alive.
	public dropParkedFrameViews(): void { this.parkedFrameViews = null; }

	private read(field: ThreadField): number { return this.heap.memory.ramWords[this.recordWordOffset + (field >>> 2)]; }
	private write(field: ThreadField, word: number): void { this.heap.memory.writeRamRecordWord(this.address + field, word); }

	public get status(): ThreadStatus { return this.read(ThreadField.Status); }
	public set status(status: ThreadStatus) { this.write(ThreadField.Status, status); }
	public get resumer(): number {
		const address = this.read(ThreadField.Resumer);
		return address === 0 ? 0 : this.heap.threadRecordAddress(address);
	}
	public set resumer(address: number) { this.write(ThreadField.Resumer, address); }
	public get entry(): number { return this.read(ThreadField.Entry); }
	public set entry(closure: number) { this.write(ThreadField.Entry, closure); }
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
	private get frameCapacity(): number { return this.read(ThreadField.FrameCapacity) & THREAD_CONTROL_COUNT_MASK; }
	private get protectedCapacity(): number { return this.read(ThreadField.ProtectedCapacity) & THREAD_CONTROL_COUNT_MASK; }
	public get protectedDepth(): number { return this.read(ThreadField.ProtectedDepth) & THREAD_CONTROL_COUNT_MASK; }
	public set protectedDepth(depth: number) { this.write(ThreadField.ProtectedDepth, depth); }
	private frameControlAddress(index: number): number {
		return this.boundFrameOffset + index * FRAME_CONTROL_BYTES;
	}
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
		const depth = this.protectedWord(index, ProtectedField.Caller);
		if (depth >= this.frameDepth) return null;
		let frame = this.currentFrame!;
		for (let at = this.frameDepth - 1; at > depth; --at) frame = frame.previous!;
		return frame;
	}
	public closingIndex(level: number): number {
		const index = this.protectedDepth - 1;
		return index >= 0 && (this.protectedWord(index, ProtectedField.Flags) & PROTECTED_CALL_KIND_MASK) === ProtectedCallKind.ClosingSlot
			&& this.protectedWord(index, ProtectedField.Caller) === this.frameDepth - 1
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
			const block = this.heap.budget.reserveThreadControls(this.address, ThreadField.ProtectedBlock, capacity, reserved, value);
			this.boundProtectedOffset = block & RAM_RECORD_WORD_MASK;
		}
		const address = this.protectedAddress(index);
		const memory = this.heap.memory, ram = memory.ramData();
		const valueFlag = valueTag(value) << PROTECTED_VALUE_TAG_SHIFT;
		writeLE32(ram, address + ProtectedField.Flags, kind | (parent ? PROTECTED_CALL_PARENT : 0) | valueFlag);
		writeLE32(ram, address + ProtectedField.Caller, this.frameDepth - 1);
		writeLE32(ram, address + ProtectedField.Base, base);
		writeLE32(ram, address + ProtectedField.Wanted, wanted);
		writeLE32(ram, address + ProtectedField.ValueWord, valuePayload(value));
		memory.invalidateRamWrite(address, PROTECTED_CALL_BYTES);
		this.protectedDepth = index + 1;
		return index;
	}

	public bindStack(): void {
		const capacity = this.read(ThreadField.StackCapacity);
		this.boundFrameCapacity = this.frameCapacity;
		const block = this.read(ThreadField.StackBlock) & RAM_RECORD_WORD_MASK;
		this.boundFrameOffset = this.read(ThreadField.FrameBlock) & RAM_RECORD_WORD_MASK;
		this.boundProtectedOffset = this.read(ThreadField.ProtectedBlock) & RAM_RECORD_WORD_MASK;
		this.bindFrameControls(this.boundFrameOffset);
		this.stackRegisters.bindRam(this.heap.memory, block, capacity);
		this.rebindFrames();
	}

	private rebindFrames(): void {
		for (let frame = this.currentFrame; frame !== null; frame = frame.previous)
			frame.registers.rebind(this.stackRegisters, frame.stackBase, frame.registers.capacity());
	}

	private bindFrameControls(start: number): void {
		let index = 0;
		for (let frame = this.firstFrame; frame !== null; frame = frame.next, ++index) {
			frame.bindControl(start + index * FRAME_CONTROL_BYTES);
		}
	}

	public resizeStack(capacity: number, root = valueNil()): void {
		const previous = this.stackRegisters.capacity();
		if (capacity === previous) return;
		if (capacity < previous) this.heap.threads.resizeStackBacking(this.address, capacity);
		else this.heap.budget.reserveThreadFrameStorage(this.address, capacity, 0, root);
		this.stackRegisters.bindRam(this.heap.memory, this.read(ThreadField.StackBlock) & RAM_RECORD_WORD_MASK, capacity);
		this.rebindFrames();
	}

	public reserveFrame(values: number, root = valueNil(), exception = false): void {
		const wanted = this.frameDepth + (exception ? 1 : 2);
		let frames = Math.max(THREAD_INITIAL_FRAMES, this.boundFrameCapacity);
		while (frames < wanted) frames *= 2;
		const valueChange = values === this.stackRegisters.capacity() ? 0 : values;
		const frameChange = frames === this.boundFrameCapacity ? 0 : frames;
		if (valueChange === 0 && frameChange === 0) return;
		this.heap.budget.reserveThreadFrameStorage(this.address, valueChange, frameChange, root);
		if (frameChange !== 0) {
			this.boundFrameCapacity = frameChange;
			this.boundFrameOffset = this.read(ThreadField.FrameBlock) & RAM_RECORD_WORD_MASK;
			this.bindFrameControls(this.boundFrameOffset);
		}
		if (valueChange !== 0) {
			this.stackRegisters.bindRam(this.heap.memory, this.read(ThreadField.StackBlock) & RAM_RECORD_WORD_MASK, valueChange);
			this.rebindFrames();
		}
	}

	/** Prepare the first inactive node; stack growth can collect before entry. */
	public acquireFrame(): CallFrame {
		const existing = this.currentFrame === null ? this.firstFrame : this.currentFrame.next;
		if (existing !== null) return existing;
		const frame = this.frameNode(this.currentFrame);
		frame.bindControl(this.frameControlAddress(this.frameDepth));
		return frame;
	}

	private frameNode(previous: CallFrame | null): CallFrame {
		const attached = previous === null ? this.firstFrame : previous.next;
		if (attached !== null) return attached;
		let frame = this.parkedFrameViews;
		if (frame !== null) {
			this.parkedFrameViews = frame.next;
			frame.next = null;
			frame.previous = previous;
			frame.registers.unbind();
			frame.executionImage = null!;
			frame.code = null;
		} else frame = new CallFrame(this, previous, this.heap);
		if (previous === null) this.firstFrame = frame;
		else previous.next = frame;
		this.lastBoundFrame = frame;
		return frame;
	}

	public enterFrame(frame: CallFrame): void {
		this.currentFrame = frame;
		this.publishDepth(this.frameDepth + 1);
	}

	private publishDepth(depth: number): void {
		const memory = this.heap.memory, offset = (this.address + ThreadField.FrameDepth) & RAM_RECORD_WORD_MASK;
		writeLE32(memory.ramData(), offset, depth);
		memory.invalidateRamWrite(offset, 4);
	}

	public detachFrameViews(): void {
		this.currentFrame = null;
		for (let frame = this.firstFrame; frame !== null; frame = frame.next) {
			frame.registers.unbind();
			frame.executionImage = null!;
			frame.code = null;
		}
	}

	public bindFrameViews(): void {
		this.detachFrameViews();
		const depth = this.frameDepth;
		for (let index = 0; index < depth; ++index) {
			const frame = this.frameNode(this.currentFrame);
			frame.code = null;
			frame.hotCallEntry = false;
			this.currentFrame = frame;
		}
		this.bindStack();
		// No control word stores an extent: the stack gives each view its own.
		for (let frame = this.currentFrame; frame !== null; frame = frame.previous) frame.registers.setSize(frame.registerCount);
	}

	public hasScopeExitWork(): boolean { return (this.read(ThreadField.OpenHead) | this.protectedDepth) !== 0; }
	public closeUpvalues(firstSlot: number): void {
		const head = this.read(ThreadField.OpenHead);
		if (head) this.closeOpenPrefix(head, firstSlot);
	}
	public closeFrameUpvalues(first: number): void {
		const head = this.read(ThreadField.OpenHead);
		if (head) {
			const base = first ? this.heap.memory.readRamRecordWord(this.frameControlAddress(first) + FrameField.StackBase) : 0;
			this.closeOpenPrefix(head, base);
		}
	}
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

	/** Only live activations own architectural frame controls. Scope exits close
	 * upvalues; RET consumes its results before retirement; the old bytes then have
	 * no meaning and need not be updated or cleared. */
	public leaveFrame(): void {
		const frame = this.currentFrame!;
		// The frame slot becomes the plain closure again. A result already placed on it has no link bits.
		const slot = frame.stackBase - 1, linked = this.stackRegisters.getTag(slot);
		if (linked >>> FRAME_LINK_SHIFT !== 0) {
			this.stackRegisters.setEncoded(slot, linked & FRAME_SLOT_TAG_MASK, this.stackRegisters.getPayload(slot));
			// A variadic window: the real slot below its arguments as well.
			const distance = frameVarargDistance(linked);
			if (distance !== 0) {
				const real = this.stackRegisters.getTag(slot - distance);
				if (real >>> FRAME_LINK_SHIFT !== 0) this.stackRegisters.setEncoded(slot - distance, real & FRAME_SLOT_TAG_MASK, this.stackRegisters.getPayload(slot - distance));
			}
		}
		this.currentFrame = frame.previous;
		// The caller's registers were set before the results were placed (CPU.publishCaller).
		this.stackTop = this.currentFrame === null ? 0 : this.currentFrame.stackBase + this.currentFrame.registers.capacity();
		this.publishDepth(this.frameDepth - 1);
		frame.executionImage = null!;
		frame.code = null;
		frame.registers.unbind();
	}

	/** Cold diagnostic/snapshot conversion; execution uses current/previous. */
	public frameAtDepth(index: number): CallFrame {
		let frame = this.firstFrame!;
		while (index-- > 0) frame = frame.next!;
		return frame;
	}

	public frameIndex(target: CallFrame): number {
		let frame = this.firstFrame;
		for (let index = 0; index < this.frameDepth; ++index, frame = frame!.next)
			if (frame === target) return index;
		return -1;
	}

	/** Keep the first spare (possibly prepared), then free alternate spares. */

}
