import { StringPool } from '../../../machine/ts/machine/cpu/string_pool';
import { nativeHeapReference } from '../../helpers/native_heap/reference';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashBytes } from '../../../machine/ts/common/hash';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { asInteger, valueBool, valueFloat, valueInteger, valuePayload, valueTag, ValueTag } from '../../../machine/ts/machine/cpu/value';
import { RamHistory } from '../../../machine/ts/machine/runtime/history/ram_history';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { applyRuntimeCheckpointState, applyRuntimeSaveState, captureRuntimeSaveState, RuntimeRestoreOrigin } from '../../../machine/ts/machine/runtime/save_state';
import { decodeRuntimeSaveState, encodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { INSTRUCTION_BYTES, RegisterJumpMode } from '../../../machine/ts/spec/blua32/instruction_format';
import { decodeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { BASE_CYCLES, OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { executionDomainBit, SYSTEM_EXECUTION_DOMAIN_MASK } from '../../../machine/ts/spec/blua32/execution_domain';
import { CART_ROM_BASE, HEAP_PAGE_SIZE, RAM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { linkCartBlua32Image } from '../../../toolchain/ts/rompack/blua32_linker';
import { cartridgeSlots } from '../../helpers/cartridge';
import { BASE_FIRMWARE_MODULES } from '../../helpers/firmware_modules';
import { loadTestBiosUtilityModules } from '../../helpers/heap_service_system';
import { linkManagedTestSystem, TEST_CART_TRANSFER_SOURCE } from '../../helpers/managed_system';
import { parseLuaChunk } from '../../helpers/cpu_test_harness';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../../toolchain/ts/lua/compiler';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';
import { BIOS_FUNCTION_EXPORTS } from '../../../toolchain/ts/rompack/system';
import { GcPhase } from '../../helpers/native_heap/gc_heap';

const source = `local ok, t = pcall(function()
return {120, x = 63, b = 2, c = 3, d = 4, e = 5, f = 6, g = 7, h = 8}
end)
if not ok then return -9, t end
return t[1] + t.x, t`;
const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };
const deadText = 'bios call recover exhausted table backing '.repeat(144);
const dir = mkdtempSync('/tmp/bmsx-table-constructor-');
try {
	const native = nativeConformanceRunner('bmsx_heap_service_conformance_runner');
	for (const opt of [0, 3] as const) {
		const system = `
require('base')
function exception(error) halt_until_irq end
${TEST_CART_TRANSFER_SOURCE}`;
		const linkedSystem = linkManagedTestSystem(system, opt,
			[...loadTestBiosUtilityModules(), ...BASE_FIRMWARE_MODULES, { path: 'tty/console', source: 'return {}' }], BIOS_FUNCTION_EXPORTS);
		const systemRomBytes = writeTestBlua32Rom(linkedSystem);
		const biosFunctions = linkedSystem.biosImports.functions;
		const entry = biosFunctions.find(symbol => symbol.path === 'kernel/bios_create_table' && symbol.exportPathKey === 'construct');
		assert.ok(entry?.codeAddress !== undefined);
		const linkCart = (entrySource: string) => {
			const program = compileLuaChunkToProgram(parseLuaChunk(entrySource), [], { entrySource, optLevel: opt, biosFunctions });
			return linkCartBlua32Image(linkedSystem.biosImports, encodeCompiledProgramObject(program), program.metadata,
				CART_ROM_BASE + 0x100, PSX_MACHINE_SPEC.ramBytes);
		};
		const linkedCart = linkCart(source);
		const cartRomBytes = writeTestBlua32Rom(linkedCart);
		const { metadata, functionAddresses } = linkedCart.symbols;
		const frames = metadata.softwareFramesByFunction;
		const isConstructor = (call: NonNullable<typeof frames[number]>['calls'][number]) =>
			call.biosTarget?.path === entry.path && call.biosTarget.exportPathKey === entry.exportPathKey;
		const constructorFunction = frames.findIndex(frame => frame?.calls.some(isConstructor));
		assert.notEqual(constructorFunction, -1);
		const constructor = frames[constructorFunction]!.calls.find(isConstructor)!;
		const fn = linkedCart.layout.functions.find(record => record.address === functionAddresses[constructorFunction])!;
		const original = fn.codeAddress + constructor.wordOffset * INSTRUCTION_BYTES;
		const decoded = decodeBlua32InstructionAtPc(linkedCart.layout.textBytes, linkedCart.layout.header.textAddress, original);
		assert.equal(decoded.op, OpCode.JREG);
		assert.equal(decoded.c, RegisterJumpMode.Link);
		const rom = join(dir, `O${opt}.rom`);
		writeFileSync(rom, systemRomBytes);
		const cart = join(dir, `O${opt}-cart.rom`);
		writeFileSync(cart, cartRomBytes);
		for (const scenario of ['recovered', 'oom'] as const) {
			const runtime = new Runtime({ systemRomBytes, cartridgeSlots: cartridgeSlots(cartRomBytes), machineModel: PSX_MACHINE_SPEC }, input);
			runtime.boot();
			const { cpu, memory, scheduler } = runtime.machine, { heapAllocator: arena, gc } = nativeHeapReference(cpu);

			const framePc = () => cpu.readFramePc(cpu.getFrameDepth() - 1);
			const run = (cycles: number) => scheduler.runCpuSlice(0, cycles, undefined, CpuRunKind.Scheduled);
			cpu.setExecutionHook((_domain, at) => at === original, executionDomainBit(0), 0);
			for (let i = 0; i < 256 && framePc() !== original; ++i) run(4096);
			assert.equal(framePc(), original);
			cpu.setExecutionHook(null, 0, 0);

			nativeHeapReference(cpu).luaHeap.setCollectionTarget(nativeHeapReference(cpu).luaHeap.capacity());
			if (scenario === 'recovered') nativeHeapReference(cpu).stringPool.intern(deadText);
			while (arena.allocate(HEAP_PAGE_SIZE - 8, true)) { /* fill page fits */ }
			while (arena.allocate(16, true)) { /* fill small fits */ }
			const seed = join(dir, `O${opt}-${scenario}.seed`), partial = join(dir, `O${opt}-${scenario}.partial`);
			const nativePartial = join(dir, `O${opt}-${scenario}.native`);
			writeFileSync(seed, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
			const history = new RamHistory();
			history.start(memory);
			const baseline = history.capture(memory, null);
			const trace: string[] = [], expected: string[] = [];
			const observe = (command: string, outcome: string | number) => { trace.push(command); expected.push(String(outcome)); };
			function grant(cycles: number) {
				const result = run(cycles);
				const used = cycles - cpu.instructionBudgetRemaining;

				observe(`J ${cycles} 1`, `${result} ${used} ${+cpu.fixedInterruptActive()} ${arena.occupiedBytes()} ${nativeHeapReference(cpu).luaHeap.usedBytes()}`);
				return used;
			}
			const owner = cpu.activeThread.address, depth = cpu.getFrameDepth();
			assert.ok(grant(1) >= BASE_CYCLES[OpCode.JREG]);
			assert.equal(cpu.fixedInterruptActive(), false);
			assert.equal(framePc(), entry.codeAddress);
			for (let i = 0; i < 4096 && gc.phase() !== GcPhase.Strings; ++i) {
				assert.equal(cpu.fixedInterruptActive(), false, 'allocation recovery stays in the ordinary BIOS call');
				grant(57);
			}
			assert.equal(gc.phase(), GcPhase.Strings);
			assert.equal(cpu.activeThread.address, owner);
			assert.equal(cpu.getFrameDepth(), depth);
			const interrupted = captureRuntimeSaveState(runtime);
			const interruptedRam = history.capture(memory, baseline);
			writeFileSync(partial, encodeRuntimeSaveState(interrupted));
			const prefixLength = trace.length;
			function finish() {
				assert.equal(cpu.fixedInterruptActive(), false);
				for (let i = 0; i < 4096 && cpu.getFrameDepth() !== 0; ++i) grant(127);
				assert.equal(cpu.fixedInterruptActive(), false);
				assert.equal(cpu.getFrameDepth(), 0);
				const values = runtime.readCompletionValues();
				if (scenario === 'oom') {
					assert.equal(asInteger(values[0]), -9);
					assert.equal(valueTag(values[1]), ValueTag.String);
					assert.equal(new StringPool(cpu.memory).toString(valuePayload(values[1])), 'Out of memory.');
					observe('C', -9);
				} else {
					assert.equal(nativeHeapReference(cpu).stringPool.find(deadText), undefined);
					assert.equal(asInteger(values[0]), 183);
					assert.equal(valueTag(values[1]), ValueTag.Table);
					observe('C', 183);
				}
				const first = memory.ramBusEnd() - RAM_BASE, last = memory.ramData().length;
				observe(`H ${first} ${last}`, hashBytes(memory.ramData(), first, last - first));
			}
			finish();
			const wholeTrace = trace.slice(), wholeExpected = expected.slice();
			function check(name: string, state: string, commands: string[], output: string[]) {
				const log = join(dir, `${opt}-${scenario}-${name}.trace`);
				writeFileSync(log, commands.join('\n'));
				const observed = execFileSync(native, [rom, log, state, cart], { encoding: 'utf8' }).trimEnd().split('\n');
				const diff = observed.findIndex((row, index) => row !== output[index]);
				assert.equal(diff, -1, `${name} line ${diff}: TS=${output[diff]} C++=${observed[diff]}`);
				assert.equal(observed.length, output.length);
			}
			const tail = wholeTrace.slice(prefixLength), tailExpected = wholeExpected.slice(prefixLength);
			check('cold', seed, ['X', 'l', ...wholeTrace.slice(0, prefixLength), 's', `x ${nativePartial}`, ...tail, 'u', ...tail],
				[...wholeExpected, ...tailExpected]);
			check('portable', partial, ['X', ...tail], tailExpected);
			history.restore(memory, history.capture(memory, interruptedRam), interruptedRam);
			applyRuntimeCheckpointState(runtime, interrupted, RuntimeRestoreOrigin.HistorySeek);
			trace.length = expected.length = 0;
			finish();
			assert.deepEqual(trace, tail);
			assert.deepEqual(expected, tailExpected);
			applyRuntimeSaveState(runtime, decodeRuntimeSaveState(readFileSync(nativePartial), PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes));
			trace.length = expected.length = 0;
			finish();
			assert.deepEqual(trace, tail);
			assert.deepEqual(expected, tailExpected);
			console.log(`BIOS-CREATE-TABLE:PASS O${opt} ${scenario} (${wholeTrace.length} grant/RAM observations)`);
		}
		const protectedSource = `
return function()
	local function create() return {183; x=0, y=0, z=0} end
	local ok, result = pcall(create)
	if ok then return result[1], result end
	return result == 'Invalid argument.' and -17 or -1, result
end
`;
		const protectedBytes = writeTestBlua32Rom(linkCart(protectedSource));
		const protectedCart = join(dir, `O${opt}-protected.rom`);
		const protectedTrace = join(dir, `O${opt}-protected.trace`);
		const protectedSeed = join(dir, `O${opt}-protected.seed`);
		writeFileSync(protectedCart, protectedBytes);
		const runtime = new Runtime({ systemRomBytes, cartridgeSlots: cartridgeSlots(protectedBytes), machineModel: PSX_MACHINE_SPEC }, input);
		runtime.boot();
		const { cpu, scheduler } = runtime.machine;
		let bootResult = RunResult.Yielded;
		for (let i = 0; i < 256 && bootResult !== RunResult.Halted; ++i)
			bootResult = scheduler.runCpuSlice(0, 8192, undefined, CpuRunKind.Direct);
		assert.equal(bootResult, RunResult.Halted);
		const [closure] = runtime.readCompletionValues();
		assert.equal(valueTag(closure), ValueTag.Closure);
		cpu.beginCompletionCall(valuePayload(closure));
		cpu.setExecutionHook((_domain, at) => at === entry.codeAddress, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		const run = () => scheduler.runCpuSlice(0, 8192, undefined, CpuRunKind.Direct);
		let result = RunResult.Yielded;
		for (let i = 0; i < 128 && result === RunResult.Yielded; ++i) result = run();
		assert.equal(result, RunResult.ExecutionStopped);
		cpu.setExecutionHook(null, 0, 0);
		assert.equal(cpu.fixedInterruptActive(), false);
		const call = captureRuntimeSaveState(runtime);
		for (const [arraySize, expected, tag] of [
			[valueBool(false), -17, ValueTag.String], [valueFloat(1.5), -17, ValueTag.String],
			[valueInteger(32768), -17, ValueTag.String], [valueInteger(8), 183, ValueTag.Table],
		] as const) {
			applyRuntimeSaveState(runtime, call);
			const registers = cpu.activeThread.currentFrame!.registers;
			registers.set(1, arraySize);
			assert.equal(registers.get(2), valueInteger(3));
			writeFileSync(protectedSeed, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
			const commands = ['X'], rows: string[] = [];
			result = RunResult.Yielded;
			for (let i = 0; i < 128 && result === RunResult.Yielded; ++i) {
				result = run();
				commands.push('J 8192 0');
				rows.push(`${result} ${8192 - cpu.instructionBudgetRemaining} ${+cpu.fixedInterruptActive()} ${nativeHeapReference(cpu).heapAllocator.occupiedBytes()} ${nativeHeapReference(cpu).luaHeap.usedBytes()}`);
			}
			assert.equal(result, RunResult.Halted);
			assert.equal(cpu.readExceptionReturnFrameDepth(), -1);
			const values = runtime.readCompletionValues();
			assert.equal(asInteger(values[0]), expected);
			assert.equal(valueTag(values[1]), tag);
			if (tag === ValueTag.Table) {
				assert.equal(nativeHeapReference(cpu).gc.tables.arrayCapacity(valuePayload(values[1])), 8);
				assert.equal(nativeHeapReference(cpu).gc.tables.hashSize(valuePayload(values[1])), 4);
			}
			commands.push('c');
			rows.push(`2 ${ValueTag.Integer} ${valuePayload(values[0])} ${tag} ${valuePayload(values[1])}`);
			writeFileSync(protectedTrace, commands.join('\n'));
			assert.deepEqual(execFileSync(native, [rom, protectedTrace, protectedSeed, protectedCart], { encoding: 'utf8' }).trimEnd().split('\n'), rows);
		}
		console.log(`BIOS-CREATE-TABLE:PASS O${opt} invalid protected arguments and tagged result`);

	}
	rmSync(dir, { recursive: true });
} catch (error) {
	console.error(`Evidence retained: ${dir}`);
	throw error;
}
