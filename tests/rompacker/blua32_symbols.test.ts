import { LexicalDeclarationKind, StaticDeclarationKind } from '../../toolchain/ts/lua/compiler/declaration_kind';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { Blua32DebugValueKind as DebugKind } from '../../machine/ts/spec/blua32/debug_value';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import {
	blua32InlineCallSitesAtPc,
	blua32SlotLiveAtPc,
	blua32DebugValueAtPc,
	decodeBlua32SymbolsImage,
	encodeBlua32SymbolsImage,
	type Blua32SymbolsImage,
} from '../../toolchain/ts/rompack/blua32_symbols';

function fixture(): Blua32SymbolsImage {
	const outerCallRange = {
		path: 'cart.lua',
		start: { line: 4, column: 2 },
		end: { line: 4, column: 14 },
	};
	const innerCallRange = {
		path: 'cart.lua',
		start: { line: 11, column: 3 },
		end: { line: 11, column: 18 },
	};
	const inlineCallSites = [
		{ calleeFunctionId: 'outer', callRange: outerCallRange },
		{ calleeFunctionId: 'inner', callRange: innerCallRange },
	];
	const symbols: Blua32SymbolsImage = {
		imageAddress: 0x1000,
		functionAddresses: [],
		moduleFunctions: [],
		initParticipants: [],
		staticLayoutToken: { lo: 0, hi: 0 },
		systemRecipe: {
			resetModule: 'fixture/reset', irqModule: 'fixture/irq', exceptionModule: 'fixture/exception',
			preparedEntry: { path: 'fixture/prepare', exportPathKey: 'enter' },
			userIrqEntry: { path: 'fixture/irq', exportPathKey: 'user' },
			exceptionBridge: { path: 'fixture/bridge', exportPathKey: 'enter' },
			managedEntries: [
				{ symbol: 'call', path: 'fixture/call', callable: true, activationRecord: 'scope' },
				{ symbol: 'land', path: 'fixture/land', hardware: true },
			],
			biosExports: [{ path: 'fixture/identity', exportPathKey: '', softwareResults: 2, softwareLinkSymbol: 'identity' }],
		},
		metadata: {
			optLevel: 2,
			traceStatements: ['fixture.compile', 'fixture.bind'],
			preloadModules: ['fixture/observer'],
			compiledModulePaths: ['fixture/entry', 'fixture/observer', 'fixture/constants'],
			functionIds: ['module:cart/module/anon:4:2:4:14'],
			functionDisplayNames: ['invoke'],
			functionDefinitions: [structuredClone(innerCallRange)],
			globalNames: [],
			systemGlobalNames: [],
			staticFunctionIdBySlot: {},
			debugRanges: [innerCallRange, null],
			debugInlineCallSiteChains: [[], inlineCallSites],
			debugInlineCallSiteChainIds: [1, 0],
			statementPointsByFunction: [[{ wordOffset: 2, range: structuredClone(innerCallRange), inlineCallSites: structuredClone(inlineCallSites) }]],
			resumePointsByFunction: [[
				{ wordOffset: 3, range: innerCallRange, op: OpCode.MOV, liveRegisters: [0, 1], uses: [0], defs: [1], inlineCallSites },
				{ wordOffset: 4, range: innerCallRange, op: OpCode.JREG, liveRegisters: [0], uses: [0], defs: [], inlineCallSites: [], resumeId: 'startup.entry.return' },
			]],
			softwareFramesByFunction: [undefined],
			localSlotsByFunction: [[{ argumentIndex: 2, name: 'value', isConst: true, registerIndex: 1, definition: innerCallRange,
				scope: outerCallRange, inlineCallSites, liveWordRanges: [{ start: 2, end: 4 }, { start: 6, end: 8 }], valueLocations: [
					{ start: 2, end: 3, location: { kind: DebugKind.Scalar, registerIndex: 1, tag: ValueTag.Record, zeroIsNil: true } },
					{ start: 3, end: 4, location: { kind: DebugKind.Boolean, registerIndex: 1 } },
					{ start: 6, end: 7, location: { kind: DebugKind.Pair, registerIndex: 1, tagRegisterIndex: 2 } },
					{ start: 7, end: 8, location: { kind: DebugKind.Constant, tag: ValueTag.Float, word: 0x80000000 } },
				] }]],
			outerBindingsByFunction: [[
				{ declarationIndex: 0, location: { inStack: true, index: 17 }, inlineCallSites, liveWordRanges: [{ start: 2, end: 4 }], valueLocations: [{ start: 2, end: 4, location: { kind: DebugKind.Scalar, registerIndex: 17, tag: ValueTag.Integer, zeroIsNil: false } }] },
				{ declarationIndex: 0, location: { inStack: false, index: 0 }, inlineCallSites: [], liveWordRanges: [{ start: 0, end: 8 }], valueLocations: [] },
				{ declarationIndex: 0, location: null, inlineCallSites, liveWordRanges: [], valueLocations: [] },
				{ declarationIndex: 1, location: null, inlineCallSites: [], liveWordRanges: [], valueLocations: [] },
			]],
			lexicalDeclarations: [{
				kind: LexicalDeclarationKind.Local,
				isConst: true,
				functionId: 'module:cart/module', name: 'value',
				definition: innerCallRange,
			}, {
				kind: LexicalDeclarationKind.Local, isConst: true,
				functionId: 'module:cart/module', name: 'unused', definition: outerCallRange,
			}],
			upvalueBindingsByFunction: [[0]],
			staticScopes: {
				declarations: [
					{ name: 'shape', definition: outerCallRange, kind: StaticDeclarationKind.Type },
					{ name: 'buffer', definition: innerCallRange, kind: StaticDeclarationKind.Bss, address: 0x00400010 },
					{ name: 'buffer', definition: outerCallRange, kind: StaticDeclarationKind.Data, address: 0x00400020 },
					{ name: 'frozen', definition: innerCallRange, kind: StaticDeclarationKind.Rodata, address: 0x1fc00100 },
				],
				globals: [0, 2],
				bindingsByFunction: [[
					{ declarationIndex: 1, inlineDepth: 2, visibleWordRanges: [{ start: 2, end: 4 }, { start: 6, end: 8 }] },
					{ declarationIndex: 3, inlineDepth: 0, visibleWordRanges: [{ start: 0, end: 8 }] },
				]],
			},
		},
	};
	return symbols;
}

