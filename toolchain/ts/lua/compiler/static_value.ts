import type { LuaBoundReference } from '../semantic/frontend';
import { integerConstant, numberConstantInteger, numberConstantKey } from '../number';
import type { StaticScalar } from '../static/scalar';
import type { ProgramFunctionValue } from './program';
import type { ProgramLinkValueExpression } from './program_object';

/**
 * A value the compiler knows completely before the program runs: what a
 * `module<const>` exports, and every value reached from it. Tables are ROM
 * tables (ValueTag.RomTable): the linker writes each as a static table record,
 * and a read of one with a known key folds to its entry at compile time.
 */
export type StaticValue =
	| StaticScalar
	| StaticReference
	| { readonly kind: 'bss_addr' | 'data_addr' | 'rodata_addr'; readonly symbolHandle: string }
	| { readonly kind: 'link_value'; readonly modulePath: string; readonly expression: ProgramLinkValueExpression };

export type StaticAddress = Extract<StaticValue, { readonly symbolHandle: string }>;

export function storageAddress(reference: LuaBoundReference): StaticAddress | undefined {
	const declaration = reference.kind === 'global_access' ? reference.decl : reference;
	switch (declaration?.kind) {
		case 'bss': return { kind: 'bss_addr', symbolHandle: declaration.id };
		case 'data': return { kind: 'data_addr', symbolHandle: declaration.id };
		case 'rodata': return { kind: 'rodata_addr', symbolHandle: declaration.id };
	}
}

/** A function or a ROM table: a value with an identity that a local can always hold. */
export type StaticReference =
	| { readonly kind: 'function'; readonly value: ProgramFunctionValue }
	| { readonly kind: 'table'; readonly table: StaticTable };

/** A static value without an identity: a scalar, a storage address or a link value. */
export type StaticConstant = Exclude<StaticValue, StaticReference>;

/** The entry at a path of string keys, or undefined when a step is no table. */
export function staticValueAtPath(value: StaticValue, path: ReadonlyArray<string>): StaticValue | undefined {
	for (const key of path) {
		if (value.kind !== 'table') return undefined;
		value = value.table.get({ kind: 'string', value: key }) ?? { kind: 'nil' };
	}
	return value;
}

/** What may be a key of a ROM table: a canonical, non-nil scalar (no NaN). */
export type StaticKey = Exclude<StaticScalar, { kind: 'nil' }>;

/**
 * A table whose content is final: a table of this program, which this
 * program's link writes as a static table record, or a ROM table of the system
 * image, which a cart reads from the BIOS ROM.
 */
export type StaticTable = ProgramStaticTable | SystemStaticTable;

export const enum BinarySelection { Min = 'min', Max = 'max' }

/** What a cart program sees of the system image it links against, read from the BIOS ROM. */
export type ProgramSystemView = {
	/** The BIOS `global<const>` names, with the value each holds when a cart starts (null: not known at link time). */
	readonly constGlobals: ReadonlyMap<string, StaticReference | null>;
	/** The value of a public const module of the system image. */
	module(path: string): StaticValue | undefined;
	/** The two-argument path returns one of its arguments after a strict comparison. */
	binarySelection(address: number): BinarySelection | undefined;
	/** Apply a linked table constructor without running arbitrary BIOS code. */
	construct(address: number, args: readonly StaticValue[]): ProgramStaticTable | undefined;
};

/** A ROM table of the system image, named by its record address. */
export interface SystemStaticTable {
	readonly kind: 'system';
	readonly address: number;
	/** The entry of a canonical key; undefined when the table has none. */
	get(key: StaticKey): StaticValue | undefined;
}

/** canonicalTableKey: an integral Float key is its Integer. Undefined for a NaN key. */
export function canonicalStaticKey(key: StaticKey): StaticKey | undefined {
	if (key.kind !== 'number' || key.value.kind !== 'float') return key;
	if ((key.value.word & 0x7fffffff) > 0x7f800000) return undefined;
	const integer = numberConstantInteger(key.value);
	return integer === null ? key : { kind: 'number', value: integerConstant(integer) };
}

function keyIdentity(key: StaticKey): string | number | boolean {
	return key.kind === 'number' ? numberConstantKey(key.value) : key.kind === 'string' ? `s${key.value}` : key.value;
}

/** A table of this program: positional entries 1..n, then the other keys in source order. */
export class ProgramStaticTable {
	public readonly kind = 'program';
	public readonly array: StaticValue[] = [];
	private readonly fields = new Map<string | number | boolean, { key: StaticKey; value: StaticValue }>();

	/** The entry of a canonical key; undefined when the table has none. */
	public get(key: StaticKey): StaticValue | undefined {
		if (key.kind === 'number' && key.value.kind === 'integer') {
			const index = key.value.word | 0;
			if (index >= 1 && index <= this.array.length) return this.array[index - 1];
		}
		return this.fields.get(keyIdentity(key))?.value;
	}

	/** A later entry for a key replaces the earlier one; a nil value removes it. */
	public set(key: StaticKey, value: StaticValue): void {
		if (key.kind === 'number' && key.value.kind === 'integer') {
			const index = key.value.word | 0;
			if (index >= 1 && index <= this.array.length) {
				this.array[index - 1] = value;
				return;
			}
		}
		if (value.kind === 'nil') this.fields.delete(keyIdentity(key));
		else this.fields.set(keyIdentity(key), { key, value });
	}

	public entries(): IterableIterator<{ key: StaticKey; value: StaticValue }> {
		return this.fields.values();
	}

	public get keyedCount(): number {
		return this.fields.size;
	}
}
