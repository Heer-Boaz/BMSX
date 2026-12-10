import { integerConstant } from '../../toolchain/ts/lua/number';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import type { ProgramCartObjectImage, ProgramGlobalSlotReloc, ProgramObjectImage, ProgramSystemObjectImage } from '../../toolchain/ts/lua/compiler/program_object';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { replaceWithJump, replaceWithMov } from '../../toolchain/ts/lua/compiler/optimizer/values';
import { Bc } from '../../machine/ts/spec/blua32/bytecode';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import type { SourceRange } from '../../toolchain/ts/lua/source_range';
import type {
	ProgramConstant,
	ProgramMetadata,
	ProgramRuntimeSymbols,
	Proto,
} from '../../toolchain/ts/lua/compiler/program';
import { INSTRUCTION_BYTES, instructionAD, instructionAJ, instructionD, instructionOp, readInstructionWord, writeInstructionWord } from '../../machine/ts/spec/blua32/instruction_format';
import {
	CART_ROM_BASE,
	DYNAMIC_RAM_BASE,
	RAM_BASE,
	SYSTEM_BLUA32_IMAGE_ADDRESS,
} from '../../machine/ts/spec/bmsx/memory_map';
import {
	applyBlua32LinkValues,
	linkCartBlua32Image,
	linkSystemBlua32Image,
} from '../../toolchain/ts/rompack/blua32_linker';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueInteger, valueString } from '../../machine/ts/machine/cpu/value';
import { valuePayload } from '../../machine/ts/spec/blua32/value';
import { INDEX_KEY, MACHINE_STRING_TEXTS, MachineString, SYSTEM_BLUA32_FUNCTION_TABLE_ADDRESS, machineString } from '../../machine/ts/spec/blua32/machine_strings';
import { materializeCpuCompletionValues, parseLuaChunk } from '../helpers/cpu_test_harness';
import { createTestSystemCpu, writeTestBlua32Rom } from '../helpers/blua32';
import { LuaBinaryOperator } from '../../toolchain/ts/lua/syntax/ast';

const LINK_TARGET_RAM_BYTES = 0x00400000;

function buildCode(words: readonly number[]): Uint8Array {
	const code = new Uint8Array(words.length * INSTRUCTION_BYTES);
	for (let index = 0; index < words.length; index += 1) {
		writeInstructionWord(code, index, words[index]);
	}
	return code;
}

function makeProto(firstWord: number, wordCount: number): Proto {
	return {
		entryPC: firstWord * INSTRUCTION_BYTES,
		codeLen: wordCount * INSTRUCTION_BYTES,
		numParams: 0,
		isVararg: false,
		maxStack: 2,
		upvalueDescs: [],
		constants: [],
		staticClosure: true,
	};
}

function runtimeSymbols(
	protoIds: string[],
	globalNames: string[] = [],
	systemGlobalNames: string[] = [],
	exportProtoIdBySlot: Record<string, string> = {},
): ProgramRuntimeSymbols {
	return {
		protoIds,
		globalNames,
		systemGlobalNames,
		exportProtoIdBySlot,
		initParticipants: [],
	};
}

function makeMetadata(
	protoIds: string[],
	instructionCount: number,
	globalNames: string[] = [],
	systemGlobalNames: string[] = [],
	exportProtoIdBySlot: Record<string, string> = {},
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
		outerBindingsByProto: protoIds.map(() => []),
		staticScopes: { declarations: [], globals: [], bindingsByProto: protoIds.map(() => []) },
		functionDefinitionsByProto: protoIds.map(() => null),
		lexicalDeclarations: [],
		upvalueBindingsByProto: protoIds.map(() => []),
		globalNames,
		systemGlobalNames,
		exportProtoIdBySlot,
		initParticipants: [],
	};
}

