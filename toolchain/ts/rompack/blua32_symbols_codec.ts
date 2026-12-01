import { BinaryReader, BinarySize, BinaryWriter, type BinarySink } from '../../../machine/ts/common/serializer/binary_stream';
import { StaticDeclarationKind } from '../lua/compiler/declaration_kind';
import type { ProgramWordRange } from '../lua/compiler/word_range';
import { sourceRangeKey } from '../lua/semantic/source_range';
import type { SourceRange } from '../lua/source_range';
import type { Blua32InlineCallSite, Blua32SoftwareFrameDebug, Blua32SymbolsImage } from './blua32_symbols';
import { Blua32DebugValueKind as DebugKind, type Blua32DebugValueRange } from '../../../machine/ts/spec/blua32/debug_value';
import { Blua32TypeRefKind } from '../../../machine/ts/spec/blua32/type_format';

function readScalarType(word: number): { scalarType?: Blua32TypeRefKind.U32 } {
	if (word === 0) return {};
	if (word !== Blua32TypeRefKind.U32) throw new RangeError('Invalid BLua32 symbol scalar type.');
	return { scalarType: word };
}

// Paired with machine/cpp/rompack/tooling/blua32_symbols_codec.cpp.
// The format owns pooled values and exact PC runs, not a serialized object tree.
const SYMBOL_MAGIC = 0x4d595342; // BSYM
const SYMBOL_FORMAT = 1;

class SymbolWords {
	public readonly words: number[] = [];

	public vector<T>(values: readonly T[], write: (value: T) => void): void {
		this.words.push(values.length);
		for (const value of values) write(value);
	}

	public numbers(values: readonly number[]): void {
		this.words.push(values.length);
		for (const value of values) this.words.push(value);
	}

	public write(sink: BinarySink): void {
		sink.varu32(this.words.length);
		for (const word of this.words) sink.vari32(word | 0);
	}
}

class SymbolWordReader {
	private offset = 0;
	public readonly length: number;

	constructor(private readonly reader: BinaryReader) { this.length = reader.varu32(); }

	public get position(): number { return this.offset; }

	public word(): number {
		if (this.offset === this.length) throw new RangeError('Truncated BLua32 symbol word table.');
		++this.offset;
		return this.reader.vari32() >>> 0;
	}

	public vector<T>(read: () => T): T[] {
		const values = new Array<T>(this.word());
		for (let index = 0; index < values.length; index++) values[index] = read();
		return values;
	}

	public numbers(): number[] { return this.vector(() => this.word()); }
}

class SymbolTables {
	public readonly strings: string[] = [];
	public readonly ranges = new SymbolWords();
	public readonly chains = new SymbolWords();
	public readonly intervals = new SymbolWords();
	public readonly registers = new SymbolWords();
	public readonly values = new SymbolWords();
	// These key builders never nest; destination pools copy the scratch words.
	private readonly keyWords: number[] = [];
	private readonly valueIds = new Map<string, number>();
	private readonly valueIdentity = new WeakMap<readonly Blua32DebugValueRange[], number>();
	private readonly stringIds = new Map<string, number>();
	private readonly rangeIds = new Map<string, number>();
	private readonly chainIds = new Map<string, number>();
	private readonly intervalIds = new Map<string, number>();
	private readonly registerIds = new Map<string, number>();
	private readonly rangeIdentity = new WeakMap<SourceRange, number>();
	private readonly chainIdentity = new WeakMap<readonly Blua32InlineCallSite[], number>();
	private readonly intervalIdentity = new WeakMap<readonly ProgramWordRange[], number>();
	private readonly registerIdentity = new WeakMap<readonly number[], number>();

