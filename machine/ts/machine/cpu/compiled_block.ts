import { RegisterJumpMode, ValueMoveKind, INSTRUCTION_BYTES } from '../../spec/blua32/instruction_format';
import { BASE_CYCLES, OPCODE_COUNT, OpCode } from '../../spec/blua32/opcode';
import { DECODED_PAGE_WORDS, DecodedDispatchOp, type Blua32ExecutionImage, type DecodedInstructionPage } from './execution_image';
import { ValueTag } from './value';
import type { Memory } from '../memory/memory';
import { compiledArithmeticSupports, emitArithmetic } from './compiled_block_arithmetic';
import { MemoryAccessKind } from '../../spec/blua32/memory_access_kind';
import { emitMemoryAccess, emitValueMemoryAccess, emitWordStores } from './compiled_block_memory';
import { JavaScriptRegisterCache, type CompiledExitWriteBacks } from './compiled_block_registers';
import { emitComparison } from './compiled_block_compare';
import type { CompiledRegion } from './compiled_region';
import { compiledContextSupports, emitContext, emitWindowMove } from './compiled_block_context';
import { COP0_STATUS, COP0_RAM_END, COP0_EVENT_CYCLES, cop0FieldImplemented, cop0UserReadable, cop0WriteRetiresControl } from '../../spec/blua32/cop0';
import { compiledControlSupports, emitControl } from './compiled_block_control';
import type { CallFrame } from './call_state';

export const enum CpuExecutionBackend {
	Interpreter,
	JavaScript,
}

export const COMPILED_BLOCK_THRESHOLD = 8;
export const COMPILED_BLOCK_MAX_INSTRUCTIONS = 64;

export const enum CompiledBlockExit {
	Continue,
	Halt,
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
	IndirectJump,
	InstructionAddressFault,
	ReservedInstruction,
}