function makeSystemObject(
	words: readonly number[],
	constPool: readonly ProgramConstant[] = [],
	globalSlotRelocs: readonly ProgramGlobalSlotReloc[] = [],
): { object: ProgramSystemObjectImage; metadata: ProgramMetadata } {
	const code = buildCode(words);
	const proto = makeProto(0, words.length);
	proto.constants = constPool.map((_, constIndex) => ({ kind: 'value', constIndex }));
	const metadata = makeMetadata(['entry'], words.length);
	return {
		object: {
			domain: 'system',
			vectors: {
				resetProtoIndex: 0,
				sectionInitProtoIndex: 0,
				irqProtoIndex: 0,
				exceptionProtoIndex: 0,
				initProtoIndex: null,
			},
			sections: {
				text: { code, protos: [proto] },
				rodata: {
					constPool: Array.from(constPool),
					tableTemplates: [],
					moduleProtos: [],
					moduleExports: [],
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
				rodataConstRelocs: [],
				symbols: runtimeSymbols(['entry']),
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
	metadata.outerBindingsByProto = ids.map(() => []);
	metadata.staticScopes = { declarations: [], globals: [], bindingsByProto: ids.map(() => []) };
	metadata.functionDefinitionsByProto = ids.map(() => null);
	metadata.upvalueBindingsByProto = ids.map(() => []);
}

test('a large frame keeps the full live-slot count in its ROM branch record', () => {
	const { object, metadata } = makeSystemObject([
		instructionAJ(Bc.JMPIF, 0, 0), instructionAD(Bc.RET, 0, 0),
	]);
	const proto = object.sections.text.protos[0];
	proto.maxStack = 0x10001;
	proto.slotLimits = [{ wordOffset: 0, liveSlots: 0x10001 }];
	const { layout } = linkSystemBlua32Image(object, metadata, LINK_TARGET_RAM_BYTES, []);
	const view = new DataView(layout.bytes.buffer, layout.bytes.byteOffset, layout.bytes.byteLength);
	const offset = layout.functions[0].upvalueTableAddress - layout.address;
	assert.deepEqual([view.getUint32(offset, true), view.getUint32(offset + 4, true)], [0, 0x10001]);
});

test('BLua32 linker emits one self-describing physical image', () => {
	const { object, metadata } = makeSystemObject([
		instructionAD(Bc.RET, 0, 1),
	], ['literal', integerConstant(3)]);
	object.sections.rodata.moduleProtos.push({ path: 'rooms/castle', protoIndex: 0 });
	object.sections.rodata.bytes = new Uint8Array([1, 2, 3, 4]);
	object.sections.data.bytes = new Uint8Array([5, 6, 7, 8]);
	const loadAddress = SYSTEM_BLUA32_IMAGE_ADDRESS;
	const linked = linkSystemBlua32Image(object, metadata, LINK_TARGET_RAM_BYTES, []);
	const image = linked.layout;

	assert.equal(image.address, loadAddress);
	assert.equal(image.header.imageByteCount, linked.bytes.byteLength);
	assert.equal(image.functions[0].address, image.header.functionTableAddress);
	assert.equal(image.functions[0].codeAddress, image.header.textAddress);
	assert.deepEqual(Array.from(image.rodataBytes), [1, 2, 3, 4]);
	assert.deepEqual(Array.from(image.dataLoadBytes), [5, 6, 7, 8]);
	assert.deepEqual(Array.from(image.textBytes), Array.from(object.sections.text.code));
	assert.deepEqual(image.constants, ['literal', integerConstant(3)]);
	assert.deepEqual(linked.symbols.moduleFunctions, [{
		path: 'rooms/castle',
		address: image.functions[0].address,
	}]);
	assert.equal(linked.startupFunctionAddress, image.functions[0].address);
});

test('BLua32 linker structurally interns word-aligned inline call-site chains', () => {
	const { object, metadata } = makeSystemObject([
		instructionAD(Bc.KSMI, 0, 0),
		instructionAD(Bc.KSMI, 0, 0),
		instructionAD(Bc.LOADNIL, 0, 1),
		instructionAD(Bc.RET, 0, 1),
	]);
	const callRange: SourceRange = {
		path: 'entry.lua',
		start: { line: 3, column: 2 },
		end: { line: 3, column: 12 },
	};
	metadata.debugInlineCallSites = [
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
		LINK_TARGET_RAM_BYTES,
		[],
	);

	assert.deepEqual(linked.symbols.metadata.debugInlineCallSiteChainIds, [1, 1, 0, 0]);
	assert.equal(linked.symbols.metadata.debugInlineCallSiteChains.length, 2);
	assert.deepEqual(linked.symbols.metadata.debugInlineCallSiteChains[0], []);
	assert.deepEqual(linked.symbols.metadata.debugInlineCallSiteChains[1], metadata.debugInlineCallSites[0]);
});

test('compiler vectors become distinct physical BLua32 function addresses', () => {
	const source = 'while true do halt_until_irq end';
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source), [], {
		entrySource: source,
		programDomain: 'system',
	});
	const object = encodeCompiledProgramObject(compiled);
	const linked = linkSystemBlua32Image(object, compiled.metadata, LINK_TARGET_RAM_BYTES, []);
	const addresses = linked.symbols.functionAddresses;
	const irq = linked.layout.functions[object.vectors.irqProtoIndex];
	const irqOps: number[] = [];
	const firstWord = (irq.codeAddress - linked.layout.header.textAddress) / INSTRUCTION_BYTES;
	for (let index = 0; index < irq.codeByteCount / INSTRUCTION_BYTES; index += 1) {
		irqOps.push(instructionOp(readInstructionWord(linked.layout.textBytes, firstWord + index)));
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
	const forward = compileLuaChunkToProgram(parseLuaChunk(entrySource, 'entry.lua'), modules, {
		entrySource,
		optLevel: 3,
		programDomain: 'system',
	});
	const reverse = compileLuaChunkToProgram(parseLuaChunk(entrySource, 'entry.lua'), modules.slice().reverse(), {
		entrySource,
		optLevel: 3,
		programDomain: 'system',
	});
	const forwardImage = linkSystemBlua32Image(
		encodeCompiledProgramObject(forward),
		forward.metadata,
		LINK_TARGET_RAM_BYTES,
		[],
	);
	const reverseImage = linkSystemBlua32Image(
		encodeCompiledProgramObject(reverse),
		reverse.metadata,
		LINK_TARGET_RAM_BYTES,
		[],
	);

	assert.deepEqual(reverseImage.bytes, forwardImage.bytes);
	assert.deepEqual(reverseImage.symbols, forwardImage.symbols);
});

test('compiler isolates firmware vector slots from cartridge vector slots', () => {
	const source = 'function irq(flags) return flags end\nfunction exception() return 1 end\nreturn 0';
	const system = compileLuaChunkToProgram(parseLuaChunk(source, 'system.lua'), [], {
		entrySource: source,
		programDomain: 'system',
	});
	const cart = compileLuaChunkToProgram(parseLuaChunk(source, 'cart.lua'), [], {
		entrySource: source,
		programDomain: 'cart',
	});

	assert.equal(system.metadata.systemGlobalNames.includes('irq'), true);
	assert.equal(system.metadata.globalNames.includes('irq'), false);
	assert.equal(cart.metadata.systemGlobalNames.includes('irq'), false);
	assert.equal(cart.metadata.globalNames.includes('irq'), true);
});

test('optimizer instruction replacement discards obsolete symbolic relocations', () => {
	const moduleLoad: Instruction = {
		op: OpCode.LOADK,
		a: 0,
		b: 0,
		c: 0,
		format: 'ABx',
		rkMask: 0,
		target: null,
		symbolicReloc: { kind: 'module_init', symbol: 'mod__value' },
	};
	replaceWithMov(moduleLoad, 1, 2);
	assert.equal(moduleLoad.symbolicReloc, undefined);

	const exportLoad: Instruction = {
		op: OpCode.LOADK,
		a: 0,
		b: 0,
		c: 0,
		format: 'ABx',
		rkMask: 0,
		target: null,
		symbolicReloc: { kind: 'export_proto', path: 'mod', exportPathKey: 'fn' },
	};
	replaceWithJump(exportLoad, 4);
	assert.equal(exportLoad.symbolicReloc, undefined);
});

test('BLua32 linker resolves local and explicit BIOS-import function constants', () => {
	const system = makeSystemObject([

		instructionAD(Bc.CLOSURE, 0, 0),
		instructionAD(Bc.RET, 0, 1),
		instructionAD(Bc.RET, 0, 1),
	]);
	system.object.sections.text.protos = [
		makeProto(0, 2),
		makeProto(2, 1),
	];
	system.object.sections.text.protos[0].constants = [{ kind: 'proto', protoIndex: 1 }];
	setFunctionIds(system.object, system.metadata, ['system/entry', 'system/export']);
	system.object.link.symbols.exportProtoIdBySlot = { system__boot: 'system/export' };
	system.metadata.exportProtoIdBySlot = { system__boot: 'system/export' };
	system.object.sections.rodata.moduleExports.push({
		path: 'system/boot',
		exportPathKey: '',
		slotName: 'system__boot',
	});
	const linkedSystem = linkSystemBlua32Image(
		system.object,
		system.metadata,
		LINK_TARGET_RAM_BYTES,
		[{
			path: 'system/boot',
			exportPathKey: '',
		}],
	);
	const importedFunctionAddress = linkedSystem.biosImports.functions[0].functionAddress;
	assert.deepEqual(
		linkedSystem.layout.constants[linkedSystem.layout.functions[1].constantBase + instructionD(readInstructionWord(linkedSystem.layout.textBytes, 0))],
		integerConstant(importedFunctionAddress),
	);
	assert.deepEqual(linkedSystem.biosImports.functions, [{
		path: 'system/boot',
		exportPathKey: '',
		functionAddress: importedFunctionAddress,
	}]);

	const cart = makeCartObject([

		instructionAD(Bc.CLOSURE, 0, 0),
		instructionAD(Bc.RET, 0, 1),
	]);
	cart.object.sections.text.protos[0].constants = [{ kind: 'bios_function', importIndex: 0 }];
	const linkedCart = linkCartBlua32Image(
		linkedSystem.biosImports,
		cart.object,
		cart.metadata,
		CART_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
	);
	assert.equal(
		instructionOp(readInstructionWord(linkedCart.layout.textBytes, 0)),
		Bc.CLOSURE,
	);
	assert.deepEqual(
		linkedCart.layout.constants[linkedCart.layout.functions[0].constantBase + instructionD(readInstructionWord(linkedCart.layout.textBytes, 0))],
		integerConstant(importedFunctionAddress),
	);
});

test('system init vector pin follows public BIOS export pins without shifting their ABI', () => {
	const system = makeSystemObject([
		instructionAD(Bc.RET, 0, 1),
		instructionAD(Bc.RET, 0, 1),
		instructionAD(Bc.RET, 0, 1),
		instructionAD(Bc.RET, 0, 1),
	]);
	system.object.sections.text.protos = [
		makeProto(0, 1),
		makeProto(1, 1),
		makeProto(2, 1),
		makeProto(3, 1),
	];
	setFunctionIds(system.object, system.metadata, ['system/entry', 'system/export', 'system/participant', 'system/init']);
	system.object.vectors.initProtoIndex = 3;
	system.object.link.symbols.exportProtoIdBySlot = { system__boot: 'system/export' };
	system.metadata.exportProtoIdBySlot = { system__boot: 'system/export' };
	system.object.link.symbols.initParticipants = [{
		functionId: 'system/participant',
		slotName: '@init:system/participant',
		system: true,
	}];
	system.metadata.initParticipants = system.object.link.symbols.initParticipants;
	system.object.sections.rodata.moduleExports.push({
		path: 'system/boot',
		exportPathKey: '',
		slotName: 'system__boot',
	});
	const linked = linkSystemBlua32Image(
		system.object,
		system.metadata,
		LINK_TARGET_RAM_BYTES,
		[{ path: 'system/boot', exportPathKey: '' }],
	);
	assert.equal(linked.biosImports.functions[0].functionAddress, linked.symbols.functionAddresses[0]);
	assert.equal(linked.layout.header.initFunctionAddress, linked.symbols.functionAddresses[1]);
	assert.equal(linked.symbols.metadata.functionIds[0], 'system/export');
	assert.equal(linked.symbols.metadata.functionIds[1], 'system/init');
});

test('cartridge global operands follow the BIOS slots and append the cart names', () => {
	const system = makeSystemObject([instructionAD(Bc.RET, 0, 1)]);
	system.object.link.symbols = runtimeSymbols(['system'], ['system_private'], ['system_boot']);
	system.metadata = makeMetadata(['system'], 1, ['system_private'], ['system_boot']);
	const linkedSystem = linkSystemBlua32Image(
		system.object,
		system.metadata,
		LINK_TARGET_RAM_BYTES,
		[],
	);

	const cart = makeCartObject([
		instructionAD(Bc.GETGL, 0, 0),
		instructionAD(Bc.GETGL, 1, 1),
		instructionAD(Bc.RET, 0, 1),
	], [], [
		{ wordIndex: 0, kind: 'gl', objectSlot: 0 },
		{ wordIndex: 1, kind: 'gl', objectSlot: 1 },
	]);
	cart.object.link.symbols = runtimeSymbols(['cart'], ['cart_only', 'system_private'], ['cart_boot']);
	cart.metadata = makeMetadata(['cart'], 3, ['cart_only', 'system_private'], ['cart_boot']);
	const linkedCart = linkCartBlua32Image(
		linkedSystem.biosImports,
		cart.object,
		cart.metadata,
		CART_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
	);

	assert.deepEqual(linkedCart.layout.globalNames, ['system_private', 'cart_only']);
	assert.equal(linkedCart.layout.header.globalNameCount, 1, 'the cart lists only the name it appends');
	assert.deepEqual(linkedCart.layout.systemGlobalNames, ['system_boot', 'cart_boot']);
	assert.equal(instructionD(readInstructionWord(linkedCart.layout.textBytes, 0)), 1);
	assert.equal(instructionD(readInstructionWord(linkedCart.layout.textBytes, 1)), 0, 'a BIOS name keeps its slot');
});

test('system and cartridge storage relocations resolve against physical ROM and RAM sections', () => {
	const system = makeSystemObject([instructionAD(Bc.RET, 0, 1)], [0, 0, 0].map(integerConstant));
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
		{ constIndex: 1, kind: 'data_lma_addr', symbolIndex: 0, addend: 0 },
		{ constIndex: 2, kind: 'bss_addr', symbolIndex: 0, addend: 0 },
	];
	const linkedSystem = linkSystemBlua32Image(
		system.object,
		system.metadata,
		LINK_TARGET_RAM_BYTES,
		[],
	);

	const cart = makeCartObject([instructionAD(Bc.RET, 0, 1)], [0, 0, 0].map(integerConstant));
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
		{ constIndex: 1, kind: 'data_lma_addr', symbolIndex: 0, addend: 0 },
		{ constIndex: 2, kind: 'bss_addr', symbolIndex: 0, addend: 4 },
	];
	const linkedCart = linkCartBlua32Image(
		linkedSystem.biosImports,
		cart.object,
		cart.metadata,
		CART_ROM_BASE + 0x200,
		LINK_TARGET_RAM_BYTES,
	);

	assert.deepEqual(linkedSystem.layout.constants, [
		linkedSystem.layout.header.rodataAddress,
		linkedSystem.layout.header.dataLoadAddress,
		DYNAMIC_RAM_BASE + 4,
	].map(integerConstant));
	assert.deepEqual(linkedCart.layout.constants, [
		linkedCart.layout.header.rodataAddress,
		linkedCart.layout.header.dataLoadAddress,
		DYNAMIC_RAM_BASE + 16,
	].map(integerConstant));
	assert.equal(linkedSystem.layout.header.dataAddress, DYNAMIC_RAM_BASE);
	assert.equal(linkedSystem.layout.header.bssAddress, DYNAMIC_RAM_BASE + 4);
	assert.equal(linkedCart.layout.header.dataAddress, DYNAMIC_RAM_BASE + 8);
	assert.equal(linkedCart.layout.header.bssAddress, DYNAMIC_RAM_BASE + 12);
	assert.deepEqual(Array.from(linkedSystem.layout.dataLoadBytes), [1, 0, 0, 0]);
	assert.deepEqual(Array.from(linkedCart.layout.dataLoadBytes), [2, 0, 0, 0]);
});

test('static relocations select section symbol indices even when display labels are equal', () => {
	const system = makeSystemObject([instructionAD(Bc.RET, 0, 1)], new Array(8).fill(integerConstant(0)));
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
		{ constIndex: 2, kind: 'data_lma_addr', symbolIndex: 0, addend: 4 },
		{ constIndex: 3, kind: 'data_lma_addr', symbolIndex: 1, addend: 4 },
		{ constIndex: 4, kind: 'bss_addr', symbolIndex: 0, addend: 4 },
		{ constIndex: 5, kind: 'bss_addr', symbolIndex: 1, addend: 4 },
		{ constIndex: 6, kind: 'rodata_addr', symbolIndex: 0, addend: 4 },
		{ constIndex: 7, kind: 'rodata_addr', symbolIndex: 1, addend: 4 },
	];
	const linked = linkSystemBlua32Image(system.object, system.metadata, LINK_TARGET_RAM_BYTES, []);
	const { dataAddress, dataLoadAddress, bssAddress, rodataAddress } = linked.layout.header;
	assert.deepEqual(linked.layout.constants, [
		dataAddress + 4, dataAddress + 12,
		dataLoadAddress + 4, dataLoadAddress + 12,
		bssAddress + 4, bssAddress + 12,
		rodataAddress + 4, rodataAddress + 12,
	].map(integerConstant));
});

