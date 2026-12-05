import { BUILTIN_CYCLES, BuiltinFunctionId } from '../../spec/blua32/builtin';
import { BLUA32_FUNCTION_RECORD_SIZE } from '../../spec/blua32/image_format';
import { INSTRUCTION_BYTES, ValueMoveKind } from '../../spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../spec/blua32/opcode';
import { COMPILED_BLOCK_MAX_INSTRUCTIONS, type CompiledBlockSource, type EmittedJavaScriptBlock } from './compiled_block';
import { liveSlotsAfter, RomFunctionLane, type Blua32ExecutionImage } from './execution_image';
import type { StringPool } from './string_pool';
import { ValueTag } from './value';

// The JS compiler owns a static CFG, not a sampled trace. Prove the same
// SNEW(STRREF(s,i-1),1) == KSTR consumer at compile time. The CALL remains
// an ordinary callable public exit, as does the successor's independent entry.
export function emitStringSliceEquality(image: Blua32ExecutionImage, version: number, strings: StringPool,
	call: EmittedJavaScriptBlock, plans: readonly CompiledBlockSource[], blocks: readonly EmittedJavaScriptBlock[],
	entries: ReadonlyMap<number, number>, transfer: (index: number) => string): string {
	const site = call.terminal, a = site.exitA, directory = image.romFunctions;
	const extent = directory.versions[version + RomFunctionLane.MaxStack];
	if (a + 4 > extent) return '';
	let definitions: Map<number, number> | undefined;
	const operand = (slot: number) => definitions?.get(slot) ?? slot;
	let firstDiscard = a, priorTop = a + 1, rows = 0, priorCycles = site.cycles + BUILTIN_CYCLES[BuiltinFunctionId.StringSub];
	let next = entries.get(site.nextPc), compare: EmittedJavaScriptBlock, left: number, right: number, preceding: number, expected: boolean;
	// Follow instruction heads, not page offsets: even a single LOADK may
	// have its WIDE prefix on the previous page. All segments and the
	// skipped instruction are dependencies of this same installed region.
	scan: for (;;) {
		if (next === undefined) return '';
		const plan = plans[next], p = plan.page;
		compare = blocks[next];
		let cycles = 0, top = priorTop;
		for (let w = plan.firstWord; w < plan.endWord; w += p.widths[w]) {
			if (++rows > COMPILED_BLOCK_MAX_INSTRUCTIONS) return '';
			const op = p.ops[w], dst = p.a[w];
			if (op === OpCode.EQ) {
				if (!plan.skippedInstructionWidth) return '';
				const live = liveSlotsAfter(directory, version, plan.pc + (w - plan.firstWord) * INSTRUCTION_BYTES);
				if (live < 0 || firstDiscard < live) return '';
				left = operand(p.b[w]); right = operand(p.c[w]); expected = dst !== 0;
				preceding = priorCycles + cycles;
				break scan;
			}
			if (dst >= extent) return '';
			if (op === OpCode.MOV && p.c[w] === ValueMoveKind.Copy) (definitions ??= new Map()).set(dst, operand(p.b[w]));
			else if (op === OpCode.LOADK) (definitions ??= new Map()).set(dst, -1 - p.bx[w]);
			else return ''; // An effect or guard could observe the real String.
			cycles += BASE_CYCLES[op]; top = Math.max(top, dst + 1); firstDiscard = Math.min(firstDiscard, dst);
		}
		priorCycles += cycles; priorTop = top;
		next = entries.get(compare.terminal.nextPc);
	}
	const literal = -1 - (left === a ? right : right === a ? left : 0);
	if (literal < 0 || image.constTags[literal] !== ValueTag.String) return '';
	const id = image.constWords[literal];
	if (strings.byteLength(id) !== 1) return '';
	const r = call.registers, same = r.valueIdentity(a + 2) === r.valueIdentity(a + 3);
	const record = directory.tableAddress + version / RomFunctionLane.Count * BLUA32_FUNCTION_RECORD_SIZE;
	const normal = compare.deferredJumpIndex < 0 ? transfer(compare.terminalIndex)
		: `if(B>${compare.terminal.cycles - BASE_CYCLES[OpCode.JMP]}){${transfer(compare.terminalIndex)}}else{${transfer(compare.deferredJumpIndex)}}`;
	const skip = transfer(compare.takenIndex);
	// Exits from the consumer include the MOV/LOADK/EQ charges and tops;
	// start them with the exact top after one CALL result. No virtual slot
	// crosses a builtin observer boundary, even when the grant is short.
	return `if(B>${preceding}&&F.functionAddress===${record}&&${r.tagOperand(a)}===${ValueTag.BuiltinFunction}&&${r.wordOperand(a)}===${BuiltinFunctionId.StringSub}
		&&${r.tagOperand(a + 1)}===${ValueTag.String}&&${r.tagOperand(a + 2)}===${ValueTag.Integer}${same ? '' : `&&${r.tagOperand(a + 3)}===${ValueTag.Integer}&&${r.wordOperand(a + 2)}===${r.wordOperand(a + 3)}`}&&!cpu.compiledCallNeedsDispatch()){
		const s=${r.wordOperand(a + 1)},i=(${r.wordOperand(a + 2)}-1)>>>0;
		if(i<q.byteLength(s)){B-=${priorCycles};T=${priorTop};
		if(q.byteAt(s,i)===${strings.byteAt(id, 0)}){${expected ? normal : skip}}else{${expected ? skip : normal}}}}`;
}
