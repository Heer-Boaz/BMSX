import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { PROGRAM_STACK_ROOT_TAG_SHIFT } from '../../toolchain/ts/lua/compiler/program';
import { readBlua32StackMap } from '../../toolchain/ts/rompack/blua32_stack_maps';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { LexicalDeclarationKind } from '../../toolchain/ts/lua/compiler/declaration_kind';
import { LuaSourceCorrespondence } from '../../toolchain/ts/lua/semantic/source_correspondence';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLE32 } from '../../machine/ts/common/endian';
import { hashText } from '../../machine/ts/common/hash';

import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import type {
	ProgramConstValueReloc,
	ProgramCartObjectImage,
	ProgramImageConstReloc,
	ProgramObjectImage,
	ProgramSystemObjectImage,
} from '../../toolchain/ts/lua/compiler/program_object';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { replaceWithJump, replaceWithMov } from '../../toolchain/ts/lua/compiler/optimizer/values';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { CPU_CAUSE_CODE_RESERVED_INSTRUCTION } from '../../machine/ts/spec/blua32/cop0';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import type { SourceRange } from '../../toolchain/ts/lua/source_range';
import type {
	ProgramConstant,
	ProgramMetadata,
	ProgramRuntimeSymbols,
	Proto,
} from '../../toolchain/ts/lua/compiler/program';
import {
	BLUA32_FUNCTION_CODE,
	BLUA32_STACK_MAP_ENTRIES_OFFSET,
	BLUA32_STACK_MAP_ENTRY_SIZE,
	BLUA32_STACK_MAP_PAIR_BIT,
	BLUA32_STACK_MAP_ROOT_LIST_OFFSET,
	BLUA32_FUNCTION_RECORD_SIZE,
	BLUA32_STRING_NEXT_OFFSET,
	BLUA32_STRING_RECORD_HEADER_SIZE,
} from '../../machine/ts/spec/blua32/image_format';
import {
	INSTRUCTION_BYTES,
	RegisterJumpMode,
	instructionBranchTarget,
	instructionBx,
	instructionOpcode,
	readInstructionWord,
	writeInstruction,
} from '../../machine/ts/spec/blua32/instruction_format';
import {
	CART_ROM_BASE,
	DYNAMIC_RAM_BASE,
	RAM_BASE,
	SYSTEM_ROM_BASE,
} from '../../machine/ts/spec/bmsx/memory_map';
import {
	applyBlua32LinkValues,
	linkCartBlua32Image,
	linkSystemBlua32Image,
} from '../../toolchain/ts/rompack/blua32_linker';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import {
	buildBlua32ExecutionRevision,
	relocatedContinuationPc,
} from '../../toolchain/ts/rompack/blua32_revision';
import { blua32RomStrings } from '../../toolchain/ts/rompack/blua32_rom_strings';
import { parseLuaChunk } from '../helpers/cpu_test_harness';
import { compileTestSystemWithHeap, loadHeapServiceTestModules } from '../helpers/heap_service_system';
import { SYSTEM_KERNEL_MODULES } from '../../toolchain/ts/rompack/system';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeTestBlua32Rom } from '../helpers/blua32';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { LuaBinaryOperator } from '../../toolchain/ts/lua/syntax/ast';

type EncodedWord = {
	op: OpCode;
	a: number;
	b: number;
	c: number;
	ext?: number;
};

const NO_SOURCES = new Map<string, string>();
const LINK_TARGET_RAM_BYTES = 0x00400000;

function buildCode(words: ReadonlyArray<EncodedWord>): Uint8Array {
	const code = new Uint8Array(words.length * INSTRUCTION_BYTES);
	for (let index = 0; index < words.length; index += 1) {
		const word = words[index];
		writeInstruction(code, index, word.op, word.a, word.b, word.c, word.ext ?? 0);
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
		resumePointsByProto: protoIds.map(() => []),
		softwareFramesByProto: [],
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
	words: ReadonlyArray<EncodedWord>,
	constPool: readonly ProgramConstant[] = [],
	constRelocs: ReadonlyArray<ProgramImageConstReloc> = [],
): { object: ProgramSystemObjectImage; metadata: ProgramMetadata } {
	const code = buildCode(words);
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
				text: { code, protos: [makeProto(0, words.length)] },
				rodata: {
					constPool: Array.from(constPool),
					moduleProtos: [],
					moduleExports: [],
					recordTypes: [],
					recordImports: [],
					staticModulePaths: [],
					bytes: new Uint8Array(0),
					symbols: [],
				},
				data: { bytes: new Uint8Array(0), symbols: [] },
				bss: { byteCount: 0, symbols: [] },
			},
			link: {
				constRelocs: Array.from(constRelocs),
				constValueRelocs: [],
				rodataConstRelocs: [],
				symbols: runtimeSymbols(['entry']),
			},
		},
		metadata,
	};
}

