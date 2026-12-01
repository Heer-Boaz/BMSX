import { RegisterJumpMode, ValueMoveKind, INSTRUCTION_BYTES } from '../../spec/blua32/instruction_format';
import { BASE_CYCLES, opcodeCanSkip, OPCODE_COUNT, OpCode } from '../../spec/blua32/opcode';
import { DECODED_PAGE_WORDS, DecodedDispatchOp, type Blua32ExecutionImage, type DecodedInstructionPage } from './execution_image';
import type { Memory } from '../memory/memory';
import { compiledArithmeticSupports, emitArithmetic } from './compiled_block_arithmetic';
import { emitMemoryAccess, emitPairAccess, emitWordStores } from './compiled_block_memory';
import { JavaScriptRegisterCache, type CompiledExitWriteBacks } from './compiled_block_registers';
import { emitComparison } from './compiled_block_compare';
import type { CompiledRegion } from './compiled_region';
import { compiledContextSupports, emitContext, emitWindowMove } from './compiled_block_context';
import { COP0_STATUS, COP0_RAM_END, COP0_EVENT_CYCLES, cop0FieldImplemented, cop0UserReadable, cop0WriteRetiresControl } from '../../spec/blua32/cop0';
import { compiledControlSupports, emitControl } from './compiled_block_control';
import type { RegisterWords } from './register_words';

export const enum CpuExecutionBackend {
	Interpreter,
	JavaScript,
}

export const COMPILED_BLOCK_THRESHOLD = 8;
export const COMPILED_BLOCK_MAX_INSTRUCTIONS = 64;

export const enum CompiledBlockExit {
	Continue,
	Halt,
	LoadPair,
	StorePair,
	ReadMemory,
	WriteMemory,
	SkipInstruction,
	InvalidConstant,
	ControlFault,
	WriteControl,
	SupervisorCall,
	ExceptionReturn,
	WriteWords,
	InvalidOperand,
	IntegerDivideByZero,
	IndirectJump,
	InstructionAddressFault,
	ReservedInstruction,
}

const sideExitKinds: (CompiledBlockExit | undefined)[] = [];
for (const [op, exit] of [
	[OpCode.MFC0, CompiledBlockExit.ControlFault], [OpCode.MTC0, CompiledBlockExit.ControlFault],
	[OpCode.LOAD_PAIR, CompiledBlockExit.LoadPair], [OpCode.STORE_PAIR, CompiledBlockExit.StorePair],
	[OpCode.LOAD_MEM, CompiledBlockExit.ReadMemory], [OpCode.LOAD_MEM_D, CompiledBlockExit.ReadMemory],
	[OpCode.STORE_MEM, CompiledBlockExit.WriteMemory], [OpCode.STORE_MEM_D, CompiledBlockExit.WriteMemory],
	[OpCode.STORE_MEM_WORDS, CompiledBlockExit.WriteWords], [OpCode.STORE_MEM_WORDS_D, CompiledBlockExit.WriteWords],


	[OpCode.LOADKR, CompiledBlockExit.InvalidConstant],
	[OpCode.JREG, CompiledBlockExit.InstructionAddressFault],
	[OpCode.MOD, CompiledBlockExit.IntegerDivideByZero], [OpCode.FLOORDIV, CompiledBlockExit.IntegerDivideByZero],
	[OpCode.UDIV, CompiledBlockExit.IntegerDivideByZero], [OpCode.UMOD, CompiledBlockExit.IntegerDivideByZero],
	[OpCode.FTOU, CompiledBlockExit.InvalidOperand],
] as const) sideExitKinds[op] = exit;


export type CompiledBlockExitSite = {
	readonly exit: CompiledBlockExit;
	/** Semantic helper with a fixed successor and no frame, image or device change. */
	readonly exitA: number;
	readonly exitB: number;
	readonly exitC: number;
	readonly exitBx: number;
	readonly skippedInstructionWidth: number;
	readonly exitWord: number;
	readonly page: DecodedInstructionPage;
	readonly cycles: number;
	readonly nextPc: number;
	readonly currentPc: number;
	readonly lastPc: number;
	linkedBlock: CompiledBlock | null;
	previousIncoming: CompiledBlockExitSite | null;
	nextIncoming: CompiledBlockExitSite | null;
};

export type CompiledBlock = {
	readonly page: DecodedInstructionPage;
	readonly region: CompiledRegion;
	readonly entry: number;
	readonly firstWord: number;
	readonly terminal: CompiledBlockExitSite;
	readonly exits: readonly CompiledBlockExitSite[];
	/** Cost before the last instruction of this entry's linear continuation. */
	readonly admissionCycles: number;
	/** Source dependencies through the linear successors admitted by this entry. */
	readonly sourceWords: number;
	incoming: CompiledBlockExitSite | null;
};

