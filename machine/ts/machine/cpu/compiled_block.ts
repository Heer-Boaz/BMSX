import { HASH_NODE_BYTES } from '../../spec/blua32/table_format';
import { VALUE_TAG_OFFSET, ValueTag } from '../../spec/blua32/value';
import { INSTRUCTION_BYTES } from '../../spec/blua32/instruction_format';
import { BASE_CYCLES, OPCODE_COUNT, OpCode, ValueMoveKind } from '../../spec/blua32/opcode';
import { DispatchOp, preparedWordCycles, type Blua32ExecutionImage, type DecodedCode, type PreparedCode } from './execution_image';
import { LuaAllocationMode } from './lua_heap';
import { TableHeader } from './table';
import { RAM_RECORD_WORD_MASK } from '../../spec/bmsx/memory_map';
import { BuiltinFunctionId } from '../../spec/blua32/builtin';
import type { Memory } from '../memory/memory';
import { compiledArithmeticSupports, emitArithmetic } from './compiled_block_arithmetic';
import { emitMemoryAccess, emitWordStores } from './compiled_block_memory';
import { JavaScriptRegisterCache, type CompiledExitWriteBacks } from './compiled_block_registers';
import { emitComparison } from './compiled_block_compare';
import type { CompiledRegion } from './compiled_region';
import { compiledContextSupports, emitContext } from './compiled_block_context';
import { type CompiledTableReferences, compiledTableSupports, emitTableOperation } from './compiled_block_table';
import { COP0_EXEC, COP0_STATUS, cop0FieldImplemented } from '../../spec/blua32/cop0';
import { compiledControlSupports, emitControl } from './compiled_block_control';
import type { CallFrame } from './call_state';

export const enum CpuExecutionBackend {
	Interpreter,
	JavaScript,
}

export const COMPILED_BLOCK_THRESHOLD = 8;
export const COMPILED_SIDE_EXIT_THRESHOLD = 10, COMPILED_SIDE_EXIT_TRIES = 4;
/** Fixed source bound for one admitted execution group, independent of host speed. */
export const COMPILED_BLOCK_MAX_INSTRUCTIONS = 64;

export const enum CompiledBlockExit {
	Continue,
	Halt,
	Call,
	Return,
	ReadField,
	WriteField,
	ReadMemory,
	WriteMemory,
	SkipInstruction,
	WriteUpvalue,
	Vararg,
	InvalidConstant,
	ReadIndex,
	WriteIndex,
	ReadInteger,
	WriteInteger,
	Length,
	AllocateTable,
	CopyTemplate,
	SetList,
	ControlFault,
	ControlBoundary,
	ExecuteFunction,
	ExceptionReturn,
	Concat,
	ConcatRange,
	CreateClosure,
	WriteWords,
	InvalidOperand,
	IterateTable,
	DeferredComparison,
	Arithmetic,
	RegisterClosingSlot, CloseJump, PrepareFor, ReservedInstruction, HardHalt,
	GlobalDefined,
}

const sideExitKinds: (CompiledBlockExit | undefined)[] = [];
for (const [op, exit] of [
	[OpCode.EQ, CompiledBlockExit.DeferredComparison], [OpCode.LT, CompiledBlockExit.DeferredComparison], [OpCode.LE, CompiledBlockExit.DeferredComparison],
	[OpCode.MFC0, CompiledBlockExit.ControlFault], [OpCode.MTC0, CompiledBlockExit.ControlFault],
	[OpCode.GETFIELD, CompiledBlockExit.ReadField], [OpCode.SELF, CompiledBlockExit.ReadField],
	[OpCode.SETFIELD, CompiledBlockExit.WriteField], [OpCode.GETT, CompiledBlockExit.ReadIndex],
	[OpCode.SETT, CompiledBlockExit.WriteIndex], [OpCode.GETI, CompiledBlockExit.ReadInteger],
	[OpCode.SETI, CompiledBlockExit.WriteInteger], [OpCode.LEN, CompiledBlockExit.Length],
	[OpCode.LOAD_MEM_D, CompiledBlockExit.ReadMemory], [OpCode.STORE_MEM_D, CompiledBlockExit.WriteMemory],
	[OpCode.STORE_MEM_WORDS, CompiledBlockExit.WriteWords],
	[OpCode.TBC, CompiledBlockExit.RegisterClosingSlot], [OpCode.ISNEXT, CompiledBlockExit.RegisterClosingSlot],
	[OpCode.FORPREP, CompiledBlockExit.PrepareFor],
	[OpCode.VARARG, CompiledBlockExit.Vararg], [OpCode.SETUP, CompiledBlockExit.WriteUpvalue],
	[OpCode.LOADKR, CompiledBlockExit.InvalidConstant], [OpCode.NEWT, CompiledBlockExit.AllocateTable],
	[OpCode.TDUP, CompiledBlockExit.CopyTemplate], [OpCode.ERRNNIL, CompiledBlockExit.GlobalDefined],
] as const) sideExitKinds[op] = exit;