test('BLua32 links exact safe-point PCs and shares identical root lists', () => {
	const { object, metadata } = makeSystemObject([
		{ op: OpCode.K0, a: 0, b: 0, c: 0 },
		{ op: OpCode.K1, a: 1, b: 0, c: 0 },
		{ op: OpCode.K0, a: 1, b: 0, c: 0 },
		{ op: OpCode.HALT, a: 0, b: 0, c: 0 },
	]);
	const proto = object.sections.text.protos[0];
	proto.maxStack = 4;
	proto.stackMaps = [
		{ pcOffset: 0, roots: [ValueTag.Table << PROGRAM_STACK_ROOT_TAG_SHIFT, BLUA32_STACK_MAP_PAIR_BIT | 2] },
		{ pcOffset: 4, linkLane: 0, lentDelta: -2, roots: [ValueTag.Table << PROGRAM_STACK_ROOT_TAG_SHIFT, BLUA32_STACK_MAP_PAIR_BIT | 2] },
		{ pcOffset: 8, terminal: true, roots: [] },
		{ pcOffset: 12, roots: [ValueTag.String << PROGRAM_STACK_ROOT_TAG_SHIFT], tuples: [{ first: 0, count: 1 }, { first: 2, count: 3 }] },
	];
	const { layout, bytes } = linkSystemBlua32Image(object, metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	const table = layout.functions[0].stackMapAddress - layout.address;
	const firstRootOffset = table + BLUA32_STACK_MAP_ENTRIES_OFFSET + BLUA32_STACK_MAP_ROOT_LIST_OFFSET;
	assert.equal(readLE32(bytes, firstRootOffset), readLE32(bytes, firstRootOffset + BLUA32_STACK_MAP_ENTRY_SIZE));
	assert.deepEqual(readBlua32StackMap(bytes, table, 4), { linkLane: 0, lentDelta: -2, roots: Uint32Array.of(ValueTag.Table << PROGRAM_STACK_ROOT_TAG_SHIFT, BLUA32_STACK_MAP_PAIR_BIT | 2), tuples: [] });
	assert.deepEqual(readBlua32StackMap(bytes, table, 8), { terminal: true, roots: new Uint32Array(), tuples: [] });
	assert.deepEqual(readBlua32StackMap(bytes, table, 12), { roots: Uint32Array.of(ValueTag.String << PROGRAM_STACK_ROOT_TAG_SHIFT), tuples: [{ first: 0, count: 1 }, { first: 2, count: 3 }] });
	assert.equal(readBlua32StackMap(bytes, table, 16), undefined);
});

function makeCartObject(
	words: ReadonlyArray<EncodedWord>,
	constPool: readonly ProgramConstant[] = [],
	constRelocs: ReadonlyArray<ProgramImageConstReloc> = [],
	constValueRelocs: ReadonlyArray<ProgramConstValueReloc> = [],
): { object: ProgramCartObjectImage; metadata: ProgramMetadata } {
	const system = makeSystemObject(words, constPool, constRelocs);
	return {
		object: {
			...system.object,
			domain: 'cart',
			link: {
				...system.object.link,
				constValueRelocs: Array.from(constValueRelocs),
			},
		},
		metadata: system.metadata,
	};
}

for (const wide of [false, true]) test(`BLua32 text relocation links ${wide ? 'WIDE ' : ''}JAL both ways without switching windows`, () => {
	const link = wide ? 70 : 6;
	const prefixWords = Number(wide);
	const linkLow = link & 0x3f, linkHigh = link >>> 6;
	const returnToLink = { op: OpCode.JREG, a: linkLow, b: 0, c: RegisterJumpMode.Jump, ext: linkHigh << 6 };
	const prefix = wide ? [{ op: OpCode.WIDE, a: linkHigh, b: 0, c: 0 }] : [];
	const jal = { op: OpCode.JAL, a: linkLow, b: 0, c: 0 };
	const image = linkRawTestSystemBlua32({
		verifiedControlFlow: true,
		startupFunctionIndex: 1,
		text: buildCode([
			{ op: OpCode.ADD, a: 0, b: 0, c: 0 },
			returnToLink,
			{ op: OpCode.KSMI, a: 0, b: 0, c: 4 },
			...prefix, jal,
			{ op: OpCode.KSMI, a: 1, b: 0, c: 3 },
			...prefix, jal,
			{ op: OpCode.HALT, a: 0, b: 0, c: 0 },
			{ op: OpCode.ADD, a: 0, b: 0, c: 1 },
			returnToLink,
		]),
		functions: [
			{ firstWord: 0, wordCount: 2, maxStack: link + 1 },
			{ firstWord: 2, wordCount: 5 + 2 * prefixWords, maxStack: link + 1 },
			{ firstWord: 7 + 2 * prefixWords, wordCount: 2, maxStack: link + 1 },
		],
		constRelocs: [
			{ wordIndex: 3 + prefixWords, kind: 'jump', protoIndex: 0, wide },
			{ wordIndex: 5 + 2 * prefixWords, kind: 'jump', protoIndex: 2, wide },
		],
	});
	const [earlier, caller, later] = image.image.functions;
	const { textAddress } = image.image.header;
	const first = decodeBlua32InstructionAtPc(image.image.textBytes, textAddress, caller.codeAddress + INSTRUCTION_BYTES);
	const second = decodeBlua32InstructionAtPc(image.image.textBytes, textAddress, caller.codeAddress + (3 + prefixWords) * INSTRUCTION_BYTES);
	assert.deepEqual([first.op, first.a, first.sbx, first.pc + (1 + first.sbx) * INSTRUCTION_BYTES],
		[OpCode.JAL, link, -4 - prefixWords, earlier.codeAddress]);
	assert.deepEqual([second.op, second.a, second.sbx, second.pc + (1 + second.sbx) * INSTRUCTION_BYTES],
		[OpCode.JAL, link, 1, later.codeAddress]);

	const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	const { registerBase, backingAddress } = cpu;
	cpu.run(BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.JAL]);
	assert.equal(cpu.registerBase, registerBase);
	assert.equal(cpu.backingAddress, backingAddress);
	assert.equal(cpu.pc, earlier.codeAddress);
	assert.equal(cpu.registers.readWord(link), first.pc + INSTRUCTION_BYTES);
	cpu.run(BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.JREG] + BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.JAL]);
	assert.equal(cpu.registerBase, registerBase);
	assert.equal(cpu.backingAddress, backingAddress);
	assert.equal(cpu.pc, later.codeAddress);
	assert.equal(cpu.registers.readWord(link), second.pc + INSTRUCTION_BYTES);
	cpu.run(200);
	assert.ok(cpu.isHaltedUntilIrq());
	assert.equal(cpu.registers.readWord(0), 11);
});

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
	metadata.resumePointsByProto = ids.map(() => []);
	metadata.localSlotsByProto = ids.map(() => []);
	metadata.outerBindingsByProto = ids.map(() => []);
	metadata.staticScopes = { declarations: [], globals: [], bindingsByProto: ids.map(() => []) };
	metadata.functionDefinitionsByProto = ids.map(() => null);
	metadata.upvalueBindingsByProto = ids.map(() => []);
}

function decodeBx(code: Uint8Array, wordIndex: number): number {
	const word = readInstructionWord(code, wordIndex);
	const wideWord = readInstructionWord(code, wordIndex - 1);
	return (((wideWord >>> 6) & 0x3f) << 20)
		| ((word >>> 24) << 12)
		| (((word >>> 6) & 0x3f) << 6)
		| (word & 0x3f);
}

test('BLua32 linker emits one self-describing physical image', () => {
	const { object, metadata } = makeSystemObject([
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	], ['literal', integerConstant(3)]);
	object.sections.rodata.moduleProtos.push({ path: 'rooms/castle', protoIndex: 0 });
	object.sections.rodata.bytes = new Uint8Array([1, 2, 3, 4]);
	object.sections.data.bytes = new Uint8Array([5, 6, 7, 8]);
	const loadAddress = SYSTEM_ROM_BASE + 0x100;
	const linked = linkSystemBlua32Image(object, metadata, loadAddress, LINK_TARGET_RAM_BYTES, []);
	const image = linked.layout;

	assert.equal(image.address, loadAddress);
	assert.equal(image.header.imageByteCount, linked.bytes.byteLength);
	assert.equal(image.functions[0].address, image.header.functionTableAddress);
	assert.equal(image.functions[0].codeAddress, image.header.textAddress);
	assert.deepEqual(Array.from(image.rodataBytes.subarray(0, object.sections.rodata.bytes.length)), [1, 2, 3, 4]);
	assert.deepEqual(image.types, []);
	assert.deepEqual(image.contractManifest, []);
	assert.equal(image.header.contractManifestByteCount, 4);
	assert.equal(image.header.contractManifestAddress + image.header.contractManifestByteCount,
		image.header.rodataAddress + image.header.rodataByteCount);
	assert.deepEqual(Array.from(image.dataLoadBytes), [5, 6, 7, 8]);
	assert.deepEqual(Array.from(image.textBytes), Array.from(object.sections.text.code));
	assert.deepEqual(image.constants, ['literal', integerConstant(3)]);
	assert.deepEqual(linked.symbols.moduleFunctions, [{
		path: 'rooms/castle',
		address: image.functions[0].address,
	}]);
	assert.equal(linked.startupFunctionAddress, image.functions[0].address);
});

