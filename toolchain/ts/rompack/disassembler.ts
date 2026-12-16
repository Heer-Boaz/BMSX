import { extractSourceRangeText } from './source_text';
import {
	INSTRUCTION_BYTES, instructionA, instructionB, instructionC, instructionD, instructionJumpTarget, instructionSD,
	readInstructionWord,
} from '../../../machine/ts/spec/blua32/instruction_format';
import { BC_MODE_A, BC_MODE_B, BC_MODE_CD, Bc, BcMode, bcHasB } from '../../../machine/ts/spec/blua32/bytecode';
import { BC_NAMES } from '../lua/opcode_metadata';
import { BLUA32_PROTO_SIZE } from '../../../machine/ts/spec/blua32/image_format';
import { numberConstantText } from '../lua/number';
import {
	blua32FunctionIndexAtAddress,
	type Blua32EncodedConstant,
	type Blua32FunctionRecord,
	type Blua32ImageLayout,
} from './blua32_image';
import {
	blua32SourceRangeAtPc,
	type Blua32SymbolsImage,
} from './blua32_symbols';
import type { SourceRange } from '../lua/source_range';

export type DisassemblyOptions = {
	showConsts?: boolean;
	pcPrefix?: string;
	pcSuffix?: string;
	pcRadix?: 10 | 16;
	pcFormatter?: (pc: number, width: number) => string;
};

/** One word in the operand model of bytecode.ts: C is D's low byte, B its high byte. */
export type DecodedInstruction = {
	pc: number;
	bc: Bc;
	a: number;
	b: number;
	c: number;
	d: number;
};

type Blua32DisassemblySource = {
	image: Blua32ImageLayout;
	symbols: Blua32SymbolsImage | null;
	code: Uint8Array;
	codeAddress: number;
	/** The image function that holds the code, or null for code in the heap. */
	fn: Blua32FunctionRecord | null;
};

type OperandField = 'a' | 'b' | 'c' | 'd';

export type InstructionOperandDebugInfo = {
	field: OperandField;
	mode: BcMode;
	text: string;
	registerIndex?: number;
};

export type InstructionDebugInfo = {
	pc: number;
	pcText: string;
	bc: Bc;
	opName: string;
	instructionText: string;
	operands: InstructionOperandDebugInfo[];
	sourceRange: SourceRange | null;
};

const normalizeOptions = ({
	showConsts = true,
	pcPrefix = '',
	pcSuffix = '',
	pcRadix = 10,
	pcFormatter,
}: DisassemblyOptions): DisassemblyOptions => {
	return {
		showConsts,
		pcPrefix,
		pcSuffix,
		pcRadix,
		pcFormatter,
	};
};

const SOURCE_COMMENT_MAX_CHARS = 120;

const formatBlua32Value = (constant: Blua32EncodedConstant): string => {
	switch (constant) {
		case null:
			return 'nil';
		case false:
			return 'false';
		case true:
			return 'true';
	}
	if (typeof constant === 'string') return JSON.stringify(constant);
	switch (constant.kind) {
		case 'builtin': return `builtin#${constant.id}`;
		case 'rom_function': return `function@${constant.address.toString(16).padStart(8, '0')}`;
		case 'rom_table': return `table@${constant.address.toString(16).padStart(8, '0')}`;
		default: return numberConstantText(constant);
	}
};

const formatSignedOffset = (value: number, width: number, options: DisassemblyOptions): string => {
	const sign = value < 0 ? '-' : '+';
	const absValue = Math.abs(value);
	return `${sign}${formatPc(absValue, width, options)}`;
};

const formatJump = (pc: number, target: number, pcWidth: number, options: DisassemblyOptions): string =>
	`${formatSignedOffset(target - (pc + INSTRUCTION_BYTES), pcWidth, options)} -> ${formatPc(target, pcWidth, options)}`;

const formatPc = (pc: number, width: number, options: DisassemblyOptions): string => {
	const value = pc;
	const formatter = options.pcFormatter;
	if (formatter) {
		return formatter(value, width);
	}
	let text = value.toString(options.pcRadix);
	if (options.pcRadix === 16) {
		text = text.toUpperCase();
	}
	return `${options.pcPrefix}${text.padStart(width, '0')}${options.pcSuffix}`;
};

