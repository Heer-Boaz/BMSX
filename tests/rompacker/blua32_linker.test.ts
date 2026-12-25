import { integerConstant } from '../../toolchain/ts/lua/number';
import assert from 'node:assert/strict';
import { LUA_BOOT_PRIMITIVES } from 'bmsx-spec/blua32/builtin';
import { test } from 'node:test';

import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import { DATA_LOAD_ADDRESS_LINK_VALUE } from '../../toolchain/ts/lua/compiler/program_object';
import type { ProgramCartObjectImage, ProgramGlobalSlotReloc, ProgramLinkValueExpression, ProgramObjectImage, ProgramSystemObjectImage } from '../../toolchain/ts/lua/compiler/program_object';
import { Bc } from 'bmsx-spec/blua32/bytecode';
import type { SourceRange } from '../../toolchain/ts/lua/source_range';
import type { Blua32ImageLayout } from '../../toolchain/ts/rompack/blua32_image';
import { BLUA32_PROTO_SIZE } from 'bmsx-spec/blua32/image_format';
import type {
	ProgramConstant,
	ProgramMetadata,
	ProgramRuntimeSymbols,
	Proto,
} from '../../toolchain/ts/lua/compiler/program';
import { INSTRUCTION_BYTES, instructionAD, instructionD, instructionOp, readInstructionWord, writeInstructionWord } from 'bmsx-spec/blua32/instruction_format';
import {
	CART_ROM_BASE,
	RAM_BASE,
	SYSTEM_BLUA32_IMAGE_ADDRESS,
} from 'bmsx-spec/bmsx/memory_map';
import {
	linkCartBlua32Image,
	linkSystemBlua32Image,
} from '../../toolchain/ts/rompack/blua32_linker';
import { RunResult } from 'bmsx-machine/machine/cpu/run_result';
import { valueInteger, valueString } from 'bmsx-machine/machine/cpu/values/value';
import { valuePayload } from 'bmsx-spec/blua32/value';
import { INDEX_KEY, MACHINE_STRING_TEXTS, MachineString, machineString } from 'bmsx-spec/blua32/machine_strings';
import { materializeCpuCompletionValues, parseLuaChunk } from '../helpers/cpu_test_harness';
import { createTestSystemCpu, writeTestBlua32Rom } from '../helpers/blua32';
import { LuaBinaryOperator } from '../../toolchain/ts/lua/syntax/ast';

const LINK_TARGET_RAM_BYTES = 0x00400000;
/** Where the ROM holds the initial contents of `.data`, as the startup names it. */
const DATA_LOAD_ADDRESS: ProgramLinkValueExpression = { kind: 'export', exportPath: DATA_LOAD_ADDRESS_LINK_VALUE, value: integerConstant(0),
	range: { path: 'entry', start: { line: 1, column: 1 }, end: { line: 1, column: 1 } } };

function buildCode(words: readonly number[]): Uint8Array {
	const code = new Uint8Array(words.length * INSTRUCTION_BYTES);
	for (let index = 0; index < words.length; index += 1) {
		writeInstructionWord(code, index, words[index]);
	}
	return code;
}

// Every function body below starts with its prototype header word.
const FUNC = instructionAD(Bc.FUNCF, 2, 0);

function makeProto(firstWord: number, wordCount: number): Proto {
	return {
		entryPC: firstWord * INSTRUCTION_BYTES,
		codeLen: wordCount * INSTRUCTION_BYTES,
		numParams: 0,
		isVararg: false,
		maxStack: 2,
		upvalueDescs: [],
		kgc: [],
		kn: [],
		programEntry: true,
	};
}

function runtimeSymbols(
	protoIds: string[],
	globalNames: string[] = [],
	systemGlobalNames: string[] = [],
): ProgramRuntimeSymbols {
	return {
		protoIds,
		globalNames,
		systemGlobalNames,
		constGlobals: {},
		moduleTable: null,
		stringIndex: null,
	};
}

