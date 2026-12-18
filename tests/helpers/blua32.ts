import { readdirSync, readFileSync } from 'node:fs';
import { decodeBinary } from '../../machine/ts/common/serializer/binencoder';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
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
import { BLUA32_SYSTEM_IMAGE_BASE } from '../../toolchain/ts/rompack/blua32_image';
import type { SourceRange } from '../../toolchain/ts/lua/source_range';
import { CPU } from '../../machine/ts/machine/cpu/cpu';
import { RunResult } from '../../machine/ts/machine/cpu/run_result';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { describeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/disassembler';
import {
	INSTRUCTION_BYTES,
	instructionABC,
	instructionAD,
	instructionAJ,
	instructionOp,
	readInstructionWord,
	writeInstructionWord,
} from '../../machine/ts/spec/blua32/instruction_format';
import { Bc } from '../../machine/ts/spec/blua32/bytecode';
import { LUA_BOOT_PRIMITIVES } from '../../machine/ts/spec/blua32/builtin';
import type { ProgramConstant, ProgramFunctionConstant, ProgramMetadata, Proto, UpvalueDesc } from '../../toolchain/ts/lua/compiler/program';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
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
const TEST_EXECUTABLE_OFFSET = 0x100;
// Reserve BSS in fixtures that execute code generated in main RAM.
/** BIOS imports with no BIOS behind them: enough for a cart that links no system name. */
export const TEST_BIOS_IMPORTS: Blua32BiosImports = {
	cartridgeStaticRamBase: 0,
	system: { constGlobals: new Map(), module: () => undefined, construct: () => undefined },
	base: BLUA32_SYSTEM_IMAGE_BASE,
};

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

/** A function body in the source text. The prototype header word (FUNCF or FUNCV) is not part of it: the
 * fixture puts it in front of the body, as the compiler does. */
export type TestBlua32Function = {
	firstWord: number;
	wordCount: number;
	numParams?: number;
	maxStack?: number;
	isVararg?: boolean;
	programEntry?: boolean;
	upvalueDescs?: ReadonlyArray<UpvalueDesc>;
	/** Collectable constants; defaults to every String of the source constants, in pool order. */
	kgc?: ReadonlyArray<ProgramFunctionConstant>;
	/** Number constants; defaults to every number of the source constants, in pool order. */
	kn?: ReadonlyArray<ProgramFunctionConstant>;
};

export function writeABC(code: Uint8Array, index: number, bc: Bc, a: number, b: number, c: number): void {
	writeInstructionWord(code, index, instructionABC(bc, a, b, c));
}

export function writeAD(code: Uint8Array, index: number, bc: Bc, a: number, d: number): void {
	writeInstructionWord(code, index, instructionAD(bc, a, d));
}

export function writeAJ(code: Uint8Array, index: number, bc: Bc, a: number, j: number): void {
	writeInstructionWord(code, index, instructionAJ(bc, a, j));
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
	/** FNEW words, by their index in the source text: D becomes the child prototype, appended to the
	 * owning function's collectable constants. */
	closureRelocations?: ReadonlyArray<{ wordIndex: number; functionIndex: number }>;
};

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
		dataOffset: TEST_EXECUTABLE_OFFSET,
		dataLength: linked.bytes.byteLength,
		blua32ImageOffset: TEST_EXECUTABLE_OFFSET,
		blua32ImageByteCount: linked.bytes.byteLength,
		blua32StartupFunctionAddress: linked.startupFunctionAddress,
		blua32IrqFunctionAddress: linked.irqFunctionAddress,
		blua32ExceptionFunctionAddress: linked.exceptionFunctionAddress,
		blua32DiagnosticDirectoryOffset: 0,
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

type TestText = {
	code: Uint8Array<ArrayBuffer>;
	protos: Proto[];
	debugRanges: Array<SourceRange | null>;
};

// Lays the source's function bodies out as prototypes: each body behind its
// header word, with the constants its instructions index.
function layOutTestText(source: TestBlua32Source): TestText {
	const pool = source.constants ?? [];
	const strings: ProgramFunctionConstant[] = [], numbers: ProgramFunctionConstant[] = [];
	for (let constIndex = 0; constIndex < pool.length; constIndex += 1)
		(typeof pool[constIndex] === 'string' ? strings : numbers).push({ kind: 'value', constIndex });
	const sourceWords = source.text.byteLength / INSTRUCTION_BYTES;
	const code = new Uint8Array((sourceWords + source.functions.length) * INSTRUCTION_BYTES);
	const debugRanges = new Array<SourceRange | null>(sourceWords + source.functions.length).fill(null);
	const protos = new Array<Proto>(source.functions.length);
	for (let index = 0; index < source.functions.length; index += 1) {
		const fn = source.functions[index];
		const header = fn.firstWord + index, maxStack = fn.maxStack ?? 1, isVararg = fn.isVararg ?? false;
		const kgc = fn.kgc ? Array.from(fn.kgc) : strings.slice();
		writeInstructionWord(code, header, instructionAD(isVararg ? Bc.FUNCV : Bc.FUNCF, maxStack, 0));
		for (let word = 0; word < fn.wordCount; word += 1) {
			const sourceWord = fn.firstWord + word;
			let instruction = readInstructionWord(source.text, sourceWord);
			const relocation = source.closureRelocations?.find((r) => r.wordIndex === sourceWord);
			if (relocation !== undefined) {
				assert.equal(instructionOp(instruction), Bc.FNEW);
				instruction = instructionAD(Bc.FNEW, (instruction >>> 8) & 0xff, kgc.length);
				kgc.push({ kind: 'proto', protoIndex: relocation.functionIndex });
			}
			writeInstructionWord(code, header + 1 + word, instruction);
			if (source.debugRanges) debugRanges[header + 1 + word] = source.debugRanges[sourceWord];
		}
		protos[index] = {
			entryPC: header * INSTRUCTION_BYTES,
			codeLen: (fn.wordCount + 1) * INSTRUCTION_BYTES,
			numParams: fn.numParams ?? 0,
			maxStack,
			isVararg,
			programEntry: fn.programEntry ?? true,
			upvalueDescs: fn.upvalueDescs ? Array.from(fn.upvalueDescs) : [],
			kgc,
			kn: fn.kn ? Array.from(fn.kn) : numbers.slice(),
		};
	}
	return { code, protos, debugRanges };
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
): RawTestCartBlua32Object;
function createRawTestBlua32Object(
	source: TestBlua32Source,
	domain: 'system' | 'cart',
	bssByteCount = 0,
): RawTestSystemBlua32Object | RawTestCartBlua32Object {
	const { code, protos: functions, debugRanges } = layOutTestText(source);
	const functionIds = source.functionIds
		? Array.from(source.functionIds)
		: functions.map((_, index) => `test/function/${index}`);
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
				constPool: source.constants ? Array.from(source.constants) : [],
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
		storageRelocs: [],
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
		[],
	);
	return testImage(linked, rawTestVectors(source, linked));
}