	public valueLocations(value: readonly Blua32DebugValueRange[]): number {
		let id = this.valueIdentity.get(value);
		if (id !== undefined) return id;
		const words = this.keyWords;
		words.length = 0;
		for (const range of value) {
			const location = range.location;
			words.push(range.start, range.end, location.kind);
			switch (location.kind) {
				case DebugKind.Constant: words.push(location.tag, location.word); break;
				case DebugKind.Scalar: words.push(location.registerIndex, location.tag, +location.zeroIsNil); break;
				case DebugKind.Boolean: case DebugKind.Unsigned: words.push(location.registerIndex); break;
				case DebugKind.UnsignedConstant: words.push(location.word); break;
				case DebugKind.Pair: words.push(location.registerIndex, location.tagRegisterIndex); break;
			}
		}
		const key = words.join(',');
		id = this.valueIds.get(key);
		if (id === undefined) {
			id = this.valueIds.size; this.valueIds.set(key, id);
			this.values.words.push(value.length);
			for (const word of words) this.values.words.push(word);
		}
		this.valueIdentity.set(value, id); return id;
	}

	public text(value: string): number {
		let id = this.stringIds.get(value);
		if (id === undefined) {
			id = this.strings.length;
			this.strings.push(value);
			this.stringIds.set(value, id);
		}
		return id;
	}

	public range(value: SourceRange | null): number {
		if (value === null) return 0;
		let id = this.rangeIdentity.get(value);
		if (id !== undefined) return id;
		const path = this.text(value.path);
		const key = `${path}:${sourceRangeKey(value)}`;
		id = this.rangeIds.get(key);
		if (id === undefined) {
			id = this.rangeIds.size + 1;
			this.rangeIds.set(key, id);
			this.ranges.words.push(path, value.start.line, value.start.column, value.end.line, value.end.column);
		}
		this.rangeIdentity.set(value, id);
		return id;
	}

	public chain(value: readonly Blua32InlineCallSite[]): number {
		let id = this.chainIdentity.get(value);
		if (id !== undefined) return id;
		const words: number[] = [];
		for (const site of value) words.push(this.text(site.calleeFunctionId), this.range(site.callRange));
		const key = words.join(',');
		id = this.chainIds.get(key);
		if (id === undefined) {
			id = this.chainIds.size;
			this.chainIds.set(key, id);
			this.chains.words.push(value.length);
			for (const word of words) this.chains.words.push(word);
		}
		this.chainIdentity.set(value, id);
		return id;
	}

	public wordRanges(value: readonly ProgramWordRange[]): number {
		let id = this.intervalIdentity.get(value);
		if (id !== undefined) return id;
		const words = this.keyWords;
		words.length = 0;
		for (const range of value) words.push(range.start, range.end);
		const key = words.join(',');
		id = this.intervalIds.get(key);
		if (id === undefined) {
			id = this.intervalIds.size;
			this.intervalIds.set(key, id);
			this.intervals.words.push(value.length);
			for (const word of words) this.intervals.words.push(word);
		}
		this.intervalIdentity.set(value, id);
		return id;
	}

	public write(sink: BinarySink, records: SymbolWords): void {
		sink.u32(SYMBOL_MAGIC);
		sink.u32(SYMBOL_FORMAT);
		sink.varu32(this.strings.length);
		for (const text of this.strings) sink.string(text);
		this.ranges.write(sink);
		this.chains.write(sink);
		this.intervals.write(sink);
		this.registers.write(sink);
		this.values.write(sink);
		records.write(sink);
	}

	public registerList(value: readonly number[]): number {
		let id = this.registerIdentity.get(value);
		if (id !== undefined) return id;
		const key = value.join(',');
		id = this.registerIds.get(key);
		if (id === undefined) {
			id = this.registerIds.size;
			this.registerIds.set(key, id);
			this.registers.numbers(value);
		}
		this.registerIdentity.set(value, id);
		return id;
	}
}