test('late link values update every use without overwriting an unrelated function constant', () => {
	const system = makeSystemObject([
		instructionAD(Bc.LOADK, 0, 0),
		instructionAD(Bc.LOADK, 1, 1),
		instructionAD(Bc.RET, 0, 3),
		instructionAD(Bc.LOADK, 0, 0),
		instructionAD(Bc.RET, 0, 2),
	], [integerConstant(0), integerConstant(73)]);
	const root = makeProto(0, 3), child = makeProto(3, 2);
	root.constants = [{ kind: 'value', constIndex: 1 }, { kind: 'value', constIndex: 0 }];
	child.constants = [{ kind: 'value', constIndex: 0 }];
	system.object.sections.text.protos = [root, child];
	setFunctionIds(system.object, system.metadata, ['entry', 'second']);
	system.object.link.constValueRelocs = [{
		constIndex: 0,
		kind: 'link_value',
		modulePath: 'assets',
		expression: {
			kind: 'binary',
			operator: LuaBinaryOperator.ShiftRight,
			left: { kind: 'export', exportPath: 'font_len', value: integerConstant(6156) },
			right: { kind: 'number', value: integerConstant(2) },
		},
	}];
	const linked = linkSystemBlua32Image(
		system.object,
		system.metadata,
		LINK_TARGET_RAM_BYTES,
		[],
	);
	assert.deepEqual(linked.layout.constants, [73, 1539, 1539].map(integerConstant));
	applyBlua32LinkValues(
		linked,
		'assets',
		new Map([['font_len', 8192]]),
	);
	const { cpu } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	assert.equal(cpu.run(256), RunResult.Halted);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(73), valueInteger(2048)]);
	cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, linked.symbols.functionAddresses[1]);
	assert.equal(cpu.run(256), RunResult.Halted);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(2048)]);
});