function makeMetadata(
	protoIds: string[],
	instructionCount: number,
	globalNames: string[] = [],
	systemGlobalNames: string[] = [],
): ProgramMetadata {
	return {
		optLevel: 0,
		traceStatements: 'erase',
		preloadModules: [],
		compiledModulePaths: [],
		debugRanges: new Array(instructionCount).fill(null),
		debugInlineCallSites: new Array(instructionCount).fill([]),
		protoIds,
		protoDisplayNames: protoIds.slice(),
		statementPointsByProto: protoIds.map(() => []),
		localSlotsByProto: protoIds.map(() => []),
		staticScopes: { declarations: [], globals: [] },
		functionDefinitionsByProto: protoIds.map(() => null),
		lexicalDeclarations: [],
		upvalueBindingsByProto: protoIds.map(() => []),
		globalNames,
		systemGlobalNames,
		constGlobals: {},
		moduleTable: null,
		stringIndex: null,
	};
}

function makeSystemObject(
	words: readonly number[],
	constPool: readonly ProgramConstant[] = [],
	globalSlotRelocs: readonly ProgramGlobalSlotReloc[] = [],
): { object: ProgramSystemObjectImage; metadata: ProgramMetadata } {
	const code = buildCode(words);
	const proto = makeProto(0, words.length);
	constPool.forEach((constant, constIndex) => (typeof constant === 'string' ? proto.kgc : proto.kn).push({ kind: 'value', constIndex }));
	// A system image declares the boot primitive slots reset fills.
	const bootNames = LUA_BOOT_PRIMITIVES.map(primitive => primitive.name);
	const metadata = makeMetadata(['entry'], words.length, [], bootNames);
	return {
		object: {
			domain: 'system',
			vectors: {
				resetProtoIndex: 0,
				sectionInitProtoIndex: 0,
				irqProtoIndex: 0,
				exceptionProtoIndex: 0,
			},
			sections: {
				text: { code, protos: [proto] },
				rodata: {
					constPool: Array.from(constPool),
					tableTemplates: [],
					moduleProtos: [],
					staticModulePaths: [],
					bytes: new Uint8Array(0),
					symbols: [],
				},
				data: { bytes: new Uint8Array(0), symbols: [] },
				bss: { byteCount: 0, symbols: [] },
			},
			link: {
				globalSlotRelocs: Array.from(globalSlotRelocs),
				constValueRelocs: [],
				storageRelocs: [],
				symbols: runtimeSymbols(['entry'], [], bootNames),
			},
		},
		metadata,
	};
}

function makeCartObject(
	words: readonly number[],
	constPool: readonly ProgramConstant[] = [],
	globalSlotRelocs: readonly ProgramGlobalSlotReloc[] = [],
): { object: ProgramCartObjectImage; metadata: ProgramMetadata } {
	const system = makeSystemObject(words, constPool, globalSlotRelocs);
	return {
		object: { ...system.object, domain: 'cart' },
		metadata: system.metadata,
	};
}

/** Word `index` of function `functionIndex`'s bytecode, the header word included. */
function linkedWord(image: Blua32ImageLayout, functionIndex: number, index: number): number {
	return readInstructionWord(image.textBytes, (image.functions[functionIndex].address - image.header.textAddress) / INSTRUCTION_BYTES + index);
}

function setFunctionIds(
	object: ProgramObjectImage,
	metadata: ProgramMetadata,
	ids: string[],
	displayNames: string[] = ids,
): void {
	object.link.symbols.protoIds = ids;
	metadata.protoIds = ids;
	metadata.protoDisplayNames = displayNames.slice();
	metadata.statementPointsByProto = ids.map(() => []);
	metadata.localSlotsByProto = ids.map(() => []);
	metadata.staticScopes = { declarations: [], globals: [] };
	metadata.functionDefinitionsByProto = ids.map(() => null);
	metadata.upvalueBindingsByProto = ids.map(() => []);
}

