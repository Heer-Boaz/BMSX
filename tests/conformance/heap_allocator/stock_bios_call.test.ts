import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readLE32 } from '../../../machine/ts/common/endian';
import { CpuRunKind } from '../../../machine/ts/machine/cpu/cpu';
import { valueInteger, valuePayload } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { captureRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { encodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { parseSystemRomImage } from '../../../machine/ts/rompack/image';
import { IO_IRQ_ACK, IO_IRQ_MASK, IO_SYS_SUPERVISOR_FAULT_DOMAIN, IO_SYS_SUPERVISOR_FAULT_SEQUENCE, IRQ_VBLANK } from '../../../machine/ts/spec/bmsx/io';
import { CART_ROM_BASE, HEAP_PAGE_SIZE, SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { CPU_CAUSE_CODE_MASK, CPU_CAUSE_CODE_SYSCALL, CPU_CAUSE_CODE_TRAP } from '../../../machine/ts/spec/blua32/cop0';
import { BIOS_FAULT_OUT_OF_MEMORY } from '../../helpers/bios_fault_reason';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../../machine/ts/spec/blua32/execution_domain';
import { BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET } from '../../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES } from '../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../../toolchain/ts/lua/compiler';
import { readBlua32BiosImports } from '../../../toolchain/ts/rompack/blua32_bios_imports';
import { decodeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { linkCartBlua32Image } from '../../../toolchain/ts/rompack/blua32_linker';
import { loadBlua32ToolingImage } from '../../../toolchain/ts/rompack/blua32_media';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { cartridgeSlots } from '../../helpers/cartridge';
import { parseLuaChunk } from '../../helpers/cpu_test_harness';
import { nativeHeapReference } from '../../helpers/native_heap/reference';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

test('a VBlank raised during ordinary BIOS table construction is delivered after the heap is consistent', () => {
	mkdirSync('tmp', { recursive: true });
	const dir = mkdtempSync(join('tmp', 'stock-bios-call-'));
	try {
		execFileSync(process.execPath, ['--import', 'tsx', 'scripts/rompacker/rompacker.ts',
			'--mode', 'bios', '-respath', 'machine/bios/res', '-O3', '--output-dir', dir, '--store-dir', join(dir, 'store')]);
		const system = readFileSync(join(dir, 'system', 'bmsx-bios.rom'));
		const imports = readBlua32BiosImports(system);
		const entry = imports.functions.find(symbol => symbol.path === 'kernel/bios_create_table' && symbol.exportPathKey === 'construct');
		assert.ok(entry?.codeAddress !== undefined, 'the table constructor has an ordinary executable entry');
		const firstPc = entry.codeAddress;
		const endPc = firstPc + readLE32(system, entry.functionAddress + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET);
		const entrySource = `module<entry>
bss observations: word[3]
function irq(flags)
	assert((flags & ${IRQ_VBLANK}) ~= 0 and observations[0] == 42)
	local in_irq<const> = {37}
	observations[1] = in_irq[1]
end
mem[${IO_IRQ_ACK}] = ${IRQ_VBLANK}
mem[${IO_IRQ_MASK}] = ${IRQ_VBLANK}
local in_cart<const> = {19, 23}
observations[0] = in_cart[1] + in_cart[2]
while observations[1] == 0 do halt_until_irq end
observations[2] = in_cart[1] * in_cart[2]
mem[${IO_IRQ_MASK}] = 0
halt_until_irq
`;
		const compiled = compileLuaChunkToProgram(parseLuaChunk(entrySource), [],
			{ entrySource, optLevel: 3, biosFunctions: imports.functions });
		const linked = linkCartBlua32Image(imports, encodeCompiledProgramObject(compiled), compiled.metadata,
			CART_ROM_BASE + 0x100, PSX_MACHINE_SPEC.ramBytes);
		const runtime = new Runtime({ systemRomBytes: system, cartridgeSlots: cartridgeSlots(writeTestBlua32Rom(linked)),
			machineModel: PSX_MACHINE_SPEC }, {
			sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
		});
		runtime.boot();
		const { cpu, gxGpu, memory, irqController } = runtime.machine;
		const out = linked.layout.header.bssAddress;
		const arena = nativeHeapReference(cpu).heapAllocator;
		let entryOccupied: number | undefined;
		let injected = false, returnedToConstructor = false;
		const seed = join(dir, 'allocator-irq.state');
		cpu.setExecutionHook((_domain, pc) => {
			if (!cpu.isUserMode() || cpu.activeCartridgeSlot() !== 0 || memory.readMappedU32LE(out) !== 0) return false;
			if (entryOccupied === undefined && pc === firstPc) entryOccupied = arena.occupiedBytes();
			if (entryOccupied === undefined) return false;
			assert.equal(cpu.systemResetInhibited(), false);
			assert.equal(cpu.fixedInterruptActive(), false, 'construction is not running in the exception bank');
			// Raise the line inside the allocator, after its physical occupancy
			// has changed, rather than on the constructor's first instruction.
			const inConstructor = pc >= firstPc && pc < endPc;
			if (injected && inConstructor) returnedToConstructor = true;
			if (!injected && !inConstructor && arena.occupiedBytes() > entryOccupied) {
				irqController.raise(IRQ_VBLANK);
				assert.equal(cpu.canAcceptMaskableInterruptLine(), true);
				injected = true;
				return true;
			}
			assert.equal(memory.readMappedU32LE(out + 4), 0, 'the allocating IRQ callback has not run');
			return false;
		}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		for (let grant = 0; grant < 2048 && !injected; ++grant) {
			if (gxGpu.backendCommandDrainPending()) gxGpu.retireExecutedCommands();
			runtime.frameScheduler.runCyclesToNextLogicalTick(65536);
		}
		assert.ok(injected, 'stopped at the raised IRQ before leaving the allocation');
		writeFileSync(seed, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
		const commands = ['X'], observations: string[] = [];
		for (let grant = 0; grant < 2048 && memory.readMappedU32LE(out + 8) === 0; ++grant) {
			if (gxGpu.backendCommandDrainPending()) {
				gxGpu.retireExecutedCommands();
				commands.push('>');
			}
			commands.push('p 65536');
			const { scheduler } = runtime.machine, frames = runtime.frameScheduler;
			const before = scheduler.nowCycles, tick = frames.lastTickSequence;
			const done = frames.runCyclesToNextLogicalTick(65536);
			observations.push([Number(done), scheduler.nowCycles - before, frames.lastTickSequence - tick, Number(cpu.isHaltedUntilIrq())].join(' '));
		}
		const state = cpu.captureRuntimeState();
		assert.ok(injected && returnedToConstructor, `no mid-allocation IRQ and return to constructor 0x${firstPc.toString(16)} in user mode: `
			+ `domain ${state.executionCartridgeSlot}, last PC 0x${state.lastPc.toString(16)}, `
			+ `cause 0x${state.causeWord.toString(16)}, EPC 0x${state.epcWord.toString(16)}, fault ${state.luaFaultReasonWord}`);
		assert.deepEqual([0, 1, 2].map(i => memory.readMappedU32LE(out + 4 * i)), [42, 37, 437]);
		for (let i = 0; i < 3; ++i) commands.push(`M ${out + 4 * i}`);
		const trace = join(dir, 'irq.trace'), cart = join(dir, 'cart.rom');
		writeFileSync(trace, commands.join('\n'));
		writeFileSync(cart, writeTestBlua32Rom(linked));
		const observed = execFileSync(nativeConformanceRunner('bmsx_machine_conformance_runner'),
			[join(dir, 'system', 'bmsx-bios.rom'), trace, seed, cart], { encoding: 'utf8' }).trimEnd().split('\n');
		assert.deepEqual(observed, [...observations, '42 0', '37 0', '437 0'], 'native resume delivers the allocating callback after publication');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('ordinary BIOS table construction reports OOM at the cartridge jump', t => {
	mkdirSync('tmp', { recursive: true });
	const dir = mkdtempSync(join('tmp', 'stock-bios-oom-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	execFileSync(process.execPath, ['--import', 'tsx', 'scripts/rompacker/rompacker.ts', '--mode', 'bios',
		'-respath', 'machine/bios/res', '--debug', '-O3', '--output-dir', dir, '--store-dir', join(dir, 'store')]);
	const systemPath = join(dir, 'system', 'bmsx-bios.debug.rom');
	const system = readFileSync(systemPath);
	const imports = readBlua32BiosImports(system);
	const constructor = imports.functions.find(symbol => symbol.path === 'kernel/bios_create_table' && symbol.exportPathKey === 'construct');
	assert.ok(constructor?.codeAddress !== undefined);
	const path = 'constructor-oom.lua';
	const entrySource = `module<entry>
mem[${IO_IRQ_MASK}] = 0
local table<const> = {19, 23}
return table, table[1]
`;
	const compiled = compileLuaChunkToProgram(parseLuaChunk(entrySource, path), [],
		{ entrySource, optLevel: 3, biosFunctions: imports.functions });
	const linked = linkCartBlua32Image(imports, encodeCompiledProgramObject(compiled), compiled.metadata,
		CART_ROM_BASE + 0x100, PSX_MACHINE_SPEC.ramBytes);
	const cart = writeTestBlua32Rom(linked, new Map([[path, { displayPath: path, source: entrySource }]]));
	const runtime = new Runtime({ systemRomBytes: system, cartridgeSlots: cartridgeSlots(cart), machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	runtime.boot();
	const { cpu, gxGpu, memory, scheduler } = runtime.machine;
	let atConstructor = false;
	cpu.setExecutionHook((_domain, pc) => {
		atConstructor = pc === constructor.codeAddress && cpu.activeCartridgeSlot() === 0 && cpu.isUserMode();
		return atConstructor;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	const { frameScheduler } = runtime;
	for (let grant = 0; grant < 2048 && !atConstructor; ++grant) {
		if (gxGpu.backendCommandDrainPending()) gxGpu.retireExecutedCommands();
		frameScheduler.runCyclesToNextLogicalTick(65536);
	}
	assert.ok(atConstructor);
	cpu.setExecutionHook(null, 0, 0);
	const registers = cpu.activeThread.currentFrame!.registers;
	const link = valuePayload(registers.get(0));
	const issue = link - INSTRUCTION_BYTES;
	assert.equal(decodeBlua32InstructionAtPc(cart, CART_ROM_BASE, issue).op, OpCode.JREG);
	assert.equal(cpu.fixedInterruptActive(), false);
	// Admit a valid maximum array hint at the call boundary. A two-slot
	// request can recover just enough room by collecting startup garbage.
	registers.set(1, valueInteger(0x7fff));
	const { heapAllocator: arena, luaHeap } = nativeHeapReference(cpu);
	luaHeap.setCollectionTarget(luaHeap.capacity());
	// Leave room for small diagnostic allocations but not the requested
	// contiguous array. No fixture intervention after the call begins.
	while (arena.unoccupiedBytes() > 65536 + HEAP_PAGE_SIZE)
		assert.notEqual(arena.allocate(HEAP_PAGE_SIZE - 8, true), 0);
	const seed = join(dir, 'pressure.state');
	writeFileSync(seed, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
	const commands = ['X'], observations: string[] = [];
	const cycles = 97;
	for (let grant = 0; grant < 65536 && !cpu.fixedInterruptActive(); ++grant) {
		const result = scheduler.runCpuSlice(0, cycles, undefined, CpuRunKind.Scheduled);
		commands.push(`E ${cycles}`);
		observations.push(`${result} ${cycles - cpu.instructionBudgetRemaining} ${memory.ramBusEnd()} ${cpu.activeCartridgeSlot()}`);
	}
	assert.equal(cpu.fixedInterruptActive(), true, 'exhaustion reaches the real exception vector');
	if ((cpu.readCauseWord() & CPU_CAUSE_CODE_MASK) !== CPU_CAUSE_CODE_SYSCALL) {
		const epc = cpu.readEpcWord();
		assert.fail(`fault reason ${cpu.readLuaFaultReasonWord()} at 0x${epc.toString(16)}, issue 0x${issue.toString(16)}, `
			+ JSON.stringify(decodeBlua32InstructionAtPc(system, SYSTEM_ROM_BASE, epc)));
	}
	commands.push('Z');
	observations.push(`${cpu.readCauseWord()} ${cpu.readLuaFaultReasonWord()} ${cpu.readEpcWord()}`);
	const tracePath = join(dir, 'pressure.trace'), cartPath = join(dir, 'cart.rom');
	writeFileSync(cartPath, cart);
	for (let grant = 0; grant < 1024 && memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE) === 0; ++grant) {
		if (gxGpu.backendCommandDrainPending()) {
			gxGpu.retireExecutedCommands();
			commands.push('>');
		}
		const before = scheduler.nowCycles, tick = frameScheduler.lastTickSequence;
		const done = frameScheduler.runCyclesToNextLogicalTick(65536);
		commands.push('p 65536');
		observations.push([Number(done), scheduler.nowCycles - before, frameScheduler.lastTickSequence - tick, Number(cpu.isHaltedUntilIrq())].join(' '));
	}
	assert.equal(memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE), 1, 'the terminal completes the fault report');
	assert.equal(memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_DOMAIN), 0);
	const tooling = loadBlua32ToolingImage(parseSystemRomImage(system), SYSTEM_ROM_BASE, -1);
	const symbols = tooling!.symbols!.metadata.staticScopes.declarations;
	const address = (name: string) => symbols.find(symbol => symbol.name === name)!.address!;
	const report = address('monitor_entry');
	assert.equal(memory.readRamRecordWord(report + 4), CPU_CAUSE_CODE_TRAP);
	assert.equal(memory.readRamRecordWord(report + 8), issue, 'the terminal gets the cart call site, not the SVC in System ROM');
	assert.equal(memory.readRamRecordWord(report + 16), BIOS_FAULT_OUT_OF_MEMORY);
	assert.equal(memory.readRamRecordWord(address('source_location_valid')), 1);
	assert.equal(memory.readRamRecordWord(address('source_location_line')), 3);
	const reportWords = [IO_SYS_SUPERVISOR_FAULT_SEQUENCE, IO_SYS_SUPERVISOR_FAULT_DOMAIN, report + 4, report + 8,
		report + 16, address('source_location_valid'), address('source_location_line')];
	for (const word of reportWords) commands.push(`M ${word}`);
	observations.push(...[1, 0, CPU_CAUSE_CODE_TRAP, issue, BIOS_FAULT_OUT_OF_MEMORY, 1, 3].map(word => `${word} 0`));
	writeFileSync(tracePath, commands.join('\n'));
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner');
	const observed = execFileSync(native, [systemPath, tracePath, seed, cartPath], { encoding: 'utf8' }).trimEnd().split('\n');
	assert.equal(observed.length, observations.length);
	const mismatch = observed.findIndex((row, index) => row !== observations[index]);
	assert.equal(mismatch, -1, `OOM replay observation ${mismatch}: TS=${observations[mismatch]}, C++=${observed[mismatch]}`);
});