test('BLua32 linker publishes the init vector', () => {
	const initialSource = [
		'local captured = 1',
		'local function refresh<init>() marker = (marker or 0) + captured end',
		'refresh()',
		'return marker',
	].join('\n');
	const initialCompiled = compileLuaChunkToProgram(
		parseLuaChunk(initialSource, 'entry.lua'),
		[],
		{ entrySource: initialSource, programDomain: 'system' },
	);
	const initial = linkSystemBlua32Image(
		encodeCompiledProgramObject(initialCompiled),
		initialCompiled.metadata,
		LINK_TARGET_RAM_BYTES,
		[],
	);
	assert.notEqual(initial.layout.header.initFunctionAddress, 0);
	assert.equal(initial.layout.header.initFunctionAddress, initial.symbols.functionAddresses[0]);
});

test('BLua32 linker preserves string literals that resemble obsolete relocation markers', () => {
	const literal = 'exportproto:system__boot';
	const linkedSource = makeSystemObject([
		instructionAD(Bc.RET, 0, 1),
	], [literal]);
	const linked = linkSystemBlua32Image(
		linkedSource.object,
		linkedSource.metadata,
		LINK_TARGET_RAM_BYTES,
		[],
	);
	assert.deepEqual(linked.layout.constants, [literal]);
});

test('BLua32 linker rejects static storage beyond the declared target RAM region', () => {
	const source = makeSystemObject([instructionAD(Bc.RET, 0, 1)]);
	source.object.sections.bss.byteCount = RAM_BASE + LINK_TARGET_RAM_BYTES - DYNAMIC_RAM_BASE + 4;
	assert.throws(
		() => linkSystemBlua32Image(
			source.object,
			source.metadata,
			LINK_TARGET_RAM_BYTES,
			[],
		),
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
	assert.equal(linked.layout.header.functionTableAddress, SYSTEM_BLUA32_FUNCTION_TABLE_ADDRESS);
	const { cpu } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	assert.equal(cpu.run(4096), RunResult.Halted);
	const [literal, built, other] = materializeCpuCompletionValues(cpu);
	assert.equal(literal, valueString(INDEX_KEY), 'a BIOS literal with machine-string bytes is the machine record');
	assert.equal(built, valueString(INDEX_KEY), 'the same text built at run time is the same String');
	assert.equal(valuePayload(other), records.get('a BIOS literal'));
});
