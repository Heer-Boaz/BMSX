import type { Blua32ExecutionImage } from './execution_image';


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

/** Each local holds one physical register word. */
export class JavaScriptRegisterCache {
	private readonly locals = new Map<number, string>();
	private readonly published = new Set<number>();
	public localCount = 0;
	public readsPayloadPlane = false;
	public readonly residents: Map<number, boolean>;

	public constructor(residents: ReadonlyMap<number, boolean>,
		private readonly outputs: ReadonlySet<number>, private readonly exits: CompiledExitWriteBacks,
		private readonly constants: Blua32ExecutionImage) {
		this.residents = new Map(residents);
	}
	public framePayload(selector: number | string): string {
		this.readsPayloadPlane = true;
		return selector === 0 ? 'RW[WB]' : `RW[WB+${selector}]`;
	}
	public wordOperand(selector: number): string {
		if (selector < 0) return `${this.constants.constWords[-selector - 1]}`;
		return this.locals.get(selector) ?? (this.residents.has(selector) ? `z${selector}` : this.framePayload(selector));
	}
	public writeWord(register: number, expression: string): string {
		const word = `w${this.localCount++}`;
		this.discard(register);
		this.locals.set(register, word);
		if (this.residents.has(register) || this.outputs.has(register)) this.residents.set(register, true);
		return `${word}=(${expression})>>>0;${this.residents.has(register) ? `z${register}=${word};` : ''}`;
	}
	public copy(register: number, source: number): string {
		return register === source ? '' : this.writeWord(register, this.wordOperand(source));
	}
	public reloadRange(first: number, end: number): string {
		let source = '';
		for (const register of this.residents.keys()) if (register >= first && register < end) {
			this.locals.delete(register);
			source += `z${register}=${this.framePayload(register)};`;
			this.published.add(register);
		}
		return source;
	}
	public writeResidents(): string {
		let source = '';
		for (const [register, written] of this.residents) if (written && !this.published.has(register))
			source += `r.writeWord(${register},z${register});`;
		return source;
	}
	/** Retain common locals; only departing dirty bindings return to the bank. */
	public transferResidents(target: ReadonlyMap<number, boolean>): string {
		let source = '';
		for (const [register, written] of this.residents) if (written && target.get(register) !== true && !this.published.has(register))
			source += `r.writeWord(${register},z${register});`;
		for (const register of target.keys()) if (!this.residents.has(register))
			source += `z${register}=${this.framePayload(register)};`;
		return source;
	}
	public discard(register: number): void { this.locals.delete(register); this.published.delete(register); }
	public discardRange(first: number, end: number): void {
		for (const register of this.locals.keys()) if (register >= first && register < end) this.discard(register);
	}
	public writeBack(includeResidents = false): string {
		let source = '';
		for (const [register, local] of this.locals) if (!this.residents.has(register) && !this.published.has(register))
			source += `r.writeWord(${register},${local});`;
		return source + (includeResidents ? this.writeResidents() : '');
	}
	public publishRange(first: number, end: number): string {
		let source = '';
		for (const [register, local] of this.locals) {
			if (register < first || register >= end || this.residents.has(register) || this.published.has(register)) continue;
			source += `r.writeWord(${register},${local});`;
			this.published.add(register);
		}
		for (const [register, written] of this.residents) {
			if (!written || register < first || register >= end || this.published.has(register)) continue;
			source += `r.writeWord(${register},z${register});`;
			this.published.add(register);
		}
		return source;
	}
	public exit(index: number): string { return `{${this.exits.leave(index, this.writeBack(true))}}`; }
	/** Leave after the block body has already stored its non-resident locals. */
	public leaveResidents(index: number): string { return this.exits.leave(index, this.writeResidents()); }
}
