import { ValueTag } from '../../spec/blua32/value';
import { OpCode } from '../../spec/blua32/opcode';
import type { JavaScriptRegisterCache } from './compiled_block_registers';
import type { DecodedCode } from './execution_image';

/** A comparison has two control successors and never writes operand A. */
export function emitComparison(decoded: DecodedCode, word: number, registers: JavaScriptRegisterCache, comparisonExit: number,
	transfer: (matched: boolean) => string): string {
	const left = decoded.b[word], right = decoded.c[word];
	let source = `{const l=${registers.tagOperand(left)},r0=${registers.tagOperand(right)};let M=false;`;
	const numeric = `(l===${ValueTag.Integer}||l===${ValueTag.Float})&&(r0===${ValueTag.Integer}||r0===${ValueTag.Float})`;
	if (decoded.ops[word] === OpCode.EQ) {
		source += `if(${numeric})M=${registers.numberOperand(left)}===${registers.numberOperand(right)};
else if(l===r0){M=l<=${ValueTag.True}||${registers.wordOperand(left)}===${registers.wordOperand(right)};
if(!M&&l===${ValueTag.Table}&&(tb.metatableAddress(${registers.wordOperand(left)})||tb.metatableAddress(${registers.wordOperand(right)})))${registers.exit(comparisonExit)}}`;
	} else {
		const operator = decoded.ops[word] === OpCode.LT ? '<' : '<=';
		source += `if(${numeric}) M=${registers.numberOperand(left)}${operator}${registers.numberOperand(right)};
else if(l===${ValueTag.String}&&r0===${ValueTag.String}) {M=q.compare(${registers.wordOperand(left)},${registers.wordOperand(right)})${operator}0;}else ${registers.exit(comparisonExit)}`;
	}
	return `${source}if(M){${transfer(true)}}else{${transfer(false)}}}`;
}