test('incremental linking places grown immediate tables around the installed String directory', () => {
	const vector = [{ op: OpCode.RET, a: 0, b: 1, c: 0 }];
	const system = makeSystemObject(vector);
	const bios = linkSystemBlua32Image(system.object, system.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	let previous: ReturnType<typeof linkCartBlua32Image> | undefined;
	function link(constPool: ProgramConstant[]) {
		const cart = makeCartObject(vector, constPool);
		cart.object.link.symbols = runtimeSymbols(['system'], ['retained_global']);
		cart.metadata = makeMetadata(['system'], 1, ['retained_global']);
		return previous = linkCartBlua32Image(bios.biosImports, cart.object, cart.metadata, CART_ROM_BASE + 0x100,
			LINK_TARGET_RAM_BYTES, previous && { image: previous.layout, symbols: previous.symbols });
	}

	const initial = link(['installed', integerConstant(1)]);
	const directory = initial.layout.header.stringBucketAddress;
	const count = initial.layout.header.stringBucketCount;
	const installed = new Map(Array.from(blua32RomStrings(initial.layout), ({ address, value }) => [address, value]));
	assert.ok(initial.layout.header.constantTableAddress < directory);
	for (const literals of [[19, 41], [53, 67, 89], [97]]) {
		const constants = ['installed', ...literals.map(integerConstant)];
		const { layout, startupFunctionAddress } = link(constants);
		assert.equal(layout.header.stringBucketAddress, directory);
		assert.equal(layout.header.stringBucketCount, count);
		assert.deepEqual(new Map(Array.from(blua32RomStrings(layout), ({ address, value }) => [address, value])), installed);
		assert.deepEqual(layout.constants, constants);
		assert.deepEqual(layout.globalNames, ['retained_global']);
		assert.equal(startupFunctionAddress, initial.startupFunctionAddress);
		assert.equal(layout.functions[0].codeAddress, layout.header.textAddress);
		if (literals.length > 1) assert.ok(layout.header.constantTableAddress >= directory + count * 4);
		else assert.equal(layout.header.constantTableAddress, initial.layout.header.constantTableAddress);
	}
});

test('incremental linking adds String operands without rehashing installed String records', () => {
	const vector = [{ op: OpCode.RET, a: 0, b: 1, c: 0 }];
	const system = makeSystemObject(vector);
	const bios = linkSystemBlua32Image(system.object, system.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	let previous: ReturnType<typeof linkCartBlua32Image> | undefined;
	function link(constants: string[], globals: string[]) {
		const { object } = makeCartObject(vector, constants);
		object.link.symbols = runtimeSymbols(['system'], globals);
		return previous = linkCartBlua32Image(bios.biosImports, object, makeMetadata(['system'], 1, globals), CART_ROM_BASE + 0x100,
			LINK_TARGET_RAM_BYTES, previous && { image: previous.layout, symbols: previous.symbols });
	}

	const initial = link(['a'], ['c']).layout;
	const count = initial.header.stringBucketCount;
	// These installed records form one chain that the next larger mask would split.
	assert.equal(count, 2);
	assert.equal(hashText('a') & (count - 1), hashText('c') & (count - 1));
	assert.notEqual(hashText('a') & (2 * count - 1), hashText('c') & (2 * count - 1));
	const [head, tail] = Array.from(blua32RomStrings(initial));
	assert.equal(readLE32(initial.bytes, head.address - initial.address + BLUA32_STRING_NEXT_OFFSET), tail.address);

	let installed = initial;
	for (const [constants, globals] of [
		[['e', 'brand-new literal'.repeat(8)], ['c', 'fresh_global']],
		[['fresh literal'], ['c', 'fresh_global', 'next_global']],
	]) {
		const { layout } = link(constants, globals);
		assert.deepEqual(layout.constants, constants);
		assert.deepEqual(layout.globalNames, globals);
		assert.equal(layout.header.stringBucketAddress, installed.header.stringBucketAddress);
		assert.equal(layout.header.stringBucketCount, count);
		const retained = Array.from(blua32RomStrings(installed));
		const records = Array.from(blua32RomStrings(layout));
		const values = new Set([...retained.map(({ value }) => value), ...constants, ...globals]);
		assert.equal(records.length, values.size);
		assert.deepEqual(new Set(records.map(({ value }) => value)), values);
		const directory = layout.header.stringBucketAddress - layout.address;
		const directoryEnd = directory + 4 * count;
		for (const { value, address } of records) {
			const start = address - layout.address;
			assert.ok(start >= directoryEnd || start + BLUA32_STRING_RECORD_HEADER_SIZE + value.length <= directory,
				'record does not overlap its pinned bucket heads');
		}
		for (let bucket = 0; bucket < count; ++bucket) {
			let address = readLE32(layout.bytes, directory + 4 * bucket);
			while (address !== 0) {
				assert.equal(hashText(records.find(record => record.address === address)!.value) & (count - 1), bucket);
				address = readLE32(layout.bytes, address - layout.address + BLUA32_STRING_NEXT_OFFSET);
			}
		}
		for (const { value, address } of retained) {
			assert.equal(records.find(record => record.value === value)!.address, address);
			const start = address - layout.address;
			const end = start + BLUA32_STRING_RECORD_HEADER_SIZE + value.length;
			assert.deepEqual(layout.bytes.subarray(start, end), installed.bytes.subarray(start, end));
		}
		installed = layout;
	}
});

test('BLua32 linker structurally interns word-aligned inline call-site chains', () => {
	const { object, metadata } = makeSystemObject([
		{ op: OpCode.K0, a: 0, b: 0, c: 0 },
		{ op: OpCode.K1, a: 0, b: 0, c: 0 },
		{ op: OpCode.KNIL, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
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
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);

	assert.deepEqual(linked.symbols.metadata.debugInlineCallSiteChainIds, [1, 1, 0, 0]);
	assert.equal(linked.symbols.metadata.debugInlineCallSiteChains.length, 2);
	assert.deepEqual(linked.symbols.metadata.debugInlineCallSiteChains[0], []);
	assert.deepEqual(linked.symbols.metadata.debugInlineCallSiteChains[1], metadata.debugInlineCallSites[0]);
});

test('BLua32 static layout token changes when an equal-sized storage symbol moves', () => {
	const initial = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }]);
	initial.object.sections.data.bytes = new Uint8Array(8);
	initial.object.sections.data.symbols = [
		{ name: 'left', offset: 0, byteCount: 4, alignment: 4 },
		{ name: 'right', offset: 4, byteCount: 4, alignment: 4 },
	];
	const changed = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }]);
	changed.object.sections.data.bytes = new Uint8Array(8);
	changed.object.sections.data.symbols = [
		{ name: 'right', offset: 0, byteCount: 4, alignment: 4 },
		{ name: 'left', offset: 4, byteCount: 4, alignment: 4 },
	];

	const initialImage = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	const changedImage = linkSystemBlua32Image(changed.object, changed.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	assert.notDeepEqual(changedImage.symbols.staticLayoutToken, initialImage.symbols.staticLayoutToken);
});

test('compiler vectors become distinct physical BLua32 function addresses', () => {
	const source = 'while true do halt_until_irq end';
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source), [], {
		entrySource: source,
		programDomain: 'system',
	});
	const object = encodeCompiledProgramObject(compiled);
	const linked = linkSystemBlua32Image(object, compiled.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	const addresses = linked.symbols.functionAddresses;
	const irq = linked.layout.functions[object.vectors.irqProtoIndex];
	const irqOps: OpCode[] = [];
	const firstWord = (irq.codeAddress - linked.layout.header.textAddress) / INSTRUCTION_BYTES;
	for (let index = 0; index < irq.codeByteCount / INSTRUCTION_BYTES; index += 1) {
		irqOps.push(((readInstructionWord(linked.layout.textBytes, firstWord + index) >>> 18) & 0x3f) as OpCode);
	}

	assert.notEqual(object.vectors.irqProtoIndex, object.vectors.sectionInitProtoIndex);
	assert.equal(linked.startupFunctionAddress, addresses[object.vectors.resetProtoIndex]);
	assert.equal(linked.irqFunctionAddress, addresses[object.vectors.irqProtoIndex]);
	assert.equal(linked.exceptionFunctionAddress, addresses[object.vectors.exceptionProtoIndex]);
	assert.deepEqual(linked.symbols.metadata.functionIds, compiled.metadata.protoIds);
	assert.equal(irqOps.at(-1), OpCode.RFE);
	for (const protoIndex of [object.vectors.irqProtoIndex, object.vectors.exceptionProtoIndex]) {
		const points = compiled.metadata.resumePointsByProto[protoIndex];
		assert.equal(points.length, 1, 'generated exception return owns a hidden remap point');
		const point = points[0];
		assert.equal(point.op, OpCode.RFE);
		assert.equal(point.wordOffset * INSTRUCTION_BYTES, compiled.program.protos[protoIndex].codeLen - INSTRUCTION_BYTES);
		assert.deepEqual(point.liveRegisters, []);
		assert.deepEqual(point.uses, []);
		assert.deepEqual(point.defs, []);
		assert.deepEqual(compiled.metadata.statementPointsByProto[protoIndex], [], 'remap point is not a source breakpoint');
	}
});

