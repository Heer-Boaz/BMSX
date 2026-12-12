import type { Blua32DiagnosticSourceMap } from '../../toolchain/ts/rompack/blua32_diagnostics';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import assert from 'node:assert/strict';

import {
	encodeCompiledProgramObject,
	type CompiledCartProgram,
	type CompiledProgram,
	type CompiledSystemProgram,
} from '../../toolchain/ts/lua/compiler';
import type {
	ProgramCartObjectImage,
	ProgramSystemObjectImage,
} from '../../toolchain/ts/lua/compiler/program_object';
import type {
	Blua32ImageLayout,
} from '../../toolchain/ts/rompack/blua32_image';
import {
	type Blua32SymbolsImage,
} from '../../toolchain/ts/rompack/blua32_symbols';
import type { Blua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import type { SourceRange } from '../../toolchain/ts/lua/source_range';
import {
	CPU,
	RunResult,
} from '../../machine/ts/machine/cpu/cpu';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import type { Value } from '../../machine/ts/spec/blua32/value';
import type { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { describeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/disassembler';
import {
	INSTRUCTION_BYTES,
	instructionABC,
	instructionAD,
	instructionAJ,
	instructionASD,
	instructionOp,
	readInstructionWord,
	writeInstructionWord,
} from '../../machine/ts/spec/blua32/instruction_format';
import { Bc } from '../../machine/ts/spec/blua32/bytecode';
import { LUA_BOOT_PRIMITIVES } from '../../machine/ts/spec/blua32/builtin';
import { integerConstant } from '../../toolchain/ts/lua/number';
import type { ProgramConstant, ProgramFunctionConstant, ProgramMetadata, Proto, UpvalueDesc } from '../../toolchain/ts/lua/compiler/program';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { CART_ROM_BASE, DYNAMIC_RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { CART_ROM_HEADER_SIZE } from '../../machine/ts/spec/bmsx/rom_package';
import { writeCartRomHeader } from '../../toolchain/ts/rompack/header_encode';
import {
	linkCartBlua32Image,
	linkSystemBlua32Image,
	type LinkedBlua32Image,
	type LinkedSystemBlua32Image,
} from '../../toolchain/ts/rompack/blua32_linker';
import { buildBlua32Tail } from '../../toolchain/ts/rompack/blua32_tail';
import { cartridgeCard } from './cartridge';
import {
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET,
	BLUA32_FUNCTION_CONSTANT_BASE_OFFSET,
	BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET,
	BLUA32_FUNCTION_FLAGS_OFFSET,
	BLUA32_FUNCTION_MAX_STACK_OFFSET,
	BLUA32_FUNCTION_NUM_PARAMS_OFFSET,
	BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET,
	BLUA32_FUNCTION_PROGRAM_ENTRY,
	BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET,
	BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET,
} from '../../machine/ts/spec/blua32/image_format';

const TEST_EXECUTABLE_OFFSET = 0x100;
// Reserve BSS in fixtures that execute code generated in main RAM.
export const RAM_CODE_FIXTURE_BYTES = 0x10000;
const LINK_TARGET_RAM_BYTES = PSX_MACHINE_SPEC.ramBytes;

type TestBlua32Vectors = {
	startupFunctionAddress: number;
	entryFunctionAddress: number;
	sectionInitFunctionAddress: number;
	irqFunctionAddress: number;
	exceptionFunctionAddress: number;
};

export type TestBlua32Image = {
	image: Blua32ImageLayout;
	symbols: Blua32SymbolsImage;
	biosImports: Blua32BiosImports;
	vectors: TestBlua32Vectors;
	staticModulePaths: ReadonlyArray<string>;
	romBytes: Uint8Array;
};

export type TestBlua32ImagePair = {
	systemImage: Blua32ImageLayout;
	systemSymbols: Blua32SymbolsImage;
	systemBiosImports: Blua32BiosImports;
	systemVectors: TestBlua32Vectors;
	systemStaticModulePaths: ReadonlyArray<string>;
	cartImage: Blua32ImageLayout;
	cartSymbols: Blua32SymbolsImage;
	cartVectors: TestBlua32Vectors;
	cartStaticModulePaths: ReadonlyArray<string>;
	systemRomBytes: Uint8Array;
	cartRomBytes: Uint8Array;
};

export type TestBlua32Function = {
	slotLimits?: Proto['slotLimits'];
	firstWord: number;
	wordCount: number;
	numParams?: number;
	maxStack?: number;
	isVararg?: boolean;
	programEntry?: boolean;
	upvalueDescs?: ReadonlyArray<UpvalueDesc>;
	/** The function's own constant table; defaults to every source constant in pool order. */
	constants?: ReadonlyArray<ProgramFunctionConstant>;
};

export type TestRamFunction = { numParams?: number; maxStack?: number; flags?: number };

/** Writes a function record and its code to main RAM. A RAM function owns no constants. */
export function writeRamFunction(memory: Memory, recordAddress: number, codeAddress: number, code: Uint8Array, shape: TestRamFunction = {}): void {
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, codeAddress);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, code.byteLength);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_NUM_PARAMS_OFFSET, shape.numParams ?? 0);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_MAX_STACK_OFFSET, shape.maxStack ?? 1);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_FLAGS_OFFSET, shape.flags ?? BLUA32_FUNCTION_PROGRAM_ENTRY);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET, 0);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, 0);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET, 0);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_CONSTANT_BASE_OFFSET, 0);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET, 0);
	memory.writeBytes(codeAddress, code);
}

