import { VALUE_BYTES, VALUE_TAG_OFFSET, ValueTag, valueFromTag } from '../../spec/blua32/value';
import { LENGTH_KEY, NEW_INDEX_KEY } from '../../spec/blua32/machine_strings';
import { OpCode } from '../../spec/blua32/opcode';
import { RAM_RECORD_WORD_MASK } from '../../spec/bmsx/memory_map';
import { GC_COLOR_OFFSET } from './gc_object';
import { emitGcEdgeWrite } from './compiled_block_gc';
import { TableHeader, TableLookupStatus } from './table';
import type { DecodedCode } from './execution_image';
import type { JavaScriptRegisterCache } from './compiled_block_registers';

type TableOpCode = OpCode.GETT | OpCode.SETT | OpCode.GETI | OpCode.SETI | OpCode.GETFIELD | OpCode.SETFIELD | OpCode.SELF | OpCode.LEN;

// A static JS block need not predict presence. Its local names the actual
// HREF/AREF or NEWREF result, including zero on a nil-to-miss assignment.
// An unproved store may rehash an aliased table and supersedes this fact.
type SlotDefinition = { receiver: number; kind: number; key: number; slot: string; source: number; stored: number; present: boolean; effect?: number };
export type CompiledTableReferences = { definition?: SlotDefinition };
export function compiledTableSupports(op: number): op is TableOpCode {
	return op === OpCode.GETT || op === OpCode.SETT || op === OpCode.GETI || op === OpCode.SETI
		|| op === OpCode.GETFIELD || op === OpCode.SETFIELD || op === OpCode.SELF || op === OpCode.LEN;
}

