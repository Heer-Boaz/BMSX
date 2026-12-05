import { OpCode } from '../../spec/blua32/opcode';
import { RAM_RECORD_WORD_MASK } from '../../spec/bmsx/memory_map';
import { ValueTag } from './value';
import { GC_COLOR_OFFSET } from './gc_object';
import { emitGcEdgeWrite } from './compiled_block_gc';
import { TableHeader, TableLookupStatus, HASH_NODE_SHIFT, HASH_NODE_KEY_WORD, HASH_NODE_KEY_TAG, HASH_NODE_VALUE_WORD, HASH_NODE_VALUE_TAG } from './table';
import type { DecodedInstructionPage } from './execution_image';
import type { JavaScriptRegisterCache } from './compiled_block_registers';

type TableOpCode = OpCode.GETT | OpCode.SETT | OpCode.GETI | OpCode.SETI | OpCode.GETFIELD | OpCode.SETFIELD | OpCode.SELF | OpCode.LEN;

/** Successful writes in one straight span own their two history lanes. */
export class CompiledTableWrites {
	private readonly writes = new Set<string>();
	public clear(): void { this.writes.clear(); }
	public admit(op: TableOpCode, receiver: number, key: number, registers: JavaScriptRegisterCache): boolean {
		const dynamic = op === OpCode.SETT;
		// Dynamic RK pool reads have no shared captured definition in native IR.
		if (dynamic && key < 0) return false;
		const identity = `${registers.valueIdentity(receiver)}:${op}:${dynamic ? registers.valueIdentity(key) : key}`;
		if (this.writes.has(identity)) return true;
		this.writes.add(identity);
		return false;
	}
}

export function compiledTableSupports(op: number): op is TableOpCode {
	return op === OpCode.GETT || op === OpCode.SETT || op === OpCode.GETI || op === OpCode.SETI
		|| op === OpCode.GETFIELD || op === OpCode.SETFIELD || op === OpCode.SELF || op === OpCode.LEN;
}

function emitStringHit(load: boolean, key: string, slot: string, failure: string, admitted: boolean): string {
	return `const P=${slot};if((P>>>0)>=m.getUint32(A+${TableHeader.Hash},true)) ${failure}
		const N=(m.getUint32(A+${TableHeader.HashStorage},true)&${RAM_RECORD_WORD_MASK})+(P<<${HASH_NODE_SHIFT}),
		V=m.getUint8(N+${HASH_NODE_VALUE_TAG});
		if(m.getUint32(N+${HASH_NODE_KEY_WORD},true)!==${key}||m.getUint8(N+${HASH_NODE_KEY_TAG})!==${ValueTag.String}||V===${ValueTag.Nil}) ${failure}
		${load ? `VT=V;VW=m.getUint32(N+${HASH_NODE_VALUE_WORD},true);`
			: `if(VT===${ValueTag.Nil}) ${failure}${admitted
				? `m.setUint32(N+${HASH_NODE_VALUE_WORD},VW,true);m.setUint8(N+${HASH_NODE_VALUE_TAG},VT);`
				: `h.memory.wd(N+${HASH_NODE_VALUE_WORD},VW);h.memory.wb(N+${HASH_NODE_VALUE_TAG},VT);`}`}`;
}

function emitArrayHit(load: boolean, index: string, failure: string, admitted: boolean): string {
	return `const I=${index},C=m.getUint32(A+${TableHeader.Array},true);if(I<=0||I>C) ${failure}
		const D=m.getUint32(A+${TableHeader.ArrayStorage},true)&${RAM_RECORD_WORD_MASK},W=D+(I-1)*4,T=D+C*4+I-1,V=m.getUint8(T);
		${load ? `if(V===${ValueTag.Nil}&&m.getUint32(A+${TableHeader.Metatable},true)!==0) ${failure}VT=V;VW=m.getUint32(W,true);`
			: `if(V===${ValueTag.Nil}){const M=m.getUint32(A+${TableHeader.Metatable},true);if(M!==0&&m.getUint8((M&${RAM_RECORD_WORD_MASK})+${TableHeader.NewIndexAbsent})!==1) ${failure}}
			${admitted ? 'm.setUint32(W,VW,true);m.setUint8(T,VT);' : 'h.memory.wd(W,VW);h.memory.wb(T,VT);'}const L=m.getUint32(A+${TableHeader.Length},true);
			if(VT!==${ValueTag.Nil}?I===L+1:I===L)h.memory.wd(A+${TableHeader.Length},VT!==${ValueTag.Nil}?L+1:L-1);`}`;
}