/** The function record of the standard RAM-code fixture: code at DYNAMIC_RAM_BASE, record at the fixture's end. */
export const TEST_RAM_FUNCTION = DYNAMIC_RAM_BASE + RAM_CODE_FIXTURE_BYTES - 0x40;

/** Words of a startup function that returns a closure to the host (enterFunction): CLOSURE r0, whose closure
 * relocation names the target, then RET r0. */
export const HOST_ENTRY_WORD_COUNT = 2;

export function writeHostEntry(text: Uint8Array, wordIndex = 0): void {
	writeInstructionWord(text, wordIndex, instructionAD(Bc.CLOSURE, 0, 0));
	writeInstructionWord(text, wordIndex + 1, instructionAD(Bc.RET, 0, 2));
}

/** A system image whose startup function hands the host the closure of a RAM function (enterFunction). */
export function linkRamFunctionHostImage(functionAddress = TEST_RAM_FUNCTION): TestBlua32Image {
	const text = new Uint8Array(HOST_ENTRY_WORD_COUNT * INSTRUCTION_BYTES);
	writeHostEntry(text);
	return linkRawTestSystemBlua32({
		text,
		functions: [{ firstWord: 0, wordCount: HOST_ENTRY_WORD_COUNT }],
		closureRelocations: [{ wordIndex: 0, functionAddress }],
	}, RAM_CODE_FIXTURE_BYTES);
}

/** Runs the startup function (writeHostEntry) and takes the closure it returns; then a host call enters the closure
 * as the root thread's only frame, at its first instruction. Returns the closure. */
export function enterFunction(cpu: CPU): Value {
	assert.equal(cpu.run(1000), RunResult.Halted);
	assert.equal(cpu.getFrameDepth(), 0, 'the startup function has returned');
	const closure = startupResult(cpu);
	cpu.beginCompletionCall(closure);
	return closure;
}

function startupResult(cpu: CPU): Value {
	const values: Value[] = [];
	cpu.readCompletionValues(values);
	assert.equal(values.length, 1);
	return values[0];
}

/** Installs `wordCount` words of `code` as the standard RAM function at DYNAMIC_RAM_BASE. */
export function installRamFunction(memory: Memory, code: Uint8Array, wordCount: number, shape: TestRamFunction = {}): number {
	writeRamFunction(memory, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE, code.subarray(0, wordCount * INSTRUCTION_BYTES), shape);
	return TEST_RAM_FUNCTION;
}

export function writeABC(code: Uint8Array, index: number, bc: Bc, a: number, b: number, c: number): void {
	writeInstructionWord(code, index, instructionABC(bc, a, b, c));
}

export function writeAD(code: Uint8Array, index: number, bc: Bc, a: number, d: number): void {
	writeInstructionWord(code, index, instructionAD(bc, a, d));
}

export function writeAJ(code: Uint8Array, index: number, bc: Bc, a: number, j: number): void {
	writeInstructionWord(code, index, instructionAJ(bc, a, j));
}

export function writeASD(code: Uint8Array, index: number, bc: Bc, a: number, sd: number): void {
	writeInstructionWord(code, index, instructionASD(bc, a, sd));
}

