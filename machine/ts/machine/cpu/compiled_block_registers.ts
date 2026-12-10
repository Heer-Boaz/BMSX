import { ValueTag } from '../../spec/blua32/value';
import { f32BitsToNumber } from '../../common/float32';
import type { Blua32ExecutionImage } from './execution_image';

type LocalValue = { readonly tag: string; readonly word: string | null; readonly knownTag?: ValueTag };
const nilLocal: LocalValue = { tag: `${ValueTag.Nil}`, word: null, knownTag: ValueTag.Nil };

/**
 * Region exits store their dirty registers once, after the region loop. Every
 * site that leaves through the same exit with the same stores shares that
 * code; a site with different stores gets a negative alias that the epilogue
 * maps back to its exit.
 */
export class CompiledExitWriteBacks {
	private readonly stores = new Map<number, string>();
	private readonly aliases: { readonly index: number; readonly stores: string }[] = [];

	public leave(index: number, stores: string): string {
		const shared = this.stores.get(index);
		if (shared === undefined) this.stores.set(index, stores);
		else if (shared !== stores) {
			let alias = this.aliases.findIndex(entry => entry.index === index && entry.stores === stores);
			if (alias < 0) alias = this.aliases.push({ index, stores }) - 1;
			return `X=${-1 - alias};break R;`;
		}
		return `X=${index};break R;`;
	}
	public epilogue(): string {
		const labels = new Map<string, string>();
		for (const [index, stores] of this.stores) if (stores !== '') labels.set(stores, `${labels.get(stores) ?? ''}case ${index}:`);
		let source = '';
		for (const [stores, cases] of labels) source += `${cases}${stores}break;`;
		for (let alias = 0; alias < this.aliases.length; ++alias)
			source += `case ${-1 - alias}:${this.aliases[alias].stores}X=${this.aliases[alias].index};break;`;
		return source === '' ? '' : `switch(X){${source}}`;
	}
}

/** Locals keep the machine tag and, when meaningful, its word. */
export class JavaScriptRegisterCache {
	private readonly locals = new Map<number, LocalValue>();
	private readonly published = new Set<number>();
	private readonly identities = new Map<number, number>();
	private nextIdentity = 0;
	public localCount = 0;
	public readonly residents: Map<number, boolean>;