test('BLua32 linker emits one self-describing physical image', () => {
	const { object, metadata } = makeSystemObject([
		FUNC,
		instructionAD(Bc.RET0, 0, 1),
	], ['literal', integerConstant(3)]);
	object.sections.rodata.moduleProtos.push({ path: 'rooms/castle', protoIndex: 0 });
	object.sections.rodata.bytes = new Uint8Array([1, 2, 3, 4]);
	object.sections.data.bytes = new Uint8Array([5, 6, 7, 8]);
	const loadAddress = SYSTEM_BLUA32_IMAGE_ADDRESS;
	const linked = linkSystemBlua32Image(object, metadata, LINK_TARGET_RAM_BYTES, []);
	const image = linked.layout;

	assert.equal(image.address, loadAddress);
	assert.equal(image.header.imageByteCount, linked.bytes.byteLength);
	assert.deepEqual(Array.from(image.rodataBytes), [1, 2, 3, 4]);
	assert.deepEqual(Array.from(image.dataLoadBytes), [5, 6, 7, 8]);
	assert.deepEqual([linkedWord(image, 0, 0), linkedWord(image, 0, 1)], [FUNC, instructionAD(Bc.RET0, 0, 1)]);
	assert.equal(image.strings.get(image.functions[0].kgc[0]), 'literal');
	assert.deepEqual(image.functions[0].kn, [integerConstant(3)]);
	assert.deepEqual(linked.symbols.moduleFunctions, [{
		path: 'rooms/castle',
		address: image.functions[0].address,
	}]);
	assert.equal(linked.startupFunctionAddress, image.functions[0].address);
});

test('BLua32 linker structurally interns word-aligned inline call-site chains', () => {
	const { object, metadata } = makeSystemObject([
		FUNC,
		instructionAD(Bc.KSHORT, 0, 0),
		instructionAD(Bc.KSHORT, 0, 0),
		instructionAD(Bc.KNIL, 0, 1),
		instructionAD(Bc.RET0, 0, 1),
	]);
	const callRange: SourceRange = {
		path: 'entry.lua',
		start: { line: 3, column: 2 },
		end: { line: 3, column: 12 },
	};
	metadata.debugInlineCallSites = [
		[],
		[{ calleeFunctionId: 'entry/inline', callRange }],
		[{
			calleeFunctionId: 'entry/inline',
			callRange: {
				path: 'entry.lua',
				start: { line: 3, column: 2 },
				end: { line: 3, column: 12 },
			},
		}],
		[],
		[],
	];

	const linked = linkSystemBlua32Image(
		object,
		metadata,
		LINK_TARGET_RAM_BYTES, []);

	const firstWord = (linked.layout.functions[0].address - linked.layout.header.textAddress) / INSTRUCTION_BYTES;
	assert.deepEqual(linked.symbols.metadata.debugInlineCallSiteChainIds.slice(firstWord, firstWord + 5), [0, 1, 1, 0, 0]);
	assert.equal(linked.symbols.metadata.debugInlineCallSiteChains.length, 2);
	assert.deepEqual(linked.symbols.metadata.debugInlineCallSiteChains[0], []);
	assert.deepEqual(linked.symbols.metadata.debugInlineCallSiteChains[1], metadata.debugInlineCallSites[1]);
});