test('BLua32 function names and inline call-site chains round-trip through the symbols codec', () => {
	const symbols = fixture();
	const inlineCallSites = symbols.metadata.debugInlineCallSiteChains[1];
	const decoded = decodeBlua32SymbolsImage(encodeBlua32SymbolsImage(symbols));
	assert.deepEqual(decoded, symbols);
	const metadata = decoded.metadata;
	assert.equal(metadata.functionDefinitions[0], metadata.debugRanges[0]);
	assert.equal(metadata.statementPointsByFunction[0][0].range, metadata.debugRanges[0]);
	assert.equal(metadata.localSlotsByFunction[0][0].definition, metadata.debugRanges[0]);
	assert.equal(metadata.statementPointsByFunction[0][0].inlineCallSites, metadata.debugInlineCallSiteChains[1]);
	assert.equal(metadata.resumePointsByFunction[0][0].inlineCallSites, metadata.debugInlineCallSiteChains[1]);
	assert.equal(metadata.localSlotsByFunction[0][0].liveWordRanges, metadata.staticScopes.bindingsByFunction[0][0].visibleWordRanges);
	assert.equal(metadata.resumePointsByFunction[0][0].uses, metadata.resumePointsByFunction[0][1].liveRegisters);
	assert.equal(Object.hasOwn(decoded, 'version'), false, 'wire-format identity is separate from the decoded symbol graph');
	assert.equal(decoded.metadata.optLevel, 2);
	assert.deepEqual(decoded.metadata.traceStatements, ['fixture.compile', 'fixture.bind']);
	assert.deepEqual(decoded.metadata.preloadModules, ['fixture/observer']);
	assert.deepEqual(decoded.metadata.compiledModulePaths, ['fixture/entry', 'fixture/observer', 'fixture/constants']);
	for (const traceStatements of ['erase', 'emit', []] as const) {
		const metadata = { ...symbols.metadata, traceStatements };
		assert.deepEqual(decodeBlua32SymbolsImage(encodeBlua32SymbolsImage({ ...symbols, metadata })).metadata, metadata);
	}
	assert.deepEqual(decoded.metadata.localSlotsByFunction, symbols.metadata.localSlotsByFunction);
	assert.deepEqual(decoded.metadata.staticScopes, symbols.metadata.staticScopes);
	for (const isConst of [false, true]) {
		const metadata = { ...symbols.metadata,
			localSlotsByFunction: [[{ ...symbols.metadata.localSlotsByFunction[0][0], isConst }]],
			lexicalDeclarations: symbols.metadata.lexicalDeclarations.map(local => ({ ...local, isConst })) };
		assert.deepEqual(decodeBlua32SymbolsImage(encodeBlua32SymbolsImage({ ...symbols, metadata })).metadata, metadata);
	}
	assert.deepEqual(decoded.metadata.resumePointsByFunction, symbols.metadata.resumePointsByFunction);
	const slot = decoded.metadata.localSlotsByFunction[0][0];
	for (let word = 0; word <= 9; word += 1) {
		assert.equal(blua32SlotLiveAtPc(slot.liveWordRanges, 0x2000, 0x2000 + word * INSTRUCTION_BYTES),
			word >= 2 && word < 4 || word >= 6 && word < 8, 'word intervals are half-open with explicit gaps');
		assert.equal(blua32DebugValueAtPc(slot.valueLocations, 0x2000, 0x2000 + word * INSTRUCTION_BYTES) !== undefined,
			word >= 2 && word < 4 || word >= 6 && word < 8, 'typed locations preserve the exact PC gaps');
	}
	assert.equal(blua32SlotLiveAtPc([], 0x2000, 0x2000), false);
	assert.deepEqual(decoded.metadata.lexicalDeclarations, symbols.metadata.lexicalDeclarations);
	assert.deepEqual(decoded.metadata.upvalueBindingsByFunction, [[0]]);
	assert.deepEqual(decoded.metadata.functionDisplayNames, ['invoke']);
	assert.deepEqual(decoded.metadata.debugInlineCallSiteChains, [[], inlineCallSites]);
	assert.deepEqual(decoded.metadata.debugInlineCallSiteChainIds, [1, 0]);
	assert.deepEqual(blua32InlineCallSitesAtPc(decoded, 0x2000, 0x2000), inlineCallSites);
	assert.deepEqual(blua32InlineCallSitesAtPc(decoded, 0x2000, 0x2000 + INSTRUCTION_BYTES), []);
	const removed: Blua32SymbolsImage = {
		...symbols,
		metadata: {
			...symbols.metadata,
			functionDefinitions: [null],
			lexicalDeclarations: [
				{ ...symbols.metadata.lexicalDeclarations[0], kind: LexicalDeclarationKind.Parameter, definition: null },
				symbols.metadata.lexicalDeclarations[1],
			],
		},
	};
	assert.deepEqual(decodeBlua32SymbolsImage(encodeBlua32SymbolsImage(removed)), removed);
	const softwareFrames = {
		...symbols,
		metadata: {
			...symbols.metadata,
			softwareFramesByFunction: [{ entry: true,
				calls: [
					{ startWordOffset: 2, wordOffset: 7, continuationWordOffset: 9, endWordOffset: 11, baseDelta: 4,
						targetFunctions: [0], liveAfter: [1, 4, 8], targetLiveWordRanges: [{ start: 2, end: 4 }, { start: 6, end: 8 }] },
					{ startWordOffset: 12, wordOffset: 13, continuationWordOffset: 14, endWordOffset: 15, baseDelta: 4,
						targetFunctions: [0], liveAfter: [], targetLiveWordRanges: [] },
				],
				linkSlots: [{ wordOffset: 0, slot: 0 }, { wordOffset: 7, slot: 11 }],
				tailJumps: [{ wordOffset: 16, targetFunction: 0 }],
			}],
		},
	};
	const decodedFrames = decodeBlua32SymbolsImage(encodeBlua32SymbolsImage(softwareFrames));
	assert.deepEqual(decodedFrames, softwareFrames);
	assert.equal(decodedFrames.metadata.softwareFramesByFunction[0]!.calls[0].targetLiveWordRanges,
		decodedFrames.metadata.localSlotsByFunction[0][0].liveWordRanges);
});