/** External entries admit the whole region before any register can become resident. */
export function compiledBlockAdmits(block: CompiledBlock, registers: RegisterWords, remaining: number): boolean {
	return remaining > block.admissionCycles
		&& block.region.requiredSlots <= registers.capacity();
}

type StatementEmitter = (page: DecodedInstructionPage, word: number,
	registers: JavaScriptRegisterCache, exitIndex: number) => string;
const emitters: (StatementEmitter | undefined)[] = new Array(OPCODE_COUNT);
emitters[OpCode.MOV] = (p, w, r) => {
	switch (p.c[w]) {
		case ValueMoveKind.Tag: throw new Error('Tag projection is not a physical MOV mode.');
		case ValueMoveKind.FloatFromBits: return r.copy(p.a[w], p.b[w]);
		case ValueMoveKind.Payload: return r.writeWord(p.a[w], r.wordOperand(p.b[w]));
		case ValueMoveKind.ReadBase: return r.writeWord(p.a[w], 'F');
		default: return r.copy(p.a[w], p.b[w]);
	}
};
emitters[OpCode.LOADK] = (p, w, r) => r.copy(p.a[w], -p.bx[w] - 1);
emitters[OpCode.KNIL] = (p, w, r) => r.writeWord(p.a[w], '0');
emitters[OpCode.KFALSE] = (p, w, r) => r.writeWord(p.a[w], '0');
emitters[OpCode.KTRUE] = (p, w, r) => r.writeWord(p.a[w], '1');
emitters[OpCode.K0] = (p, w, r) => r.writeWord(p.a[w], '0');
emitters[OpCode.K1] = (p, w, r) => r.writeWord(p.a[w], '1');
emitters[OpCode.KSMI] = (p, w, r) => r.writeWord(p.a[w], `${p.sbx[w]}`);
emitters[OpCode.JMP] = () => '';
emitters[OpCode.JAL] = emitters[OpCode.JMP];
emitters[OpCode.JREG] = emitters[OpCode.JMP];
for (let op = 0; op < OPCODE_COUNT; ++op) if (opcodeCanSkip(op)) emitters[op] = emitters[OpCode.JMP];
emitters[OpCode.HALT] = emitters[OpCode.JMP];
emitters[OpCode.SVC] = emitters[OpCode.JMP];
emitters[OpCode.RFE] = emitters[OpCode.JMP];

export function compiledBlockSupports(op: number, c: number): boolean {
	if (op === OpCode.MOV && c > ValueMoveKind.ReadBase
		|| op === OpCode.JREG && c > RegisterJumpMode.Link) return false;
	return emitters[op] !== undefined || compiledArithmeticSupports(op)
		|| compiledContextSupports(op)
		|| compiledControlSupports(op)
		|| op === OpCode.LOAD_MEM || op === OpCode.LOAD_MEM_D || op === OpCode.STORE_MEM || op === OpCode.STORE_MEM_D
		|| op === OpCode.LOAD_PAIR || op === OpCode.STORE_PAIR || op === OpCode.STORE_MEM_WORDS || op === OpCode.STORE_MEM_WORDS_D;
}

const blockBoundaryOps = new Uint8Array(256);
for (const op of [OpCode.JMP, OpCode.JAL, OpCode.JREG, OpCode.HALT,
	OpCode.SVC,
	OpCode.STORE_MEM_WORDS, OpCode.STORE_MEM_WORDS_D, OpCode.RFE]) {
	blockBoundaryOps[op] = 1;
}

export function compiledBlockEndsBlock(op: number, field: number): boolean {
	return opcodeCanSkip(op) || blockBoundaryOps[op] !== 0
		|| (op === OpCode.MTC0 && (cop0WriteRetiresControl(field) || !cop0FieldImplemented(field)));
}

const continuationOps = new Uint8Array(256);
for (const op of [OpCode.LOAD_PAIR, OpCode.STORE_PAIR, OpCode.LOAD_MEM, OpCode.LOAD_MEM_D, OpCode.STORE_MEM, OpCode.STORE_MEM_D,
	OpCode.STORE_MEM_WORDS, OpCode.STORE_MEM_WORDS_D,
	OpCode.SVC]) continuationOps[op] = 1;

/** Returning semantic operations have a statically known continuation PC. */
export function compiledBlockHasContinuation(op: number, field: number): boolean {
	return continuationOps[op] !== 0 || (op === OpCode.MTC0 && (field === COP0_STATUS || field === COP0_RAM_END));
}