export function encodeBlua32SymbolsImage(symbols: Blua32SymbolsImage): Uint8Array {
	const tables = new SymbolTables();
	const record = new SymbolWords();
	const words = record.words;
	const metadata = symbols.metadata;
	const text = (value: string) => { words.push(tables.text(value)); };
	words.push(symbols.imageAddress, symbols.staticLayoutToken.lo, symbols.staticLayoutToken.hi);
	record.numbers(symbols.functionAddresses);
	record.vector(symbols.moduleFunctions, fn => { words.push(tables.text(fn.path), fn.address); });
	record.vector(symbols.initParticipants, fn => { words.push(tables.text(fn.functionId), tables.text(fn.slotName), +fn.system); });
	words.push(metadata.optLevel);
	switch (metadata.traceStatements) {
		case 'erase': words.push(0); break;
		case 'emit': words.push(1); break;
		default: words.push(2); record.vector(metadata.traceStatements, text); break;
	}
	record.vector(metadata.preloadModules, text);
	record.vector(metadata.compiledModulePaths, text);
	const recipe = symbols.systemRecipe;
	words.push(+(recipe !== null));
	if (recipe !== null) {
		for (const path of [recipe.resetModule, recipe.irqModule, recipe.exceptionModule])
			words.push(path === undefined ? 0 : tables.text(path) + 1);
		for (const role of [recipe.preparedEntry, recipe.userIrqEntry, recipe.exceptionBridge]) {
			words.push(role === undefined ? 0 : tables.text(role.path) + 1);
			if (role !== undefined) text(role.exportPathKey);
		}
		record.vector(recipe.managedEntries ?? [], entry => {
			text(entry.symbol);
			text(entry.path);
			words.push(entry.hardware ? 2 : +!!entry.callable, entry.activationRecord === undefined ? 0 : tables.text(entry.activationRecord) + 1);
		});
		record.vector(recipe.biosExports, entry => {
			text(entry.path);
			text(entry.exportPathKey);
			words.push(entry.softwareResults === undefined ? 0 : entry.softwareResults + 1);
			words.push(entry.softwareLinkSymbol === undefined ? 0 : tables.text(entry.softwareLinkSymbol) + 1);
		});
	}
	record.vector(metadata.functionIds, text);
	record.vector(metadata.functionDisplayNames, text);
	record.vector(metadata.functionDefinitions, range => { words.push(tables.range(range)); });
	record.vector(metadata.globalNames, text);
	record.vector(metadata.systemGlobalNames, text);
	record.vector(Object.keys(metadata.staticFunctionIdBySlot).sort(), slot => {
		words.push(tables.text(slot), tables.text(metadata.staticFunctionIdBySlot[slot]));
	});
	record.vector(metadata.debugInlineCallSiteChains, chain => { words.push(tables.chain(chain)); });
	// Adjacent words usually share both their complete source range and inline
	// context. Keep exact pairs, including null gaps and distinct chain IDs.
	words.push(metadata.debugRanges.length);
	for (let start = 0; start < metadata.debugRanges.length;) {
		const range = tables.range(metadata.debugRanges[start]);
		const chain = metadata.debugInlineCallSiteChainIds[start];
		let end = start + 1;
		while (end < metadata.debugRanges.length && metadata.debugInlineCallSiteChainIds[end] === chain
			&& tables.range(metadata.debugRanges[end]) === range) ++end;
		words.push(end - start, range, chain);
		start = end;
	}
	record.vector(metadata.statementPointsByFunction, points => record.vector(points, point => {
		words.push(point.wordOffset, tables.range(point.range), tables.chain(point.inlineCallSites));
	}));
	record.vector(metadata.resumePointsByFunction, points => record.vector(points, point => {
		words.push(point.wordOffset, tables.range(point.range), point.op, tables.chain(point.inlineCallSites),
			point.resumeId === undefined ? 0 : tables.text(point.resumeId) + 1);
		words.push(tables.registerList(point.liveRegisters), tables.registerList(point.uses), tables.registerList(point.defs));
	}));
	record.vector(metadata.localSlotsByFunction, slots => record.vector(slots, slot => {
		words.push(slot.argumentIndex, tables.text(slot.name), +slot.isConst, slot.registerIndex,
			tables.range(slot.definition), tables.range(slot.scope), tables.chain(slot.inlineCallSites), tables.wordRanges(slot.liveWordRanges), tables.valueLocations(slot.valueLocations), slot.scalarType ?? 0);
	}));
	record.vector(metadata.outerBindingsByFunction, slots => record.vector(slots, slot => {
		words.push(slot.declarationIndex);
		if (slot.location === null) words.push(0);
		else words.push(slot.location.inStack ? 1 : 2, slot.location.index);
		words.push(tables.chain(slot.inlineCallSites), tables.wordRanges(slot.liveWordRanges), tables.valueLocations(slot.valueLocations));
	}));
	record.vector(metadata.lexicalDeclarations, local => {
		words.push(tables.text(local.functionId), tables.text(local.name), local.kind, +local.isConst, tables.range(local.definition), local.scalarType ?? 0);
	});
	record.vector(metadata.upvalueBindingsByFunction, bindings => record.numbers(bindings));
	record.vector(metadata.staticScopes.declarations, declaration => {
		words.push(tables.text(declaration.name), tables.range(declaration.definition), declaration.kind);
		if (declaration.kind !== StaticDeclarationKind.Type) words.push(declaration.address!);
	});
	record.numbers(metadata.staticScopes.globals);
	record.vector(metadata.staticScopes.bindingsByFunction, bindings => record.vector(bindings, binding => {
		words.push(binding.declarationIndex, binding.inlineDepth, tables.wordRanges(binding.visibleWordRanges));
	}));
	const frameCountWord = words.length;
	words.push(0);
	const frames = metadata.softwareFramesByFunction;
	for (let slot = 0; slot < frames.length; ++slot) {
		const frame = frames[slot];
		if (frame === undefined) continue;
		++words[frameCountWord];
		words.push(slot, +frame.entry);
		record.vector(frame.calls, call => {
			words.push(call.startWordOffset, call.wordOffset, call.continuationWordOffset, call.endWordOffset, call.baseDelta);
			record.numbers(call.targetFunctions);
			record.numbers(call.liveAfter);
			words.push(tables.wordRanges(call.targetLiveWordRanges));
			const bios = call.biosTarget;
			words.push(bios === undefined ? 0 : tables.text(bios.path) + 1);
			if (bios !== undefined) {
				text(bios.exportPathKey);
				words.push(bios.width);
			}
		});
		record.vector(frame.linkSlots, link => words.push(link.wordOffset, link.slot));
		record.vector(frame.tailJumps, jump => words.push(jump.wordOffset, jump.targetFunction));
	}
	const size = new BinarySize();
	tables.write(size, record);
	const bytes = new Uint8Array(size.length);
	tables.write(new BinaryWriter(bytes), record);
	return bytes;
}