export const formatSourceSnippet = (range: SourceRange, sourceText: string, maxChars = SOURCE_COMMENT_MAX_CHARS): string => {
	const snippet = extractSourceRangeText(range, sourceText);
	if (snippet === null) {
		return '';
	}
	const compact = snippet.replace(/\s+/g, ' ').trim();
	if (compact.length === 0) {
		return '<empty>';
	}
	if (compact.length <= maxChars) {
		return compact;
	}
	return compact.slice(0, maxChars - 3) + '...';
};

export const decodeBlua32InstructionAtPc = (
	code: Uint8Array,
	codeAddress: number,
	pc: number,
): DecodedInstruction => {
	if ((pc % INSTRUCTION_BYTES) !== 0) {
		throw new Error(`[Disassembler] Instruction pc ${pc} is not aligned.`);
	}
	if (pc < codeAddress || pc >= codeAddress + code.length) {
		throw new Error(`[Disassembler] Instruction pc ${pc} is out of bounds.`);
	}
	const word = readInstructionWord(code, (pc - codeAddress) / INSTRUCTION_BYTES);
	return { pc, bc: (word & 0xff) as Bc, a: instructionA(word), b: instructionB(word), c: instructionC(word), d: instructionD(word) };
};

/** The image function whose bytecode holds pc: functions are in address order. */
export function blua32FunctionIndexAtPc(image: Blua32ImageLayout, pc: number): number {
	const functions = image.functions;
	let low = 0;
	let high = functions.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >>> 1;
		if (functions[middle].address <= pc) low = middle;
		else high = middle - 1;
	}
	const fn = functions[low];
	if (pc < fn.address || pc >= fn.address + fn.codeByteCount) {
		throw new Error(`[Disassembler] Instruction pc ${pc} belongs to no function.`);
	}
	return low;
}

const PRIMITIVES = ['nil', 'false', 'true'];

const describeOperand = (
	field: OperandField,
	mode: BcMode,
	value: number,
	decoded: DecodedInstruction,
	source: Blua32DisassemblySource,
	options: DisassemblyOptions,
	pcWidth: number,
): InstructionOperandDebugInfo => {
	const fn = source.fn, show = options.showConsts && fn !== null;
	switch (mode) {
		case BcMode.dst: case BcMode.var: case BcMode.base: case BcMode.rbase:
			return { field, mode, text: `r${value}`, registerIndex: value };
		case BcMode.uv: return { field, mode, text: `u${value}` };
		case BcMode.lits: return { field, mode, text: instructionSD(value << 16).toString() };
		case BcMode.pri: return { field, mode, text: PRIMITIVES[value] };
		case BcMode.num: return { field, mode, text: show ? `kn${value}(${formatBlua32Value(fn.kn[value])})` : `kn${value}` };
		case BcMode.str:
			return { field, mode, text: show ? `kgc${value}(${JSON.stringify(source.image.strings.get(fn.kgc[value]) ?? `string@${fn.kgc[value].toString(16)}`)})` : `kgc${value}` };
		case BcMode.tab: {
			if (!show) return { field, mode, text: `kgc${value}` };
			const template = source.image.tableTemplates.find(candidate => candidate.address === fn.kgc[value])!;
			const fields = template.array.map(formatBlua32Value);
			for (let index = 0; index < template.entries.length; index += 2) {
				fields.push(`[${formatBlua32Value(template.entries[index])}]=${formatBlua32Value(template.entries[index + 1])}`);
			}
			return { field, mode, text: `template{${fields.join(', ')}}` };
		}
		case BcMode.func: {
			if (fn === null) return { field, mode, text: `kgc${value}` };
			const address = fn.kgc[value] + BLUA32_PROTO_SIZE;
			let text = `function@${address.toString(16).padStart(8, '0')}`;
			const functionIndex = blua32FunctionIndexAtAddress(source.image, address);
			if (source.symbols !== null && functionIndex >= 0) text += ` (${source.symbols.metadata.functionIds[functionIndex]})`;
			return { field, mode, text };
		}
		case BcMode.jump:
			return { field, mode, text: formatJump(decoded.pc, instructionJumpTarget(decoded.pc, value << 16), pcWidth, options) };
		default: {
			const bc = decoded.bc;
			if (bc === Bc.GETGL || bc === Bc.SETGL || bc === Bc.GETSGL || bc === Bc.SETSGL) {
				const system = bc === Bc.GETSGL || bc === Bc.SETSGL;
				const names = system ? source.image.systemGlobalNames : source.image.globalNames;
				return { field, mode, text: `${system ? 'sys' : 'gl'}${value} (${names[value]})` };
			}
			return { field, mode, text: value.toString() };
		}
	}
};