function compiledBlockExitResumesFrame(exit: CompiledBlockExit): boolean {
	switch (exit) {
		case CompiledBlockExit.ReadField: case CompiledBlockExit.ReadIndex:
		case CompiledBlockExit.ReadInteger: case CompiledBlockExit.Length: case CompiledBlockExit.Arithmetic:
		case CompiledBlockExit.WriteUpvalue: case CompiledBlockExit.Vararg:
		case CompiledBlockExit.RegisterClosingSlot: case CompiledBlockExit.CloseJump:
		case CompiledBlockExit.AllocateTable: case CompiledBlockExit.CopyTemplate:
		case CompiledBlockExit.SetList: case CompiledBlockExit.Concat: case CompiledBlockExit.ConcatRange:
			return true;
		default:
			return false;
	}
}

export type CompiledBlockExitSite = {
	readonly exit: CompiledBlockExit;
	/** Semantic helper with a fixed successor and no frame, image or device change. */
	readonly resumesFrame: boolean;
	readonly exitA: number;
	readonly exitB: number;
	readonly exitC: number;
	readonly exitBx: number;
	readonly skippedInstructionWidth: number;
	readonly exitWord: number;
	readonly decoded: DecodedCode;
	readonly cycles: number;
	readonly nextPc: number;
	readonly currentPc: number;
	readonly lastPc: number;
	linkedBlock: CompiledBlock | null;
	previousIncoming: CompiledBlockExitSite | null;
	nextIncoming: CompiledBlockExitSite | null;
};

export type CompiledBlock = {
	readonly code: PreparedCode;
	readonly region: CompiledRegion;
	readonly entry: number;
	readonly firstWord: number;
	readonly terminal: CompiledBlockExitSite;
	/** Source dependencies through the linear successors admitted by this entry. */
	readonly sourceWords: number;
	incoming: CompiledBlockExitSite | null;
};

/** Positive credit admits one bounded group; published exits retain any cycle debt. */
export function compiledBlockAdmits(block: CompiledBlock, frame: CallFrame, remaining: number): boolean {
	return remaining > 0
		&& block.region.requiredSlots <= frame.registers.capacity()
		&& (block.region.requiredCaptures === 0 || block.region.requiredCaptures <= frame.captureCount);
}

type StatementEmitter = (decoded: DecodedCode, word: number,
	registers: JavaScriptRegisterCache, exitIndex: number) => string;