test('compiler vectors become distinct physical BLua32 function addresses', () => {
	const source = 'while true do await interrupt end';
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source), [], {
		entrySource: source,
		programDomain: 'system',
	});
	const object = encodeCompiledProgramObject(compiled);
	const linked = linkSystemBlua32Image(object, compiled.metadata, LINK_TARGET_RAM_BYTES, []);
	const addresses = linked.symbols.functionAddresses;
	const irq = linked.layout.functions[object.vectors.irqProtoIndex];
	const irqOps: number[] = [];
	for (let index = 0; index < irq.codeByteCount / INSTRUCTION_BYTES; index += 1) {
		irqOps.push(instructionOp(linkedWord(linked.layout, object.vectors.irqProtoIndex, index)));
	}

	assert.notEqual(object.vectors.irqProtoIndex, object.vectors.sectionInitProtoIndex);
	assert.equal(linked.startupFunctionAddress, addresses[object.vectors.resetProtoIndex]);
	assert.equal(linked.irqFunctionAddress, addresses[object.vectors.irqProtoIndex]);
	assert.equal(linked.exceptionFunctionAddress, addresses[object.vectors.exceptionProtoIndex]);
	assert.deepEqual(linked.symbols.metadata.functionIds, compiled.metadata.protoIds);
	assert.equal(irqOps.at(-1), Bc.RFE);

});

test('compiler object and physical BLua32 image ignore source registry enumeration order', () => {
	const entrySource = 'return require("alpha").value + require("zeta").value';
	const modules = [
		{ path: 'zeta', source: 'return { value = 7 }' },
		{ path: 'alpha', source: 'return { value = 3 }' },
	].map(module => ({
		path: module.path,
		chunk: parseLuaChunk(module.source, `${module.path}.lua`),
		source: module.source,
	}));
	const forward = compileLuaChunkToProgram(parseLuaChunk(entrySource, 'entry'), modules, {
		entrySource,
		optLevel: 3,
		programDomain: 'system',
	});
	const reverse = compileLuaChunkToProgram(parseLuaChunk(entrySource, 'entry'), modules.slice().reverse(), {
		entrySource,
		optLevel: 3,
		programDomain: 'system',
	});
	const forwardImage = linkSystemBlua32Image(
		encodeCompiledProgramObject(forward),
		forward.metadata,
		LINK_TARGET_RAM_BYTES, []);
	const reverseImage = linkSystemBlua32Image(
		encodeCompiledProgramObject(reverse),
		reverse.metadata,
		LINK_TARGET_RAM_BYTES, []);

	assert.deepEqual(reverseImage.bytes, forwardImage.bytes);
	assert.deepEqual(reverseImage.symbols, forwardImage.symbols);
});

test('compiler isolates firmware vector slots from cartridge vector slots', () => {
	const source = 'function irq(flags) return flags end\nfunction exception() return 1 end\nreturn 0';
	const system = compileLuaChunkToProgram(parseLuaChunk(source, 'system'), [], {
		entrySource: source,
		programDomain: 'system',
	});
	const cart = compileLuaChunkToProgram(parseLuaChunk(source, 'cart'), [], {
		entrySource: source,
		programDomain: 'cart',
	});

	assert.equal(system.metadata.systemGlobalNames.includes('irq'), true);
	assert.equal(system.metadata.globalNames.includes('irq'), false);
	assert.equal(cart.metadata.systemGlobalNames.includes('irq'), false);
	assert.equal(cart.metadata.globalNames.includes('irq'), true);
});

test('BLua32 linker resolves ROM function constants of the system and of a cart', () => {
	const system = makeSystemObject([
		FUNC,
		instructionAD(Bc.KNUM, 0, 0),
		instructionAD(Bc.RET0, 0, 1),
		FUNC,
		instructionAD(Bc.RET0, 0, 1),
	]);
	system.object.sections.text.protos = [
		makeProto(0, 3),
		makeProto(3, 2),
	];
	system.object.sections.text.protos[0].kn = [{ kind: 'rom_function', protoId: 'system/export' }];
	setFunctionIds(system.object, system.metadata, ['system/entry', 'system/export']);
	const linkedSystem = linkSystemBlua32Image(system.object, system.metadata, LINK_TARGET_RAM_BYTES, []);
	const exportAddress = linkedSystem.symbols.functionAddresses[1];
	assert.equal(linkedSystem.symbols.metadata.functionIds[1], 'system/export');
	assert.deepEqual(linkedSystem.layout.functions[0].kn, [{ kind: 'rom_function', address: exportAddress }]);

	const cart = makeCartObject([
		FUNC,
		instructionAD(Bc.KNUM, 0, 0),
		instructionAD(Bc.RET0, 0, 1),
	]);
	cart.object.sections.text.protos[0].kn = [{ kind: 'system_function', address: exportAddress }];
	const linkedCart = linkCartBlua32Image(
		linkedSystem.biosImports,
		cart.object,
		cart.metadata,
		CART_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);
	assert.deepEqual(linkedCart.layout.functions[0].kn, [{ kind: 'rom_function', address: exportAddress }]);
});

