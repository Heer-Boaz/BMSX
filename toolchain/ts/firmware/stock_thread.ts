import type { Memory } from '../../../machine/ts/machine/memory/memory';
import { valueFromTag, type Value } from '../../../machine/ts/machine/cpu/value';

export const THREAD_INITIAL_VALUES = 8;
export const STOCK_ROOT_THREAD_ADDRESS = 0x083fc600;
export const STOCK_CURRENT_THREAD_ADDRESS = 0x083fc604;
export const STOCK_MONITOR_THREAD_ADDRESS = 0x083fc608;
export const THREAD_RECORD_KIND = 4;

export const enum ThreadStatus { New, Running, Normal, Suspended, Dead, Failed }

export const enum StockThreadField {
	Header = 0,
	Status = 8,
	Resumer = 12,
	Entry = 16,
	Backing = 20,
	Capacity = 24,
	ErrorWord = 32,
	ErrorKind = 36,
	Basis = 48,
	Domain = 56,
	Pc = 60,
}

export function readStockThreadError(memory: Memory, thread: number): Value {
	return valueFromTag(memory.readRamRecordByte(thread + StockThreadField.ErrorKind),
		memory.readRamRecordWord(thread + StockThreadField.ErrorWord));
}