test('compiler object and physical BLua32 image ignore source registry enumeration order', () => {
	const entrySource = 'return require("alpha").value + require("zeta").value';
	const authored = [
		{ path: 'zeta', source: 'return { value = 7 }' },
		{ path: 'alpha', source: 'return { value = 3 }' },
	].map(module => ({
		path: module.path,
		chunk: parseLuaChunk(module.source, `${module.path}.lua`),
		source: module.source,
	}));
	const modules = [...loadHeapServiceTestModules(), ...authored];
	const forward = compileLuaChunkToProgram(parseLuaChunk(entrySource, 'entry.lua'), modules, {
		entrySource,
		optLevel: 3,
		programDomain: 'system',
		preloadModules: SYSTEM_KERNEL_MODULES,
	});
	const reverse = compileLuaChunkToProgram(parseLuaChunk(entrySource, 'entry.lua'), modules.slice().reverse(), {
		entrySource,
		optLevel: 3,
		programDomain: 'system',
		preloadModules: SYSTEM_KERNEL_MODULES,
	});
	const forwardImage = linkSystemBlua32Image(
		encodeCompiledProgramObject(forward),
		forward.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);
	const reverseImage = linkSystemBlua32Image(
		encodeCompiledProgramObject(reverse),
		reverse.metadata,
		SYSTEM_ROM_BASE + 0x100,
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

test('BLua32 linker resolves local and imported callable values in the constant pool', () => {
	const system = makeSystemObject([
		{ op: OpCode.WIDE, a: 0, b: 0, c: 0 },
		{ op: OpCode.LOADK, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	], [integerConstant(0)]);
	system.object.sections.text.protos = [
		makeProto(0, 3),
		makeProto(3, 1),
	];
	setFunctionIds(system.object, system.metadata, ['system/entry', 'system/export']);
	system.object.link.symbols.exportProtoIdBySlot = { system__boot: 'system/export' };
	system.metadata.exportProtoIdBySlot = { system__boot: 'system/export' };
	system.object.link.constValueRelocs.push({ constIndex: 0, kind: 'code_function', target: { kind: 'proto', protoIndex: 1 } });
	system.object.sections.rodata.moduleExports.push({
		path: 'system/boot',
		exportPathKey: '',
		slotName: 'system__boot',
	});
	const linkedSystem = linkSystemBlua32Image(
		system.object,
		system.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[{
			path: 'system/boot',
			exportPathKey: '',
		}],
	);
	const importedFunctionAddress = linkedSystem.biosImports.functions[0].functionAddress;
	assert.ok((linkedSystem.layout.functions[0].flags & BLUA32_FUNCTION_CODE) !== 0);
	assert.deepEqual(linkedSystem.layout.constants[decodeBx(linkedSystem.layout.textBytes, 1)],
		{ kind: 'code_function', word: importedFunctionAddress });
	assert.deepEqual(linkedSystem.biosImports.functions, [{
		path: 'system/boot',
		exportPathKey: '',
		functionAddress: importedFunctionAddress,
	}]);

	const cart = makeCartObject([
		{ op: OpCode.WIDE, a: 0, b: 0, c: 0 },
		{ op: OpCode.LOADK, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	], [integerConstant(0)], [], [{ constIndex: 0, kind: 'code_function', target: { kind: 'bios_function', importIndex: 0 } }]);
	const linkedCart = linkCartBlua32Image(
		linkedSystem.biosImports,
		cart.object,
		cart.metadata,
		CART_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
	);
	assert.equal(
		(readInstructionWord(linkedCart.layout.textBytes, 1) >>> 18) & 0x3f,
		OpCode.LOADK,
	);
	assert.deepEqual(linkedCart.layout.constants[decodeBx(linkedCart.layout.textBytes, 1)],
		{ kind: 'code_function', word: importedFunctionAddress });
});

test('system init vector pin follows public BIOS export pins without shifting their ABI', () => {
	const system = makeSystemObject([
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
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
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[{ path: 'system/boot', exportPathKey: '' }],
	);
	assert.equal(linked.biosImports.functions[0].functionAddress, linked.symbols.functionAddresses[0]);
	assert.equal(linked.layout.header.initFunctionAddress, linked.symbols.functionAddresses[1]);
	assert.equal(linked.symbols.metadata.functionIds[0], 'system/export');
	assert.equal(linked.symbols.metadata.functionIds[1], 'system/init');
});

test('cartridge global slot constants keep cartridge-owned and baseline-stable slot tables', () => {
	const code = [{ op: OpCode.JMP, a: 0, b: 0, c: 0 }];
	const system = makeSystemObject(code);
	system.object.link.symbols = runtimeSymbols(['system'], ['system_private'], ['system_boot']);
	system.metadata = makeMetadata(['system'], 1, ['system_private'], ['system_boot']);
	const linkedSystem = linkSystemBlua32Image(
		system.object,
		system.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);

	const cart = makeCartObject(code, [0, 0].map(integerConstant), [], [
		{ constIndex: 0, kind: 'global_slot', system: false, objectSlot: 0 },
		{ constIndex: 1, kind: 'global_slot', system: false, objectSlot: 1 },
	]);
	cart.object.link.symbols = runtimeSymbols(['cart'], ['cart_only', 'shared'], ['cart_boot']);
	cart.metadata = makeMetadata(['cart'], 1, ['cart_only', 'shared'], ['cart_boot']);
	const linkedCart = linkCartBlua32Image(
		linkedSystem.biosImports,
		cart.object,
		cart.metadata,
		CART_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
	);

	assert.deepEqual(linkedCart.layout.globalNames, ['cart_only', 'shared']);
	assert.deepEqual(linkedCart.layout.systemGlobalNames, ['cart_boot']);
	assert.deepEqual(linkedCart.layout.constants, [-1, -2].map(integerConstant));

	const revisedCart = makeCartObject(code, [0, 0, 0, 0].map(integerConstant), [], [
		{ constIndex: 0, kind: 'global_slot', system: false, objectSlot: 0 },
		{ constIndex: 1, kind: 'global_slot', system: false, objectSlot: 1 },
		{ constIndex: 2, kind: 'global_slot', system: true, objectSlot: 0 },
		{ constIndex: 3, kind: 'global_slot', system: true, objectSlot: 1 },
	]);
	revisedCart.object.link.symbols = runtimeSymbols(
		['cart'],
		['inserted', 'shared'],
		['new_cart_boot', 'cart_boot'],
	);
	revisedCart.metadata = makeMetadata(
		['cart'],
		1,
		['inserted', 'shared'],
		['new_cart_boot', 'cart_boot'],
	);
	const linkedRevision = linkCartBlua32Image(
		linkedSystem.biosImports,
		revisedCart.object,
		revisedCart.metadata,
		CART_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		{ image: linkedCart.layout, symbols: linkedCart.symbols },
	);

	assert.deepEqual(linkedRevision.layout.globalNames, ['cart_only', 'shared', 'inserted']);
	assert.deepEqual(linkedRevision.layout.systemGlobalNames, ['cart_boot', 'new_cart_boot']);
	assert.deepEqual(linkedRevision.symbols.metadata.globalNames, linkedRevision.layout.globalNames);
	assert.deepEqual(linkedRevision.symbols.metadata.systemGlobalNames, linkedRevision.layout.systemGlobalNames);
	assert.deepEqual(linkedRevision.layout.constants, [-3, -2, -2, -1].map(integerConstant));
});

test('system and cartridge storage relocations resolve against physical ROM and RAM sections', () => {
	const system = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }], [0, 0, 0].map(integerConstant));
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
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);

	const cart = makeCartObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }], [0, 0, 0].map(integerConstant));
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
	const system = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }], new Array(8).fill(integerConstant(0)));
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
	const linked = linkSystemBlua32Image(system.object, system.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	const { dataAddress, dataLoadAddress, bssAddress, rodataAddress } = linked.layout.header;
	assert.deepEqual(linked.layout.constants, [
		dataAddress + 4, dataAddress + 12,
		dataLoadAddress + 4, dataLoadAddress + 12,
		bssAddress + 4, bssAddress + 12,
		rodataAddress + 4, rodataAddress + 12,
	].map(integerConstant));
});

test('BLua32 linker evaluates composite link-value expressions at initial and final layout', () => {
	const system = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }], [integerConstant(0)]);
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
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);
	assert.deepEqual(linked.layout.constants[0], integerConstant(1539));
	applyBlua32LinkValues(
		linked,
		system.object.link.constValueRelocs,
		'assets',
		new Map([['font_len', 8192]]),
	);
	assert.deepEqual(linked.layout.constants[0], integerConstant(2048));
});

