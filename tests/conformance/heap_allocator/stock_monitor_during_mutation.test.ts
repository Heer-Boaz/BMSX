import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hashBytes } from '../../../machine/ts/common/hash';
import { AcceptedInterruptKind, CpuRunKind } from '../../../machine/ts/machine/cpu/cpu';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { applyRuntimeSaveState, captureRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { encodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { parseSystemRomImage } from '../../../machine/ts/rompack/image';
import { CPU_CAUSE_CODE_SYSCALL, CPU_CAUSE_NMI } from '../../../machine/ts/spec/blua32/cop0';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../../machine/ts/spec/blua32/execution_domain';
import { IO_IRQ_FLAGS, IO_IRQ_MASK, IRQ_DMA0_DONE, IO_SYS_STATUS, IO_SYS_SUPERVISOR_FAULT_SEQUENCE, SYS_STATUS_SUPERVISOR_ACTIVE, SYS_STATUS_SUPERVISOR_RESUMABLE } from '../../../machine/ts/spec/bmsx/io';
import { CART_ROM_BASE, RAM_BASE, SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../../toolchain/ts/lua/compiler';
import { readBlua32BiosImports } from '../../../toolchain/ts/rompack/blua32_bios_imports';
import { linkCartBlua32Image } from '../../../toolchain/ts/rompack/blua32_linker';
import { loadBlua32ToolingImage } from '../../../toolchain/ts/rompack/blua32_media';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { cartridgeSlots } from '../../helpers/cartridge';
import { parseLuaChunk } from '../../helpers/cpu_test_harness';
import { STOCK_ARENA_OCCUPIED_OFFSET, stockHeapManagementOffset } from '../../../toolchain/ts/firmware/stock_heap_layout';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

test('hardware interrupts return to a heap mutator before running cartridge or monitor code', async t => {
	const dir = mkdtempSync(join(tmpdir(), 'bmsx-stock-mutator-nmi-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	execFileSync(process.execPath, ['--import', 'tsx', 'scripts/rompacker/rompacker.ts', '--mode', 'bios',
		'-respath', 'machine/bios/res', '--debug', '-O3', '--output-dir', dir, '--store-dir', join(dir, 'store')]);
	const systemPath = join(dir, 'system', 'bmsx-bios.debug.rom');
	const system = readFileSync(systemPath);
	const imports = readBlua32BiosImports(system);
	const constructor = imports.functions.find(symbol => symbol.path === 'kernel/bios_create_table' && symbol.exportPathKey === 'construct');
	assert.ok(constructor?.codeAddress !== undefined);
	const metadata = loadBlua32ToolingImage(parseSystemRomImage(system), SYSTEM_ROM_BASE, -1)!.symbols!.metadata;
	const pendingAddress = metadata.staticScopes.declarations.find(symbol => symbol.name === 'monitor_pending'
		&& symbol.definition.path === 'kernel/interrupts')!.address!;
	const sampledPcAddress = metadata.staticScopes.declarations.find(symbol => symbol.name === 'monitor_nmi_epc'
		&& symbol.definition.path === 'kernel/exception_bridge')!.address!;
	assert.ok(pendingAddress >= RAM_BASE);
	const source = `module<entry>
bss report: word
bss callback_report: word
function irq(flags)
	if (flags & ${IRQ_DMA0_DONE}) ~= 0 then
		assert(*report == 42)
		local nested = {published[1], published[2]}
		*callback_report = *callback_report + nested[1] + nested[2]
	end
end
mem[${IO_IRQ_MASK}] = 0
local spin<const> = assert(load('while true do end', '=loaded-idle', 't', {}))
*report = 1
local constructed<const> = {19, 23}
published = constructed
*report = constructed[1] + constructed[2]
spin()
`;
	const program = compileLuaChunkToProgram(parseLuaChunk(source), [], { entrySource: source, optLevel: 3, biosFunctions: imports.functions });
	const cart = linkCartBlua32Image(imports, encodeCompiledProgramObject(program), program.metadata,
		CART_ROM_BASE + 0x100, PSX_MACHINE_SPEC.ramBytes);
	const cartPath = join(dir, 'cart.rom'), cartBytes = writeTestBlua32Rom(cart);
	writeFileSync(cartPath, cartBytes);
	let request = false;
	const runtime = new Runtime({ systemRomBytes: system,
		cartridgeSlots: cartridgeSlots(cartBytes), machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => request, applyInputControllerVibrationEffect() {},
	});
	runtime.boot();
	const { cpu, memory, scheduler, gxGpu, inputController } = runtime.machine;
	const { frameScheduler } = runtime;
	const occupied = stockHeapManagementOffset(memory) + STOCK_ARENA_OCCUPIED_OFFSET;
	const reportAddress = cart.symbols.metadata.staticScopes.declarations.find(symbol => symbol.name === 'report')!.address!;
	const status = () => memory.readIoU32(IO_SYS_STATUS);
	const pending = () => memory.readRamRecordWord(pendingAddress);
	const report = () => memory.readRamRecordWord(reportAddress);
	const drain = () => {
		if (gxGpu.backendCommandDrainPending()) gxGpu.retireExecutedCommands();
	};
	let before = 0, interruptedPc = 0;
	cpu.setExecutionHook((_domain, pc) => {
		if (!cpu.isUserMode() || cpu.activeCartridgeSlot() !== 0) return false;
		if (report() === 1 && pc === constructor.codeAddress) before = memory.readRamRecordWord(occupied);
		if (before === 0 || memory.readRamRecordWord(occupied) <= before) return false;
		interruptedPc = pc;
		return true;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	for (let grant = 0; grant < 1024 && interruptedPc === 0; ++grant) {
		drain();
		frameScheduler.runCyclesToNextLogicalTick(65536);
	}
	assert.ok(interruptedPc !== 0, 'stop after the real constructor reserves backing and before publication');
	assert.equal(cpu.fixedInterruptActive(), false);
	assert.equal(pending(), 0);
	assert.equal(report(), 1);

	await t.test('a maskable IRQ acknowledges its source without allocating, then the deferred callback allocates', () => {
		const irqRuntime = new Runtime({ systemRomBytes: system, cartridgeSlots: cartridgeSlots(cartBytes),
			machineModel: PSX_MACHINE_SPEC }, {
			sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
		});
		irqRuntime.boot();
		applyRuntimeSaveState(irqRuntime, captureRuntimeSaveState(runtime));
		const { cpu, memory, irqController, scheduler } = irqRuntime.machine;
		const reserved = memory.readRamRecordWord(occupied);
		const start = memory.ramBusEnd() - RAM_BASE, end = stockHeapManagementOffset(memory);
		const interruptedHeap = hashBytes(memory.ramData(), start, end - start);
		const callback = cart.symbols.metadata.staticScopes.declarations.find(symbol => symbol.name === 'callback_report')!.address!;
		memory.writeMappedWord(IO_IRQ_MASK, IRQ_DMA0_DONE);
		irqController.raise(IRQ_DMA0_DONE);
		const snapshot = join(dir, 'maskable.state');
		writeFileSync(snapshot, encodeRuntimeSaveState(captureRuntimeSaveState(irqRuntime)));
		const commands = ['X'], expected: string[] = [];
		const grant = (cycles: number) => {
			const result = scheduler.runCpuSlice(0, cycles, 0, CpuRunKind.Scheduled);
			commands.push(`E ${cycles}`);
			expected.push([result, cycles - cpu.instructionBudgetRemaining, memory.ramBusEnd(), cpu.activeCartridgeSlot()].join(' '));
		};
		// A second accepted edge of the same source is not a coalesced
		// pending bit. Neither vector may enter the interrupted allocator.
		for (let edge = 0; edge < 2; ++edge) {
			if (edge !== 0) {
				irqController.raise(IRQ_DMA0_DONE);
				commands.push(`i ${IRQ_DMA0_DONE}`);
			}
			assert.ok(cpu.enterPendingInterrupt());
			assert.equal(cpu.readEpcWord(), interruptedPc);
			commands.push('I'); expected.push('1');
			for (let n = 0; n < 1024 && cpu.fixedInterruptActive(); ++n) grant(1);
			assert.equal(cpu.fixedInterruptActive(), false);
			assert.equal(memory.readRamRecordWord(occupied), reserved);
			assert.equal(hashBytes(memory.ramData(), start, end - start), interruptedHeap);
			commands.push(`H ${start} ${end}`); expected.push(String(interruptedHeap));
			for (const address of [IO_IRQ_FLAGS, callback, reportAddress]) {
				const actual = memory.readMappedWord(address);
				if (address === IO_IRQ_FLAGS) assert.equal(actual & IRQ_DMA0_DONE, 0);
				else assert.equal(actual, address === reportAddress ? 1 : 0);
				commands.push(`M ${address}`); expected.push(`${actual} 0`);
			}
		}
		for (let n = 0; n < 2048 && memory.readRamRecordWord(callback) < 84; ++n) grant(127);
		for (const [address, value] of [[callback, 84], [reportAddress, 42]]) {
			assert.equal(memory.readRamRecordWord(address), value);
			commands.push(`M ${address}`); expected.push(`${value} 0`);
		}
		const trace = join(dir, 'maskable.trace');
		writeFileSync(trace, commands.join('\n'));
		const native = nativeConformanceRunner('bmsx_machine_conformance_runner');
		assert.deepEqual(execFileSync(native, [systemPath, trace, snapshot, cartPath], { encoding: 'utf8' }).trimEnd().split('\n'), expected);
	});

	// Keep the CPU stopped while a real VBlank samples the input line and
	// the System device finishes its producer/bus/GPU fence.
	request = true;
	for (let grant = 0; grant < 1024 && cpu.peekPendingInterrupt() !== AcceptedInterruptKind.NonMaskable; ++grant) {
		drain();
		frameScheduler.runDevicesToNextLogicalTick(65536);
	}
	assert.equal(cpu.peekPendingInterrupt(), AcceptedInterruptKind.NonMaskable);
	assert.equal(memory.readIoU32(IO_IRQ_MASK), 0);
	assert.equal(status() & (SYS_STATUS_SUPERVISOR_ACTIVE | SYS_STATUS_SUPERVISOR_RESUMABLE), SYS_STATUS_SUPERVISOR_ACTIVE);
	const snapshot = join(dir, 'interrupted.state');
	writeFileSync(snapshot, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
	cpu.setExecutionHook(null, 0, 0);
	const commands = ['X', 'I'], expected = ['1'];
	assert.ok(cpu.enterPendingInterrupt());
	assert.equal(cpu.fixedInterruptActive(), true);
	assert.equal(cpu.readCauseWord(), CPU_CAUSE_NMI);
	assert.equal(cpu.readEpcWord(), interruptedPc);
	const observe = () => {
		const first = pendingAddress - RAM_BASE;
		commands.push('Z', `H ${first} ${first + 4}`);
		expected.push([cpu.readCauseWord(), cpu.readLuaFaultReasonWord(), cpu.readEpcWord()].join(' '),
			String(hashBytes(memory.ramData(), first, 4)));
	};
	const step = () => {
		const result = scheduler.runCpuSlice(0, 1, 0, CpuRunKind.Scheduled);
		commands.push('E 1');
		expected.push([result, 1 - cpu.instructionBudgetRemaining, memory.ramBusEnd(), cpu.activeCartridgeSlot()].join(' '));
	};
	observe();
	for (let grant = 0; grant < 512 && cpu.fixedInterruptActive(); ++grant) step();
	assert.equal(cpu.fixedInterruptActive(), false, 'the fixed NMI handler returns without entering the monitor');
	assert.equal(pending(), 1);
	assert.equal(memory.readRamRecordWord(sampledPcAddress), interruptedPc);
	commands.push(`M ${sampledPcAddress}`); expected.push(`${interruptedPc} 0`);
	assert.equal(status() & SYS_STATUS_SUPERVISOR_RESUMABLE, 0);
	assert.equal(memory.readRamRecordWord(occupied) > before, true);
	observe();

	for (let grant = 0; grant < 100000 && !(cpu.fixedInterruptActive() && cpu.readCauseWord() === CPU_CAUSE_CODE_SYSCALL); ++grant) step();
	assert.equal(cpu.fixedInterruptActive(), true);
	assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_SYSCALL, 'the pending request uses the existing supervisor entry');
	assert.equal(report(), 42, 'the cartridge reached its non-yielding loop after publishing the table');
	observe();
	const trace = join(dir, 'trace');
	writeFileSync(trace, commands.join('\n'));
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner');
	assert.deepEqual(execFileSync(native, [systemPath, trace, snapshot, cartPath], { encoding: 'utf8' }).trimEnd().split('\n'), expected);

	request = false;
	for (let grant = 0; grant < 1024 && (status() & SYS_STATUS_SUPERVISOR_RESUMABLE) === 0; ++grant) {
		drain();
		frameScheduler.runCyclesToNextLogicalTick(65536);
	}
	assert.notEqual(status() & SYS_STATUS_SUPERVISOR_RESUMABLE, 0, 'the real monitor takes the deferred request');
	assert.equal(pending(), 0);
	const monitorPcAddress = metadata.staticScopes.declarations.find(symbol => symbol.name === 'monitor_entry_epc'
		&& symbol.definition.path === 'shell/commands')!.address!;
	for (let grant = 0; grant < 1024 && memory.readRamRecordWord(monitorPcAddress) === 0; ++grant) {
		drain();
		frameScheduler.runCyclesToNextLogicalTick(65536);
	}
	assert.equal(memory.readRamRecordWord(monitorPcAddress), interruptedPc, 'monitor inspection uses the physical NMI site, not the later dispatch');
	for (let grant = 0; grant < 1024 && inputController.captureState().supervisorRequestLineHigh; ++grant) {
		drain();
		frameScheduler.runCyclesToNextLogicalTick(65536);
	}
	assert.equal(inputController.captureState().supervisorRequestLineHigh, false, 'VBlank samples the line low before its next rise');
	request = true;
	for (let grant = 0; grant < 1024 && (status() & SYS_STATUS_SUPERVISOR_ACTIVE) !== 0; ++grant) {
		drain();
		frameScheduler.runCyclesToNextLogicalTick(65536);
	}
	assert.equal(report(), 42, `monitor return resumes the constructor: system status ${status()}, CPU cause ${cpu.readCauseWord()}, Lua fault ${cpu.readLuaFaultReasonWord()}, EPC ${cpu.readEpcWord()}`);
	assert.equal(status() & SYS_STATUS_SUPERVISOR_ACTIVE, 0);
	assert.equal(memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE), 0);
});