export function linkRawTestBlua32Pair(
	systemSource: TestBlua32Source,
	/** A cart that names system functions takes their linked addresses. */
	cartProgram: TestBlua32Source | ((systemFunctionAddresses: ReadonlyArray<number>) => TestBlua32Source),
	bssByteCount = 0,
): TestBlua32ImagePair {
	const systemRaw = createRawTestBlua32Object(systemSource, 'system', bssByteCount);
	const system = linkSystemBlua32Image(
		systemRaw.object,
		systemRaw.metadata,
		LINK_TARGET_RAM_BYTES,
		[],
	);
	const cartSource = typeof cartProgram === 'function' ? cartProgram(system.symbols.functionAddresses) : cartProgram;
	const cartRaw = createRawTestBlua32Object(cartSource, 'cart', bssByteCount);
	const cart = linkCartBlua32Image(
		system.biosImports,
		cartRaw.object,
		cartRaw.metadata,
		CART_ROM_BASE + TEST_EXECUTABLE_OFFSET,
		LINK_TARGET_RAM_BYTES,
		[],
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

/** The BIOS's pre-baked objects, which its build links with its Lua. */
export const BIOS_DATA_OBJECTS: readonly ProgramDataObject[] = readdirSync('machine/bios/obj')
	.map(file => decodeBinary(readFileSync(`machine/bios/obj/${file}`)) as ProgramDataObject);

export function linkTestSystemBlua32(
	compiled: CompiledSystemProgram,
	diagnosticSources: Blua32DiagnosticSourceMap | null = null,
	dataObjects: readonly ProgramDataObject[] = BIOS_DATA_OBJECTS,
): TestBlua32Image {
	const linked = linkSystemBlua32Image(
		encodeCompiledProgramObject(compiled),
		compiled.metadata,
		LINK_TARGET_RAM_BYTES,
		dataObjects,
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
			` entry=${fn.address}` +
			` len=${fn.codeByteCount}` +
			` params=${fn.numParams}` +
			` vararg=${fn.isVararg ? 1 : 0}` +
			` stack=${fn.maxStack}` +
			` upvalues=${fn.upvalues.length}`,
		);
		let pc = fn.address;
		while (pc < fn.address + fn.codeByteCount) {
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
			BIOS_DATA_OBJECTS,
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
		[],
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
): { cpu: CPU; memory: Memory; irqController: IrqController; executionAddressSpace: ExecutionAddressSpace } {
	const memory = new Memory({ systemRom: finalized.romBytes, cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	const irqController = new IrqController(memory);
	const executionAddressSpace = new ExecutionAddressSpace(memory);
	const cpu = new CPU(memory, irqController, executionAddressSpace);
	cpu.reset();
	return { cpu, memory, irqController, executionAddressSpace };
}

export function createTestBlua32PairCpu(
	finalized: Pick<TestBlua32ImagePair, 'systemRomBytes' | 'cartRomBytes'>,
): { cpu: CPU; memory: Memory; irqController: IrqController; executionAddressSpace: ExecutionAddressSpace } {
	const memory = new Memory({
		systemRom: finalized.systemRomBytes,
		cartridge: cartridgeCard(finalized.cartRomBytes),
	}, PSX_MACHINE_SPEC.ramBytes);
	const irqController = new IrqController(memory);
	const executionAddressSpace = new ExecutionAddressSpace(memory);
	const cpu = new CPU(memory, irqController, executionAddressSpace);
	cpu.reset();
	return { cpu, memory, irqController, executionAddressSpace };
}

export function runCompiledTestSystem(compiled: CompiledSystemProgram, cycleBudget: number): CPU {
	const finalized = linkTestSystemBlua32(compiled);
	const cpu = createTestSystemCpu(finalized).cpu;
	assert.equal(cpu.run(cycleBudget), RunResult.Halted);
	return cpu;
}
