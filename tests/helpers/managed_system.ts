import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { CPU_FIXED_VALUE_ADDRESS } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import type { OptimizationLevel } from '../../toolchain/ts/lua/compiler/optimizer';
import { buildBlua32Image, type Blua32StaticExport } from '../../toolchain/ts/rompack/blua32_image_builder';
import type { Blua32BiosFunctionExport } from '../../toolchain/ts/rompack/blua32_bios_imports';
import type { LinkedSystemBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { SYSTEM_KERNEL_MODULES } from '../../toolchain/ts/rompack/system';
import { BIOS_EXCEPTION_BRIDGE, BIOS_FUNCTION_EXPORTS, BIOS_MANAGED_ENTRIES, BIOS_PREPARED_ENTRY } from '../../toolchain/ts/rompack/system';
import { BLUA32_FIRMWARE_MODULE_SOURCE } from '../../toolchain/ts/rompack/blua32_firmware_module';
import { writeTestBlua32Rom } from './blua32';
import { cartridgeSlots } from './cartridge';

const resetModule = 'kernel/reset', irqModule = 'kernel/irq', exceptionModule = 'kernel/cold_exception';
export { MANAGED_CART_LAUNCH as TEST_CART_TRANSFER_SOURCE } from './managed_cart_launch';
const firmware = [
	resetModule, irqModule, exceptionModule, 'kernel/interrupts', BIOS_PREPARED_ENTRY.path,
	'kernel/heap_bootstrap', 'kernel/boot_diagnostics', 'kernel/system_image_bind', 'kernel/root_activation',
	'kernel/gc_stopped_roots', 'kernel/global_bank', 'kernel/warm_bindings',
	'kernel/boot_image_admission', 'kernel/value_type',
	'kernel/string_slice', 'kernel/allocate_string_slice', 'kernel/function_binding', 'kernel/byte_string_input', 'number/tointeger', 'string/from_bytes',
	BIOS_EXCEPTION_BRIDGE.path, 'kernel/exception_report', 'kernel/protected_scope', 'kernel/protected_return', 'kernel/coroutine_transfer',
	...BIOS_MANAGED_ENTRIES.map(entry => entry.path),
];

function systemModule(path: string, source: string, linkValues?: ReadonlyMap<string, number>) {
	return { path, displayPath: path.endsWith('.lua') ? path : path + '.lua', source, chunk: parseLuaChunk(source, path).chunk, linkValues };
}

/** A test program that receives the ordinary, firmware-prepared machine, not a host-created language environment. */
export function linkManagedTestSystem(source: string, optLevel: OptimizationLevel,
	extraModules: readonly { path: string; source: string; linkValues?: ReadonlyMap<string, number> }[] = [],
	biosExports: readonly Blua32BiosFunctionExport[] = [], entryPath = 'main',
	options: { resetSource?: string; irqSource?: string; exceptionSource?: string; userIrqEntry?: Blua32StaticExport } = {}) {
	const luaModules = Array.from(new Set([...firmware, ...SYSTEM_KERNEL_MODULES]), path =>
		systemModule(path, path === resetModule && options.resetSource !== undefined ? options.resetSource
			: path === irqModule && options.irqSource !== undefined ? options.irqSource
			: path === exceptionModule && options.exceptionSource !== undefined ? options.exceptionSource
				: readFileSync('machine/bios/' + path + '.lua', 'utf8')));
	for (const { path, source, linkValues } of extraModules) luaModules.push(systemModule(path, source, linkValues));
	luaModules.push(systemModule(entryPath, source.startsWith('module<entry>') ? source : 'module<entry>\n' + source));
	const generatedLuaModules = extraModules.some(module => module.path === 'bmsx/blua32') ? []
		: [{ path: 'bmsx/blua32', source: BLUA32_FIRMWARE_MODULE_SOURCE }];
	// These fixtures always assemble the stock kernel. Keep its actual physical
	// entry contracts even when the fixture doesn't expose the stock public slots.
	const installedExports = [...biosExports, ...BIOS_FUNCTION_EXPORTS.filter(entry => (entry.softwareResults !== undefined || entry.softwareLinkSymbol !== undefined)
		&& !biosExports.some(symbol => symbol.path === entry.path && symbol.exportPathKey === entry.exportPathKey))];
	const { linked, object, diagnosticSources } = buildBlua32Image({
		domain: 'system', luaModules, generatedLuaModules, loadAddress: 0x100,
		ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel, traceStatements: 'erase',
		resetModule, irqModule, exceptionModule, preparedEntry: BIOS_PREPARED_ENTRY, userIrqEntry: options.userIrqEntry,
		exceptionBridge: BIOS_EXCEPTION_BRIDGE,
		managedEntries: BIOS_MANAGED_ENTRIES,
		preloadModules: SYSTEM_KERNEL_MODULES, biosExports: installedExports,
	});
	return Object.assign(linked, { object, diagnosticSources });
}

const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };

/** Follow firmware from the physical reset bank to its ordinary System entry. */
export function bootManagedTestSystem(linked: LinkedSystemBlua32Image,
	entryPath = 'main', slots = cartridgeSlots()) {
	const startup = linked.symbols.metadata.functionIds.indexOf(`module:${entryPath}/startup`);
	assert.notEqual(startup, -1, 'the linked program has a managed startup');
	const runtime = new Runtime({ systemRomBytes: writeTestBlua32Rom(linked), cartridgeSlots: slots, machineModel: PSX_MACHINE_SPEC }, input);
	runtime.boot();
	const { cpu } = runtime.machine;
	assert.equal(cpu.backingAddress, CPU_FIXED_VALUE_ADDRESS);
	const entryPc = linked.layout.functions[startup].codeAddress;
	cpu.setExecutionHook((_domain, pc) => pc === entryPc, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	let result = RunResult.Yielded, remaining = 1_000_000;
	while (result === RunResult.Yielded && remaining > 0) {
		result = cpu.run(remaining);
		remaining = cpu.instructionBudgetRemaining;
	}
	assert.equal(result, RunResult.ExecutionStopped);
	cpu.setExecutionHook(null, 0, 0);
	assert.equal(cpu.pc, entryPc, 'the BIOS transferred to the managed System startup');
	assert.notEqual(cpu.backingAddress, CPU_FIXED_VALUE_ADDRESS);
	return runtime.machine;
}