export type TestBlua32Source = {
	text: Uint8Array;
	functions: ReadonlyArray<TestBlua32Function>;
	constants?: ReadonlyArray<ProgramConstant>;
	globalNames?: ReadonlyArray<string>;
	systemGlobalNames?: ReadonlyArray<string>;
	debugRanges?: ReadonlyArray<SourceRange | null>;
	functionIds?: ReadonlyArray<string>;
	startupFunctionIndex?: number;
	irqFunctionIndex?: number;
	exceptionFunctionIndex?: number;
	/** CLOSURE words whose D names a function constant appended to the owning function's table. */
	closureRelocations?: ReadonlyArray<TestClosureRelocation>;
};

export type TestClosureRelocation =
	| { wordIndex: number; functionIndex: number }
	| { wordIndex: number; functionAddress: number }
	| { wordIndex: number; systemFunctionIndex: number };

type RawTestSystemBlua32Object = {
	object: ProgramSystemObjectImage;
	metadata: ProgramMetadata;
};

type RawTestCartBlua32Object = {
	object: ProgramCartObjectImage;
	metadata: ProgramMetadata;
};

export function writeTestBlua32Rom(linked: LinkedBlua32Image, diagnosticSources: Blua32DiagnosticSourceMap | null = null): Uint8Array {
	const rom = new Uint8Array(TEST_EXECUTABLE_OFFSET + linked.bytes.byteLength);
	rom.set(linked.bytes, TEST_EXECUTABLE_OFFSET);
	writeCartRomHeader(rom, {
		headerSize: CART_ROM_HEADER_SIZE,
		manifestOffset: 0,
		manifestLength: 0,
		tocOffset: 0,
		tocLength: 0,
		dataOffset: TEST_EXECUTABLE_OFFSET,
		dataLength: linked.bytes.byteLength,
		blua32ImageOffset: TEST_EXECUTABLE_OFFSET,
		blua32ImageByteCount: linked.bytes.byteLength,
		blua32StartupFunctionAddress: linked.startupFunctionAddress,
		blua32IrqFunctionAddress: linked.irqFunctionAddress,
		blua32ExceptionFunctionAddress: linked.exceptionFunctionAddress,
		blua32DiagnosticDirectoryOffset: 0,
		metadataOffset: 0,
		metadataLength: 0,
	});
	const index = {
		entries: [],
		projectRootPath: '',
		cart_manifest: null,
	};
	return linked.domain === 'system'
		? buildBlua32Tail({ id: 'system', index, bytes: rom }, linked, diagnosticSources).bytes
		: buildBlua32Tail({ id: 'cart', index, bytes: rom }, linked, diagnosticSources).bytes;
}

function testVectors(compiled: CompiledProgram, linked: LinkedBlua32Image): TestBlua32Vectors {
	const functionAddresses = linked.symbols.functionAddresses;
	return {
		startupFunctionAddress: linked.startupFunctionAddress,
		entryFunctionAddress: functionAddresses[compiled.entryProtoIndex],
		sectionInitFunctionAddress: functionAddresses[compiled.sectionInitProtoIndex],
		irqFunctionAddress: linked.irqFunctionAddress,
		exceptionFunctionAddress: linked.exceptionFunctionAddress,
	};
}

function testImage(linked: LinkedSystemBlua32Image, vectors: TestBlua32Vectors): TestBlua32Image {
	return {
		image: linked.layout,
		symbols: linked.symbols,
		biosImports: linked.biosImports,
		vectors,
		staticModulePaths: [],
		romBytes: writeTestBlua32Rom(linked),
	};
}

type TestFunctionConstants = {
	code: Uint8Array;
	constPool: ProgramConstant[];
	tables: ProgramFunctionConstant[][];
};

// A closure relocation appends its target to the owning function's constant
// table and points the CLOSURE word's D at it, as the compiler's FNEW does.
function resolveTestFunctionConstants(source: TestBlua32Source, systemFunctionAddresses: ReadonlyArray<number>): TestFunctionConstants {
	const constPool = source.constants ? Array.from(source.constants) : [];
	const defaults = constPool.map((_, constIndex): ProgramFunctionConstant => ({ kind: 'value', constIndex }));
	const tables = source.functions.map((fn) => fn.constants ? Array.from(fn.constants) : defaults.slice());
	const relocations = source.closureRelocations;
	if (relocations === undefined) return { code: source.text, constPool, tables };
	const code = source.text.slice();
	for (const relocation of relocations) {
		const owner = source.functions.findIndex((fn) => relocation.wordIndex >= fn.firstWord && relocation.wordIndex < fn.firstWord + fn.wordCount);
		let constant: ProgramFunctionConstant;
		if ('functionIndex' in relocation) constant = { kind: 'proto', protoIndex: relocation.functionIndex };
		else {
			const address = 'functionAddress' in relocation ? relocation.functionAddress : systemFunctionAddresses[relocation.systemFunctionIndex];
			constant = { kind: 'value', constIndex: constPool.length };
			constPool.push(integerConstant(address));
		}
		const word = readInstructionWord(code, relocation.wordIndex);
		assert.equal(instructionOp(word), Bc.CLOSURE);
		writeInstructionWord(code, relocation.wordIndex, instructionAD(Bc.CLOSURE, (word >>> 8) & 0xff, tables[owner].length));
		tables[owner].push(constant);
	}
	return { code, constPool, tables };
}

