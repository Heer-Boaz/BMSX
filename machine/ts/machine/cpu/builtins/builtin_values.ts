import type { GcHeap } from '../heap/gc_heap';
import { ValueTag, type Value } from '../../../spec/blua32/value';
import { ValueSlots } from '../values/value_slots';

export const FFH_TAILCALL = -1;

// Borrowed argument windows and reusable return transport belong to builtin
// invocation. Neither introduces a second reference representation.
const EMPTY_VALUE_SLOTS = new ValueSlots(0);
export class BuiltinArgsView {
	private readonly aperture = new ValueSlots(0);
	private detached: ValueSlots | null = null;
	public registers = EMPTY_VALUE_SLOTS;
	public base = 0;
	public length = 0;
	public bind(registers: ValueSlots, base: number, length: number): void {
		this.length = length;
		if (base + length > registers.capacity()) {
			this.aperture.rebind(registers, base, length);
			this.registers = this.aperture; this.base = 0;
		} else {
			this.registers = registers; this.base = base;
		}
	}
	public clear(): void {
		if (this.registers === this.aperture) this.aperture.unbind();
		this.registers = EMPTY_VALUE_SLOTS; this.base = 0; this.length = 0;
	}
	public bindDetached(first: Value, second?: Value, third?: Value): void {
		const slots = this.detached ??= new ValueSlots(3);
		slots.set(0, first);
		if (second !== undefined) slots.set(1, second);
		if (third !== undefined) slots.set(2, third);
		this.registers = slots;
		this.base = 0;
		this.length = third !== undefined ? 3 : second !== undefined ? 2 : 1;
	}
}
// A CALL borrows its callable and argument slots for FFH_RES. Detached
// returns instead own their values until the continuation consumes them.
export class BuiltinResults {
	public static readonly frameHeaderCount = 9;
	public length = 0;
	private registers: ValueSlots | null = null;
	private detached: ValueSlots | null = null;
	private base = 0;
	private limit = 0;
	public get slots(): ValueSlots { return this.detached ??= new ValueSlots(BuiltinResults.frameHeaderCount); }
	public bind(registers: ValueSlots, base: number, limit: number): void {
		this.registers = registers;
		this.base = base;
		this.limit = limit;
	}
	public clear(): void {
		this.registers = null;
		this.length = 0;
	}
	public push(value: Value): void {
		if (!this.registers) this.slots.set(this.length, value);
		else if (this.length < this.limit) this.registers.set(this.base + this.length, value);
		++this.length;
	}
	public setEncoded(index: number, tag: ValueTag, word: number): void {
		if (!this.registers) this.slots.setEncoded(index, tag, word);
		else if (index < this.limit) this.registers.setEncoded(this.base + index, tag, word);
		if (index >= this.length) this.length = index + 1;
	}
	public setInteger(index: number, value: number): void { this.setEncoded(index, ValueTag.Integer, value >>> 0); }
	public setFloatBits(index: number, bits: number): void { this.setEncoded(index, ValueTag.Float, bits); }
	public setNil(index: number): void { this.setEncoded(index, ValueTag.Nil, 0); }
	public markDetached(heap: GcHeap): void {
		if (!this.registers) for (let i = 0; i < this.length; ++i) heap.markValue(this.slots.get(i));
	}
}