test('a boxed link value changes its software tag together with its relocated payload', () => {
	const { object, metadata } = makeSystemObject([{ op: OpCode.HALT, a: 0, b: 0, c: 0 }], [integerConstant(0), integerConstant(0)]);
	object.link.constValueRelocs = [{
		kind: 'link_value', constIndex: 0, tagConstIndex: 1, modulePath: 'assets',
		expression: { kind: 'export', exportPath: 'scale', value: { kind: 'float', word: 0x3fc00000 } },
	}];
	const linked = linkSystemBlua32Image(object, metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	assert.deepEqual(linked.layout.constants.slice(0, 2), [{ kind: 'float', word: 0x3fc00000 }, integerConstant(ValueTag.Float)]);
	applyBlua32LinkValues(linked, object.link.constValueRelocs, 'assets', new Map([['scale', 7]]));
	assert.deepEqual(linked.layout.constants.slice(0, 2), [integerConstant(7), integerConstant(ValueTag.Integer)]);
});

test('BLua32 hot revision maps unchanged physical function code one word at a time', () => {
	const initial = makeSystemObject([
		{ op: OpCode.K0, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	]);
	const previous = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	const fresh = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	const revision = buildBlua32ExecutionRevision(
		previous.layout,
		previous.symbols,
		NO_SOURCES,
		fresh,
		NO_SOURCES,
	);

	assert.equal(revision.functionAddresses[0], fresh.symbols.functionAddresses[0]);
	assert.deepEqual(Array.from(revision.pcAddresses), [
		fresh.layout.functions[0].codeAddress,
		fresh.layout.functions[0].codeAddress + INSTRUCTION_BYTES,
	]);
});

test('BLua32 hot revision relocates a continuation at its WIDE prefix, not its opcode suffix', () => {
	const range: SourceRange = {
		path: 'entry',
		start: { line: 1, column: 1 },
		end: { line: 1, column: 7 },
	};
	const previousObject = makeSystemObject([
		{ op: OpCode.WIDE, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	]);
	previousObject.metadata.debugRanges = [range, range];
	previousObject.metadata.resumePointsByProto = [[{
		wordOffset: 0,
		range,
		op: OpCode.RET,
		liveRegisters: [],
		uses: [],
		defs: [],
		inlineCallSites: [],
	}]];
	const previous = linkSystemBlua32Image(
		previousObject.object,
		previousObject.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);

	const freshObject = makeSystemObject([
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	]);
	freshObject.metadata.debugRanges = [range];
	freshObject.metadata.resumePointsByProto = [[{
		wordOffset: 0,
		range,
		op: OpCode.RET,
		liveRegisters: [],
		uses: [],
		defs: [],
		inlineCallSites: [],
	}]];
	const fresh = linkSystemBlua32Image(
		freshObject.object,
		freshObject.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
		{ image: previous.layout, symbols: previous.symbols },
	);
	const revision = buildBlua32ExecutionRevision(
		previous.layout,
		previous.symbols,
		new Map([['entry', 'return']]),
		fresh,
		new Map([['entry', 'return']]),
	);

	assert.equal(
		relocatedContinuationPc(
			revision,
			previous.layout,
			previous.layout.functions[0].codeAddress,
		),
		fresh.layout.functions[0].codeAddress,
	);
});

test('BLua32 hot revision translates unchanged suffix sequence points into changed physical text', () => {
	const firstRange: SourceRange = { path: 'entry', start: { line: 1, column: 1 }, end: { line: 1, column: 5 } };
	const oldResumeRange: SourceRange = { path: 'entry', start: { line: 2, column: 1 }, end: { line: 2, column: 6 } };
	const initial = makeSystemObject([
		{ op: OpCode.K0, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	]);
	initial.metadata.debugRanges = [firstRange, oldResumeRange];
	initial.metadata.resumePointsByProto = [[
		{ wordOffset: 0, range: firstRange, op: OpCode.K0, liveRegisters: [], uses: [], defs: [0], inlineCallSites: [] },
		{ wordOffset: 1, range: oldResumeRange, op: OpCode.RET, liveRegisters: [0], uses: [0], defs: [], inlineCallSites: [] },
	]];
	const previous = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);

	const freshRange: SourceRange = { path: 'entry', start: { line: 3, column: 1 }, end: { line: 3, column: 6 } };
	const changed = makeSystemObject([
		{ op: OpCode.K0, a: 0, b: 0, c: 0 },
		{ op: OpCode.K1, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	]);
	changed.metadata.debugRanges = [
		firstRange,
		{ path: 'entry', start: { line: 2, column: 1 }, end: { line: 2, column: 8 } },
		freshRange,
	];
	changed.metadata.resumePointsByProto = [[
		{ wordOffset: 0, range: firstRange, op: OpCode.K0, liveRegisters: [], uses: [], defs: [0], inlineCallSites: [] },
		{ wordOffset: 2, range: freshRange, op: OpCode.RET, liveRegisters: [0], uses: [0], defs: [], inlineCallSites: [] },
	]];
	const linked = linkSystemBlua32Image(
		changed.object,
		changed.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
		{ image: previous.layout, symbols: previous.symbols },
	);
	const revision = buildBlua32ExecutionRevision(
		previous.layout,
		previous.symbols,
		new Map([['entry', 'first()\nresume()\n']]),
		linked,
		new Map([['entry', 'first()\ninserted()\nresume()\n']]),
	);

	assert.equal(revision.pcAddresses[0], linked.layout.functions[0].codeAddress);
	assert.equal(
		revision.pcAddresses[1],
		linked.layout.functions[0].codeAddress + 2 * INSTRUCTION_BYTES,
	);
});

test('BLua32 hot revision keeps distinct inlined call-site continuations distinct', () => {
	const initialSource = [
		'local transform<const> = function(value)',
		'\tlocal shifted<const> = value << 1',
		'\treturn shifted ~ 3',
		'end',
		'local run<const> = function(seed, ...)',
		'\tlocal value = seed',
		'\tlocal round = 0',
		'\twhile round < 2 do',
		'\t\tvalue = transform(value)',
		'\t\tvalue = transform(value)',
		'\t\tround = round + 1',
		'\tend',
		'\treturn value',
		'end',
		'return run(7)',
	].join('\n');
	const compile = (source: string) => compileLuaChunkToProgram(
		parseLuaChunk(source, 'entry.lua'),
		[],
		{ entrySource: source, programDomain: 'system', optLevel: 3 },
	);
	const initialCompiled = compile(initialSource);
	const previous = linkSystemBlua32Image(
		encodeCompiledProgramObject(initialCompiled),
		initialCompiled.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);

	const freshSource = [
		'local transform<const> = function(value)',
		'\tlocal shifted<const> = value << 1',
		'\treturn shifted ~ 3',
		'end',
		'local run<const> = function(seed, ...)',
		'\tlocal value = seed',
		'\tlocal round = 0',
		'\tvalue = transform(value)',
		'\twhile round < 2 do',
		'\t\tvalue = transform(value)',
		'\t\tvalue = transform(value)',
		'\t\tround = round + 1',
		'\tend',
		'\treturn value',
		'end',
		'return run(7)',
	].join('\n');
	const freshCompiled = compile(freshSource);
	const fresh = linkSystemBlua32Image(
		encodeCompiledProgramObject(freshCompiled),
		freshCompiled.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
		{ image: previous.layout, symbols: previous.symbols },
	);
	const revision = buildBlua32ExecutionRevision(
		previous.layout,
		previous.symbols,
		new Map([['entry.lua', initialSource]]),
		fresh,
		new Map([['entry.lua', freshSource]]),
	);

	const runFunctionId = initialCompiled.metadata.protoIds.find(id => id.endsWith('/local:run'))!;
	const previousFunctionIndex = previous.symbols.metadata.functionIds.indexOf(runFunctionId);
	const freshFunctionIndex = fresh.symbols.metadata.functionIds.indexOf(runFunctionId);
	const previousPoints = previous.symbols.metadata.resumePointsByFunction[previousFunctionIndex];
	const freshPoints = fresh.symbols.metadata.resumePointsByFunction[freshFunctionIndex];
	const firstInlinePoint = previousPoints.find(point =>
		point.inlineCallSites.length === 1
		&& point.inlineCallSites[0].callRange.start.line === 9
		&& point.range.start.line === 3
	)!;
	const secondInlinePoint = previousPoints.find(point =>
		point.inlineCallSites.length === 1
		&& point.inlineCallSites[0].callRange.start.line === 10
		&& point.range.start.line === firstInlinePoint.range.start.line
	)!;
	const firstFreshPoint = freshPoints.find(point =>
		point.inlineCallSites.length === 1
		&& point.inlineCallSites[0].callRange.start.line === 10
		&& point.range.start.line === firstInlinePoint.range.start.line
	)!;
	const secondFreshPoint = freshPoints.find(point =>
		point.inlineCallSites.length === 1
		&& point.inlineCallSites[0].callRange.start.line === 11
		&& point.range.start.line === secondInlinePoint.range.start.line
	)!;
	const previousFunction = previous.layout.functions[previousFunctionIndex];
	const freshFunction = fresh.layout.functions[freshFunctionIndex];
	const relocatedPointPc = (point: typeof firstInlinePoint): number => revision.pcAddresses[
		(previousFunction.codeAddress
			+ point.wordOffset * INSTRUCTION_BYTES
			- previous.layout.header.textAddress) / INSTRUCTION_BYTES
	];

	assert.equal(
		relocatedPointPc(firstInlinePoint),
		freshFunction.codeAddress + firstFreshPoint.wordOffset * INSTRUCTION_BYTES,
	);
	assert.equal(
		relocatedPointPc(secondInlinePoint),
		freshFunction.codeAddress + secondFreshPoint.wordOffset * INSTRUCTION_BYTES,
	);
	assert.notEqual(relocatedPointPc(firstInlinePoint), relocatedPointPc(secondInlinePoint));
});

test('BLua32 hot revision leaves a sequence point crossing an edit unmapped', () => {
	const oldRange: SourceRange = { path: 'entry', start: { line: 1, column: 1 }, end: { line: 3, column: 4 } };
	const initial = makeSystemObject([
		{ op: OpCode.K0, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	]);
	initial.metadata.debugRanges = [oldRange, oldRange];
	initial.metadata.resumePointsByProto = [[
		{ wordOffset: 0, range: oldRange, op: OpCode.K0, liveRegisters: [], uses: [], defs: [0], inlineCallSites: [] },
	]];
	const previous = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);

	const freshRange: SourceRange = { path: 'entry', start: { line: 1, column: 1 }, end: { line: 4, column: 4 } };
	const changed = makeSystemObject([
		{ op: OpCode.K0, a: 0, b: 0, c: 0 },
		{ op: OpCode.K1, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	]);
	changed.metadata.debugRanges = [freshRange, freshRange, freshRange];
	changed.metadata.resumePointsByProto = [[
		{ wordOffset: 0, range: freshRange, op: OpCode.K0, liveRegisters: [], uses: [], defs: [0], inlineCallSites: [] },
	]];
	const linked = linkSystemBlua32Image(changed.object, changed.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	const revision = buildBlua32ExecutionRevision(
		previous.layout,
		previous.symbols,
		new Map([['entry', 'do\nbody()\nend']]),
		linked,
		new Map([['entry', 'do\ninserted()\nbody()\nend']]),
	);

	assert.equal(revision.pcAddresses[0], -1);
});

test('BLua32 hot revision rejects captured-upvalue layout changes', () => {
	const initial = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }]);
	initial.object.sections.text.protos[0].upvalueDescs = [{ inStack: true, index: 0 }];
	const definition: SourceRange = { path: 'entry', start: { line: 1, column: 7 }, end: { line: 1, column: 11 } };
	initial.metadata.lexicalDeclarations = [{ kind: LexicalDeclarationKind.Local, isConst: false, functionId: 'parent', name: 'state', definition }];
	initial.metadata.upvalueBindingsByProto = [[0]];
	const previous = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);

	const changed = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }]);
	changed.object.sections.text.protos[0].upvalueDescs = [{ inStack: true, index: 1 }];
	changed.metadata.lexicalDeclarations = [{ kind: LexicalDeclarationKind.Local, isConst: false, functionId: 'parent', name: 'replacement', definition }];
	changed.metadata.upvalueBindingsByProto = [[0]];
	const linked = linkSystemBlua32Image(
		changed.object,
		changed.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
		{ image: previous.layout, symbols: previous.symbols },
	);

	assert.throws(
		() => buildBlua32ExecutionRevision(
			previous.layout,
			previous.symbols,
			NO_SOURCES,
			linked,
			NO_SOURCES,
		),
		/Hot resume cannot change closure identity for 'entry'/,
	);
});

