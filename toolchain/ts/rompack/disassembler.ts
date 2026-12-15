import { extractSourceRangeText } from './source_text';
import { INSTRUCTION_BYTES, readInstructionWord } from '../../../machine/ts/spec/blua32/instruction_format';
import { OpCode, decodeValueCount, VARARG_COUNT } from '../../../machine/ts/spec/blua32/opcode';
import { Bc, decodeOperation, type DecodedOperation } from '../../../machine/ts/spec/blua32/bytecode';
import { BC_NAMES, OPCODE_NAMES } from '../lua/opcode_metadata';
import { formatInteger } from '../../../machine/ts/common/number_format';
import { numberConstantText, type NumberConstant } from '../lua/number';
import {
	type Blua32EncodedConstant,
	type Blua32ImageLayout,
} from './blua32_image';
import {
	BLUA32_FUNCTION_RECORD_SIZE,
} from '../../../machine/ts/spec/blua32/image_format';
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

/** One executable word in the semantic operand model of `decodeOperation`. */
export type DecodedInstruction = DecodedOperation & {
	pc: number;
	bc: Bc;
};

type Blua32DisassemblySource = {
	image: Blua32ImageLayout;
	symbols: Blua32SymbolsImage | null;
	code: Uint8Array;
	codeAddress: number;
	constantBase: number;
};

type OperandField = 'a' | 'b' | 'c' | 'bx' | 'mode';

export type InstructionOperandDebugInfo = {
	field: OperandField;
	label: string;
	text: string;
	registerIndex?: number;
};

export type InstructionDebugInfo = {
	pc: number;
	pcText: string;
	op: OpCode;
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

const formatBool = (value: number): string => (value !== 0 ? 'true' : 'false');

const formatValueCount = (value: number): string => (value === 0 ? '*' : decodeValueCount(value, 0).toString());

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

const formatSourceConst = (
	source: Blua32DisassemblySource,
	index: number,
	options: DisassemblyOptions,
): string => `k${index}${options.showConsts ? `(${formatBlua32Value(source.image.constants[index])})` : ''}`;

// RK operands of decodeOperation: a register, or image constant -1-operand.
const describeSourceRK = (
	source: Blua32DisassemblySource,
	operand: number,
	options: DisassemblyOptions,
): { text: string; registerIndex?: number } => operand < 0
	? { text: formatSourceConst(source, -1 - operand, options) }
	: { text: `r${operand}`, registerIndex: operand };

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

/** Decodes the word at pc; constantBase is its function's (0 for RAM code). */
export const decodeBlua32InstructionAtPc = (
	code: Uint8Array,
	codeAddress: number,
	pc: number,
	constantBase: number,
): DecodedInstruction => {
	if ((pc % INSTRUCTION_BYTES) !== 0) {
		throw new Error(`[Disassembler] Instruction pc ${pc} is not aligned.`);
	}
	if (pc < codeAddress || pc >= codeAddress + code.length) {
		throw new Error(`[Disassembler] Instruction pc ${pc} is out of bounds.`);
	}
	const word = readInstructionWord(code, (pc - codeAddress) / INSTRUCTION_BYTES);
	const decoded = { pc, bc: (word & 0xff) as Bc, op: OpCode.MOV, a: 0, b: 0, c: 0, bx: 0 };
	decodeOperation(word, pc, constantBase, decoded);
	return decoded;
};

const functionsByCodeAddress = new WeakMap<Blua32ImageLayout, Uint32Array>();

/** The image function whose code holds pc, by binary search over code ranges. */
export function blua32FunctionIndexAtPc(image: Blua32ImageLayout, pc: number): number {
	let order = functionsByCodeAddress.get(image);
	if (order === undefined) {
		const indices = Array.from(image.functions.keys()).sort((left, right) => image.functions[left].codeAddress - image.functions[right].codeAddress);
		order = Uint32Array.from(indices);
		functionsByCodeAddress.set(image, order);
	}
	let low = 0;
	let high = order.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >>> 1;
		if (image.functions[order[middle]].codeAddress <= pc) low = middle;
		else high = middle - 1;
	}
	const index = order[low];
	const fn = image.functions[index];
	if (pc < fn.codeAddress || pc >= fn.codeAddress + fn.codeByteCount) {
		throw new Error(`[Disassembler] Instruction pc ${pc} belongs to no function.`);
	}
	return index;
}