test('symbol PC maps preserve null gaps, complete source ranges and exact inline-chain IDs', () => {
	const symbols = fixture(), source = symbols.metadata.debugRanges[0]!;
	const extended = { ...source, end: { ...source.end, column: source.end.column + 1 } };
	const metadata = { ...symbols.metadata,
		debugRanges: [null, null, source, structuredClone(source), source, extended, extended, null],
		debugInlineCallSiteChains: [...symbols.metadata.debugInlineCallSiteChains, []],
		debugInlineCallSiteChainIds: [0, 0, 1, 1, 0, 0, 2, 2],
	};
	const expected = { ...symbols, metadata };
	const decoded = decodeBlua32SymbolsImage(encodeBlua32SymbolsImage(expected));
	assert.deepEqual(decoded, expected);
	assert.equal(decoded.metadata.debugRanges[2], decoded.metadata.debugRanges[3]);
	assert.notEqual(decoded.metadata.debugRanges[4], decoded.metadata.debugRanges[5]);
	for (let word = 0; word < metadata.debugRanges.length; ++word)
		assert.deepEqual(blua32InlineCallSitesAtPc(decoded, 0x2000, 0x2000 + word * INSTRUCTION_BYTES),
			metadata.debugInlineCallSiteChains[metadata.debugInlineCallSiteChainIds[word]]);
	const empty = { ...symbols, metadata: { ...symbols.metadata, debugRanges: [], debugInlineCallSiteChainIds: [] } };
	assert.deepEqual(decodeBlua32SymbolsImage(encodeBlua32SymbolsImage(empty)), empty);
});

