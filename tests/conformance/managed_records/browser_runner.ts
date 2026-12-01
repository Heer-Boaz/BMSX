import { RunResult, type CPU } from '../../../machine/ts/machine/cpu/cpu';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { StringPool } from '../../../machine/ts/machine/cpu/string_pool';
import { valueRecord } from '../../../machine/ts/machine/cpu/value';
import { ManagedRecords } from '../../../toolchain/ts/firmware/stock_managed';
import { stockTables } from '../../../toolchain/ts/firmware/stock_tables';
import { GuestValueSnapshot } from '../../../ide/runtime/value_snapshot';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../../machine/ts/spec/blua32/execution_domain';
import { ValueTag } from '../../../machine/ts/spec/blua32/value_tag';
import { CART_ROM_BASE, CPU_FIXED_VALUE_ADDRESS } from '../../../machine/ts/spec/bmsx/memory_map';
import { IO_CART0_ROM_BYTE_COUNT, IO_CART_SELECT } from '../../../machine/ts/spec/bmsx/io';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { CART_ROM_HEADER_SIZE } from '../../../machine/ts/spec/bmsx/rom_package';
import { parseLuaChunk } from '../../../toolchain/ts/lua/analysis/parse';
import { buildBlua32Image, type BuiltBlua32Image } from '../../../toolchain/ts/rompack/blua32_image_builder';
import type { LinkedBlua32Image } from '../../../toolchain/ts/rompack/blua32_linker';
import { buildBlua32Tail } from '../../../toolchain/ts/rompack/blua32_tail';
import { writeCartRomHeader } from '../../../toolchain/ts/rompack/header_encode';
import { BLUA32_FIRMWARE_MODULE_SOURCE } from '../../../toolchain/ts/rompack/blua32_firmware_module';
import { BIOS_EXCEPTION_BRIDGE, BIOS_FUNCTION_EXPORTS, BIOS_MANAGED_ENTRIES,
	BIOS_PREPARED_ENTRY, SYSTEM_KERNEL_MODULES } from '../../../toolchain/ts/rompack/system';
import { cartridgeSlots } from '../../helpers/cartridge';
import { MANAGED_CART_LAUNCH } from '../../helpers/managed_cart_launch';

export type BrowserFixtureSource = { path: string; source: string };

// Node supplies the actual repository source texts. Both hosts parse and compile
// these inputs independently; no precompiled program is sent to Chromium.
export const systemSource = `module<entry>
require('base')
local schema<const> = require('browser_schema')
bss result: u32[3]
local seed<const> = schema.make()
setglobal('browser_seed', box(seed))
result[0], result[1], result[2] = seed.position.x, blua32.payload(box(seed)), 1
mem[${IO_CART_SELECT}] = mem[${IO_CART0_ROM_BYTE_COUNT}] == 0 and 1 or 0
${MANAGED_CART_LAUNCH}`;

export const schemaSource = `struct hidden_point x: i32 y: i32 end
record hidden_leaf number: i32 end
export record shared position: hidden_point child: hidden_leaf? label: string samples: array<i32> children: array<hidden_leaf?> unsigned: buffer<u32> end
return { make = function(): shared
	local child<const> = hidden_leaf{number = 41}
	return shared{position = hidden_point{x = 17, y = 19}, child = child, label = '雪',
		samples = array<i32>{5, 7}, children = array<hidden_leaf?>{child, nil}, unsigned = buffer<u32>{0,2147483647,2147483648,4294967295}}
end }`;

const modelSource = `import type { shared } from 'browser_schema'
export struct point x: i32 y: i32 end
export record row position: point seed: shared enabled: bool fraction: f32 history: array<i32> payload: value children: array<shared?> points: array<point> dynamic: array<value> end`;