function createRawTestBlua32Object(
	source: TestBlua32Source,
	domain: 'system',
	bssByteCount?: number,
): RawTestSystemBlua32Object;
function createRawTestBlua32Object(
	source: TestBlua32Source,
	domain: 'cart',
	bssByteCount: number,
	systemFunctionAddresses: ReadonlyArray<number>,
): RawTestCartBlua32Object;
function createRawTestBlua32Object(
	source: TestBlua32Source,
	domain: 'system' | 'cart',
	bssByteCount = 0,
	systemFunctionAddresses: ReadonlyArray<number> = [],
): RawTestSystemBlua32Object | RawTestCartBlua32Object {
	const { code, constPool, tables } = resolveTestFunctionConstants(source, systemFunctionAddresses);
	const functions = new Array<Proto>(source.functions.length);
	for (let index = 0; index < source.functions.length; index += 1) {
		const functionSource = source.functions[index];
		functions[index] = {
			constants: tables[index],
			entryPC: functionSource.firstWord * INSTRUCTION_BYTES,
			slotLimits: functionSource.slotLimits,
			codeLen: functionSource.wordCount * INSTRUCTION_BYTES,
			numParams: functionSource.numParams ?? 0,
			maxStack: functionSource.maxStack ?? 1,
			isVararg: functionSource.isVararg ?? false,
			programEntry: functionSource.programEntry ?? true,
			upvalueDescs: functionSource.upvalueDescs
				? Array.from(functionSource.upvalueDescs)
				: [],
		};
	}
	const functionIds = source.functionIds
		? Array.from(source.functionIds)
		: functions.map((_, index) => `test/function/${index}`);
	const debugRanges = source.debugRanges
		? Array.from(source.debugRanges)
		: new Array<SourceRange | null>(source.text.byteLength / INSTRUCTION_BYTES).fill(null);
	const globalNames = source.globalNames ? Array.from(source.globalNames) : [];
	const systemGlobalNames = source.systemGlobalNames ? Array.from(source.systemGlobalNames) : [];
	// A system image declares the boot primitive slots reset fills, as every compiled system program does.
	if (domain === 'system') {
		for (const { name } of LUA_BOOT_PRIMITIVES) if (!systemGlobalNames.includes(name)) systemGlobalNames.push(name);
	}
	const metadata: ProgramMetadata = {
		optLevel: 0,
		traceStatements: 'erase',
		preloadModules: [],
		compiledModulePaths: [],
		protoIds: functionIds,
		protoDisplayNames: functionIds.slice(),
		globalNames,
		systemGlobalNames,
		constGlobals: {},
		moduleTable: null,
		stringIndex: null,
		debugRanges,
		debugInlineCallSites: debugRanges.map(() => []),
		statementPointsByProto: functions.map(() => []),
		localSlotsByProto: functions.map(() => []),
		staticScopes: { declarations: [], globals: [] },
		functionDefinitionsByProto: functions.map(() => null),
		lexicalDeclarations: [],
		upvalueBindingsByProto: functions.map(() => []),
	};
	const objectBase = {
		vectors: {
			resetProtoIndex: source.startupFunctionIndex ?? 0,
			sectionInitProtoIndex: source.startupFunctionIndex ?? 0,
			irqProtoIndex: source.irqFunctionIndex ?? 0,
			exceptionProtoIndex: source.exceptionFunctionIndex ?? 0,
		},
		sections: {
			text: {
				code,
				protos: functions,
			},
			rodata: {
				constPool,
				tableTemplates: [],
				moduleProtos: [],
				staticModulePaths: [],
				bytes: new Uint8Array(0),
				symbols: [],
			},
			data: {
				bytes: new Uint8Array(0),
				symbols: [],
			},
			bss: {
				byteCount: bssByteCount,
				symbols: [],
			},
		},
	};
	const link = {
		globalSlotRelocs: [],
		constValueRelocs: [],
		rodataConstRelocs: [],
		symbols: metadata,
	};
	if (domain === 'system') {
		const object: ProgramSystemObjectImage = {
			domain,
			...objectBase,
			link,
		};
		return { object, metadata };
	}
	const object: ProgramCartObjectImage = {
		domain,
		...objectBase,
		link,
	};
	return { object, metadata };
}