test('BLua32 hot revision rejects a changed static storage layout', () => {
	const initial = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }]);
	const previous = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	const changed = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }]);
	changed.object.sections.bss.byteCount = 4;
	const linked = linkSystemBlua32Image(changed.object, changed.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);

	assert.throws(
		() => buildBlua32ExecutionRevision(
			previous.layout,
			previous.symbols,
			NO_SOURCES,
			linked,
			NO_SOURCES,
		),
		/Hot resume cannot change the static storage layout/,
	);
});

test('BLua32 hot revision preserves removed function records without a resumable source site', () => {
	const initial = makeSystemObject([
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	]);
	initial.object.sections.text.protos = [makeProto(0, 1), makeProto(1, 1)];
	setFunctionIds(initial.object, initial.metadata, ['entry', 'removed']);
	const previous = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	const changed = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }]);
	const linked = linkSystemBlua32Image(
		changed.object,
		changed.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
		{ image: previous.layout, symbols: previous.symbols },
	);
	const revision = buildBlua32ExecutionRevision(
		previous.layout,
		previous.symbols,
		NO_SOURCES,
		linked,
		NO_SOURCES,
	);

	assert.equal(revision.functionAddresses[1], linked.symbols.functionAddresses[1]);
	assert.equal(revision.pcAddresses[1], -1);
	assert.equal(linked.symbols.metadata.debugRanges.length, 3);
	assert.deepEqual(linked.symbols.metadata.debugInlineCallSiteChainIds, [0, 0, 0]);

	const romBytes = writeTestBlua32Rom(linked);
	const retired = linked.layout.functions[1];
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu({ romBytes }, backend);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, linked.symbols.functionAddresses[1], retired.codeAddress);
		cpu.run(BASE_CYCLES[OpCode.MOV]);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
		assert.equal(cpu.readEpcWord(), retired.codeAddress);
	}
});

test('BLua32 relinks live and tombstoned captures from their own declaration generations', () => {
	const sources = [
		'local old = 10\nfunction removed() return old end',
		'local value = 20\nfunction fresh() return value end',
		'local unused = 0\n\nlocal value = 30\nfunction fresh() return value end',
	];
	const compile = (source: string) => compileLuaChunkToProgram(
		parseLuaChunk(source, 'entry'), [], { entrySource: source, programDomain: 'system', optLevel: 3 },
	);
	const initial = compile(sources[0]);
	let linked = linkSystemBlua32Image(
		encodeCompiledProgramObject(initial), initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, [],
	);
	const oldLocal = linked.symbols.metadata.lexicalDeclarations[0];
	const removedId = linked.symbols.metadata.functionIds.find(id => id.endsWith('/decl:removed'))!;
	for (const source of sources.slice(1)) {
		const compiled = compile(source);
		const previous = linked;
		linked = linkSystemBlua32Image(
			encodeCompiledProgramObject(compiled), compiled.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, [],
			{ image: previous.layout, symbols: previous.symbols },
		);
		const metadata = linked.symbols.metadata;
		const removedIndex = metadata.functionIds.indexOf(removedId);
		const freshIndex = metadata.functionIds.findIndex(id => id.endsWith('/decl:fresh'));
		assert.notEqual(removedIndex, -1);
		assert.notEqual(freshIndex, -1);
		const oldBinding = metadata.upvalueBindingsByFunction[removedIndex][0];
		const freshBinding = metadata.upvalueBindingsByFunction[freshIndex][0];
		assert.notEqual(oldBinding, freshBinding);
		assert.equal(metadata.lexicalDeclarations.length, compiled.metadata.lexicalDeclarations.length + 1);
		assert.deepEqual(metadata.lexicalDeclarations[oldBinding], { ...oldLocal, definition: null });
		assert.deepEqual(metadata.lexicalDeclarations[freshBinding], compiled.metadata.lexicalDeclarations[0]);
		assert.equal(metadata.lexicalDeclarations[oldBinding].functionId, metadata.lexicalDeclarations[freshBinding].functionId);
		assert.equal(metadata.localSlotsByFunction[removedIndex].length, 0);
		assert.deepEqual(metadata.outerBindingsByFunction[removedIndex], [], 'removed functions have no current capture scope');
		assert.equal(metadata.outerBindingsByFunction[freshIndex][0].declarationIndex, freshBinding);
		assert.deepEqual(metadata.outerBindingsByFunction[freshIndex][0].location, { inStack: false, index: 0 });
	}
	assert.equal(linked.symbols.metadata.lexicalDeclarations.find(local => local.name === 'value')!.definition!.start.line, 3);
});