test('a repeated source and inline context has bounded serialized cost as emitted code grows', () => {
	const symbols = fixture(), source = symbols.metadata.debugRanges[0]!;
	const repeated = (count: number): Blua32SymbolsImage => ({ ...symbols, metadata: { ...symbols.metadata,
		debugRanges: new Array(count).fill(source), debugInlineCallSiteChainIds: new Array(count).fill(1),
	} });
	const short = encodeBlua32SymbolsImage(repeated(1));
	const long = repeated(100_000), bytes = encodeBlua32SymbolsImage(long);
	assert.ok(bytes.length <= short.length + 16, 'a repeated context must not cost one record per instruction');
	assert.deepEqual(decodeBlua32SymbolsImage(bytes), long);
});

test('compact symbol words retain full addresses, signed sentinel fields and BIOS call targets', () => {
	const symbols = fixture();
	const expected: Blua32SymbolsImage = { ...symbols, imageAddress: 0xf0000010,
		staticLayoutToken: { lo: 0xffffffff, hi: 0x80000000 }, functionAddresses: [0xfffffffc],
		metadata: { ...symbols.metadata,
			localSlotsByFunction: [[{ ...symbols.metadata.localSlotsByFunction[0][0], argumentIndex: -1 }]],
			softwareFramesByFunction: [{ entry: true, calls: [{ startWordOffset: 1, wordOffset: 3,
				continuationWordOffset: 4, endWordOffset: 5, baseDelta: 12, targetFunctions: [], liveAfter: [0, 1],
				targetLiveWordRanges: [{ start: 1, end: 5 }],
				biosTarget: { path: 'kernel/table', exportPathKey: 'index', width: 2 } }], linkSlots: [], tailJumps: [] }],
		},
	};
	assert.deepEqual(decodeBlua32SymbolsImage(encodeBlua32SymbolsImage(expected)), expected);
});

test('symbols reject incompatible formats and incomplete or trailing payloads', () => {
	const encoded = encodeBlua32SymbolsImage(fixture());
	const unknownMagic = encoded.slice(); unknownMagic[0] ^= 0xff;
	const unknownFormat = encoded.slice(); unknownFormat[4]++;
	for (const bytes of [unknownMagic, unknownFormat, new Uint8Array([0xa1, 0, 0, 0, 0, 0, 0, 0])])
		assert.throws(() => decodeBlua32SymbolsImage(bytes), /Unsupported BLua32 symbols format\. Rebuild the ROM/);
	assert.throws(() => decodeBlua32SymbolsImage(encoded.subarray(0, 7)), /Truncated/);
	assert.throws(() => decodeBlua32SymbolsImage(encoded.subarray(0, encoded.length - 1)), /Truncated/);
	const trailing = new Uint8Array(encoded.length + 1); trailing.set(encoded);
	assert.throws(() => decodeBlua32SymbolsImage(trailing), /Trailing/);
});