const cartSource = `module<entry>
import type { shared } from 'browser_schema'
import type { row, point } from 'browser_model'
bss result: u32[51]
local seed<const> = unbox<shared>(getglobal('browser_seed'))
local copy<const> = shared{position = seed.position, child = seed.child, label = seed.label, samples = seed.samples, children = seed.children, unsigned = seed.unsigned}
copy.position.x = copy.position.x + 1
local r<const> = row{position = point{x = 23, y = 29}, seed = copy, enabled = true,
	fraction = 1.5, history = array<i32>{31}, payload = box(copy), children = array<shared?>(3),
	points = array<point>{point{x = 5, y = 6}, point{x = 7, y = 8}}, dynamic = array<value>{box(copy), box(false)}}
r.children[1], r.children[2] = copy, copy
r.children[1] = nil
r.points[1], r.points[2] = r.points[2], r.points[1]
r.position.x, r.position.y = r.position.y, r.position.x
local unsigned<const> = copy.unsigned
local previous<const> = unsigned.data
buffer.resize(unsigned,6,4294967295)
local grown<const> = unsigned.data
buffer.resize(unsigned,3)
unsigned.data[1] = 4294967295
local local_buffer<const> = buffer<point>{point{x=31,y=37}}
buffer.resize(local_buffer,2,point{x=41,y=43})
local absent: shared? = nil
collectgarbage('collect')
result[0], result[1] = seed.position.x, copy.position.x
result[2], result[3] = r.position.x, r.position.y
result[4], result[5] = blua32.payload(box(r.fraction)), blua32.tag(box(r.enabled))
result[6], result[7] = unbox<shared>(r.payload).position.x, r.history[1]
result[8], result[9] = blua32.tag(box(absent)), blua32.payload(box(absent))
result[10], result[11] = seed.label == '雪' and 1 or 0, blua32.tag(box(r))
result[12], result[13] = blua32.payload(box(r)), blua32.payload(box(copy))
result[14], result[15] = blua32.payload(box(seed)), blua32.payload(box(copy.child))
result[16], result[17] = blua32.tag(box(copy.child)), 0x1234
result[18], result[19] = #r.history, r.children.length
result[20], result[21] = blua32.tag(box(r.children[1])), unbox<shared>(box(r.children[2])).position.x
result[22], result[23] = r.points[1].x, r.points[2].x
result[24], result[25] = unbox<shared>(r.dynamic[1]).position.x, blua32.tag(r.dynamic[2])
result[26], result[27] = seed.samples[2], blua32.payload(box(r.history))
result[28], result[29] = blua32.payload(box(r.children)), blua32.payload(box(seed.samples))
result[30], result[31] = blua32.payload(box(seed.children)), blua32.payload(box(r.points))
result[32], result[33] = blua32.payload(box(r.dynamic)), #r.points
result[34], result[35] = r.dynamic.length, 0x5678
result[36], result[37], result[38], result[39] = unsigned.data[1], unsigned.data[2], unsigned.data[3], unsigned.length
result[40], result[41], result[42] = previous[1], previous[4], grown[6]
result[43], result[44] = blua32.payload(box(unsigned)), blua32.payload(box(unsigned.data))
result[45], result[46] = blua32.payload(box(previous)), blua32.payload(box(grown))
result[47], result[48] = blua32.payload(box(local_buffer)), blua32.payload(box(local_buffer.data))
result[49], result[50] = local_buffer.length, local_buffer.data[2].y
halt_until_irq`;