const buildInstructionOperands = (
	decoded: DecodedInstruction,
	source: Blua32DisassemblySource,
	options: DisassemblyOptions,
	pcWidth: number,
): InstructionOperandDebugInfo[] => {
	const { bc, a, b, c, d } = decoded;
	const operands: InstructionOperandDebugInfo[] = [];
	if (BC_MODE_A[bc] !== BcMode.none) operands.push(describeOperand('a', BC_MODE_A[bc], a, decoded, source, options, pcWidth));
	if (bcHasB(bc)) {
		operands.push(describeOperand('b', BC_MODE_B[bc], b, decoded, source, options, pcWidth));
		operands.push(describeOperand('c', BC_MODE_CD[bc], c, decoded, source, options, pcWidth));
	} else if (BC_MODE_CD[bc] !== BcMode.none) {
		operands.push(describeOperand('d', BC_MODE_CD[bc], d, decoded, source, options, pcWidth));
	}
	return operands;
};

const sourceRangeAtPc = (source: Blua32DisassemblySource, pc: number): SourceRange | null => {
	return source.symbols === null
		? null
		: blua32SourceRangeAtPc(source.symbols, source.image.header.textAddress, pc);
};

const describeInstructionAtPc = (
	source: Blua32DisassemblySource,
	pc: number,
	options: DisassemblyOptions,
): InstructionDebugInfo => {
	const opts = normalizeOptions({
		pcRadix: 16,
		pcPrefix: '0x',
		...options,
	});
	const lastPc = source.codeAddress + source.code.length - INSTRUCTION_BYTES;
	const pcWidth = Math.max(1, lastPc.toString(opts.pcRadix).length);
	const decoded = decodeBlua32InstructionAtPc(source.code, source.codeAddress, pc);
	const operands = buildInstructionOperands(decoded, source, opts, pcWidth);
	return {
		pc: decoded.pc,
		pcText: formatPc(decoded.pc, pcWidth, opts),
		bc: decoded.bc,
		opName: BC_NAMES[decoded.bc],
		instructionText: `${BC_NAMES[decoded.bc]}${operands.length === 0 ? '' : ' '}${operands.map((operand) => operand.text).join(', ')}`,
		operands,
		sourceRange: sourceRangeAtPc(source, decoded.pc),
	};
};

/** Every word of a function's bytecode is one instruction; the first is its header. */
export function indexBlua32FunctionInstructions(image: Blua32ImageLayout, functionIndex: number): Uint32Array<ArrayBuffer> {
	const fn = image.functions[functionIndex];
	const addresses = new Uint32Array(fn.codeByteCount / INSTRUCTION_BYTES);
	for (let index = 0; index < addresses.length; index += 1) addresses[index] = fn.address + index * INSTRUCTION_BYTES;
	return addresses;
}

export const describeBlua32InstructionAtPc = (
	image: Blua32ImageLayout,
	symbols: Blua32SymbolsImage | null,
	pc: number,
	options: DisassemblyOptions = {},
): InstructionDebugInfo => describeInstructionAtPc({
	image,
	symbols,
	code: image.textBytes,
	codeAddress: image.header.textAddress,
	fn: image.functions[blua32FunctionIndexAtPc(image, pc)],
}, pc, options);

/** Code in the heap: its constants are not part of the image. */
export const describeMappedBlua32InstructionAtPc = (
	image: Blua32ImageLayout,
	code: Uint8Array,
	codeAddress: number,
	pc: number,
	options: DisassemblyOptions = {},
): InstructionDebugInfo => describeInstructionAtPc({
	image,
	symbols: null,
	code,
	codeAddress,
	fn: null,
}, pc, options);