test('BLua32 capture-table reindexing is not a closure identity change', () => {
	const range: SourceRange = { path: 'entry', start: { line: 1, column: 7 }, end: { line: 1, column: 11 } };
	const declarationSources = new Map([['entry', 'local state = 0']]);
	const local = { kind: LexicalDeclarationKind.Local, isConst: false, functionId: 'parent', name: 'state', definition: range };
	const initial = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }]);
	initial.object.sections.text.protos[0].upvalueDescs = [{ inStack: true, index: 0 }];
	initial.metadata.lexicalDeclarations = [local];
	initial.metadata.upvalueBindingsByProto = [[0]];
	const previous = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	const changed = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }]);
	changed.object.sections.text.protos[0].upvalueDescs = [{ inStack: true, index: 0 }];
	changed.metadata.lexicalDeclarations = [{ ...local, name: 'unreferenced' }, local];
	changed.metadata.upvalueBindingsByProto = [[1]];
	const linked = linkSystemBlua32Image(changed.object, changed.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	assert.deepEqual(linked.symbols.metadata.lexicalDeclarations, [local]);
	assert.doesNotThrow(() => buildBlua32ExecutionRevision(previous.layout, previous.symbols, declarationSources, linked, declarationSources));

	changed.metadata.lexicalDeclarations = [{ ...local, functionId: 'anotherParent' }];
	changed.metadata.upvalueBindingsByProto = [[0]];
	const replaced = linkSystemBlua32Image(changed.object, changed.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);
	assert.throws(
		() => buildBlua32ExecutionRevision(previous.layout, previous.symbols, declarationSources, replaced, declarationSources),
		/Hot resume cannot change closure identity/,
	);
});

test('BLua32 provenance does not admit a compacted closure over existing live cells', () => {
	const before = 'local first = {}\nlocal second = {}\nfunction gather() return { first, second } end';
	const after = before.replace('{ first, second }', '{ second }');
	const compile = (source: string) => compileTestSystemWithHeap(
		parseLuaChunk(source, 'entry'), [], { entrySource: source, programDomain: 'system', optLevel: 3 },
	);
	const initial = compile(before);
	const previous = linkSystemBlua32Image(
		encodeCompiledProgramObject(initial), initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, [],
	);
	const changed = compile(after);
	const linked = linkSystemBlua32Image(
		encodeCompiledProgramObject(changed), changed.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, [],
		{ image: previous.layout, symbols: previous.symbols },
	);
	const functionIndex = previous.symbols.metadata.functionIds.findIndex(id => id.endsWith('/decl:gather'));
	assert.notEqual(functionIndex, -1);
	assert.equal(previous.layout.functions[functionIndex].upvalues.length, 2);
	assert.equal(linked.layout.functions[functionIndex].upvalues.length, 1);
	assert.throws(
		() => buildBlua32ExecutionRevision(
			previous.layout, previous.symbols, new Map([['entry', before]]), linked, new Map([['entry', after]]),
		),
		/Hot resume cannot change closure identity for 'module:entry\/entry\/decl:gather'/,
	);
});

test('BLua32 Hot Resume rejects a static-closure identity change at a stable function address', () => {
	const initial = makeSystemObject([
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	]);
	initial.object.sections.text.protos = [makeProto(0, 1), makeProto(1, 1)];
	initial.object.sections.text.protos[1].staticClosure = false;
	setFunctionIds(initial.object, initial.metadata, ['entry', 'target']);
	const previous = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);

	const changed = makeSystemObject([
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	]);
	changed.object.sections.text.protos = [makeProto(0, 1), makeProto(1, 1)];
	setFunctionIds(changed.object, changed.metadata, ['entry', 'target']);
	const linked = linkSystemBlua32Image(
		changed.object,
		changed.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
		{ image: previous.layout, symbols: previous.symbols },
	);

	assert.equal(linked.symbols.functionAddresses[1], previous.symbols.functionAddresses[1]);
	assert.throws(
		() => buildBlua32ExecutionRevision(
			previous.layout,
			previous.symbols,
			NO_SOURCES,
			linked,
			NO_SOURCES,
		),
		/Hot resume cannot change closure identity for 'target'/,
	);
});

