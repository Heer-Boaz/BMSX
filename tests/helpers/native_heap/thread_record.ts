import { ThreadStatus } from '../../../toolchain/ts/firmware/stock_thread';
import { ThreadField, ThreadLayout } from '../../../machine/ts/machine/cpu/thread_record';
export { ThreadField, ThreadStatus, ThreadLayout };
import { ThreadRecords as PhysicalThreadRecords } from '../../../machine/ts/machine/cpu/thread_record';
import type { Memory } from '../../../machine/ts/machine/memory/memory';
import type { HeapAllocator } from './heap_allocator';
import { FRAME_COMPLETION, FRAME_CONTROL_BYTES, FRAME_EXCEPTION, FRAME_WINDOW_MASK, FrameField, frameExecutionBank, frameCaptureCount } from '../../../machine/ts/machine/cpu/call_state';
import { MAIN_RAM_SIZE, RAM_RECORD_WORD_MASK } from '../../../machine/ts/spec/bmsx/memory_map';
import { ValueSlots } from '../../../machine/ts/machine/cpu/value_slots';
import { BIOS_FAULT_INVALID_ARGUMENT } from '../bios_fault_reason';
import type { LuaHeap } from './lua_heap';
import * as Closure from '../../../toolchain/ts/firmware/stock_closure';
import * as Upvalue from '../../../toolchain/ts/firmware/stock_upvalue';
import { ValueTag, valueBool, valueInteger } from '../../../machine/ts/machine/cpu/value';
import { integerOperand } from '../../../machine/ts/machine/cpu/value_arithmetic';

import { GC_OBJECT_PREFIX } from '../../../toolchain/ts/firmware/stock_object_layout';
export const THREAD_HEAP_BYTES = 80;
export const THREAD_STACK_SLOT_BYTES = 5;
export const MAX_THREAD_VALUE_SLOTS = (MAIN_RAM_SIZE / THREAD_STACK_SLOT_BYTES) | 0;
export const THREAD_CONTROL_COUNT_MASK = (1 << 18) - 1;
/** Physical Thread stack/control datapaths. Host execution views do not own these words. */
export class ThreadRecords extends PhysicalThreadRecords {
	private readonly layout = new ThreadLayout();
	private readonly values = new ValueSlots(0);
	public constructor(memory: Memory, private readonly arena: HeapAllocator, private readonly budget: LuaHeap) { super(memory); }
	public allocationBytes(address: number): number {
		const layout = this.layout;
		this.readLayout(address, layout);
		return this.arena.allocationBytes(address - GC_OBJECT_PREFIX)
			+ this.arena.allocationBytes(layout.block) + this.arena.allocationBytes(layout.frameBlock);
	}
	public clearStackRange(layout: ThreadLayout, first: number, end: number): void {
		const count = end - first;
		if (layout.capacity > (MAIN_RAM_SIZE - layout.offset) / THREAD_STACK_SLOT_BYTES) {
			this.values.bindRam(this.memory, layout.offset, layout.capacity, false, true);
			this.values.clear(count, first);
			return;
		}
		const word = layout.offset + first * 4, tag = layout.offset + layout.capacity * 4 + first;
		this.memory.ramWords.fill(0, word >>> 2, (word + count * 4) >>> 2);
		this.memory.ramData().fill(0, tag, tag + count);
		this.memory.invalidateRamWrite(word, count * 4);
		this.memory.invalidateRamWrite(tag, count);
	}
	public resizeStackBacking(address: number, capacity: number): boolean {
		const memory = this.memory;
		const old = memory.readRamRecordWord(address + ThreadField.StackBlock);
		const previous = memory.readRamRecordWord(address + ThreadField.StackCapacity);
		const bytes = capacity * THREAD_STACK_SLOT_BYTES;
		const block = capacity > previous ? this.arena.resizeBacking(old, bytes) : old;
		if (block === 0) return false;
		const ram = memory.ramData(), offset = block & RAM_RECORD_WORD_MASK;
		const oldTags = offset + previous * 4, tags = offset + capacity * 4, kept = Math.min(previous, capacity);
		ram.copyWithin(tags, oldTags, oldTags + kept);
		if (capacity > previous) {
			ram.fill(0, oldTags, tags);
			ram.fill(0, tags + previous, offset + bytes);
		}
		memory.invalidateRamWrite(offset + kept * 4, bytes - kept * 4);
		if (capacity < previous) this.arena.shrinkBacking(old, bytes);
		memory.writeRamRecordPair(address + ThreadField.StackBlock, block, capacity);
		this.budget.resizeRecordCharge(previous * THREAD_STACK_SLOT_BYTES, bytes);
		return true;
	}
	public shrinkStack(address: number, layout: ThreadLayout): number {
		let retained = 0;
		if (layout.capacity > 16) {
			let used = layout.top;
			for (let index = 0; index < layout.depth && used * 3 < layout.capacity; ++index) {
				const frame = this.frameAddress(layout, index);
				used = Math.max(used, (this.memory.readRamRecordWord(frame + FrameField.StackBase) & FRAME_WINDOW_MASK)
					+ (this.memory.readRamRecordWord(frame + FrameField.StackCapacity) & FRAME_WINDOW_MASK));
			}
			if (used * 3 < layout.capacity) {
				const next = layout.capacity >>> 1, bytes = next * THREAD_STACK_SLOT_BYTES;
				this.resizeStackBacking(address, next);
				retained = bytes;
			}
		}
		if (layout.frames > 4 && layout.depth * 3 < layout.frames) {
			const next = layout.frames >>> 1, bytes = next * FRAME_CONTROL_BYTES;
			const used = layout.depth * FRAME_CONTROL_BYTES;
			const spare = layout.frameOffset + used;
			this.memory.ramData().fill(0, spare, layout.frameOffset + bytes);
			this.memory.invalidateRamWrite(spare, bytes - used);
			this.arena.shrinkBacking(layout.frameBlock, bytes);
			this.memory.writeRamRecordWord(address + ThreadField.FrameCapacity, next);
			this.budget.resizeRecordCharge(layout.frames * FRAME_CONTROL_BYTES, bytes);
			retained += bytes;
		}
		return retained;
	}
}