	public constructor(residents: ReadonlyMap<number, boolean>,
		private readonly outputs: ReadonlySet<number>, private readonly exits: CompiledExitWriteBacks,
		private readonly constants: Blua32ExecutionImage) {
		this.residents = new Map(residents);
	}
	/** Captured guest bits, independent of the slot/local carrying them. */
	public valueIdentity(selector: number): number {
		let identity = this.identities.get(selector);
		if (identity === undefined) {
			identity = this.nextIdentity++;
			this.identities.set(selector, identity);
		}
		return identity;
	}
	public tagOperand(selector: number): string {
		if (selector < 0) return `${this.constants.constSlots[2 * (-selector - 1) + 1]}`;
		return this.locals.get(selector)?.tag ?? (this.residents.has(selector) ? `y${selector}` : `r.t(${selector})`);
	}
	/** Facts come from constants or definitions in this admitted block, never feedback. */
	public knownTag(selector: number): ValueTag | undefined {
		return selector < 0 ? this.constants.constSlots[2 * (-selector - 1) + 1] : this.locals.get(selector)?.knownTag;
	}
	public wordOperand(selector: number): string {
		if (selector < 0) return `${this.constants.constSlots[2 * (-selector - 1)]}`;
		const local = this.locals.get(selector);
		// Only a consumer of a complete transport value needs an arbitrary word.
		return local ? local.word ?? '0' : this.residents.has(selector) ? `z${selector}` : `r.p(${selector})`;
	}
	/** Exact int/f32 value for comparisons; arithmetic rounds Integer inputs separately. */
	public numberOperand(selector: number): string {
		if (selector < 0) {
			const slot = -selector - 1, bits = this.constants.constSlots[2 * slot];
			if (this.constants.constSlots[2 * slot + 1] === ValueTag.Integer) return `${bits | 0}`;
			const number = f32BitsToNumber(bits);
			return Object.is(number, -0) ? '-0' : `${number}`;
		}
		const tag = this.tagOperand(selector), word = this.wordOperand(selector);
		return `(${tag}===${ValueTag.Integer}?(${word}|0):bf(${word}))`;
	}
	public truthy(register: number): string {
		return `(${this.tagOperand(register)}>${ValueTag.False})`;
	}
	public writeInteger(register: number, expression: string): string {
		return this.writeEncoded(register, `${ValueTag.Integer}`, `(${expression})>>>0`, ValueTag.Integer);
	}
	public writeFloatBits(register: number, expression: string): string {
		return this.writeEncoded(register, `${ValueTag.Float}`, expression, ValueTag.Float);
	}
	public writeEncoded(register: number, tag: string, word: string | null, knownTag?: ValueTag): string {
		const index = this.localCount;
		if (knownTag === undefined || word !== null) ++this.localCount;
		const t = knownTag === undefined ? `t${index}` : `${knownTag}`, w = word === null ? null : `w${index}`;
		// Read both inputs before overwriting either resident (MOV/SELF can alias).
		let code = (knownTag === undefined ? `${t}=${tag};` : '') + (w === null ? '' : `${w}=${word};`);
		this.discard(register);
		this.locals.set(register, { tag: t, word: w, knownTag });
		const resident = this.residents.has(register);
		if (resident || this.outputs.has(register)) {
			this.residents.set(register, true);
			code += `y${register}=${t};`;
			// A later block can consume this as an untyped JS Value.
			// An existing resident already has a machine word.
			if (w !== null || !resident) code += `z${register}=${w ?? '0'};`;
		}
		return code;
	}
	public copy(register: number, source: number): string {
		if (register === source) return '';
		const identity = this.valueIdentity(source);
		const tag = this.knownTag(source);
		const primitive = (tag !== undefined && tag <= ValueTag.True) || this.locals.get(source)?.word === null;
		const code = this.writeEncoded(register, this.tagOperand(source), primitive ? null : this.wordOperand(source), tag);
		this.identities.set(register, identity);
		return code;
	}
	public copyFrom(register: number, bank: string, source: string): string {
		return this.writeEncoded(register, `${bank}.t(${source})`, `${bank}.p(${source})`);
	}
	public clearRange(first: number, count: number): string {
		if (count === 0) return '';
		if (count === 1) return this.writeEncoded(first, nilLocal.tag, null, ValueTag.Nil);
		const end = first + count;
		this.discardRange(first, end);
		let source = `r.clear(${count},${first});`;
		for (const register of this.residents.keys()) if (register >= first && register < end) {
			this.locals.set(register, nilLocal);
			this.published.add(register);
			source += `y${register}=${ValueTag.Nil};`;
		}
		return source;
	}
	public reloadRange(first: number, end: number): string {
		let source = '';
		for (const register of this.residents.keys()) if (register >= first && register < end) {
			this.discard(register);
			source += `y${register}=r.t(${register});z${register}=r.p(${register});`;
			this.published.add(register);
		}
		return source;
	}
	private storeSlot(register: number, resident: boolean): string {
		const local = this.locals.get(register);
		const tag = resident ? `y${register}` : local!.tag;
		return local?.word === null ? `r.q(${register},${tag});`
			: `r.s(${register},${tag},${resident ? `z${register}` : local!.word});`;
	}
	public writeResidents(): string {
		let source = '';
		for (const [register, written] of this.residents) if (written && !this.published.has(register))
			source += this.storeSlot(register, true);
		return source;
	}
	/** Retain common locals; only departing dirty bindings return to the bank. */
	public transferResidents(target: ReadonlyMap<number, boolean>): string {
		let source = '';
		for (const [register, written] of this.residents) if (written && target.get(register) !== true && !this.published.has(register))
			source += this.storeSlot(register, true);
		for (const register of target.keys()) if (!this.residents.has(register))
			source += `y${register}=r.t(${register});z${register}=r.p(${register});`;
		return source;
	}
	public discard(register: number): void { this.locals.delete(register); this.published.delete(register); this.identities.delete(register); }
	public discardRange(first: number, end: number): void {
		for (const register of this.locals.keys()) if (register >= first && register < end) this.discard(register);
		for (const register of this.identities.keys()) if (register >= first && register < end) this.identities.delete(register);
	}
	public prepareDynamicOverwrite(first: number, count: string): string {
		let source = '';
		for (const [register, written] of this.residents) if (written && register >= first && !this.published.has(register))
			source += `if(${count}<=${register - first}) ${this.storeSlot(register, true)}`;
		for (const register of this.locals.keys()) {
			if (register < first) continue;
			if (!this.residents.has(register) && !this.published.has(register)) source += `if(${count}<=${register - first}) ${this.storeSlot(register, false)}`;
			this.discard(register);
		}
		for (const register of this.identities.keys()) if (register >= first) this.identities.delete(register);
		return source;
	}
	public writeBack(includeResidents = false): string {
		let source = '';
		for (const register of this.locals.keys()) if (!this.residents.has(register) && !this.published.has(register))
			source += this.storeSlot(register, false);
		return source + (includeResidents ? this.writeResidents() : '');
	}
	public publishRange(first: number, end: number): string {
		let source = '';
		for (const register of this.locals.keys()) {
			if (register < first || register >= end || this.residents.has(register) || this.published.has(register)) continue;
			source += this.storeSlot(register, false);
			this.published.add(register);
		}
		for (const [register, written] of this.residents) {
			if (!written || register < first || register >= end || this.published.has(register)) continue;
			source += this.storeSlot(register, true);
			this.published.add(register);
		}
		return source;
	}
	public exit(index: number): string { return `{${this.exits.leave(index, this.writeBack(true))}}`; }
	/** Leave after the block body has already stored its non-resident locals. */
	public leaveResidents(index: number): string { return this.exits.leave(index, this.writeResidents()); }
}