function require(condition: boolean, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

function sourceModule({ path, source }: BrowserFixtureSource) {
	return { path, source, displayPath: path + '.lua', chunk: parseLuaChunk(source, path).chunk };
}

// The ordinary ROM header and production tail writer keep the executable,
// descriptors, manifest, debug symbols and diagnostic sources in the comparison.
function packageImage(built: BuiltBlua32Image): Uint8Array {
	const linked = built.linked, offset = 0x100;
	const bytes = new Uint8Array(offset + linked.bytes.length);
	bytes.set(linked.bytes, offset);
	writeCartRomHeader(bytes, {
		headerSize: CART_ROM_HEADER_SIZE, manifestOffset: 0, manifestLength: 0,
		tocOffset: 0, tocLength: 0, dataOffset: offset, dataLength: linked.bytes.length,
		blua32ImageOffset: offset, blua32ImageByteCount: linked.bytes.length,
		blua32StartupFunctionAddress: linked.startupFunctionAddress,
		blua32IrqFunctionAddress: linked.irqFunctionAddress,
		blua32ExceptionFunctionAddress: linked.exceptionFunctionAddress,
		blua32StaticLayoutTokenLo: linked.symbols.staticLayoutToken.lo,
		blua32StaticLayoutTokenHi: linked.symbols.staticLayoutToken.hi,
		blua32DiagnosticDirectoryOffset: 0, metadataOffset: 0, metadataLength: 0,
	});
	const index = { entries: [], projectRootPath: '', cart_manifest: null };
	return linked.domain === 'system'
		? buildBlua32Tail({ id: 'system', index, bytes }, linked, built.diagnosticSources).bytes
		: buildBlua32Tail({ id: 'cart', index, bytes }, linked, built.diagnosticSources).bytes;
}

function base64(bytes: Uint8Array): string {
	let binary = '';
	for (let index = 0; index < bytes.length; index += 16384)
		binary += String.fromCharCode(...bytes.subarray(index, index + 16384));
	return btoa(binary);
}

function run(cpu: CPU, budget: number): { result: RunResult; cycles: number } {
	const granted = budget;
	let result = RunResult.Yielded;
	for (let slice = 0; slice < 32768 && result === RunResult.Yielded && budget > 0; ++slice) {
		result = cpu.run(budget);
		budget = cpu.instructionBudgetRemaining;
	}
	return { result, cycles: granted - budget };
}

function resultAddress(built: BuiltBlua32Image): number {
	const symbol = built.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result');
	require(symbol !== undefined, 'fixture result has ordinary BSS storage');
	return built.linked.layout.header.bssAddress + symbol.offset;
}

function typeAddress(linked: LinkedBlua32Image, name: string): number {
	const descriptor = linked.layout.types.find(type => type.name === name);
	require(descriptor !== undefined, `missing declared type ${name}`);
	return descriptor.address;
}

export function runBrowserRecordConformance(sources: readonly BrowserFixtureSource[], optLevel: 0 | 3) {
	const system = buildBlua32Image({ domain: 'system', luaModules: sources.map(sourceModule),
		generatedLuaModules: [{ path: 'bmsx/blua32', source: BLUA32_FIRMWARE_MODULE_SOURCE }],
		loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel, traceStatements: 'erase',
		resetModule: 'kernel/reset', irqModule: 'kernel/irq', exceptionModule: 'kernel/cold_exception',
		preparedEntry: BIOS_PREPARED_ENTRY, exceptionBridge: BIOS_EXCEPTION_BRIDGE,
		managedEntries: BIOS_MANAGED_ENTRIES, preloadModules: SYSTEM_KERNEL_MODULES,
		biosExports: BIOS_FUNCTION_EXPORTS.filter(entry => entry.softwareResults !== undefined || entry.softwareLinkSymbol !== undefined),
	});
	const cart = buildBlua32Image({ domain: 'cart',
		luaModules: [{ path: 'main', source: cartSource }, { path: 'browser_model', source: modelSource }].map(sourceModule),
		generatedLuaModules: [], loadAddress: CART_ROM_BASE + 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes,
		optLevel, traceStatements: 'erase', biosImports: system.linked.biosImports,
	});
	const systemRom = packageImage(system), cartRom = packageImage(cart);
	const outcomes = [];
	for (const slot of [0, 1] as const) {
		const runtime = new Runtime({ systemRomBytes: systemRom,
			cartridgeSlots: slot === 0 ? cartridgeSlots(cartRom) : cartridgeSlots(null, cartRom),
			machineModel: PSX_MACHINE_SPEC }, {
			sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
		});
		runtime.boot();
		const { cpu, memory } = runtime.machine;
		const startup = system.linked.symbols.metadata.functionIds.indexOf('module:main/startup');
		require(startup !== -1, 'linked System startup exists');
		const entryPc = system.linked.layout.functions[startup].codeAddress;
		cpu.setExecutionHook((_domain, pc) => pc === entryPc, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		const boot = run(cpu, 1_000_000);
		require(boot.result === RunResult.ExecutionStopped && cpu.pc === entryPc
			&& cpu.backingAddress !== CPU_FIXED_VALUE_ADDRESS, 'real firmware reached its managed System entry');
		cpu.setExecutionHook(null, 0, 0);
		const execution = run(cpu, 40_000_000);
		require(execution.result === RunResult.Halted, `record program halted in socket ${slot}, got ${execution.result}`);
		const state = cpu.captureRuntimeState();
		require(!state.hardHalted && !state.exceptionActive, 'guest completed without a hardware or language fault');
		require(cpu.activeCartridgeSlot() === slot, 'executed the selected physical cartridge');
		const result = resultAddress(cart), systemResult = resultAddress(system);
		const words = Array.from({ length: 51 }, (_, index) => memory.readMappedWord(result + 4 * index));
		const expected = [17, 18, 29, 23, 0x3fc00000, ValueTag.True, 18, 31, ValueTag.Nil, 0, 1, ValueTag.Record];
		require(words.slice(0, expected.length).every((word, index) => word === expected[index]), `record fields after collection: ${words}`);
		require(words[16] === ValueTag.Record && words[17] === 0x1234, 'private child and final completion survived collection');
		const systemWords = Array.from({ length: 3 }, (_, index) => memory.readMappedWord(systemResult + 4 * index));
		require(systemWords[0] === 17 && systemWords[1] === words[14] && systemWords[2] === 1, 'System seed crossed the ordinary global Value boundary');
		const ids = words.slice(12, 16).map(address => memory.readMappedWord(address + 8));
		const expectedIds = [(typeAddress(cart.linked, 'browser_model.row') | (slot << 31)) >>> 0,
			typeAddress(system.linked, 'browser_schema.shared'), typeAddress(system.linked, 'browser_schema.shared'),
			typeAddress(system.linked, 'browser_schema.hidden_leaf')];
		require(ids.every((id, index) => id === expectedIds[index]), 'actual record headers retain their exact owner descriptors');
		const arrayExpected = [1, 3, ValueTag.Nil, 18, 7, 5, 18, ValueTag.False, 7];
		require(words.slice(18, 27).every((word, index) => word === arrayExpected[index]), `array values after collection: ${words}`);
		require(words[33] === 2 && words[34] === 2 && words[35] === 0x5678, 'array lengths and final completion survived collection');
		const arrayIds = words.slice(27, 33).map(address => memory.readMappedWord(address + 8));
		const arrayLengths = [1, 3, 2, 2, 2, 2];
		const expectedArrayIds = [typeAddress(system.linked, 'array<i32>'),
			(typeAddress(cart.linked, 'array<browser_schema.shared?>') | (slot << 31)) >>> 0,
			typeAddress(system.linked, 'array<i32>'), typeAddress(system.linked, 'array<browser_schema.hidden_leaf?>'),
			(typeAddress(cart.linked, 'array<browser_model.point>') | (slot << 31)) >>> 0,
			(typeAddress(cart.linked, 'array<value>') | (slot << 31)) >>> 0];
		require(arrayIds.every((id, index) => id === expectedArrayIds[index]), 'actual array headers retain exact System/local descriptors');
		for (const [index, address] of words.slice(27, 33).entries()) {
			require((memory.readMappedWord(address) & 0xffff00ff) === ValueTag.Array, 'managed body has Array kind');
			require(memory.readMappedWord(address + 12) === arrayLengths[index], 'managed array header has fixed length');
		}
		for (const address of words.slice(12, 16)) {
			require((memory.readMappedWord(address) & 0xffff00ff) === ValueTag.Record, 'managed body has Record kind');
			require(memory.readMappedWord(address + 12) === 0, 'managed header reserved word is initialized');
		}
		const unsignedExpected = [4294967295,2147483647,2147483648,3,0,4294967295,4294967295];
		require(words.slice(36,43).every((word, index) => word === unsignedExpected[index]), 'unsigned Buffer prefix, initialization and old aliases retain their full words');
		require(words[49] === 2 && words[50] === 43, 'the cart-owned inline Buffer copied and initialized its new array');
		const bufferIds = words.slice(43,49).map(address => memory.readMappedWord(address + 8));
		const expectedBufferIds = [typeAddress(system.linked, 'buffer<u32>'), typeAddress(system.linked, 'array<u32>'),
			typeAddress(system.linked, 'array<u32>'), typeAddress(system.linked, 'array<u32>'),
			(typeAddress(cart.linked, 'buffer<browser_model.point>') | (slot << 31)) >>> 0,
			(typeAddress(cart.linked, 'array<browser_model.point>') | (slot << 31)) >>> 0];
		require(bufferIds.every((id,index) => id === expectedBufferIds[index]), 'Buffer and replacement array retain exact System/cart owner TypeIds');
		require(words[44] !== words[45] && words[44] !== words[46] && words[45] !== words[46], 'every resize produced a fresh array while old aliases remained live');
		const snapshotter = new GuestValueSnapshot(new StringPool(memory), stockTables(memory), new ManagedRecords(memory));
		const snapshots = [words[43],words[47]].map(address => { snapshotter.begin(); return snapshotter.readValue(valueRecord(address)); });
		outcomes.push({ slot, words, systemWords, ids, arrayIds, bufferIds, snapshots, bootCycles: boot.cycles, executionCycles: execution.cycles });
	}
	return { system: base64(systemRom), cart: base64(cartRom), outcomes,
		types: { system: system.linked.layout.types.map(type => [type.name, type.bodyBytes]),
			cart: cart.linked.layout.types.map(type => [type.name, type.bodyBytes]) },
		imports: cart.linked.layout.contractManifest.filter(entry => entry.kind === 4).map(entry => entry.name) };
}
