import { Bc } from '../../../machine/ts/spec/blua32/bytecode';
import { instructionABC, instructionAD, instructionAJ, instructionOp, instructionA, instructionB, instructionC, instructionD, INSTRUCTION_BYTES } from '../../../machine/ts/spec/blua32/instruction_format';
import { encodeFixedValueCount, VARARG_COUNT } from '../../../machine/ts/spec/blua32/opcode';
import { SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import {
	BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET,
	BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET,
	BLUA32_TABLE_TEMPLATE_HEADER_SIZE,
	BLUA32_TABLE_TEMPLATE_VALUE_SIZE,
} from '../../../machine/ts/spec/blua32/image_format';
import { staticTableGet } from '../../../machine/ts/spec/blua32/static_table';
import { ValueTag, valueFromTag, valuePayload, valueTag, type Value } from '../../../machine/ts/spec/blua32/value';
import { integerConstant, type NumberConstant } from '../lua/number';
import {
	BinarySelection,
	ProgramStaticTable,
	type ProgramSystemView,
	type StaticKey,
	type StaticReference,
	type StaticValue,
	type SystemStaticTable,
} from '../lua/compiler/static_value';
import { blua32FunctionIndexAtAddress, blua32ImageBase, decodeBlua32RomImage, type Blua32EncodedConstant, type Blua32ImageBase, type Blua32ImageLayout } from './blua32_image';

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

type RecordConstructor = {
	readonly array: StaticValue[];
	readonly fields: { key: StaticKey; value: StaticValue }[];
	readonly parameters: { key: StaticKey; index: number }[];
};

const NIL: StaticValue = { kind: 'nil' };

// The system image's static values, read in place: a ROM table entry is the
// lookup the machine does on a RomTable, over the same record words.
class SystemImageView implements ProgramSystemView {
	public readonly constGlobals = new Map<string, StaticReference | null>();
	private readonly words: Uint32Array;
	private readonly constructors = new Map<number, RecordConstructor>();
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

	// Prove the executed path in the linked image, not a symbol called 'min'
	// or 'max'. With exactly two arguments the arity branch skips the jump;
	// the two returns must select the original operands, including on ties.
	public binarySelection(address: number): BinarySelection | undefined {
		const fn = this.image.functions[blua32FunctionIndexAtAddress(this.image, address)];
		if (!fn.isVararg || fn.numParams !== 0 || fn.codeByteCount < 8 * INSTRUCTION_BYTES) return undefined;
		const code = this.words, pc = (fn.codeAddress - this.image.address) >>> 2;
		const count = instructionA(code[pc]), check = code[pc + 1];
		if (code[pc] !== instructionAD(Bc.VARARG, count, VARARG_COUNT)
			|| instructionOp(check) !== Bc.NEVK || instructionB(check) !== count) return undefined;
		const arity = this.constant(this.image.constants[fn.constantBase + instructionC(check)]);
		if (arity.kind !== 'number' || arity.value.kind !== 'integer' || arity.value.word !== 2) return undefined;
		const first = instructionA(code[pc + 3]), second = first + 1;
		if (code[pc + 3] !== instructionAD(Bc.VARARG, first, encodeFixedValueCount(2))
			|| code[pc + 5] !== instructionAJ(Bc.JMP, 0, 1)
			|| code[pc + 6] !== instructionAD(Bc.RET, second, encodeFixedValueCount(1))
			|| code[pc + 7] !== instructionAD(Bc.RET, first, encodeFixedValueCount(1))) return undefined;
		const compare = code[pc + 4];
		if (compare === instructionABC(Bc.NLTVV, 0, second, first)) return BinarySelection.Min;
		if (compare === instructionABC(Bc.NLTVV, 0, first, second)) return BinarySelection.Max;
	}

	public construct(address: number, args: readonly StaticValue[]): ProgramStaticTable | undefined {
		let ctor = this.constructors.get(address);
		if (ctor === undefined) {
			ctor = this.recordConstructor(address);
			if (ctor === undefined) return undefined;
			this.constructors.set(address, ctor);
		}
		const table = new ProgramStaticTable();
		for (const value of ctor.array) table.array.push(value);
		for (const { key, value } of ctor.fields) table.set(key, value);
		for (const { key, index } of ctor.parameters) table.set(key, index < args.length ? args[index] : NIL);
		return table;
	}

	// A cart sees linked functions, not the BIOS AST. Prove a single fresh
	// record with constant fields and parameter stores from the linked body.
	// No calls, branches, external writes or dependence on a function's name.
	private recordConstructor(address: number): RecordConstructor | undefined {
		const image = this.image;
		const fn = image.functions[blua32FunctionIndexAtAddress(image, address)];
		const parameters = new Map<number, number>();
		for (let i = 0; i < fn.numParams; ++i) parameters.set(i, i);
		const ctor: RecordConstructor = { array: [], fields: [], parameters: [] };
		let result: number | undefined;
		for (let pc = fn.codeAddress; pc < fn.codeAddress + fn.codeByteCount; pc += INSTRUCTION_BYTES) {
			const word = this.words[(pc - image.address) >>> 2];
			const a = instructionA(word);
			switch (instructionOp(word)) {
				case Bc.MOV: {
					const parameter = parameters.get(instructionD(word));
					if (parameter === undefined || a === result) return undefined;
					parameters.set(a, parameter);
					break;
				}
				case Bc.NEWT:
				case Bc.TDUP: {
					if (result !== undefined) return undefined;
					result = a;
					parameters.delete(a);
					if (instructionOp(word) === Bc.NEWT) break;
					const ordinal = image.constants[fn.constantBase + instructionD(word)] as NumberConstant;
					const template = image.tableTemplates[ordinal.word];
					for (const value of template.array) ctor.array.push(this.constant(value));
					for (let i = 0; i < template.entries.length; i += 2) {
						const key = this.constant(template.entries[i]) as StaticKey;
						const value = this.constant(template.entries[i + 1]);
						if (value.kind !== 'nil') ctor.fields.push({ key, value });
					}
					break;
				}
				case Bc.SETFIELD: {
					const index = parameters.get(instructionC(word));
					if (a !== result || index === undefined) return undefined;
					const key = this.constant(image.constants[fn.constantBase + instructionB(word)]) as StaticKey;
					ctor.parameters.push({ key, index });
					break;
				}
				case Bc.RET:
					return a === result && instructionD(word) === encodeFixedValueCount(1) ? ctor : undefined;
				default: return undefined;
			}
		}
		return undefined;
	}

	private constant(value: Blua32EncodedConstant): StaticValue {
		if (value === null) return NIL;
		if (typeof value === 'string') return { kind: 'string', value };
		if (typeof value === 'boolean') return { kind: 'boolean', value };
		if (value.kind === 'integer' || value.kind === 'float') return { kind: 'number', value };
		return this.reference(value);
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