export function decodeBlua32SymbolsImage(bytes: Uint8Array): Blua32SymbolsImage {
	const reader = new BinaryReader(bytes);
	if (reader.u32() !== SYMBOL_MAGIC || reader.u32() !== SYMBOL_FORMAT)
		throw new Error('Unsupported BLua32 symbols format. Rebuild the ROM.');
	const strings = new Array<string>(reader.varu32());
	for (let index = 0; index < strings.length; ++index) strings[index] = reader.string();
	const rangeReader = new SymbolWordReader(reader);
	const ranges: Array<SourceRange | null> = [null];
	while (rangeReader.position < rangeReader.length) {
		ranges.push({ path: strings[rangeReader.word()],
			start: { line: rangeReader.word(), column: rangeReader.word() },
			end: { line: rangeReader.word(), column: rangeReader.word() } });
	}
	const chainReader = new SymbolWordReader(reader);
	const chains: Blua32InlineCallSite[][] = [];
	while (chainReader.position < chainReader.length) {
		chains.push(chainReader.vector(() => ({ calleeFunctionId: strings[chainReader.word()], callRange: ranges[chainReader.word()]! })));
	}
	const intervalReader = new SymbolWordReader(reader);
	const intervals: ProgramWordRange[][] = [];
	while (intervalReader.position < intervalReader.length) {
		intervals.push(intervalReader.vector(() => ({ start: intervalReader.word(), end: intervalReader.word() })));
	}
	const registerReader = new SymbolWordReader(reader);
	const registers: number[][] = [];
	while (registerReader.position < registerReader.length) {
		registers.push(registerReader.numbers());
	}
	const valueReader = new SymbolWordReader(reader);
	const values: Blua32DebugValueRange[][] = [];
	while (valueReader.position < valueReader.length) {
		let previousEnd = 0;
		values.push(valueReader.vector(() => {
			const start = valueReader.word(), end = valueReader.word(), kind = valueReader.word();
			if (start < previousEnd || end <= start) throw new RangeError('Invalid BLua32 debug value PC range.');
			previousEnd = end;
			switch (kind) {
				case DebugKind.Constant: return { start, end, location: { kind, tag: valueReader.word(), word: valueReader.word() } };
				case DebugKind.Scalar: {
					const registerIndex = valueReader.word(), tag = valueReader.word(), zero = valueReader.word();
					if (zero > 1) throw new RangeError('Invalid BLua32 nullable debug value.');
					return { start, end, location: { kind, registerIndex, tag, zeroIsNil: zero !== 0 } };
				}
				case DebugKind.Boolean: case DebugKind.Unsigned: return { start, end, location: { kind, registerIndex: valueReader.word() } };
				case DebugKind.UnsignedConstant: return { start, end, location: { kind, word: valueReader.word() } };
				case DebugKind.Pair: return { start, end, location: { kind, registerIndex: valueReader.word(), tagRegisterIndex: valueReader.word() } };
				default: throw new RangeError('Unknown BLua32 debug value location.');
			}
		}));
	}
	const record = new SymbolWordReader(reader);
	const valueRanges = (): readonly Blua32DebugValueRange[] => {
		const index = record.word();
		if (index >= values.length) throw new RangeError('Missing BLua32 debug value locations.');
		return values[index];
	};
	const text = () => strings[record.word()];
	const imageAddress = record.word();
	const staticLayoutToken = { lo: record.word(), hi: record.word() };
	const functionAddresses = record.numbers();
	const moduleFunctions = record.vector(() => ({ path: text(), address: record.word() }));
	const initParticipants = record.vector(() => ({ functionId: text(), slotName: text(), system: record.word() !== 0 }));
	const optLevel = record.word() as Blua32SymbolsImage['metadata']['optLevel'];
	const traceKind = record.word();
	const traceStatements = traceKind === 0 ? 'erase' : traceKind === 1 ? 'emit' : record.vector(text);
	const preloadModules = record.vector(text);
	const compiledModulePaths = record.vector(text);
	let systemRecipe: Blua32SymbolsImage['systemRecipe'] = null;
	if (record.word() !== 0) {
		const optionalText = () => {
			const index = record.word();
			return index === 0 ? undefined : strings[index - 1];
		};
		const optionalRole = () => {
			const path = optionalText();
			return path === undefined ? undefined : { path, exportPathKey: text() };
		};
		const resetModule = optionalText(), irqModule = optionalText(), exceptionModule = optionalText();
		const prepared = optionalRole(), userIrqEntry = optionalRole(), exceptionBridge = optionalRole();
		systemRecipe = {
			resetModule, irqModule, exceptionModule,
			preparedEntry: prepared,
			userIrqEntry, exceptionBridge,
			managedEntries: record.vector(() => {
				const symbol = text(), path = text();
				const kind = record.word();
				const activationRecord = optionalText();
				const entry = kind === 2 ? { symbol, path, hardware: true as const } : kind === 1 ? { symbol, path, callable: true as const } : { symbol, path };
				return activationRecord === undefined ? entry : { ...entry, activationRecord };
			}),
			biosExports: record.vector(() => {
				const path = text(), exportPathKey = text(), results = record.word(), linkSymbol = record.word();
				return { path, exportPathKey,
					...(results === 0 ? {} : { softwareResults: results - 1 }),
					...(linkSymbol === 0 ? {} : { softwareLinkSymbol: strings[linkSymbol - 1] }) };
			}),
		};
	}
	const functionIds = record.vector(text), functionDisplayNames = record.vector(text);
	const functionDefinitions = record.vector(() => ranges[record.word()]);
	const globalNames = record.vector(text), systemGlobalNames = record.vector(text);
	const staticFunctionIdBySlot: Record<string, string> = {};
	const staticFunctionCount = record.word();
	for (let index = 0; index < staticFunctionCount; index++) {
		const slot = text();
		staticFunctionIdBySlot[slot] = text();
	}
	const debugInlineCallSiteChains = record.vector(() => chains[record.word()]);
	const wordCount = record.word();
	const debugRanges = new Array<SourceRange | null>(wordCount);
	const debugInlineCallSiteChainIds = new Array<number>(wordCount);
	for (let start = 0; start < wordCount;) {
		const count = record.word(), range = ranges[record.word()], chain = record.word();
		if (count === 0 || count > wordCount - start) throw new RangeError('Invalid BLua32 symbol PC run.');
		const end = start + count;
		debugRanges.fill(range, start, end);
		debugInlineCallSiteChainIds.fill(chain, start, end);
		start = end;
	}
	const statementPointsByFunction = record.vector(() => record.vector(() => ({
		wordOffset: record.word(), range: ranges[record.word()]!, inlineCallSites: chains[record.word()],
	})));
	const resumePointsByFunction = record.vector(() => record.vector(() => {
		const wordOffset = record.word(), range = ranges[record.word()]!, op = record.word();
		const inlineCallSites = chains[record.word()], resumeId = record.word();
		const liveRegisters = registers[record.word()], uses = registers[record.word()], defs = registers[record.word()];
		return { wordOffset, range, op, inlineCallSites, liveRegisters, uses, defs,
			...(resumeId === 0 ? {} : { resumeId: strings[resumeId - 1] }) };
	}));
	const localSlotsByFunction = record.vector(() => record.vector(() => ({
		argumentIndex: record.word() | 0, name: text(), isConst: record.word() !== 0, registerIndex: record.word(),
		definition: ranges[record.word()]!, scope: ranges[record.word()]!, inlineCallSites: chains[record.word()],
		liveWordRanges: intervals[record.word()], valueLocations: valueRanges(), ...readScalarType(record.word()),
	})));
	const outerBindingsByFunction = record.vector(() => record.vector(() => {
		const declarationIndex = record.word(), locationKind = record.word();
		const location = locationKind === 0 ? null : { inStack: locationKind === 1, index: record.word() };
		return { declarationIndex, location, inlineCallSites: chains[record.word()], liveWordRanges: intervals[record.word()], valueLocations: valueRanges() };
	}));
	const lexicalDeclarations = record.vector(() => ({ functionId: text(), name: text(), kind: record.word(),
		isConst: record.word() !== 0, definition: ranges[record.word()], ...readScalarType(record.word()) }));
	const upvalueBindingsByFunction = record.vector(() => record.numbers());
	const declarations = record.vector(() => {
		const name = text(), definition = ranges[record.word()]!, kind = record.word();
		return kind === StaticDeclarationKind.Type ? { name, definition, kind } : { name, definition, kind, address: record.word() };
	});
	const globals = record.numbers();
	const bindingsByFunction = record.vector(() => record.vector(() => ({
		declarationIndex: record.word(), inlineDepth: record.word(), visibleWordRanges: intervals[record.word()],
	})));
	const softwareFramesByFunction = new Array<Blua32SoftwareFrameDebug | undefined>(functionIds.length).fill(undefined);
	for (let count = record.word(); count > 0; --count) {
		const slot = record.word();
		softwareFramesByFunction[slot] = {
			entry: record.word() !== 0,
			calls: record.vector(() => {
				const call = { startWordOffset: record.word(), wordOffset: record.word(), continuationWordOffset: record.word(),
					endWordOffset: record.word(), baseDelta: record.word(), targetFunctions: record.numbers(), liveAfter: record.numbers(),
					targetLiveWordRanges: intervals[record.word()] };
				const path = record.word();
				return path === 0 ? call : { ...call,
					biosTarget: { path: strings[path - 1], exportPathKey: text(), width: record.word() } };
			}),
			linkSlots: record.vector(() => ({ wordOffset: record.word(), slot: record.word() })),
			tailJumps: record.vector(() => ({ wordOffset: record.word(), targetFunction: record.word() })),
		};
	}
	if (record.position !== record.length) throw new RangeError('Trailing BLua32 symbol words.');
	reader.finish();
	return { imageAddress, staticLayoutToken, functionAddresses, moduleFunctions, initParticipants, systemRecipe,
		metadata: { optLevel, traceStatements, preloadModules, compiledModulePaths, functionIds, functionDisplayNames, functionDefinitions,
			globalNames, systemGlobalNames, staticFunctionIdBySlot, debugRanges, debugInlineCallSiteChains,
			debugInlineCallSiteChainIds, statementPointsByFunction, resumePointsByFunction, softwareFramesByFunction, localSlotsByFunction,
			outerBindingsByFunction, lexicalDeclarations, upvalueBindingsByFunction,
			staticScopes: { declarations, globals, bindingsByFunction } } };
}
