import { LexicalDeclarationKind, StaticDeclarationKind } from '../../toolchain/ts/lua/compiler/declaration_kind';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import {
	blua32InlineCallSitesAtPc,
	blua32SlotLiveAtPc,
	decodeBlua32SymbolsImage,
	encodeBlua32SymbolsImage,
	type Blua32SymbolsImage,
} from '../../toolchain/ts/rompack/blua32_symbols';

test('BLua32 function names and inline call-site chains round-trip through the symbols codec', () => {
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
				scope: outerCallRange, inlineCallSites, liveWordRanges: [{ start: 2, end: 4 }, { start: 6, end: 8 }] }]],
			outerBindingsByFunction: [[
				{ declarationIndex: 0, location: { inStack: true, index: 17 }, inlineCallSites, liveWordRanges: [{ start: 2, end: 4 }] },
				{ declarationIndex: 0, location: { inStack: false, index: 0 }, inlineCallSites: [], liveWordRanges: [{ start: 0, end: 8 }] },
				{ declarationIndex: 0, location: null, inlineCallSites, liveWordRanges: [] },
				{ declarationIndex: 1, location: null, inlineCallSites: [], liveWordRanges: [] },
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
	assert.equal(Object.hasOwn(decoded, 'version'), false, 'symbols carry the current structure without a schema version');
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