test('cartridge global operands follow the BIOS slots and append the cart names', () => {
	const system = makeSystemObject([FUNC, instructionAD(Bc.RET0, 0, 1)]);
	system.object.link.symbols = runtimeSymbols(['system'], ['system_private'], ['system_boot']);
	system.metadata = makeMetadata(['system'], 2, ['system_private'], ['system_boot']);
	const linkedSystem = linkSystemBlua32Image(
		system.object,
		system.metadata,
		LINK_TARGET_RAM_BYTES, []);

	const cart = makeCartObject([
		FUNC,
		instructionAD(Bc.GETGL, 0, 0),
		instructionAD(Bc.GETGL, 1, 1),
		instructionAD(Bc.RET0, 0, 1),
	], [], [
		{ wordIndex: 1, kind: 'gl', objectSlot: 0 },
		{ wordIndex: 2, kind: 'gl', objectSlot: 1 },
	]);
	cart.object.link.symbols = runtimeSymbols(['cart'], ['cart_only', 'system_private'], ['cart_boot']);
	cart.metadata = makeMetadata(['cart'], 4, ['cart_only', 'system_private'], ['cart_boot']);
	const linkedCart = linkCartBlua32Image(
		linkedSystem.biosImports,
		cart.object,
		cart.metadata,
		CART_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);

	assert.deepEqual(linkedCart.layout.globalNames, ['system_private', 'cart_only']);
	assert.equal(linkedCart.layout.header.globalNameCount, 1, 'the cart lists only the name it appends');
	assert.deepEqual(linkedCart.layout.systemGlobalNames, ['system_boot', 'cart_boot']);
	assert.equal(instructionD(linkedWord(linkedCart.layout, 0, 1)), 1);
	assert.equal(instructionD(linkedWord(linkedCart.layout, 0, 2)), 0, 'a BIOS name keeps its slot');
});