export function emitTableOperation(op: TableOpCode, decoded: DecodedCode, word: number,
	r: JavaScriptRegisterCache, exit: number, refs: CompiledTableReferences, out: string[]): void {
	const a = decoded.a[word], b = decoded.b[word], c = decoded.c[word];
	if (op === OpCode.LEN) {
		const tag = r.knownTag(b), operand = r.wordOperand(b);
		if (tag === ValueTag.String) { out.push(r.writeInteger(a, `q.byteLength(${operand})`)); return; }
		const failure = r.exit(exit);
		if (tag === ValueTag.Table) {
			out.push(`{const A=${operand};if(vt(tb.metafield(A,${LENGTH_KEY}))!==${ValueTag.Nil}) ${failure}${r.writeInteger(a, 'tb.length(A)')}}`); return;
		}
		out.push(`{const l=${r.tagOperand(b)},A=${operand};let n;
			if(l===${ValueTag.Table}){if(vt(tb.metafield(A,${LENGTH_KEY}))!==${ValueTag.Nil}) ${failure}n=tb.length(A);}
			else if(l===${ValueTag.String})n=q.byteLength(A);
			else ${failure}
			${r.writeInteger(a, 'n')}}`); return;
	}
	const load = op === OpCode.GETT || op === OpCode.GETI || op === OpCode.GETFIELD || op === OpCode.SELF;
	const base = load ? b : a, key = load ? c : b;
	const field = op === OpCode.GETFIELD || op === OpCode.SETFIELD || op === OpCode.SELF;
	const immediate = op === OpCode.GETI || op === OpCode.SETI, kind = field ? 1 : immediate ? 2 : 0;
	const owner = r.valueIdentity(base), name = kind ? key : r.valueIdentity(key);
	const prev = refs.definition, same = prev && prev.receiver === owner && prev.kind === kind && prev.key === name;
	const failure = r.exit(exit);
	const baseTag = r.tagOperand(base), baseWord = r.wordOperand(base);
	const keyTag = (!field && !immediate) ? r.tagOperand(key) : '';
	const keyWord = (!field && !immediate) ? r.wordOperand(key) : '';
	const self = op === OpCode.SELF ? r.copy(a + 1, b) : '';
	const table = ValueTag.Table, nil = ValueTag.Nil;
	if (load && same && prev.present && prev.stored === r.valueIdentity(prev.source)) { out.push(self + r.copy(a, prev.source)); return; }
	const K = field ? `tv(${ValueTag.String},k[${2 * key}])` : immediate ? `tv(${ValueTag.Integer},${key}>>>0)` : `ck(tv(${keyTag},${keyWord}))`;
	const probe = field ? `tb.stringNode(O,k[${2 * key}])`
		: immediate ? `(${key-1}>>>0)<m.getUint32(A+${TableHeader.Array},true)?(m.getUint32(A+${TableHeader.ArrayStorage},true)&${RAM_RECORD_WORD_MASK})+(${key-1})*${VALUE_BYTES}:tb.valueSlot(O,K)` : 'tb.valueSlot(O,K)';
	const ref = same ? prev.slot : `ts${word}`;
	if (load) {
		const slot = same ? ref : 'P';
		if (prev) prev.effect = undefined; // A non-forwarded load can observe the pending store.
		// A string's field is the string index's own entry or nil: the index is
		// a static table of the system image. Calls leave with the lookup
		// result, while an own value or ordinary miss returns here.
		out.push(`${self}{const BT=${baseTag},O=${baseWord},K=${K};let VT,VW;
			H:{M:{${same ? '' : `if(BT!==${table}){${field ? `if(BT!==${ValueTag.String}||!tb.rom.stringIndex)break M;const S=tb.rom.getString(tb.rom.stringIndex,k[${2 * key}]);VT=vt(S);VW=S>>>0;break H;` : 'break M;'}}`}
			const A=O&${RAM_RECORD_WORD_MASK};${same ? '' : `const P=${probe};`}
			if(${slot}){VT=m.getUint8(${slot}+${VALUE_TAG_OFFSET});if(VT!==${nil}){VW=m.getUint32(${slot},true);break H;}}
			if(!m.getUint32(A+${TableHeader.Metatable},true)){VT=${nil};VW=0;break H;}}
			const Q=tb.lookup;tb.finishIndex(tv(BT,O),K,Q);if(Q.status!==${TableLookupStatus.Resolved}) ${failure}
			VT=vt(Q.value);VW=Q.value>>>0;}${r.writeEncoded(a,'VT','VW')}}`); return;
	}
	const tag = r.knownTag(c), present = tag !== undefined && tag !== nil;
	// lj_opt_dse_ahstore. The first store's type proof must guarantee
	// that this store cannot call __newindex or require new storage.
	const stored = r.valueIdentity(c);
	if (same && prev.present && prev.stored === stored) return;
	const overwritten = same && prev.present && prev.effect !== undefined;
	if (overwritten) out[prev.effect!] = '';
	const next: SlotDefinition = refs.definition = { receiver: owner, kind, key: name, slot: ref, source: c, stored, present };
	const barrier = emitGcEdgeWrite('VT', tag, `if(m.getUint8(A+${GC_COLOR_OFFSET})===3)h.writeBlackTableValue(O,VT,VW);`);
	const store = same && prev.present && !overwritten
		? `m.setUint32(${ref},VW,true);m.setUint32(${ref}+${VALUE_TAG_OFFSET},VT,true);`
		: `h.memory.writeRamRecordPair(${ref},VW,VT);`;
	// newKey already barriers the new edge before handing back its slot.
	// Reanimating an existing dead hash mapping instead barriers its key.
	const missing = `const M=m.getUint32(A+${TableHeader.Metatable},true);if(M&&m.getUint8((M&${RAM_RECORD_WORD_MASK})+${TableHeader.NewIndexAbsent})!==1) ${failure}
		if(VT!==${nil}){if(!${ref}){${ref}=tb.newKey(O,K);if(!${ref}) ${failure}}else h.writeTableAssignment(O,VT,VW,K);}`;
	const method = immediate || (same && prev.present && present) ? '' : `if(K===${valueFromTag(ValueTag.String, NEW_INDEX_KEY)})h.memory.wb(A+${TableHeader.NewIndexAbsent},+(VT===${nil}));`;
	out.push(`${same ? '' : `let ${ref};if(${baseTag}!==${table}) ${failure}`}{const O=${baseWord},A=O&${RAM_RECORD_WORD_MASK},K=${K},VT=${r.tagOperand(c)},VW=${r.wordOperand(c)};
		${!kind && !same ? `if(vt(K)===${nil}||nan(K)) ${failure}` : ''}${same ? '' : `${ref}=${probe};`}
		${same && prev.present ? barrier : `if(!${ref}||m.getUint8(${ref}+${VALUE_TAG_OFFSET})===${nil}){${missing}}else{${barrier}}`}`);
	// A later store may replace this effect, never its NEWREF or guards.
	next.effect = out.length;
	out.push((same && prev.present ? store : `if(${ref}){${store}}`), method + '}');
}
