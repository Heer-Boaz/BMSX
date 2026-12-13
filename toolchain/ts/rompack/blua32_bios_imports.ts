import { SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import {
	BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET,
	BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET,
	BLUA32_TABLE_TEMPLATE_HEADER_SIZE,
	BLUA32_TABLE_TEMPLATE_VALUE_SIZE,
} from '../../../machine/ts/spec/blua32/image_format';
import { staticTableGet } from '../../../machine/ts/spec/blua32/static_table';
import { ValueTag, valueFromTag, valuePayload, valueTag, type Value } from '../../../machine/ts/spec/blua32/value';
import { integerConstant } from '../lua/number';
import type {
	ProgramSystemView,
	StaticKey,
	StaticReference,
	StaticValue,
	SystemStaticTable,
} from '../lua/compiler/static_value';
import { blua32ImageBase, decodeBlua32RomImage, type Blua32EncodedConstant, type Blua32ImageBase, type Blua32ImageLayout } from './blua32_image';

export type Blua32BiosImports = {
	readonly cartridgeStaticRamBase: number;
	/** The system image as a cart's compiler sees it, read from its ROM. */
	readonly system: ProgramSystemView;
	/** The BIOS Strings and bank names a cart links against. */
	readonly base: Blua32ImageBase;
};

/** Read what a cart links against from the mapped system ROM bytes. */
export function readBlua32BiosImports(rom: Uint8Array): Blua32BiosImports {
	return blua32BiosImports(decodeBlua32RomImage(rom, SYSTEM_ROM_BASE)!);
}

/** What a cart links against: the linked system image's RAM footprint, Strings, names and static values. */
export function blua32BiosImports(system: Blua32ImageLayout): Blua32BiosImports {
	const base = blua32ImageBase(system);
	return {
		cartridgeStaticRamBase: system.header.bssAddress + system.header.bssByteCount,
		system: new SystemImageView(system, base),
		base,
	};
}

const ARRAY_SIZE_WORD = BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET >>> 2;
const HASH_SIZE_WORD = BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET >>> 2;
const HEADER_WORDS = BLUA32_TABLE_TEMPLATE_HEADER_SIZE >>> 2;
const VALUE_WORDS = BLUA32_TABLE_TEMPLATE_VALUE_SIZE >>> 2;

// The system image's static values, read in place: a ROM table entry is the
// lookup the machine does on a RomTable, over the same record words.
class SystemImageView implements ProgramSystemView {
	public readonly constGlobals = new Map<string, StaticReference | null>();
	private readonly words: Uint32Array;
	private readonly tables = new Map<number, SystemStaticTable>();
	private readonly moduleTable: SystemStaticTable | null;

	public constructor(private readonly image: Blua32ImageLayout, private readonly base: Blua32ImageBase) {
		const bytes = image.bytes;
		this.words = (bytes.byteOffset & 3) === 0
			? new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >>> 2)
			: new Uint32Array(bytes.slice().buffer, 0, bytes.byteLength >>> 2);
		for (const { name, linked, value } of image.constGlobals) {
			this.constGlobals.set(name, linked ? this.reference(value) : null);
		}
		this.moduleTable = image.header.moduleTableAddress === 0 ? null : this.table(image.header.moduleTableAddress);
	}

	public module(path: string): StaticValue | undefined {
		return this.moduleTable?.get({ kind: 'string', value: path });
	}

	private reference(value: Blua32EncodedConstant): StaticReference {
		const linked = value as Exclude<Blua32EncodedConstant, null | boolean | string | { kind: 'integer' | 'float' }>;
		switch (linked.kind) {
			case 'builtin': return { kind: 'function', value: linked };
			case 'rom_function': return { kind: 'function', value: { kind: 'system_function', address: linked.address } };
			case 'rom_table': return { kind: 'table', table: this.table(linked.address) };
		}
	}

	private table(address: number): SystemStaticTable {
		let table = this.tables.get(address);
		if (table === undefined) {
			table = { kind: 'system', address, get: key => this.entry(address, key) };
			this.tables.set(address, table);
		}
		return table;
	}

	private entry(address: number, key: StaticKey): StaticValue | undefined {
		const keyValue = this.keyValue(key);
		if (keyValue === undefined) return undefined;
		const words = this.words, record = (address - this.image.address) >>> 2;
		const arraySize = words[record + ARRAY_SIZE_WORD], hashSize = words[record + HASH_SIZE_WORD];
		const array = record + HEADER_WORDS;
		const value = staticTableGet(words, array, arraySize, words, array + arraySize * VALUE_WORDS, hashSize, keyValue);
		return valueTag(value) === ValueTag.Nil ? undefined : this.staticValue(value);
	}

	// A String key the system image has no record of is no key of its tables.
	private keyValue(key: StaticKey): Value | undefined {
		switch (key.kind) {
			case 'boolean': return valueFromTag(key.value ? ValueTag.True : ValueTag.False);
			case 'number': return valueFromTag(key.value.kind === 'integer' ? ValueTag.Integer : ValueTag.Float, key.value.word);
			case 'string': {
				const id = this.base.findString(key.value);
				return id === undefined ? undefined : valueFromTag(ValueTag.String, id);
			}
		}
	}

	private staticValue(value: Value): StaticValue {
		const payload = valuePayload(value);
		switch (valueTag(value)) {
			case ValueTag.False: return { kind: 'boolean', value: false };
			case ValueTag.True: return { kind: 'boolean', value: true };
			case ValueTag.Integer: return { kind: 'number', value: integerConstant(payload) };
			case ValueTag.Float: return { kind: 'number', value: { kind: 'float', word: payload } };
			case ValueTag.String: return { kind: 'string', value: this.base.stringAt(payload) };
			case ValueTag.BuiltinFunction: return { kind: 'function', value: { kind: 'builtin', id: payload } };
			case ValueTag.RomFunction: return { kind: 'function', value: { kind: 'system_function', address: payload } };
			case ValueTag.RomTable: return { kind: 'table', table: this.table(payload) };
		}
		throw new Error(`BLua32 system table value tag ${valueTag(value)} is not storable in ROM.`);
	}
}
