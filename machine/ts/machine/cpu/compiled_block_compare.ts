import { OpCode } from '../../spec/blua32/opcode';
import type { JavaScriptRegisterCache } from './compiled_block_registers';
import type { DecodedInstructionPage } from './execution_image';

/** A comparison has two control successors and never writes operand A. */
export function emitComparison(page: DecodedInstructionPage, word: number, registers: JavaScriptRegisterCache,
	transfer: (matched: boolean) => string): string {
	const op = page.ops[word];
	const left = registers.wordOperand(page.b[word]), right = registers.wordOperand(page.c[word]);
	const predicate = op === OpCode.IEQ || op === OpCode.FEQ ? '==='
		: op === OpCode.ILT || op === OpCode.LTU || op === OpCode.FLT ? '<' : '<=';
	const source = op >= OpCode.FEQ ? 'bf(' : '(';
	const suffix = op >= OpCode.FEQ ? ')' : op === OpCode.LTU || op === OpCode.LEU ? '>>>0)' : '|0)';
	return `if(${source}${left}${suffix}${predicate}${source}${right}${suffix}){${transfer(true)}}else{${transfer(false)}}`;
}