test('system and cartridge storage relocations resolve against physical ROM and RAM sections', () => {
	const system = makeSystemObject([FUNC, instructionAD(Bc.RET0, 0, 1)], [0, 0, 0].map(integerConstant));
	system.object.sections.rodata.bytes = new Uint8Array([0x11, 0x12, 0x13, 0x14]);
	system.object.sections.rodata.symbols = [{ name: 'system_lookup', offset: 0, byteCount: 4, alignment: 4 }];
	system.object.sections.data = {
		bytes: new Uint8Array([1, 0, 0, 0]),
		symbols: [{ name: 'system_state', offset: 0, byteCount: 4, alignment: 4 }],
	};
	system.object.sections.bss = {
		byteCount: 4,
		symbols: [{ name: 'system_counter', offset: 0, byteCount: 4, alignment: 4 }],
	};
	system.object.link.constValueRelocs = [
		{ constIndex: 0, kind: 'rodata_addr', symbolIndex: 0, addend: 0 },
		{ constIndex: 1, kind: 'link_value', modulePath: 'entry', expression: DATA_LOAD_ADDRESS },
		{ constIndex: 2, kind: 'bss_addr', symbolIndex: 0, addend: 0 },
	];
	const linkedSystem = linkSystemBlua32Image(
		system.object,
		system.metadata,
		LINK_TARGET_RAM_BYTES, []);

	const cart = makeCartObject([FUNC, instructionAD(Bc.RET0, 0, 1)], [0, 0, 0].map(integerConstant));
	cart.object.sections.rodata.bytes = new Uint8Array([0x21, 0x22, 0x23, 0x24]);
	cart.object.sections.rodata.symbols = [{ name: 'cart_lookup', offset: 0, byteCount: 4, alignment: 4 }];
	cart.object.sections.data = {
		bytes: new Uint8Array([2, 0, 0, 0]),
		symbols: [{ name: 'cart_state', offset: 0, byteCount: 4, alignment: 4 }],
	};
	cart.object.sections.bss = {
		byteCount: 8,
		symbols: [{ name: 'cart_counter', offset: 0, byteCount: 8, alignment: 4 }],
	};
	cart.object.link.constValueRelocs = [
		{ constIndex: 0, kind: 'rodata_addr', symbolIndex: 0, addend: 0 },
		{ constIndex: 1, kind: 'link_value', modulePath: 'entry', expression: DATA_LOAD_ADDRESS },
		{ constIndex: 2, kind: 'bss_addr', symbolIndex: 0, addend: 4 },
	];
	const linkedCart = linkCartBlua32Image(
		linkedSystem.biosImports,
		cart.object,
		cart.metadata,
		CART_ROM_BASE + 0x200,
		LINK_TARGET_RAM_BYTES,
		[],
	);

	assert.deepEqual(linkedSystem.layout.functions[0].kn, [
		linkedSystem.layout.header.rodataAddress,
		linkedSystem.layout.header.dataLoadAddress,
		RAM_BASE + 4,
	].map(integerConstant));
	assert.deepEqual(linkedCart.layout.functions[0].kn, [
		linkedCart.layout.header.rodataAddress,
		linkedCart.layout.header.dataLoadAddress,
		RAM_BASE + 16,
	].map(integerConstant));
	assert.equal(linkedSystem.layout.header.dataAddress, RAM_BASE);
	assert.equal(linkedSystem.layout.header.bssAddress, RAM_BASE + 4);
	assert.equal(linkedCart.layout.header.dataAddress, RAM_BASE + 8);
	assert.equal(linkedCart.layout.header.bssAddress, RAM_BASE + 12);
	assert.deepEqual(Array.from(linkedSystem.layout.dataLoadBytes), [1, 0, 0, 0]);
	assert.deepEqual(Array.from(linkedCart.layout.dataLoadBytes), [2, 0, 0, 0]);
});

test('static relocations select section symbol indices even when display labels are equal', () => {
	const system = makeSystemObject([FUNC, instructionAD(Bc.RET0, 0, 1)], new Array(6).fill(integerConstant(0)));
	const symbols = [
		{ name: 'same_label', offset: 0, byteCount: 8, alignment: 4 },
		{ name: 'same_label', offset: 8, byteCount: 8, alignment: 4 },
	];
	system.object.sections.data = { bytes: new Uint8Array(16), symbols };
	system.object.sections.rodata.bytes = new Uint8Array(16);
	system.object.sections.rodata.symbols = symbols;
	system.object.sections.bss = { byteCount: 16, symbols };
	system.object.link.constValueRelocs = [
		{ constIndex: 0, kind: 'data_addr', symbolIndex: 0, addend: 4 },
		{ constIndex: 1, kind: 'data_addr', symbolIndex: 1, addend: 4 },
		{ constIndex: 2, kind: 'bss_addr', symbolIndex: 0, addend: 4 },
		{ constIndex: 3, kind: 'bss_addr', symbolIndex: 1, addend: 4 },
		{ constIndex: 4, kind: 'rodata_addr', symbolIndex: 0, addend: 4 },
		{ constIndex: 5, kind: 'rodata_addr', symbolIndex: 1, addend: 4 },
	];
	const linked = linkSystemBlua32Image(system.object, system.metadata, LINK_TARGET_RAM_BYTES, []);
	const { dataAddress, bssAddress, rodataAddress } = linked.layout.header;
	assert.deepEqual(linked.layout.functions[0].kn, [
		dataAddress + 4, dataAddress + 12,
		bssAddress + 4, bssAddress + 12,
		rodataAddress + 4, rodataAddress + 12,
	].map(integerConstant));
});

