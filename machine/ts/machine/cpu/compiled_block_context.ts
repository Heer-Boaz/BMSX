import { CLOSURE_CAPTURE_WORDS } from './closure';
import { UPVALUE_ADDRESS_MASK, UPVALUE_FLAGS, UPVALUE_OPEN, UPVALUE_TAG_REF, UPVALUE_WORD_REF } from './upvalue';
import { RAM_RECORD_WORD_MASK } from '../../spec/bmsx/memory_map';
import { ValueTag } from './value';
import { OpCode } from '../../spec/blua32/opcode';
import { GC_COLOR_OFFSET } from './gc_object';
import { emitGcEdgeWrite } from './compiled_block_gc';
import type { DecodedInstructionPage } from './execution_image';
import type { JavaScriptRegisterCache } from './compiled_block_registers';

type ContextOpCode = OpCode.GETGL | OpCode.SETGL | OpCode.GETUP | OpCode.SETUP
	| OpCode.VARARG | OpCode.LOADNIL | OpCode.LOADKR;

export function compiledContextSupports(op: number): op is ContextOpCode {
	return op === OpCode.GETGL || op === OpCode.SETGL
		|| op === OpCode.GETUP || op === OpCode.SETUP || op === OpCode.VARARG || op === OpCode.LOADNIL || op === OpCode.LOADKR;
}

export function emitContext(op: ContextOpCode, page: DecodedInstructionPage, word: number, registers: JavaScriptRegisterCache, exit: number, importCapture = false): string {
	const a = page.a[word], b = page.b[word];
	switch (op) {
		case OpCode.LOADNIL:
			return registers.clearRange(a, b);
		case OpCode.LOADKR: {
			const failure = registers.exit(exit);
			return `{const i=${registers.tagOperand(b)}===${ValueTag.Integer}?${registers.wordOperand(b)}:(${registers.tagOperand(b)}===${ValueTag.Float}?fw(${registers.wordOperand(b)}):null);if(i===null||i>=kt.length) ${failure} ${registers.writeEncoded(a, 'kt[i]', 'k[i]')}}`;
		}
		case OpCode.GETGL:
			return registers.copyFrom(a, b ? 'sy' : 'gl', `${page.bx[word]}`);
		case OpCode.SETGL: {
			const bank = b ? 'sy' : 'gl', slot = page.bx[word];
			const barrier = emitGcEdgeWrite('t', registers.knownTag(a), 'h.writeRoot(t,v);');
			return `{const t=${registers.tagOperand(a)},v=${registers.wordOperand(a)};
				${bank}.s(${slot},t,v);${barrier}}`;
		}
		case OpCode.GETUP:
		case OpCode.SETUP: {
			const load = op === OpCode.GETUP;
			const base = `const m=h.memory,cap=(F.closureAddress+${CLOSURE_CAPTURE_WORDS + b * 4})&${RAM_RECORD_WORD_MASK};
				const c=m.rd(cap)&${UPVALUE_ADDRESS_MASK},w=m.rd(c+${UPVALUE_WORD_REF});`;
			const aliasesFrame = '((w-r.ramOffset())>>>0)<r.capacity()*4';
			if (load) {
				const published = registers.writeBack(true);
				// Only a live frame alias can require a write-back before the load.
				const onAlias = importCapture ? `LH=false;${published}` : published;
				const flush = onAlias && `if(${aliasesFrame}){${onAlias}}`;
				return `{${base}${flush}${registers.writeEncoded(a, `m.rb(m.rd(c+${UPVALUE_TAG_REF}))`, 'm.rd(w)')}}`;
			}
			const failure = registers.exit(exit);
			const tag = registers.tagOperand(a), word = registers.wordOperand(a);
			const barrier = emitGcEdgeWrite('t', registers.knownTag(a),
				`if(!(m.rb(c+${UPVALUE_FLAGS})&${UPVALUE_OPEN})&&m.rb(c+${GC_COLOR_OFFSET})===3)h.writeBlackClosedValue(c,t,v);`);
			return `{${base}
				if(${aliasesFrame}) ${failure}
				const t=${tag},v=${word},b=m.rd(c+${UPVALUE_TAG_REF});
				${barrier}m.ramWords[w>>>2]=v;m.ramData()[b]=t;m.ramWriteWatches().recordPrivateValueWrites(w,b,1);}`;
		}
		case OpCode.VARARG: {
			if (b === 1) return '';
			const growth = b === 0 ? `if(n>0 && ${a}+n>F.stackCapacity) ${registers.exit(exit)}` : '';
			let published = '';
			if (b === 0) published = registers.prepareDynamicOverwrite(a, 'n');
			else registers.discardRange(a, a + b - 1);
			return `{const n=${b === 0 ? 'F.varargCount' : b - 1};
				const copied=${b === 0 ? 'n' : 'Math.min(n,F.varargCount)'},v=F.varargBase;
				${growth}${published}
				F.thread.stackRegisters.copyRangeTo(r,${a},v,copied,n-copied);
				${b === 0 ? `F.top=${a}+n;` : ''}${registers.reloadRange(a, b === 0 ? Infinity : a + b - 1)}}`;
		}
	}
}
