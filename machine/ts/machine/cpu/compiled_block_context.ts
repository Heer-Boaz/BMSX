import { ValueTag } from './value';
import { OpCode } from '../../spec/blua32/opcode';
import { ValueMoveKind } from '../../spec/blua32/instruction_format';
import type { DecodedInstructionPage } from './execution_image';
import type { JavaScriptRegisterCache } from './compiled_block_registers';

/** Physical accesses see the register bank, including values held in the region. */
export function emitWindowMove(kind: ValueMoveKind, a: number, b: number, registers: JavaScriptRegisterCache, exit: number): string {
	if (kind === ValueMoveKind.ReadTop) return registers.writeInteger(a, 'Math.max(T,0)');
	const failure = registers.exit(exit);
	if (kind === ValueMoveKind.SetTop) {
		return `{const i=${registers.wordOperand(b)};if(i>r.capacity()) ${failure} T=i;}`;
	}
	const index = registers.wordOperand(kind === ValueMoveKind.ReadIndexed ? b : a);
	const published = registers.publishRange(0, Infinity);
	const check = `const i=${index};if(i>=r.capacity()) ${failure}${published}`;
	if (kind === ValueMoveKind.ReadIndexed) return `{${check}${registers.copyFrom(a, 'r', 'i')}}`;
	const write = `r.s(i,${registers.tagOperand(b)},${registers.wordOperand(b)});`;
	registers.discardRange(0, Infinity);
	return `{${check}${write}${registers.reloadRange(0, Infinity)}if(T<=i)T=i+1;}`;
}

type ContextOpCode = OpCode.LOADNIL | OpCode.LOADKR;

export function compiledContextSupports(op: number): op is ContextOpCode {
	return op === OpCode.LOADNIL || op === OpCode.LOADKR;
}

export function emitContext(op: ContextOpCode, page: DecodedInstructionPage, word: number, registers: JavaScriptRegisterCache, exit: number): string {
	const a = page.a[word], b = page.b[word];
	switch (op) {
		case OpCode.LOADNIL:
			registers.discardRange(a, a + b);
			return b === 0 ? '' : `r.clear(${b},${a});${registers.reloadRange(a, a + b)}`;
		case OpCode.LOADKR: {
			const failure = registers.exit(exit);
			return `{const i=${registers.wordOperand(b)};if(i>=kt.length||kt[i]===${ValueTag.UnboundStringLiteral}) ${failure} ${registers.writeEncoded(a, 'kt[i]', 'k[i]')}}`;
		}
	}
}