test('a link value resolves through the data object symbol it names, in every use, without overwriting an unrelated function constant', () => {
	const system = makeSystemObject([
		instructionAD(Bc.FUNCF, 3, 0),
		instructionAD(Bc.KNUM, 0, 0),
		instructionAD(Bc.KNUM, 1, 1),
		instructionAD(Bc.FNEW, 2, 0),
		instructionAD(Bc.RET, 0, 4),
		FUNC,
		instructionAD(Bc.KNUM, 0, 0),
		instructionAD(Bc.RET1, 0, 2),
	], [integerConstant(0), integerConstant(73)]);
	const root = makeProto(0, 5), child = makeProto(5, 3);
	root.maxStack = 3;
	// The entry also returns the second function's closure for a host call.
	root.kn = [{ kind: 'value', constIndex: 1 }, { kind: 'value', constIndex: 0 }];
	root.kgc = [{ kind: 'proto', protoIndex: 1 }];
	child.kn = [{ kind: 'value', constIndex: 0 }];
	system.object.sections.text.protos = [root, child];
	setFunctionIds(system.object, system.metadata, ['entry', 'second']);
	system.object.link.constValueRelocs = [{
		constIndex: 0,
		kind: 'link_value',
		modulePath: 'assets',
		expression: {
			kind: 'binary',
			operator: LuaBinaryOperator.ShiftRight,
			left: { kind: 'export', exportPath: 'font_len', value: integerConstant(6156), range: { path: 'assets', start: { line: 1, column: 1 }, end: { line: 1, column: 1 } } },
			right: { kind: 'number', value: integerConstant(2) },
			range: { path: 'entry', start: { line: 1, column: 1 }, end: { line: 1, column: 1 } },
		},
	}];
	const font = { rodata: { bytes: new Uint8Array(4), symbols: [{ name: 'font_len', offset: 0, byteCount: 4, alignment: 4 }] },
		data: { bytes: new Uint8Array(0), symbols: [] }, storageRelocs: [] };
	const linked = linkSystemBlua32Image(
		system.object,
		system.metadata,
		LINK_TARGET_RAM_BYTES, [font]);
	const quarter = linked.dataSymbols.find(symbol => symbol.name === 'font_len')!.address >> 2;
	assert.deepEqual(linked.layout.functions[0].kn, [73, quarter].map(integerConstant));
	assert.deepEqual(linked.layout.functions[0].kgc, [linked.symbols.functionAddresses[1] - BLUA32_PROTO_SIZE]);
	assert.deepEqual(linked.layout.functions[1].kn, [integerConstant(quarter)]);
	const { cpu } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	assert.equal(cpu.run(256), RunResult.Halted);
	const results = materializeCpuCompletionValues(cpu);
	assert.deepEqual(results.slice(0, 2), [valueInteger(73), valueInteger(quarter)]);
	cpu.beginCompletionCall(results[2]);
	assert.equal(cpu.run(256), RunResult.Halted);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(quarter)]);
});