function rawTestVectors(source: TestBlua32Source, linked: LinkedBlua32Image): TestBlua32Vectors {
	const startupFunctionIndex = source.startupFunctionIndex ?? 0;
	return {
		startupFunctionAddress: linked.startupFunctionAddress,
		entryFunctionAddress: linked.symbols.functionAddresses[startupFunctionIndex],
		sectionInitFunctionAddress: linked.symbols.functionAddresses[startupFunctionIndex],
		irqFunctionAddress: linked.irqFunctionAddress,
		exceptionFunctionAddress: linked.exceptionFunctionAddress,
	};
}

export function linkRawTestSystemBlua32(source: TestBlua32Source, bssByteCount = 0): TestBlua32Image {
	const raw = createRawTestBlua32Object(source, 'system', bssByteCount);
	const linked = linkSystemBlua32Image(
		raw.object,
		raw.metadata,
		LINK_TARGET_RAM_BYTES,
	);
	return testImage(linked, rawTestVectors(source, linked));
}

export function linkRawTestBlua32Pair(
	systemSource: TestBlua32Source,
	cartSource: TestBlua32Source,
	bssByteCount = 0,
): TestBlua32ImagePair {
	const systemRaw = createRawTestBlua32Object(systemSource, 'system', bssByteCount);
	const system = linkSystemBlua32Image(
		systemRaw.object,
		systemRaw.metadata,
		LINK_TARGET_RAM_BYTES,
	);
	const cartRaw = createRawTestBlua32Object(cartSource, 'cart', bssByteCount, system.symbols.functionAddresses);
	const cart = linkCartBlua32Image(
		system.biosImports,
		cartRaw.object,
		cartRaw.metadata,
		CART_ROM_BASE + TEST_EXECUTABLE_OFFSET,
		LINK_TARGET_RAM_BYTES,
	);
	return {
		systemImage: system.layout,
		systemSymbols: system.symbols,
		systemBiosImports: system.biosImports,
		systemVectors: rawTestVectors(systemSource, system),
		systemStaticModulePaths: [],
		cartImage: cart.layout,
		cartSymbols: cart.symbols,
		cartVectors: rawTestVectors(cartSource, cart),
		cartStaticModulePaths: [],
		systemRomBytes: writeTestBlua32Rom(system),
		cartRomBytes: writeTestBlua32Rom(cart),
	};
}

export function linkTestSystemBlua32(
	compiled: CompiledSystemProgram,
	diagnosticSources: Blua32DiagnosticSourceMap | null = null,
): TestBlua32Image {
	const linked = linkSystemBlua32Image(
		encodeCompiledProgramObject(compiled),
		compiled.metadata,
		LINK_TARGET_RAM_BYTES,
	);
	return {
		image: linked.layout,
		symbols: linked.symbols,
		biosImports: linked.biosImports,
		vectors: testVectors(compiled, linked),
		staticModulePaths: compiled.staticModulePaths,
		romBytes: writeTestBlua32Rom(linked, diagnosticSources),
	};
}

export function disassembleTestBlua32Functions(
	image: TestBlua32Image,
	functionAddresses: ReadonlyArray<number>,
): string {
	const layout = image.image;
	const lines: string[] = [];
	for (let selectionIndex = 0; selectionIndex < functionAddresses.length; selectionIndex += 1) {
		const functionIndex = image.symbols.functionAddresses.indexOf(functionAddresses[selectionIndex]);
		const fn = layout.functions[functionIndex];
		lines.push(
			`; function=${functionIndex}` +
			` id=${image.symbols.metadata.functionIds[functionIndex]}` +
			` entry=${fn.codeAddress}` +
			` len=${fn.codeByteCount}` +
			` params=${fn.numParams}` +
			` vararg=${fn.isVararg ? 1 : 0}` +
			` stack=${fn.maxStack}` +
			` upvalues=${fn.upvalues.length}`,
		);
		let pc = fn.codeAddress;
		while (pc < fn.codeAddress + fn.codeByteCount) {
			const instruction = describeBlua32InstructionAtPc(layout, image.symbols, pc);
			lines.push(`${instruction.pcText}: ${instruction.instructionText}`);
			pc += INSTRUCTION_BYTES;
		}
		if (selectionIndex < functionAddresses.length - 1) {
			lines.push('');
		}
	}
	return lines.join('\n');
}

