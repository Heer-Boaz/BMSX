import type { Memory } from '../../../machine/ts/machine/memory/memory';
import { valueFromTag, type Value } from '../../../machine/ts/machine/cpu/value';

export const THREAD_INITIAL_VALUES = 8;
export const THREAD_INITIAL_FRAMES = 2;
export const THREAD_RECORD_KIND = 4;

export const enum ThreadStatus { New, Running, Normal, Suspended, Dead, Failed }

export const enum StockThreadField {
	Header = 0,
	Status = 8,
	Resumer = 12,
	Entry = 16,
	ErrorWord = 40,
	ErrorKind = 44,
}

export function readStockThreadError(memory: Memory, thread: number): Value {
	return valueFromTag(memory.readRamRecordByte(thread + StockThreadField.ErrorKind),
		memory.readRamRecordWord(thread + StockThreadField.ErrorWord));
}