test('a data object lands on its alignment as an address, also when its image or data does not start on it', () => {
	const system = makeSystemObject([FUNC, instructionAD(Bc.RET0, 0, 1)], []);
	// The BIOS statics put the cart's data at RAM_BASE + 8.
	system.object.sections.data = { bytes: new Uint8Array(4), symbols: [{ name: 'system_state', offset: 0, byteCount: 4, alignment: 4 }] };
	system.object.sections.bss = { byteCount: 4, symbols: [{ name: 'system_counter', offset: 0, byteCount: 4, alignment: 4 }] };
	const linkedSystem = linkSystemBlua32Image(system.object, system.metadata, LINK_TARGET_RAM_BYTES, []);
	const cart = makeCartObject([FUNC, instructionAD(Bc.RET0, 0, 1)], []);
	cart.object.sections.data = { bytes: new Uint8Array(4), symbols: [{ name: 'cart_state', offset: 0, byteCount: 4, alignment: 4 }] };
	cart.object.sections.bss = { byteCount: 16, symbols: [{ name: 'cart_block', offset: 0, byteCount: 16, alignment: 16 }] };
	// A BADP payload is such an object: the APU ignores the low four bits of its address.
	const sound = { rodata: { bytes: new Uint8Array(32), symbols: [{ name: 'sound.payload', offset: 0, byteCount: 32, alignment: 16 }] },
		data: { bytes: new Uint8Array(16), symbols: [{ name: 'sound.state', offset: 0, byteCount: 16, alignment: 16 }] }, storageRelocs: [] };
	const loadAddress = CART_ROM_BASE + 0x208;
	const linked = linkCartBlua32Image(linkedSystem.biosImports, cart.object, cart.metadata, loadAddress, LINK_TARGET_RAM_BYTES, [sound]);
	const address = (name: string) => linked.dataSymbols.find(symbol => symbol.name === name)!.address;
	assert.notEqual(linked.layout.header.dataAddress % 16, 0, 'the data section does not start on 16 bytes either');
	assert.deepEqual([address('sound.payload') % 16, address('sound.state') % 16, linked.layout.header.bssAddress % 16], [0, 0, 0]);
});

test('BLua32 linker preserves string literals that resemble obsolete relocation markers', () => {
	const literal = 'exportproto:system__boot';
	const linkedSource = makeSystemObject([
		FUNC,
		instructionAD(Bc.RET0, 0, 1),
	], [literal]);
	const linked = linkSystemBlua32Image(
		linkedSource.object,
		linkedSource.metadata,
		LINK_TARGET_RAM_BYTES, []);
	assert.equal(linked.layout.strings.get(linked.layout.functions[0].kgc[0]), literal);
});

test('BLua32 linker rejects static storage beyond the declared target RAM region', () => {
	const source = makeSystemObject([FUNC, instructionAD(Bc.RET0, 0, 1)]);
	source.object.sections.bss.byteCount = LINK_TARGET_RAM_BYTES + 4;
	assert.throws(
		() => linkSystemBlua32Image(
			source.object,
			source.metadata,
			LINK_TARGET_RAM_BYTES, []),
		/BLua32 static storage exceeds RAM/,
	);
});

test('the system link writes the machine strings at their spec places, and equal text is that record', () => {
	const source = "local parts = { '__ind', 'ex' }\nreturn '__index', parts[1] .. parts[2], 'a BIOS literal'";
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source), [], { entrySource: source, programDomain: 'system' });
	const linked = linkSystemBlua32Image(encodeCompiledProgramObject(compiled), compiled.metadata, LINK_TARGET_RAM_BYTES, []);
	const records = new Map<string, number>();
	for (const [address, value] of linked.layout.strings) records.set(value, address);
	for (let name = 0; name < MachineString.Count; ++name) assert.equal(records.get(MACHINE_STRING_TEXTS[name]), machineString(name));
	const { cpu } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	assert.equal(cpu.run(4096), RunResult.Halted);
	const [literal, built, other] = materializeCpuCompletionValues(cpu);
	assert.equal(literal, valueString(INDEX_KEY), 'a BIOS literal with machine-string bytes is the machine record');
	assert.equal(built, valueString(INDEX_KEY), 'the same text built at run time is the same String');
	assert.equal(valuePayload(other), records.get('a BIOS literal'));
});