// A system program links the same way for every cart it is paired with.
const linkedSystems = new WeakMap<CompiledSystemProgram, { linked: ReturnType<typeof linkSystemBlua32Image>; romBytes: Uint8Array }>();

/** `cartDiagnostics` gives the cart a debug build's diagnostics directory. */
function linkTestSystemOnce(systemCompiled: CompiledSystemProgram) {
	let linkedSystem = linkedSystems.get(systemCompiled);
	if (linkedSystem === undefined) {
		const linked = linkSystemBlua32Image(
			encodeCompiledProgramObject(systemCompiled),
			systemCompiled.metadata,
			LINK_TARGET_RAM_BYTES,
		);
		linkedSystem = { linked, romBytes: writeTestBlua32Rom(linked) };
		linkedSystems.set(systemCompiled, linkedSystem);
	}
	return linkedSystem;
}

/** What a cart compiles and links against: the BIOS imports of the linked system program. */
export function testBiosImports(systemCompiled: CompiledSystemProgram): Blua32BiosImports {
	return linkTestSystemOnce(systemCompiled).linked.biosImports;
}

export function linkTestBlua32Pair(
	systemCompiled: CompiledSystemProgram,
	cartCompiled: CompiledCartProgram,
	cartDiagnostics: Blua32DiagnosticSourceMap | null = null,
): TestBlua32ImagePair {
	const linkedSystem = linkTestSystemOnce(systemCompiled);
	const system = linkedSystem.linked;
	const cart = linkCartBlua32Image(
		system.biosImports,
		encodeCompiledProgramObject(cartCompiled),
		cartCompiled.metadata,
		CART_ROM_BASE + TEST_EXECUTABLE_OFFSET,
		LINK_TARGET_RAM_BYTES,
	);
	return {
		systemImage: system.layout,
		systemSymbols: system.symbols,
		systemBiosImports: system.biosImports,
		systemVectors: testVectors(systemCompiled, system),
		systemStaticModulePaths: systemCompiled.staticModulePaths,
		cartImage: cart.layout,
		cartSymbols: cart.symbols,
		cartVectors: testVectors(cartCompiled, cart),
		cartStaticModulePaths: cartCompiled.staticModulePaths,
		systemRomBytes: linkedSystem.romBytes,
		cartRomBytes: writeTestBlua32Rom(cart, cartDiagnostics),
	};
}

export function createTestSystemCpu(
	finalized: Pick<TestBlua32Image, 'romBytes'>,
	executionBackend?: CpuExecutionBackend,
): { cpu: CPU; memory: Memory; irqController: IrqController; executionAddressSpace: ExecutionAddressSpace } {
	const memory = new Memory({ systemRom: finalized.romBytes, cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	const irqController = new IrqController(memory);
	const executionAddressSpace = new ExecutionAddressSpace(memory);
	const cpu = new CPU(memory, irqController, executionAddressSpace, executionBackend);
	cpu.reset();
	return { cpu, memory, irqController, executionAddressSpace };
}

export function createTestBlua32PairCpu(
	finalized: Pick<TestBlua32ImagePair, 'systemRomBytes' | 'cartRomBytes'>,
	executionBackend?: CpuExecutionBackend,
): { cpu: CPU; memory: Memory; irqController: IrqController; executionAddressSpace: ExecutionAddressSpace } {
	const memory = new Memory({
		systemRom: finalized.systemRomBytes,
		cartridge: cartridgeCard(finalized.cartRomBytes),
	}, PSX_MACHINE_SPEC.ramBytes);
	const irqController = new IrqController(memory);
	const executionAddressSpace = new ExecutionAddressSpace(memory);
	const cpu = new CPU(memory, irqController, executionAddressSpace, executionBackend);
	cpu.reset();
	return { cpu, memory, irqController, executionAddressSpace };
}

export function runCompiledTestSystem(compiled: CompiledSystemProgram, cycleBudget: number): CPU {
	const finalized = linkTestSystemBlua32(compiled);
	const cpu = createTestSystemCpu(finalized).cpu;
	assert.equal(cpu.run(cycleBudget), RunResult.Halted);
	return cpu;
}