const sideExitKinds: (CompiledBlockExit | undefined)[] = [];
for (const [op, exit] of [
	[OpCode.MFC0, CompiledBlockExit.ControlFault], [OpCode.MTC0, CompiledBlockExit.ControlFault],
	[OpCode.LOAD_MEM, CompiledBlockExit.ReadMemory], [OpCode.LOAD_MEM_D, CompiledBlockExit.ReadMemory],
	[OpCode.STORE_MEM, CompiledBlockExit.WriteMemory], [OpCode.STORE_MEM_D, CompiledBlockExit.WriteMemory],
	[OpCode.STORE_MEM_WORDS, CompiledBlockExit.WriteWords], [OpCode.STORE_MEM_WORDS_D, CompiledBlockExit.WriteWords],


	[OpCode.LOADKR, CompiledBlockExit.InvalidConstant],
	[OpCode.JREG, CompiledBlockExit.InstructionAddressFault],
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
	readonly registerTop: number;
	readonly resetsRegisterTop: boolean;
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
export function compiledBlockAdmits(block: CompiledBlock, frame: CallFrame, remaining: number): boolean {
	return remaining > block.admissionCycles
		&& block.region.requiredSlots <= frame.registers.capacity();
}

type StatementEmitter = (page: DecodedInstructionPage, word: number,
	registers: JavaScriptRegisterCache, exitIndex: number) => string;
const emitters: (StatementEmitter | undefined)[] = new Array(OPCODE_COUNT);
emitters[OpCode.MOV] = (p, w, r) => {
	switch (p.c[w]) {
		case ValueMoveKind.Tag: return r.writeInteger(p.a[w], r.tagOperand(p.b[w]));
		case ValueMoveKind.FloatFromBits: return r.writeEncoded(p.a[w], `${ValueTag.Float}`, r.wordOperand(p.b[w]));
		case ValueMoveKind.Payload: return r.writeInteger(p.a[w], r.wordOperand(p.b[w]));
		case ValueMoveKind.ReadBase: return r.writeInteger(p.a[w], 'F.registerBase');
		default: return r.copy(p.a[w], p.b[w]);
	}
};
emitters[OpCode.LOADK] = (p, w, r) => r.copy(p.a[w], -p.bx[w] - 1);
emitters[OpCode.KNIL] = (p, w, r) => r.writeEncoded(p.a[w], `${ValueTag.Nil}`, '0');
emitters[OpCode.KFALSE] = (p, w, r) => r.writeEncoded(p.a[w], `${ValueTag.False}`, '0');
emitters[OpCode.KTRUE] = (p, w, r) => r.writeEncoded(p.a[w], `${ValueTag.True}`, '0');
emitters[OpCode.NOT] = (p, w, r) => r.writeEncoded(p.a[w], `${r.truthy(p.b[w])}?${ValueTag.False}:${ValueTag.True}`, '0');
emitters[OpCode.K0] = (p, w, r) => r.writeInteger(p.a[w], '0');
emitters[OpCode.K1] = (p, w, r) => r.writeInteger(p.a[w], '1');
emitters[OpCode.KSMI] = (p, w, r) => r.writeInteger(p.a[w], `${p.sbx[w]}`);
emitters[OpCode.JMP] = () => '';
emitters[OpCode.JAL] = emitters[OpCode.JMP];
emitters[OpCode.JREG] = emitters[OpCode.JMP];
emitters[OpCode.JMPIF] = emitters[OpCode.JMP];
emitters[OpCode.JMPIFNOT] = emitters[OpCode.JMP];
emitters[OpCode.EQ] = emitters[OpCode.JMP];
emitters[OpCode.LT] = emitters[OpCode.JMP];
emitters[OpCode.LE] = emitters[OpCode.JMP];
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
		|| op === OpCode.STORE_MEM_WORDS || op === OpCode.STORE_MEM_WORDS_D;
}

const blockBoundaryOps = new Uint8Array(256);
for (const op of [OpCode.JMP, OpCode.JAL, OpCode.JMPIF, OpCode.JMPIFNOT, OpCode.JREG, OpCode.HALT,
	OpCode.SVC,
	OpCode.STORE_MEM_WORDS, OpCode.STORE_MEM_WORDS_D, OpCode.RFE, OpCode.EQ, OpCode.LT, OpCode.LE]) {
	blockBoundaryOps[op] = 1;
}

export function compiledBlockEndsBlock(op: number, field: number): boolean {
	return blockBoundaryOps[op] !== 0
		|| (op === OpCode.MTC0 && (cop0WriteRetiresControl(field) || !cop0FieldImplemented(field)));
}

const continuationOps = new Uint8Array(256);
for (const op of [OpCode.LOAD_MEM, OpCode.LOAD_MEM_D, OpCode.STORE_MEM, OpCode.STORE_MEM_D,
	OpCode.STORE_MEM_WORDS, OpCode.STORE_MEM_WORDS_D,
	OpCode.SVC]) continuationOps[op] = 1;

/** Returning semantic operations have a statically known continuation PC. */
export function compiledBlockHasContinuation(op: number, field: number): boolean {
	return continuationOps[op] !== 0 || (op === OpCode.MTC0 && (field === COP0_STATUS || field === COP0_RAM_END));
}

export function compiledBlockComparison(op: number): boolean {
	return op === OpCode.EQ || op === OpCode.LT || op === OpCode.LE;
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
	let registerTop = 0;
	let resetsRegisterTop = false;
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
		const load = op === OpCode.LOAD_MEM || op === OpCode.LOAD_MEM_D;
		const store = op === OpCode.STORE_MEM || op === OpCode.STORE_MEM_D;
		const words = op === OpCode.STORE_MEM_WORDS || op === OpCode.STORE_MEM_WORDS_D;
		const displaced = op === OpCode.LOAD_MEM_D || op === OpCode.STORE_MEM_D || op === OpCode.STORE_MEM_WORDS_D;
		const control = compiledControlSupports(op);
		const eventCycles = op === OpCode.MFC0 && page.b[word] === COP0_EVENT_CYCLES;
		const privilegedControl = control && (op === OpCode.MTC0 || !cop0UserReadable(page.b[word]));
		const moveKind = page.c[word];
		const windowMove = op === OpCode.MOV && moveKind >= ValueMoveKind.ReadTop && moveKind <= ValueMoveKind.SetTop;
		if (windowMove) {
			// These moves observe or set the exact frontier before the instruction.
			if (resetsRegisterTop) source.push(registerTop === 0 ? 'T=F.top;' : `T=Math.max(F.top,${registerTop});`);
			else if (registerTop !== 0) source.push(`if(T<${registerTop})T=${registerTop};`);
			registerTop = 0;
			resetsRegisterTop = false;
		}
		const sideExit = windowMove && moveKind !== ValueMoveKind.ReadTop ? CompiledBlockExit.ReservedInstruction
			: control && !eventCycles && (!privilegedControl || controlAccess) && cop0FieldImplemented(page.b[word])
				? undefined : sideExitKinds[op];
		if (sideExit !== undefined) {
			exits.push({ exit: sideExit,
				exitA: page.a[word], exitB: page.b[word], exitC: page.c[word], exitBx: page.bx[word], exitWord: word, page,
				skippedInstructionWidth: 0,
				cycles, registerTop, resetsRegisterTop, nextPc, currentPc, lastPc,
				linkedBlock: null, previousIncoming: null, nextIncoming: null });
		}
		const arithmetic = compiledArithmeticSupports(op);
		const needsOperandFault = arithmetic || (store && (page.c[word] === MemoryAccessKind.F32LE || page.c[word] === MemoryAccessKind.F64LE));
		let numericFault = '';
		if (needsOperandFault) {
			const faultIndex = exits.length;
			exits.push({ exit: CompiledBlockExit.InvalidOperand,
				exitA: page.a[word], exitB: page.b[word], exitC: page.c[word], exitBx: page.bx[word], exitWord: word, page,
				skippedInstructionWidth: 0,
				cycles, registerTop, resetsRegisterTop, nextPc, currentPc, lastPc,
				linkedBlock: null, previousIncoming: null, nextIncoming: null });
			numericFault = registers.exit(faultIndex);
		}
		if (windowMove) {
			source.push(emitWindowMove(moveKind, page.a[word], page.b[word], registers, exitIndex));
		} else if (control) {
			source.push(emitControl(op, page, word, registers, sideExit === undefined ? null : exitIndex,
				privilegedControl && !controlAccess));
			if (privilegedControl) controlAccess = true;
		} else if (compiledContextSupports(op)) {
			source.push(emitContext(op, page, word, registers, exitIndex));
		} else if (op === OpCode.JAL) {
			source.push(registers.writeInteger(page.a[word], `${pc}`));
		} else if (op === OpCode.JREG) {
			source.push(`S.effectiveAddress=${registers.wordOperand(page.a[word])};if(S.effectiveAddress&${INSTRUCTION_BYTES - 1}) ${registers.exit(exitIndex)}`);
			if (page.c[word] === RegisterJumpMode.Link) source.push(registers.writeInteger(page.b[word], `${pc}`));
		} else if (load || store || words) {
			if (!words && page.c[word] === MemoryAccessKind.F64LE) source.push('B-=2;');
			const base = registers.wordOperand(page.b[word]);
			const address = displaced ? `(${base}+${page.operandByte[word] * 4})>>>0` : base;
			const memoryExit = `{S.effectiveAddress=a;${registers.exit(exitIndex)}}`;
			memoryAccesses = true;
			if (words) source.push(emitWordStores(page, word, address, memoryExit, registers));
			else if (page.c[word] === MemoryAccessKind.Value)
				source.push(emitValueMemoryAccess(load, page.a[word], address, memoryExit, registers));
			else source.push(emitMemoryAccess(page, word, address, memoryExit, numericFault, memory, registers));
		} else if (arithmetic) {
			source.push(emitArithmetic(page, word, registers, numericFault));
		} else {
			source.push(emitters[op]!(page, word, registers, exitIndex));
		}
		// The checked exit precedes this instruction's readiness surcharge.
		if (words) formatCycles += page.c[word];
		if ((load || store) && page.c[word] === MemoryAccessKind.F64LE) formatCycles += 2;
		if (op === OpCode.LOADNIL) cycles += page.b[word];
		if (windowMove) {
			if (moveKind === ValueMoveKind.ReadTop || moveKind === ValueMoveKind.ReadIndexed) registerTop = page.a[word] + 1;
		} else if (op === OpCode.JAL) registerTop = Math.max(registerTop, page.a[word] + 1);
		else if (op === OpCode.JREG && page.c[word] === RegisterJumpMode.Link) registerTop = Math.max(registerTop, page.b[word] + 1);
		else if (op === OpCode.LOADNIL) {
			const count = page.b[word];
			if (count > 0) registerTop = Math.max(registerTop, page.a[word] + count);
		} else if (!compiledBlockEndsBlock(op, page.b[word]) && !store && !words
			&& op !== OpCode.MTC0) registerTop = Math.max(registerTop, page.a[word] + 1);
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
		cycles, registerTop, resetsRegisterTop, nextPc, currentPc, lastPc,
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
			// A comparison can exhaust its grant, including a string surcharge.
			// Preserve the boundary before executing the fused JMP.
			deferredJumpIndex = exits.length;
			exits.push({ ...terminal });
			exits[terminalIndex] = { ...terminal, cycles: terminal.cycles + BASE_CYCLES[OpCode.JMP],
				currentPc: terminal.nextPc, lastPc: (terminal.nextPc + (skippedInstructionWidth - 1) * INSTRUCTION_BYTES) >>> 0,
				nextPc: page.bx[endWord], exitWord: endWord,
				exitA: page.a[endWord], exitB: page.b[endWord], exitC: page.c[endWord], exitBx: page.bx[endWord] };
		}
	} else if (finalOp === OpCode.JMPIF || finalOp === OpCode.JMPIFNOT) {
		takenIndex = exits.length;
		exits.push({ ...terminal, nextPc: page.bx[finalWord] });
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
	if (finalOp === OpCode.JMPIF || finalOp === OpCode.JMPIFNOT) {
		const truth = `${finalOp === OpCode.JMPIFNOT ? '!' : ''}${block.registers.truthy(page.a[block.finalWord])}`;
		return `if(${truth}){${transfer(block.takenIndex)}}else{${transfer(block.terminalIndex)}}`;
	}
	return transfer(block.terminalIndex);
}