const registerOperand = (field: 'a' | 'b' | 'c' | 'bx', label: string, registerIndex: number): InstructionOperandDebugInfo => ({
	field,
	label,
	text: `r${registerIndex}`,
	registerIndex,
});

const plainOperand = (field: OperandField, label: string, text: string): InstructionOperandDebugInfo => ({
	field,
	label,
	text,
});

const sourceRkOperand = (
	field: 'b' | 'c',
	label: string,
	source: Blua32DisassemblySource,
	operand: number,
	options: DisassemblyOptions,
): InstructionOperandDebugInfo => {
	const rk = describeSourceRK(source, operand, options);
	return { field, label, text: rk.text, registerIndex: rk.registerIndex };
};

const formatSourceGlobalSlotOperand = (
	source: Blua32DisassemblySource,
	system: boolean,
	slot: number,
): string => {
	const names = system ? source.image.systemGlobalNames : source.image.globalNames;
	return `${system ? 'sys' : 'gl'}${slot} (${names[slot]})`;
};

const formatSourceFunctionOperand = (source: Blua32DisassemblySource, constantIndex: number, options: DisassemblyOptions): string => {
	const constant = source.image.constants[constantIndex];
	if (typeof constant !== 'object' || constant === null || constant.kind !== 'integer') {
		return formatSourceConst(source, constantIndex, options);
	}
	const address = constant.word >>> 0;
	let text = `function@${address.toString(16).padStart(8, '0')}`;
	const first = source.image.header.functionTableAddress;
	const end = first + source.image.header.functionCount * BLUA32_FUNCTION_RECORD_SIZE;
	if (source.symbols !== null && address >= first && address < end) {
		const functionIndex = (address - first) / BLUA32_FUNCTION_RECORD_SIZE;
		text += ` (${source.symbols.metadata.functionIds[functionIndex]})`;
	}
	return text;
};

// TDUP's constant is its template's ordinal (LuaJIT's KGC table).
const formatSourceTemplateOperand = (source: Blua32DisassemblySource, constantIndex: number, options: DisassemblyOptions): string => {
	const ordinal = (source.image.constants[constantIndex] as NumberConstant).word;
	if (!options.showConsts) return `template${ordinal}`;
	const template = source.image.tableTemplates[ordinal];
	const fields = template.array.map(formatBlua32Value);
	for (let index = 0; index < template.entries.length; index += 2) {
		fields.push(`[${formatBlua32Value(template.entries[index])}]=${formatBlua32Value(template.entries[index + 1])}`);
	}
	return `template${ordinal}{${fields.join(', ')}}`;
};

const sourceRangeAtPc = (source: Blua32DisassemblySource, pc: number): SourceRange | null => {
	return source.symbols === null
		? null
		: blua32SourceRangeAtPc(source.symbols, source.image.header.textAddress, pc);
};

