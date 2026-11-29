import type { Memory } from '../memory/memory';
import { FRAME_CONTROL_BYTES, FRAME_WINDOW_MASK } from './call_state';
import { RAM_RECORD_WORD_MASK } from '../../spec/bmsx/memory_map';

// Main-RAM execution context lanes.
export const enum ThreadField {
	StackTop = 20, StackBlock = 24, StackCapacity = 28,
	FrameCapacity = 32,
	FrameDepth = 56, FrameBlock = 64,
}

export const THREAD_HEAP_BYTES = 80;
export const THREAD_CONTROL_COUNT_MASK = (1 << 18) - 1;
export class ThreadLayout {
	public block = 0;
	public offset = 0;
	public capacity = 0;
	public frames = 0;
	public depth = 0;
	public top = 0;
	public frameBlock = 0;
	public frameOffset = 0;
}
/** Physical Thread stack/control datapaths. Host execution views do not own these words. */
export class ThreadRecords {
	public constructor(protected readonly memory: Memory) {}
	public readLayout(address: number, target: ThreadLayout): void {
		const memory = this.memory;
		target.block = memory.readRamRecordWord(address + ThreadField.StackBlock);
		target.offset = target.block & RAM_RECORD_WORD_MASK;
		target.capacity = memory.readRamRecordWord(address + ThreadField.StackCapacity);
		target.frames = memory.readRamRecordWord(address + ThreadField.FrameCapacity) & THREAD_CONTROL_COUNT_MASK;
		target.depth = memory.readRamRecordWord(address + ThreadField.FrameDepth) & THREAD_CONTROL_COUNT_MASK;
		target.top = memory.readRamRecordWord(address + ThreadField.StackTop) & FRAME_WINDOW_MASK;
		target.frameBlock = memory.readRamRecordWord(address + ThreadField.FrameBlock);
		target.frameOffset = target.frameBlock & RAM_RECORD_WORD_MASK;
	}
	public frameAddress(layout: ThreadLayout, index: number): number {
		return layout.frameOffset + index * FRAME_CONTROL_BYTES;
	}
}