test('BLua32 Hot Resume preserves function-record addresses across reorder, removal, and reinsertion', () => {
	const declarationSources = new Map([['entry', 'local captured<const> = 0']]);
	const initial = makeSystemObject([
		{ op: OpCode.WIDE, a: 0, b: 0, c: 0 },
		{ op: OpCode.LOADK, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	], [integerConstant(0)]);
	initial.object.link.constValueRelocs.push({ constIndex: 0, kind: 'code_function', target: { kind: 'proto', protoIndex: 2 } });
	initial.object.sections.text.protos = [
		makeProto(0, 3),
		makeProto(3, 1),
		makeProto(4, 1),
	];
	initial.object.sections.text.protos[1].staticClosure = false;
	initial.object.sections.text.protos[1].upvalueDescs = [{ inStack: true, index: 0 }];
	setFunctionIds(
		initial.object,
		initial.metadata,
		['entry', 'middle', 'tail'],
		['entryName', 'middleName', 'tailName'],
	);
	const definition: SourceRange = { path: 'entry', start: { line: 1, column: 7 }, end: { line: 1, column: 14 } };
	initial.metadata.lexicalDeclarations = [{ kind: LexicalDeclarationKind.Local, isConst: true, functionId: 'entry', name: 'captured', definition }];
	initial.metadata.upvalueBindingsByProto = [[], [0], []];
	const previous = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);

	const changed = makeSystemObject([
		{ op: OpCode.WIDE, a: 0, b: 0, c: 0 },
		{ op: OpCode.LOADK, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	], [integerConstant(0)]);
	changed.object.link.constValueRelocs.push({ constIndex: 0, kind: 'code_function', target: { kind: 'proto', protoIndex: 1 } });
	changed.object.sections.text.protos = [
		makeProto(0, 3),
		makeProto(3, 1),
		makeProto(4, 1),
	];
	setFunctionIds(
		changed.object,
		changed.metadata,
		['entry', 'tail', 'new'],
		['entryName', 'tailName', 'newName'],
	);
	const linked = linkSystemBlua32Image(
		changed.object,
		changed.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
		{ image: previous.layout, symbols: previous.symbols, captureSources: new LuaSourceCorrespondence(declarationSources, declarationSources) },
	);

	assert.deepEqual(linked.symbols.metadata.functionIds, ['entry', 'middle', 'tail', 'new']);
	assert.deepEqual(linked.symbols.metadata.functionDisplayNames, ['entryName', 'middleName', 'tailName', 'newName']);
	assert.deepEqual(
		linked.symbols.functionAddresses.slice(0, 3),
		previous.symbols.functionAddresses,
	);
	assert.equal(
		linked.symbols.functionAddresses[3],
		previous.symbols.functionAddresses[2] + BLUA32_FUNCTION_RECORD_SIZE,
	);
	assert.deepEqual(linked.layout.constants[decodeBx(linked.layout.textBytes, 1)],
		{ kind: 'code_function', word: linked.symbols.functionAddresses[2] });
	assert.equal(linked.layout.functions[1].staticClosure, false);
	assert.deepEqual(linked.layout.functions[1].upvalues, [{ inStack: true, index: 0 }]);
	assert.deepEqual(linked.symbols.metadata.upvalueBindingsByFunction[1], [0]);
	assert.deepEqual(linked.symbols.metadata.lexicalDeclarations, initial.metadata.lexicalDeclarations);
	const retired = linked.layout.functions[1];
	assert.equal(retired.codeByteCount, 2 * INSTRUCTION_BYTES);
	const trap = (retired.codeAddress - linked.layout.header.textAddress) / INSTRUCTION_BYTES;
	assert.equal(instructionOpcode(readInstructionWord(linked.layout.textBytes, trap)), OpCode.MOV);
	const jump = readInstructionWord(linked.layout.textBytes, trap + 1);
	assert.equal(instructionOpcode(jump), OpCode.JMP);
	assert.equal(instructionBranchTarget(retired.codeAddress + INSTRUCTION_BYTES, 1, instructionBx(jump, 0)), retired.codeAddress);

	const removalRevision = buildBlua32ExecutionRevision(
		previous.layout,
		previous.symbols,
		declarationSources,
		linked,
		declarationSources,
	);
	assert.deepEqual(
		Array.from(removalRevision.functionAddresses),
		previous.symbols.functionAddresses,
	);
	assert.equal(
		removalRevision.pcAddresses[
			(previous.layout.functions[1].codeAddress - previous.layout.header.textAddress) / INSTRUCTION_BYTES
		],
		-1,
	);

	const reinserted = makeSystemObject([
		{ op: OpCode.WIDE, a: 0, b: 0, c: 0 },
		{ op: OpCode.LOADK, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	], [integerConstant(0)]);
	reinserted.object.link.constValueRelocs.push({ constIndex: 0, kind: 'code_function', target: { kind: 'proto', protoIndex: 2 } });
	reinserted.object.sections.text.protos = [
		makeProto(0, 3),
		makeProto(3, 1),
		makeProto(4, 1),
		makeProto(5, 1),
	];
	reinserted.object.sections.text.protos[1].staticClosure = false;
	reinserted.object.sections.text.protos[1].upvalueDescs = [{ inStack: true, index: 0 }];
	setFunctionIds(
		reinserted.object,
		reinserted.metadata,
		['entry', 'middle', 'tail', 'new'],
		['entryName', 'middleName', 'tailName', 'newName'],
	);
	reinserted.metadata.lexicalDeclarations = initial.metadata.lexicalDeclarations;
	reinserted.metadata.upvalueBindingsByProto = [[], [0], [], []];
	const restored = linkSystemBlua32Image(
		reinserted.object,
		reinserted.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
		{ image: linked.layout, symbols: linked.symbols, captureSources: new LuaSourceCorrespondence(declarationSources, declarationSources) },
	);

	assert.deepEqual(restored.symbols.metadata.functionIds, ['entry', 'middle', 'tail', 'new']);
	assert.deepEqual(restored.symbols.metadata.functionDisplayNames, ['entryName', 'middleName', 'tailName', 'newName']);
	assert.deepEqual(restored.symbols.functionAddresses, linked.symbols.functionAddresses);
	assert.doesNotThrow(() => buildBlua32ExecutionRevision(
		linked.layout,
		linked.symbols,
		declarationSources,
		restored,
		declarationSources,
	));
});

test('BLua32 linker pins the init vector across body-only revisions', () => {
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
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);
	assert.notEqual(initial.layout.header.initFunctionAddress, 0);
	assert.equal(initial.layout.header.initFunctionAddress, initial.symbols.functionAddresses[0]);

	const changedSource = [
		'',
		'local captured = 1',
		'local function refresh<init>()',
		'\tmarker = (marker or 0) + captured + 1',
		'end',
		'refresh()',
		'return marker',
	].join('\n');
	const changedCompiled = compileLuaChunkToProgram(
		parseLuaChunk(changedSource, 'entry.lua'),
		[],
		{ entrySource: changedSource, programDomain: 'system' },
	);
	const changed = linkSystemBlua32Image(
		encodeCompiledProgramObject(changedCompiled),
		changedCompiled.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
		{ image: initial.layout, symbols: initial.symbols },
	);
	assert.equal(changed.layout.header.initFunctionAddress, initial.layout.header.initFunctionAddress);
	assert.deepEqual(changed.symbols.initParticipants, initial.symbols.initParticipants);
	assert.deepEqual(changed.symbols.staticLayoutToken, initial.symbols.staticLayoutToken);
});

test('BLua32 static layout rejects init participant add, remove, and reorder', () => {
	const compile = (source: string) => compileLuaChunkToProgram(
		parseLuaChunk(source, 'entry.lua'),
		[],
		{ entrySource: source, programDomain: 'system' },
	);
	const initialSource = [
		'local function first<init>() end',
		'local function second<init>() end',
		'return 0',
	].join('\n');
	const initialCompiled = compile(initialSource);
	const initial = linkSystemBlua32Image(
		encodeCompiledProgramObject(initialCompiled),
		initialCompiled.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);
	for (const changedSource of [
		'local function first<init>() end\nreturn 0',
		'local function first<init>() end\nlocal function added<init>() end\nlocal function second<init>() end\nreturn 0',
		'local function second<init>() end\nlocal function first<init>() end\nreturn 0',
	]) {
		const changedCompiled = compile(changedSource);
		const changed = linkSystemBlua32Image(
			encodeCompiledProgramObject(changedCompiled),
			changedCompiled.metadata,
			SYSTEM_ROM_BASE + 0x100,
			LINK_TARGET_RAM_BYTES,
			[],
			{ image: initial.layout, symbols: initial.symbols },
		);
		assert.notDeepEqual(changed.symbols.staticLayoutToken, initial.symbols.staticLayoutToken);
		assert.throws(
			() => buildBlua32ExecutionRevision(
				initial.layout,
				initial.symbols,
				new Map([['entry.lua', initialSource]]),
				changed,
				new Map([['entry.lua', changedSource]]),
			),
			/Hot resume cannot change the static storage layout\./,
		);
	}
});

test('text-only BLua32 revisions keep physical rodata addresses stable', () => {
	const initial = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }], [integerConstant(0)]);
	initial.object.sections.rodata.bytes = new Uint8Array([0x78, 0x56, 0x34, 0x12]);
	initial.object.sections.rodata.symbols = [{ name: 'live_value', offset: 0, byteCount: 4, alignment: 4 }];
	initial.object.link.constValueRelocs = [{
		constIndex: 0,
		kind: 'rodata_addr',
		symbolIndex: 0,
		addend: 0,
	}];
	const initialImage = linkSystemBlua32Image(initial.object, initial.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);

	const changed = makeSystemObject([
		{ op: OpCode.LOADNIL, a: 0, b: 0, c: 0 },
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	], [integerConstant(0)]);
	changed.object.sections.rodata.bytes = initial.object.sections.rodata.bytes;
	changed.object.sections.rodata.symbols = initial.object.sections.rodata.symbols;
	changed.object.link.constValueRelocs = initial.object.link.constValueRelocs;
	const changedImage = linkSystemBlua32Image(changed.object, changed.metadata, SYSTEM_ROM_BASE + 0x100, LINK_TARGET_RAM_BYTES, []);

	assert.equal(initialImage.layout.header.rodataAddress, changedImage.layout.header.rodataAddress);
	assert.deepEqual(initialImage.layout.constants, [initialImage.layout.header.rodataAddress].map(integerConstant));
	assert.deepEqual(changedImage.layout.constants, [changedImage.layout.header.rodataAddress].map(integerConstant));
});

test('BLua32 linker preserves string literals that resemble obsolete relocation markers', () => {
	const literal = 'exportproto:system__boot';
	const linkedSource = makeSystemObject([
		{ op: OpCode.RET, a: 0, b: 1, c: 0 },
	], [literal]);
	const linked = linkSystemBlua32Image(
		linkedSource.object,
		linkedSource.metadata,
		SYSTEM_ROM_BASE + 0x100,
		LINK_TARGET_RAM_BYTES,
		[],
	);
	assert.deepEqual(linked.layout.constants, [literal]);
});

test('BLua32 linker rejects static storage beyond the declared target RAM region', () => {
	const source = makeSystemObject([{ op: OpCode.RET, a: 0, b: 1, c: 0 }]);
	source.object.sections.bss.byteCount = RAM_BASE + LINK_TARGET_RAM_BYTES - DYNAMIC_RAM_BASE + 4;
	assert.throws(
		() => linkSystemBlua32Image(
			source.object,
			source.metadata,
			SYSTEM_ROM_BASE + 0x100,
			LINK_TARGET_RAM_BYTES,
			[],
		),
		/BLua32 static storage exceeds RAM/,
	);
});