export function compiledBlockComparison(op: number): boolean {
	return opcodeCanSkip(op);
}

export type CompiledBlockSource = {
	readonly page: DecodedInstructionPage;
	readonly firstWord: number;
	readonly endWord: number;
	readonly pc: number;
	readonly skippedInstructionWidth: number;
	readonly fallthrough: boolean;
};

export type EmittedJavaScriptBlock = {
	readonly firstWord: number;
	readonly terminal: CompiledBlockExitSite;
	readonly exits: readonly CompiledBlockExitSite[];
	sourceWords: number;
	readonly body: string;
	readonly registers: JavaScriptRegisterCache;
	readonly finalWord: number;
	readonly terminalIndex: number;
	readonly takenIndex: number;
	readonly deferredJumpIndex: number;
	readonly admissionCycles: number;
	readonly formatCycles: number;
	readonly memoryAccesses: boolean;
};

/** Emit a segment and its precise side exits; the region owns control flow. */
export function emitJavaScriptBlock(
	plan: CompiledBlockSource,
	memory: Memory, exits: CompiledBlockExitSite[], residents: ReadonlyMap<number, boolean>, outputs: ReadonlySet<number>,
	writeBacks: CompiledExitWriteBacks, image: Blua32ExecutionImage,
): EmittedJavaScriptBlock {
	const { page, firstWord, endWord, skippedInstructionWidth } = plan;
	let pc = plan.pc;
	const firstExit = exits.length;
	const source: string[] = [];
	const registers = new JavaScriptRegisterCache(residents, outputs, writeBacks, image);
	let cycles = 0;
	let admissionCycles = 0;
	let sourceWords = 0;
	let currentPc = pc;
	let lastPc = pc;
	let nextPc = pc;
	let finalWord = firstWord;
	let formatCycles = 0;
	let memoryAccesses = false;
	let controlAccess = false;
	for (let word = firstWord; word < endWord; word += page.widths[word]) {
		finalWord = word;
		const op = page.ops[word];
		admissionCycles = cycles + formatCycles;
		cycles += BASE_CYCLES[op];
		sourceWords += page.widths[word];
		currentPc = pc;
		lastPc = (pc + (page.widths[word] - 1) * INSTRUCTION_BYTES) >>> 0;
		pc = (pc + page.widths[word] * INSTRUCTION_BYTES) >>> 0;
		nextPc = op === OpCode.JMP || op === OpCode.JAL ? page.bx[word] : pc;
		const exitIndex = exits.length;
		const pair = op === OpCode.LOAD_PAIR || op === OpCode.STORE_PAIR;
		const load = op === OpCode.LOAD_MEM || op === OpCode.LOAD_MEM_D;
		const store = op === OpCode.STORE_MEM || op === OpCode.STORE_MEM_D;
		const words = op === OpCode.STORE_MEM_WORDS || op === OpCode.STORE_MEM_WORDS_D;
		const displaced = op === OpCode.LOAD_MEM_D || op === OpCode.STORE_MEM_D || op === OpCode.STORE_MEM_WORDS_D;
		const control = compiledControlSupports(op);
		const eventCycles = op === OpCode.MFC0 && page.b[word] === COP0_EVENT_CYCLES;
		const privilegedControl = control && (op === OpCode.MTC0 || !cop0UserReadable(page.b[word]));
		const moveKind = page.c[word];
		const windowMove = op === OpCode.MOV && (moveKind === ValueMoveKind.ReadIndexed || moveKind === ValueMoveKind.WriteIndexed);
		const sideExit = windowMove ? CompiledBlockExit.ReservedInstruction
			: control && !eventCycles && (!privilegedControl || controlAccess) && cop0FieldImplemented(page.b[word])
				? undefined : sideExitKinds[op];
		if (sideExit !== undefined) {
			exits.push({ exit: sideExit,
				exitA: page.a[word], exitB: page.b[word], exitC: page.c[word], exitBx: page.bx[word], exitWord: word, page,
				skippedInstructionWidth: 0,
				cycles, nextPc, currentPc, lastPc,
				linkedBlock: null, previousIncoming: null, nextIncoming: null });
		}
		const arithmetic = compiledArithmeticSupports(op);

		if (windowMove) {
			source.push(emitWindowMove(moveKind, page.a[word], page.b[word], registers, exitIndex));
		} else if (control) {
			source.push(emitControl(op, page, word, registers, sideExit === undefined ? null : exitIndex,
				privilegedControl && !controlAccess));
			if (privilegedControl) controlAccess = true;
		} else if (compiledContextSupports(op)) {
			source.push(emitContext(op, page, word, registers, exitIndex));
		} else if (op === OpCode.JAL) {
			source.push(registers.writeWord(page.a[word], `${pc}`));
		} else if (op === OpCode.JREG) {
			source.push(`S.effectiveAddress=${registers.wordOperand(page.a[word])};if(S.effectiveAddress&${INSTRUCTION_BYTES - 1}) ${registers.exit(exitIndex)}`);
			if (page.c[word] === RegisterJumpMode.Link) source.push(registers.writeWord(page.b[word], `${pc}`));
		} else if (pair || load || store || words) {
			const base = registers.wordOperand(page.b[word]);
			const address = displaced ? `(${base}+${page.operandByte[word] * 4})>>>0` : base;
			const memoryExit = `{S.effectiveAddress=a;${registers.exit(exitIndex)}}`;
			memoryAccesses = true;
			if (pair) source.push(emitPairAccess(op, page.a[word], address, memoryExit, registers));
			else if (words) source.push(emitWordStores(page, word, address, memoryExit, registers));
			else source.push(emitMemoryAccess(page, word, address, memoryExit, memory, registers));
		} else if (arithmetic) {
			source.push(emitArithmetic(page, word, registers, sideExit === undefined ? '' : registers.exit(exitIndex)));
		} else {
			source.push(emitters[op]!(page, word, registers, exitIndex));
		}
		// The checked exit precedes this instruction's readiness surcharge.
		if (words) formatCycles += page.c[word];
		if (op === OpCode.LOADNIL) cycles += page.b[word];
	}
	source.push(registers.writeBack());
	const finalOp = page.ops[finalWord];
	let terminalExit = CompiledBlockExit.Continue;
	switch (finalOp) {
		case OpCode.HALT: terminalExit = CompiledBlockExit.Halt; break;
		case OpCode.JREG:
			terminalExit = CompiledBlockExit.IndirectJump;
			break;
		case OpCode.MTC0: terminalExit = cop0WriteRetiresControl(page.b[finalWord])
			? CompiledBlockExit.WriteControl : CompiledBlockExit.Continue; break;
		case OpCode.SVC: terminalExit = CompiledBlockExit.SupervisorCall; break;
		case OpCode.RFE: terminalExit = CompiledBlockExit.ExceptionReturn; break;
	}
	const terminal: CompiledBlockExitSite = {
		exit: terminalExit,
		exitA: page.a[finalWord], exitB: page.b[finalWord], exitC: page.c[finalWord], exitBx: page.bx[finalWord], exitWord: finalWord, page,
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
		if (skippedInstructionWidth !== 0 && endWord < DECODED_PAGE_WORDS && page.ops[endWord] === OpCode.JMP
			&& page.dispatchOps[endWord] !== DecodedDispatchOp.Observe) {
			// A comparison can exhaust its grant.
			// Preserve the boundary before executing the fused JMP.
			deferredJumpIndex = exits.length;
			exits.push({ ...terminal });
			exits[terminalIndex] = { ...terminal, cycles: terminal.cycles + BASE_CYCLES[OpCode.JMP],
				currentPc: terminal.nextPc, lastPc: (terminal.nextPc + (skippedInstructionWidth - 1) * INSTRUCTION_BYTES) >>> 0,
				nextPc: page.bx[endWord], exitWord: endWord,
				exitA: page.a[endWord], exitB: page.b[endWord], exitC: page.c[endWord], exitBx: page.bx[endWord] };
		}
	}
	return { firstWord, terminal: exits[terminalIndex], exits: exits.slice(firstExit), sourceWords,
		body: source.join('\n'), registers, finalWord, terminalIndex, takenIndex, deferredJumpIndex,
		admissionCycles, formatCycles, memoryAccesses };
}

export function finishJavaScriptBlock(page: DecodedInstructionPage, block: EmittedJavaScriptBlock,
	transfer: (index: number) => string): string {
	const finalOp = page.ops[block.finalWord];
	if (compiledBlockComparison(finalOp)) {
		const expected = page.a[block.finalWord] !== 0;
		return emitComparison(page, block.finalWord, block.registers, matched => {
			if (matched !== expected) return transfer(block.takenIndex);
			const terminal = transfer(block.terminalIndex);
			return block.deferredJumpIndex < 0 ? terminal
				: `if(B>${block.terminal.cycles - BASE_CYCLES[OpCode.JMP]}){${terminal}}else{${transfer(block.deferredJumpIndex)}}`;
		});
	}
	return transfer(block.terminalIndex);
}