const emitters: (StatementEmitter | undefined)[] = new Array(OPCODE_COUNT);
emitters[OpCode.MOV] = (p, w, r) => r.copy(p.a[w], p.b[w]);
emitters[OpCode.LOADK] = (p, w, r) => r.copy(p.a[w], -p.bx[w] - 1);
emitters[OpCode.KBOOL] = (p, w, r) => {
	const tag = p.b[w] ? ValueTag.True : ValueTag.False;
	return r.writeEncoded(p.a[w], `${tag}`, null, tag);
};
emitters[OpCode.NOT] = (p, w, r) => {
	const source = p.b[w], tag = r.knownTag(source);
	return r.writeEncoded(p.a[w], `${r.truthy(source)}?${ValueTag.False}:${ValueTag.True}`, null,
		tag === undefined ? undefined : tag <= ValueTag.False ? ValueTag.True : ValueTag.False);
};
emitters[OpCode.KSMI] = (p, w, r) => r.writeInteger(p.a[w], `${p.sbx[w]}`);
emitters[OpCode.JMP] = () => '';
emitters[OpCode.ITERN] = emitters[OpCode.JMP];
emitters[OpCode.ITERL] = (p, w, r) => `const forTaken=${r.tagOperand(p.a[w])}!==${ValueTag.Nil};`;
// Read normalized slots. JS can compare the unwrapped sum of two int32s.
emitters[OpCode.FORLOOP] = (p, w, r) => {
	const a = p.a[w], tag = r.tagOperand(a), idx = r.wordOperand(a), stop = r.wordOperand(a + 1), stride = r.wordOperand(a + 2);
	const store = r.writeEncoded(a, `forTaken && !intFor ? ${ValueTag.Float} : ft`, 'forTaken ? nw : iw');
	return `const ft=${tag},iw=${idx},sw=${stride},lw=${stop},intFor=ft===${ValueTag.Integer};
		const step=intFor?(sw|0):bf(sw),limit=intFor?(lw|0):bf(lw);
		const next=intFor?(iw|0)+step:Math.fround(bf(iw)+step),forTaken=step>0?next<=limit:next>=limit;
		const nw=intFor?(next>>>0):fb(next);${store}`;
};
emitters[OpCode.JMPIF] = emitters[OpCode.JMP];
emitters[OpCode.JMPIFNOT] = emitters[OpCode.JMP];
emitters[OpCode.EQ] = emitters[OpCode.JMP];
emitters[OpCode.LT] = emitters[OpCode.JMP];
emitters[OpCode.LE] = emitters[OpCode.JMP];
emitters[DispatchOp.InvalidImageOperand] = emitters[DispatchOp.ReservedInstruction] = emitters[OpCode.JMP];
emitters[OpCode.HALT] = emitters[OpCode.JMP];
emitters[OpCode.CALL] = emitters[OpCode.JMP];
emitters[OpCode.RET] = emitters[OpCode.JMP];
emitters[OpCode.SETLIST] = emitters[OpCode.JMP];
emitters[OpCode.CONCAT] = emitters[OpCode.JMP];
emitters[OpCode.CONCATN] = emitters[OpCode.JMP];
emitters[OpCode.CLOSURE] = emitters[OpCode.JMP];
emitters[OpCode.RFE] = emitters[OpCode.JMP];

const blockBoundaryOps = new Uint8Array(256);
for (const op of [DispatchOp.InvalidImageOperand, DispatchOp.ReservedInstruction, OpCode.FORPREP, OpCode.JMP, OpCode.JMPIF, OpCode.JMPIFNOT, OpCode.ISNEXT, OpCode.FORLOOP, OpCode.HALT,
	OpCode.CALL, OpCode.RET, OpCode.NEWT, OpCode.TDUP, OpCode.SETLIST, OpCode.CLOSURE, OpCode.CONCAT, OpCode.CONCATN,
	OpCode.RFE, OpCode.EQ, OpCode.LT, OpCode.LE, OpCode.ITERN, OpCode.ITERL]) {
	blockBoundaryOps[op] = 1;
}

export function compiledBlockEndsBlock(op: number, field: number): boolean {
	return blockBoundaryOps[op] !== 0
		|| (op === OpCode.MTC0 && (field === COP0_STATUS || field === COP0_EXEC || !cop0FieldImplemented(field)));
}

const continuationOps = new Uint8Array(256);
// Inline RAM/ROM access continues in the current group. Its existing aperture,
// alignment and write-watch guards publish through the bus exit when needed.
for (const op of [OpCode.SETUP, OpCode.NEWT, OpCode.TDUP, OpCode.SETLIST, OpCode.CONCAT, OpCode.CONCATN,
	OpCode.CLOSURE, OpCode.CALL, OpCode.ITERN]) continuationOps[op] = 1;

/** Returning semantic operations have a statically known continuation PC. */
export function compiledBlockHasContinuation(op: number, field: number): boolean {
	return continuationOps[op] !== 0 || (op === OpCode.VARARG && field === 0) || (op === OpCode.MTC0 && field === COP0_STATUS);
}

export function compiledBlockComparison(op: number): boolean {
	return op === OpCode.EQ || op === OpCode.LT || op === OpCode.LE;
}

/** A TDUP's fused stores: template node and value operand of each. */
export type CompiledRecord = { readonly nodes: Int16Array; readonly operands: Int16Array; readonly end: number; readonly last: number };
export type CompiledBlockSource = {
	readonly record?: CompiledRecord;
	readonly decoded: DecodedCode;
	readonly firstWord: number;
	readonly endWord: number;
	readonly pc: number;
	readonly skippedInstructionWidth: number;
	readonly fallthrough: boolean;
};