export function emitTableOperation(op: TableOpCode, page: DecodedInstructionPage, word: number, tableCache: string,
	r: JavaScriptRegisterCache, exit: number, writes: CompiledTableWrites): string {
	const a = page.a[word], b = page.b[word], c = page.c[word];
	if (op === OpCode.LEN) {
		const tag = r.knownTag(b), operand = r.wordOperand(b);
		if (tag === ValueTag.String) return r.writeInteger(a, `q.byteLength(${operand})`);
		const failure = r.exit(exit);
		if (tag === ValueTag.Table)
			return `{const A=${operand};if(tb.metatableAddress(A)!==0) ${failure}${r.writeInteger(a, 'tb.length(A)')}}`;
		return `{const l=${r.tagOperand(b)},A=${operand};let n;
			if(l===${ValueTag.Table}){if(tb.metatableAddress(A)!==0) ${failure}n=tb.length(A);}
			else if(l===${ValueTag.String})n=q.byteLength(A);
			else ${failure}
			${r.writeInteger(a, 'n')}}`;
	}
	const load = op === OpCode.GETT || op === OpCode.GETI || op === OpCode.GETFIELD || op === OpCode.SELF;
	const base = load ? b : a, key = load ? c : b;
	const admitted = !load && writes.admit(op, base, key, r);
	const receiver = op === OpCode.SELF ? r.copy(a + 1, b) : '';
	const failure = r.exit(exit);
	// Static JS regions have no recorded HREFK chain. A fixed read can still
	// finish a plain lookup in this activation. Only a Lua call/error leaves
	// the region, carrying the real lookup so the CPU needn't walk it again.
	if (op === OpCode.GETFIELD || op === OpCode.SELF) {
		const site = `${tableCache}[${word}]`;
		return `${receiver}{const BT=${r.tagOperand(base)},BW=${r.wordOperand(base)},K=k[${key}];let VT,VW;
			H:{M:{if(BT!==${ValueTag.Table})break M;const A=BW&${RAM_RECORD_WORD_MASK};
			${emitStringHit(true,'K',site,'{break M;}',false)}break H;}
			const Q=tb.lookup;tb.resolveIndex(tv(BT,BW),tv(${ValueTag.String},K),Q);
			if(Q.status!==${TableLookupStatus.Resolved}) ${failure}
			if(BT===${ValueTag.Table}&&Q.receiver===BW&&Q.slot>=0)${site}=Q.slot;
			VT=vt(Q.value);VW=Q.value>>>0;}${r.writeEncoded(a,'VT','VW')}}`;
	}
	const value = load ? 'let VT,VW;' : `const VT=${r.tagOperand(c)},VW=${r.wordOperand(c)};`;
	// A stored value is an edge even if a previous write admitted its history lanes.
	const barrier = load ? '' : emitGcEdgeWrite('VT', r.knownTag(c),
		`if(m.getUint8(A+${GC_COLOR_OFFSET})===3)h.writeBlackTableValue(A,VT,VW);`);
	let access: string;
	if (op === OpCode.GETI || op === OpCode.SETI) access = emitArrayHit(load, `${key}`, failure, admitted) + barrier;
	else if (op === OpCode.SETFIELD)
		access = emitStringHit(false, `k[${key}]`, `${tableCache}[${word}]`, failure, admitted) + barrier;
	else {
		const identity = load
			? `const V=tb.getHash(A,tv(KT,KW));VT=vt(V);VW=V>>>0;if(VT===${ValueTag.Nil}&&m.getUint32(A+${TableHeader.Metatable},true)!==0) ${failure}`
			: `if(!tb.tryAssignIdentity(A,tv(KT,KW),tv(VT,VW))) ${failure}`;
		access = `const KT=${r.tagOperand(key)},KW=${r.wordOperand(key)};` +
			`if(KT===${ValueTag.Integer}||KT===${ValueTag.Float}){const i=KT===${ValueTag.Integer}?KW|0:fi(KW);if(i===null) ${failure}${emitArrayHit(load,'i',failure,admitted)}${barrier}}` +
			`else if(KT===${ValueTag.String}){${emitStringHit(load,'KW',`${tableCache}[${word}]`,failure,admitted)}${barrier}}` +
			`else if(KT===${ValueTag.Table}||KT===${ValueTag.Closure}||KT===${ValueTag.Thread}){${identity}}else ${failure}`;
	}
	return `${receiver}if(${r.tagOperand(base)}!==${ValueTag.Table}) ${failure}{const A=${r.wordOperand(base)}&${RAM_RECORD_WORD_MASK};${value}${access}` +
		(load ? r.writeEncoded(a, 'VT', 'VW') : '') + '}';
}
