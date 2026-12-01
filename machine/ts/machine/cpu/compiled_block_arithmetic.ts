import { OpCode } from '../../spec/blua32/opcode';
import type { DecodedInstructionPage } from './execution_image';
import type { JavaScriptRegisterCache } from './compiled_block_registers';

export function compiledArithmeticSupports(op: number): boolean {
	return op === OpCode.ADD || op === OpCode.SUB || op === OpCode.MUL
		|| op === OpCode.MOD || op === OpCode.FLOORDIV
		|| op === OpCode.UDIV || op === OpCode.UMOD || op === OpCode.MULHU || op === OpCode.UTOF || op === OpCode.FTOU
		|| op === OpCode.BAND || op === OpCode.BOR || op === OpCode.BXOR || op === OpCode.BNOT
		|| op === OpCode.SHL || op === OpCode.SHR;
}

/** Operand faults leave the destination untouched and take a charged VM exit. */
export function emitArithmetic(page: DecodedInstructionPage, word: number, r: JavaScriptRegisterCache, fault: string): string {
	const op = page.ops[word], a = page.a[word], b = page.b[word], c = page.c[word];
	if (op === OpCode.UTOF) return r.writeWord(a, `fb(${r.wordOperand(b)}>>>0)`);
	if (op === OpCode.FTOU) return `{const value=bf(${r.wordOperand(b)});if(!(value>=0&&value<4294967296&&Math.trunc(value)===value)) ${fault}
		${r.writeWord(a, 'value>>>0')}}`;
	if (op === OpCode.MULHU) return r.writeWord(a, `mulhu(${r.wordOperand(b)},${r.wordOperand(c)})`);
	if (op === OpCode.UDIV || op === OpCode.UMOD) return `{const left=${r.wordOperand(b)}>>>0,right=${r.wordOperand(c)}>>>0;if(right===0) ${fault}
		${r.writeWord(a, op === OpCode.UDIV ? '(left/right)>>>0' : 'left%right')}}`;
	if (op === OpCode.MOD || op === OpCode.FLOORDIV) {
		const operation = op === OpCode.MOD ? 'imod' : 'idiv';
		return `{const left=${r.wordOperand(b)}|0,right=${r.wordOperand(c)}|0;if(right===0) ${fault}
			${r.writeWord(a, `${operation}(left,right)>>>0`)}}`;
	}
	if (op === OpCode.ADD || op === OpCode.SUB || op === OpCode.MUL) {
		const left = r.wordOperand(b), right = r.wordOperand(c);
		const expression = op === OpCode.MUL ? `Math.imul(${left},${right})` : `(${left}${op === OpCode.ADD ? '+' : '-'}${right})|0`;
		return r.writeWord(a, expression);
	}
	if (op === OpCode.BNOT) return r.writeWord(a, `~(${r.wordOperand(b)})`);
	const left = r.wordOperand(b), right = r.wordOperand(c);
	const expression = op === OpCode.BAND ? `(${left})&(${right})` : op === OpCode.BOR ? `(${left})|(${right})`
		: op === OpCode.BXOR ? `(${left})^(${right})` : op === OpCode.SHL ? `shl(${left},${right}|0)` : `shr(${left},${right}|0)`;
	return r.writeWord(a, expression);
}