export type EmittedJavaScriptBlock = {
	readonly firstWord: number;
	readonly terminal: CompiledBlockExitSite;
	sourceWords: number;
	readonly body: string;
	readonly registers: JavaScriptRegisterCache;
	readonly finalWord: number;
	readonly terminalIndex: number;
	readonly takenIndex: number;
	readonly deferredJumpIndex: number;
	readonly comparisonExit: number;
};

/** Emit a segment and its precise side exits; the region owns control flow. */
export function emitJavaScriptBlock(
	plan: CompiledBlockSource,
	memory: Memory, exits: CompiledBlockExitSite[], residents: ReadonlyMap<number, boolean>, outputs: ReadonlySet<number>,
	writeBacks: CompiledExitWriteBacks, image: Blua32ExecutionImage,
	loopImports?: ReadonlyMap<number, number>, privateLap = false,
): EmittedJavaScriptBlock {
	const { decoded, firstWord, endWord, skippedInstructionWidth } = plan;
	let pc = plan.pc;
	const source: string[] = [];
	const registers = new JavaScriptRegisterCache(residents, outputs, writeBacks, image);
	const tableRefs: CompiledTableReferences = {};
	let cycles = 0;
	let sourceWords = 0;
	let currentPc = pc;
	let lastPc = pc;
	let nextPc = pc;
	let finalWord = firstWord;
	let controlAccess = false;
	let comparisonExit = -1;
	for (let word = firstWord; word < endWord; ++word) {
		finalWord = word;
		const op = decoded.ops[word];
		cycles += preparedWordCycles(decoded.code, word);
		++sourceWords;
		currentPc = pc;
		lastPc = pc;
		pc = (pc + INSTRUCTION_BYTES) >>> 0;
		nextPc = op === OpCode.JMP || op === OpCode.ISNEXT ? decoded.bx[word] : pc;
		const exitIndex = exits.length;
		const load = op === OpCode.LOAD_MEM_D;
		const store = op === OpCode.STORE_MEM_D;
		const words = op === OpCode.STORE_MEM_WORDS;
		// Captures/helpers and general RAM effects end a write proof. Guard
		// failures leave the generated span; any continuation starts afresh.
		if (compiledBlockHasContinuation(op, decoded.b[word]) || compiledBlockEndsBlock(op, decoded.b[word])
			|| store || words || op === OpCode.SETGL || op === OpCode.LEN) tableRefs.definition = undefined;
		// Unrelated guarded operations may publish the old value without
		// invalidating its address. Never remove a store across such a guard.
		if (tableRefs.definition && !compiledTableSupports(op) && sideExitKinds[op] !== undefined)
			tableRefs.definition.effect = undefined;
		const imported = loopImports?.get(currentPc);
		const control = compiledControlSupports(op);
		const sideExit = (imported !== undefined && privateLap) || (control && controlAccess && cop0FieldImplemented(decoded.b[word])) || (op === OpCode.VARARG && decoded.b[word] !== 0)
			? undefined : op === OpCode.JMP && decoded.a[word] ? CompiledBlockExit.CloseJump : sideExitKinds[op];
		if (sideExit === CompiledBlockExit.DeferredComparison) comparisonExit = exitIndex;
		if (sideExit !== undefined) {
			// ISNEXT's closing value lies below its control variable.
			exits.push({ exit: sideExit, resumesFrame: compiledBlockExitResumesFrame(sideExit),
				exitA: decoded.a[word] - (op === OpCode.ISNEXT ? 1 : 0), exitB: decoded.b[word], exitC: decoded.c[word], exitBx: decoded.bx[word], exitWord: word, decoded,
				skippedInstructionWidth: 0,
				cycles, nextPc, currentPc, lastPc,
				linkedBlock: null, previousIncoming: null, nextIncoming: null });
		}
		const arithmetic = compiledArithmeticSupports(op);
		const bitMove = op === OpCode.MOV && decoded.c[word] !== ValueMoveKind.Copy;
		const needsOperandFault = bitMove || arithmetic || load || store || words || (control && op === OpCode.MTC0);
		let numericFault = '';
		if (needsOperandFault) {
			const faultIndex = exits.length;
			// A non-Number operand, an integer division by zero or a Float
			// without an Integer value leaves through the CPU's arithmetic
			// operation: coercion, its event metamethod or the fault.
			const operandExit = arithmetic ? CompiledBlockExit.Arithmetic : CompiledBlockExit.InvalidOperand;
			exits.push({ exit: operandExit, resumesFrame: compiledBlockExitResumesFrame(operandExit),
				exitA: decoded.a[word], exitB: decoded.b[word], exitC: decoded.c[word], exitBx: decoded.bx[word], exitWord: word, decoded,
				skippedInstructionWidth: 0,
				cycles, nextPc, currentPc, lastPc,
				linkedBlock: null, previousIncoming: null, nextIncoming: null });
			numericFault = registers.exit(faultIndex);
		}
		if (imported !== undefined && privateLap) {
			source.push(registers.writeEncoded(decoded.a[word], `it${imported}`, `iw${imported}`));
		} else if (op === OpCode.ERRNNIL) {
			source.push(`if(${registers.tagOperand(decoded.a[word])}!==${ValueTag.Nil}) ${registers.exit(exitIndex)}`);
		} else if (op === OpCode.TBC) {
			source.push(`if(${registers.tagOperand(decoded.a[word])}>${ValueTag.False}) ${registers.exit(exitIndex)}`);
		} else if (op === OpCode.ISNEXT) {
			// Lua 5.5 OP_TFORPREP. Without a closing value, its slot can hold a traversal position.
			const a = decoded.a[word], closing = a - 1;
			source.push(`const zt=${registers.tagOperand(a)},zw=${registers.wordOperand(a)},ct=${registers.tagOperand(closing)},cw=${registers.wordOperand(closing)},st=${registers.tagOperand(a - 2)},
				seed=zt===${ValueTag.Nil}&&ct===${ValueTag.Nil}&&${registers.tagOperand(a - 3)}===${ValueTag.BuiltinFunction}&&${registers.wordOperand(a - 3)}===${BuiltinFunctionId.Next}&&(st===${ValueTag.Table}||st===${ValueTag.RomTable});
				${registers.writeEncoded(a, 'ct', 'cw')}${registers.writeEncoded(closing, `seed?${ValueTag.KeyIndex}:zt`, 'seed?0:zw')}
				if(zt>${ValueTag.False}) ${registers.exit(exitIndex)}`);
		} else if (op === OpCode.JMP && decoded.a[word]) {
			source.push(`if(F.thread.hasScopeExitWork(F.stackBase+${decoded.a[word] - 1})) ${registers.exit(exitIndex)}`);
		} else if (op === OpCode.FORPREP) {
			const a = decoded.a[word], init = registers.wordOperand(a), limit = registers.wordOperand(a + 1), step = registers.wordOperand(a + 2);
			source.push(`const ft=${registers.tagOperand(a)}, intFor=ft===${ValueTag.Integer}, stride=intFor?(${step}|0):bf(${step});
				if((!intFor && ft!==${ValueTag.Float}) || ${registers.tagOperand(a + 1)}!==ft || ${registers.tagOperand(a + 2)}!==ft || stride===0) ${registers.exit(exitIndex)}
				const first=intFor?(${init}|0):bf(${init}), limit=intFor?(${limit}|0):bf(${limit}), forTaken=stride>0?limit<first:first<limit;`);
		} else if (bitMove) {
			const b = decoded.b[word], kind = decoded.c[word];
			const from = kind === ValueMoveKind.FloatBits ? ValueTag.Float : ValueTag.Integer;
			const to = kind === ValueMoveKind.FloatBits ? ValueTag.Integer : ValueTag.Float;
			source.push(`if(${registers.tagOperand(b)}!==${from}) ${numericFault}${registers.writeEncoded(decoded.a[word], `${to}`, registers.wordOperand(b))}`);
		} else if (control) {
			source.push(emitControl(op, decoded, word, registers, sideExit === undefined ? null : exitIndex, !controlAccess, numericFault));
			controlAccess = true;
		} else if (compiledContextSupports(op)) {
			source.push(emitContext(op, decoded, word, registers, exitIndex, imported !== undefined));
		} else if (compiledTableSupports(op)) {
			emitTableOperation(op, decoded, word, registers, exitIndex, tableRefs, source);
		} else if (load || store || words) {
			const selector = decoded.b[word], tag = registers.tagOperand(selector), payload = registers.wordOperand(selector);
			const base = `ma${word}`;
			source.push(`const ${base}=${tag}===${ValueTag.Integer}?${payload}:(${tag}===${ValueTag.Float}?fw(${payload}):null);if(${base}===null) ${numericFault}`);
			const address = words ? base : `(${base}+${decoded.bx[word] * 4})>>>0`;
			const memoryExit = `{S.memoryAddress=a;${registers.exit(exitIndex)}}`;
			if (words) source.push(emitWordStores(decoded, word, address, memoryExit, numericFault, registers));
			else source.push(emitMemoryAccess(decoded, word, address, memoryExit, numericFault, memory, registers));
		} else if (op === OpCode.NEWT) {
			source.push(`{const A=cpu.allocateTable(${decoded.b[word]},${decoded.c[word]},${LuaAllocationMode.Unassisted});if(!A) ${registers.exit(exitIndex)}`);
			source.push(registers.writeEncoded(decoded.a[word], `${ValueTag.Table}`, 'A', ValueTag.Table), '}');
		} else if (op === OpCode.TDUP) {
			// The copy is white and no collector step precedes its stores: no barrier.
			const record = plan.record;
			source.push(`{const A=cpu.allocateTemplateTable(rec[${image.constSlots[2 * decoded.bx[word]]}],${LuaAllocationMode.Unassisted});if(!A) ${registers.exit(exitIndex)}`);
			if (record) {
				source.push(`const N=m.getUint32((A&${RAM_RECORD_WORD_MASK})+${TableHeader.HashStorage},true)&${RAM_RECORD_WORD_MASK};`);
				for (let i = 0; i < record.nodes.length; ++i) {
					const operand = record.operands[i], node = `N+${record.nodes[i] * HASH_NODE_BYTES}`;
					source.push(`m.setUint32(${node},${registers.wordOperand(operand)},true);m.setUint32(${node}+${VALUE_TAG_OFFSET},${registers.tagOperand(operand)},true);`);
					cycles += preparedWordCycles(decoded.code, word + 1 + i);
				}
				sourceWords += record.end - endWord;
				currentPc += (record.last - word) * INSTRUCTION_BYTES;
				nextPc += (record.end - endWord) * INSTRUCTION_BYTES;
				lastPc = nextPc - INSTRUCTION_BYTES;
			}
			source.push(registers.writeEncoded(decoded.a[word], `${ValueTag.Table}`, 'A', ValueTag.Table), '}');
		} else if (arithmetic) {
			source.push(emitArithmetic(decoded, word, registers, numericFault));
		} else {
			source.push(emitters[op]!(decoded, word, registers, exitIndex));
		}
		if (imported !== undefined && !privateLap)
			source.push(`it${imported}=${registers.tagOperand(decoded.a[word])};iw${imported}=${registers.wordOperand(decoded.a[word])};`);
		// No static register-top floor per exit: Top is MULTRES, and an open
		// VARARG stores F.top in its generated code (compiled_region.ts).
	}
	source.push(registers.writeBack());
	const finalOp = decoded.ops[finalWord];
	let terminalExit = CompiledBlockExit.Continue;
	switch (finalOp) {
		case DispatchOp.ReservedInstruction: terminalExit = CompiledBlockExit.ReservedInstruction; break;
		case DispatchOp.InvalidImageOperand: terminalExit = CompiledBlockExit.InvalidOperand; break;
		case OpCode.HALT: terminalExit = CompiledBlockExit.Halt; break;
		case OpCode.CALL: terminalExit = CompiledBlockExit.Call; break;
		case OpCode.RET: terminalExit = CompiledBlockExit.Return; break;
		case OpCode.ITERN: terminalExit = CompiledBlockExit.IterateTable; break;
		case OpCode.SETLIST: terminalExit = CompiledBlockExit.SetList; break;
		case OpCode.CONCAT: terminalExit = CompiledBlockExit.Concat; break;
		case OpCode.CONCATN: terminalExit = CompiledBlockExit.ConcatRange; break;
		case OpCode.CLOSURE: terminalExit = CompiledBlockExit.CreateClosure; break;
		case OpCode.MTC0: terminalExit = decoded.b[finalWord] === COP0_EXEC
			? CompiledBlockExit.ExecuteFunction : decoded.b[finalWord] === COP0_STATUS
			? CompiledBlockExit.ControlBoundary : CompiledBlockExit.Continue; break;
		case OpCode.RFE: terminalExit = CompiledBlockExit.ExceptionReturn; break;
	}
	const terminal: CompiledBlockExitSite = {
		exit: terminalExit,
		resumesFrame: compiledBlockExitResumesFrame(terminalExit),
		exitA: decoded.a[finalWord], exitB: decoded.b[finalWord], exitC: decoded.c[finalWord], exitBx: decoded.bx[finalWord], exitWord: finalWord, decoded,
		skippedInstructionWidth,
		cycles, nextPc, currentPc, lastPc,
		linkedBlock: null, previousIncoming: null, nextIncoming: null,
	};
	const terminalIndex = exits.length;
	exits.push(terminal);
	let takenIndex = -1;
	let deferredJumpIndex = -1;
	if (compiledBlockComparison(finalOp)) {
		takenIndex = exits.length;
		exits.push({ ...terminal, exit: skippedInstructionWidth === 0 ? CompiledBlockExit.SkipInstruction : CompiledBlockExit.Continue,
			nextPc: (terminal.nextPc + skippedInstructionWidth * INSTRUCTION_BYTES) >>> 0 });
		sourceWords += skippedInstructionWidth;
		if (skippedInstructionWidth !== 0 && endWord < decoded.ops.length && decoded.ops[endWord] === OpCode.JMP && decoded.a[endWord] === 0
			&& (decoded.code.words[endWord] & 0xff) !== DispatchOp.Observe) {
			// A comparison can exhaust its grant, including a string surcharge.
			// Preserve the boundary before executing the fused JMP.
			deferredJumpIndex = exits.length;
			exits.push({ ...terminal });
			exits[terminalIndex] = { ...terminal, cycles: terminal.cycles + BASE_CYCLES[OpCode.JMP],
				currentPc: terminal.nextPc, lastPc: (terminal.nextPc + (skippedInstructionWidth - 1) * INSTRUCTION_BYTES) >>> 0,
				nextPc: decoded.bx[endWord], exitWord: endWord,
				exitA: decoded.a[endWord], exitB: decoded.b[endWord], exitC: decoded.c[endWord], exitBx: decoded.bx[endWord] };
		}
	} else if (finalOp === OpCode.FORPREP || finalOp === OpCode.FORLOOP || finalOp === OpCode.ITERL || finalOp === OpCode.JMPIF || finalOp === OpCode.JMPIFNOT) {
		takenIndex = exits.length;
		exits.push({ ...terminal, nextPc: decoded.bx[finalWord] });
	}
	return { firstWord, terminal: exits[terminalIndex], sourceWords,
		body: source.join('\n'), registers, finalWord, terminalIndex, takenIndex, deferredJumpIndex, comparisonExit };
}

