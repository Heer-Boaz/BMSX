import { ValueTag, type Value } from '../../../spec/blua32/value';
import { ValueSlots } from '../values/value_slots';

export const FFH_TAILCALL = -1;

// Borrowed argument windows and reusable return transport belong to builtin
// invocation. Neither introduces a second reference representation.
const EMPTY_VALUE_SLOTS = new ValueSlots(0);
export class BuiltinArgsView {
	private readonly aperture = new ValueSlots(0);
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
}
// As a LuaJIT library function pushes its results at L->top, a builtin's results lie above its
// arguments until its frame returns them: on the stack the collector scans, with the frame's link
// and the arguments intact (C++ BuiltinResults).
export class BuiltinResults {
	public static readonly frameHeaderCount = 9;
	private registers: ValueSlots | null = null;
	private base = 0;
	public count = 0;
	public bind(registers: ValueSlots, top: number): void {
		this.registers = registers;
		this.base = top;
		this.count = 0;
	}
	public clear(): void {
		this.registers = null;
		this.count = 0;
	}
	public push(value: Value): void {
		this.registers!.set(this.base + this.count++, value);
	}
	// ValueWriteTarget: table traversal writes a key/value pair by index.
	public setEncoded(index: number, tag: ValueTag, word: number): void {
		this.registers!.setEncoded(this.base + index, tag, word);
		if (index >= this.count) this.count = index + 1;
	}
	public setInteger(index: number, value: number): void { this.setEncoded(index, ValueTag.Integer, value >>> 0); }
	public setFloatBits(index: number, bits: number): void { this.setEncoded(index, ValueTag.Float, bits); }
	public setNil(index: number): void { this.setEncoded(index, ValueTag.Nil, 0); }
}