const buildInstructionOperands = (
	decoded: DecodedInstruction,
	source: Blua32DisassemblySource,
	options: DisassemblyOptions,
	pcWidth: number,
): InstructionOperandDebugInfo[] => {
	const { op, a, b, c, bx, pc } = decoded;
	switch (op) {
		case OpCode.MOV:
			return [registerOperand('a', 'dst', a), registerOperand('b', 'src', b)];
		case OpCode.TBC:
			return [registerOperand('a', 'closing value', a)];
		case OpCode.ERRNNIL:
			return [registerOperand('a', 'global value', a)];
		case OpCode.KBOOL:
			return [registerOperand('a', 'dst', a), plainOperand('b', 'value', String(b !== 0))];
		case OpCode.SETLIST:
			return [registerOperand('a', 'table', a), plainOperand('bx', 'first key', formatInteger(bx + 1))];
		case OpCode.ITERN:
			return [registerOperand('a', 'control', a), plainOperand('c', 'results', (c - 1).toString())];
		case OpCode.KSMI:
			return [registerOperand('a', 'dst', a), plainOperand('bx', 'imm', formatInteger(bx))];
		case OpCode.LOADK:
			return [registerOperand('a', 'dst', a), plainOperand('bx', 'const', formatSourceConst(source, bx, options))];
		case OpCode.LOADKR:
			return [registerOperand('a', 'dst', a), registerOperand('b', 'const_index', b)];
		case OpCode.LOADNIL:
			return [registerOperand('a', 'base', a), plainOperand('b', 'count', b.toString())];
		case OpCode.GETGL:
			return [registerOperand('a', 'dst', a), plainOperand('bx', 'slot', formatSourceGlobalSlotOperand(source, b !== 0, bx))];
		case OpCode.SETGL:
			return [registerOperand('a', 'src', a), plainOperand('bx', 'slot', formatSourceGlobalSlotOperand(source, b !== 0, bx))];
		case OpCode.GETI:
			return [registerOperand('a', 'dst', a), registerOperand('b', 'table', b), plainOperand('c', 'index', c.toString())];
		case OpCode.SETI:
			return [registerOperand('a', 'table', a), plainOperand('b', 'index', b.toString()), sourceRkOperand('c', 'value', source, c, options)];
		case OpCode.GETFIELD:
			return [registerOperand('a', 'dst', a), registerOperand('b', 'table', b), plainOperand('c', 'field', formatSourceConst(source, c, options))];
		case OpCode.SETFIELD:
			return [registerOperand('a', 'table', a), plainOperand('b', 'field', formatSourceConst(source, b, options)), sourceRkOperand('c', 'value', source, c, options)];
		case OpCode.SELF:
			return [registerOperand('a', 'fn_dst', a), plainOperand('a', 'self_dst', `r${a + 1}`), registerOperand('b', 'table', b), plainOperand('c', 'field', formatSourceConst(source, c, options))];
		case OpCode.GETT:
			return [registerOperand('a', 'dst', a), registerOperand('b', 'table', b), registerOperand('c', 'key', c)];
		case OpCode.SETT:
			return [registerOperand('a', 'table', a), registerOperand('b', 'key', b), sourceRkOperand('c', 'value', source, c, options)];
		case OpCode.NEWT:
			return [registerOperand('a', 'dst', a), plainOperand('b', 'array', b.toString()), plainOperand('c', 'hash', c.toString())];
		case OpCode.TDUP:
			return [registerOperand('a', 'dst', a), plainOperand('bx', 'template', formatSourceTemplateOperand(source, bx, options))];
		case OpCode.ADD:
		case OpCode.SUB:
		case OpCode.MUL:
		case OpCode.DIV:
		case OpCode.MOD:
		case OpCode.FLOORDIV:
		case OpCode.POW:
		case OpCode.BAND:
		case OpCode.BOR:
		case OpCode.BXOR:
		case OpCode.SHL:
		case OpCode.SHR:
			return [registerOperand('a', 'dst', a), sourceRkOperand('b', 'left', source, b, options), sourceRkOperand('c', 'right', source, c, options)];
		case OpCode.CONCAT:
			return [registerOperand('a', 'dst', a), registerOperand('b', 'left', b), registerOperand('c', 'right', c)];
		case OpCode.CONCATN:
			return [registerOperand('a', 'dst', a), registerOperand('b', 'base', b), plainOperand('c', 'count', c.toString())];
		case OpCode.ABS:
		case OpCode.FLOOR:
		case OpCode.CEIL:
		case OpCode.ROUND:
		case OpCode.UNM:
		case OpCode.NOT:
		case OpCode.LEN:
		case OpCode.BNOT:
			return [registerOperand('a', 'dst', a), registerOperand('b', 'value', b)];
		case OpCode.EQ:
		case OpCode.LT:
		case OpCode.LE:
			return [plainOperand('a', 'expect', formatBool(a)), sourceRkOperand('b', 'left', source, b, options), sourceRkOperand('c', 'right', source, c, options)];
		case OpCode.MFC0:
			return [registerOperand('a', 'dst', a), plainOperand('b', 'cp0', `c${b}`)];
		case OpCode.MTC0:
			return [registerOperand('a', 'src', a), plainOperand('b', 'cp0', `c${b}`)];
		case OpCode.RFE:
			return [];
		case OpCode.JMP: case OpCode.UCLO: {
			const jump = plainOperand('bx', 'jump', formatJump(pc, bx, pcWidth, options));
			return op === OpCode.JMP ? [jump] : [registerOperand('a', 'close from', a), jump];
		}
		case OpCode.ISNEXT:
		case OpCode.ITERL:
			return [registerOperand('a', 'control', a), plainOperand('bx', 'jump', formatJump(pc, bx, pcWidth, options))];
		case OpCode.FORPREP:
		case OpCode.FORLOOP:
		case OpCode.JMPIF:
		case OpCode.JMPIFNOT:
			return [registerOperand('a', 'cond', a), plainOperand('bx', 'jump', formatJump(pc, bx, pcWidth, options))];
		case OpCode.CLOSURE:
			return c !== 0
				? [registerOperand('a', 'dst', a), registerOperand('bx', 'function_address', bx)]
				: [registerOperand('a', 'dst', a), plainOperand('bx', 'function', formatSourceFunctionOperand(source, bx, options))];
		case OpCode.GETUP:
			return [registerOperand('a', 'dst', a), plainOperand('b', 'upvalue', `u${b}`)];
		case OpCode.SETUP:
			return [registerOperand('a', 'src', a), plainOperand('b', 'upvalue', `u${b}`)];
		case OpCode.VARARG:
			return [registerOperand('a', 'dst', a), plainOperand('b', 'count', b === VARARG_COUNT ? '#' : formatValueCount(b))];
		case OpCode.CALLT:
			return [registerOperand('a', 'callee', a), plainOperand('b', 'args', formatValueCount(b))];
		case OpCode.CALL:
			return [registerOperand('a', 'callee', a), plainOperand('b', 'args', formatValueCount(b)), plainOperand('c', 'returns', formatValueCount(c))];
		case OpCode.RET:
			return [registerOperand('a', 'base', a), plainOperand('b', 'count', formatValueCount(b))];
		case OpCode.LOAD_MEM_D:
			return [registerOperand('a', 'dst', a), registerOperand('b', 'base', b), plainOperand('bx', 'disp', `${bx << 2}`)];
		case OpCode.STORE_MEM_D:
			return [registerOperand('a', 'src', a), registerOperand('b', 'base', b), plainOperand('bx', 'disp', `${bx << 2}`)];
		case OpCode.STORE_MEM_WORDS:
			return [registerOperand('a', 'src_base', a), registerOperand('b', 'addr', b), plainOperand('c', 'count', c.toString())];
		case OpCode.HALT:
			return [];
	}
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
	const decoded = decodeBlua32InstructionAtPc(source.code, source.codeAddress, pc, source.constantBase);
	const operands = buildInstructionOperands(decoded, source, opts, pcWidth);
	return {
		pc: decoded.pc,
		pcText: formatPc(decoded.pc, pcWidth, opts),
		op: decoded.op,
		opName: OPCODE_NAMES[decoded.op],
		instructionText: `${BC_NAMES[decoded.bc]}${operands.length === 0 ? '' : ' '}${operands.map((operand) => operand.text).join(', ')}`,
		operands,
		sourceRange: sourceRangeAtPc(source, decoded.pc),
	};
};

/** Every word of a function is one instruction. */
export function indexBlua32FunctionInstructions(image: Blua32ImageLayout, functionIndex: number): Uint32Array<ArrayBuffer> {
	const fn = image.functions[functionIndex];
	const addresses = new Uint32Array(fn.codeByteCount / INSTRUCTION_BYTES);
	for (let index = 0; index < addresses.length; index += 1) addresses[index] = fn.codeAddress + index * INSTRUCTION_BYTES;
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
	constantBase: image.functions[blua32FunctionIndexAtPc(image, pc)].constantBase,
}, pc, options);

/** RAM code: runtime-compiled functions own no image constants. */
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
	constantBase: 0,
}, pc, options);