export function finishJavaScriptBlock(decoded: DecodedCode, block: EmittedJavaScriptBlock,
	transfer: (index: number) => string): string {
	const finalOp = decoded.ops[block.finalWord];
	if (compiledBlockComparison(finalOp)) {
		const expected = decoded.a[block.finalWord] !== 0;
		return emitComparison(decoded, block.finalWord, block.registers, block.comparisonExit, matched => {
			if (matched !== expected) return transfer(block.takenIndex);
			const terminal = transfer(block.terminalIndex);
			return block.deferredJumpIndex < 0 ? terminal
				: `if(B>${block.terminal.cycles - BASE_CYCLES[OpCode.JMP]}){${terminal}}else{${transfer(block.deferredJumpIndex)}}`;
		});
	}
	if (finalOp === OpCode.FORPREP || finalOp === OpCode.FORLOOP || finalOp === OpCode.ITERL) return `if(forTaken){${transfer(block.takenIndex)}}else{${transfer(block.terminalIndex)}}`;
	if (finalOp === OpCode.JMPIF || finalOp === OpCode.JMPIFNOT) {
		const truth = `${finalOp === OpCode.JMPIFNOT ? '!' : ''}${block.registers.truthy(decoded.a[block.finalWord])}`;
		return `if(${truth}){${transfer(block.takenIndex)}}else{${transfer(block.terminalIndex)}}`;
	}
	return transfer(block.terminalIndex);
}
