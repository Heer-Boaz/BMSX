import { readStockGlobalValue } from '../../../toolchain/ts/firmware/stock_global_bank';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hashBytes } from '../../../machine/ts/common/hash';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { TableHeader, TableRecords } from '../../../toolchain/ts/firmware/stock_tables';
import { ValueTag, valueInteger, valueNil, valuePayload } from '../../../machine/ts/machine/cpu/value';
import { advanceRuntimeTime } from '../../../machine/ts/machine/runtime/cpu_executor';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { captureRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { encodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { INSTRUCTION_BYTES, RegisterJumpMode } from '../../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { IO_IRQ_MASK } from '../../../machine/ts/spec/bmsx/io';
import { CART_ROM_BASE, RAM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../../toolchain/ts/lua/compiler';
import { decodeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { readBlua32BiosImports } from '../../../toolchain/ts/rompack/blua32_bios_imports';
import { linkCartBlua32Image } from '../../../toolchain/ts/rompack/blua32_linker';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { cartridgeSlots } from '../../helpers/cartridge';
import { parseLuaChunk } from '../../helpers/cpu_test_harness';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';
import { nativeHeapReference } from '../../helpers/native_heap/reference';

const source = `bss command: word
local target = {}
local function forward(_, key, value) target[key] = value end
table_owner = { __newindex = forward, other = 26, proved = 31,
	${Array.from({ length: 66 }, (_, i) => `[${-i - 1}] = 1`).join(', ')} }
local child = setmetatable({}, table_owner)
child.before = 19
function erase_other(t, key) t[key] = nil end
function erase_missing(t) t.missing = nil end
function erase_method(t) t.__newindex = nil end
function erase_proved(t) t.proved = nil end
mem[${IO_IRQ_MASK}] = 0
local warm = {}
while *command < 1 do halt_until_irq end
for i = 1, 128 do
	erase_other(warm, 'other')
	erase_missing(warm)
	erase_method(warm)
	erase_proved(warm)
end
while *command < 2 do halt_until_irq end
erase_other(table_owner, 'other')
erase_missing(table_owner)
erase_method(table_owner)
erase_proved(table_owner)
child.after = 67
return rawget(child, 'before') == nil and target.before == 19 and child.after or 0
`;
const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };

test('ordinary stock hash erasure updates the method proof without reallocating', async t => {
	const directory = mkdtempSync(join(tmpdir(), 'bmsx-table-erase-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	execFileSync(process.execPath, ['--import', 'tsx', 'scripts/rompacker/rompacker.ts',
		'--mode', 'bios', '-respath', 'machine/bios/res', '--debug', '-O3', '--output-dir', directory,
		'--store-dir', join(directory, 'store')], { encoding: 'utf8' });
	const systemPath = join(directory, 'system', 'bmsx-bios.debug.rom'), system = readFileSync(systemPath);
	const bios = readBlua32BiosImports(system);
	const assign = bios.functions.find(entry => entry.path === 'kernel/bios_table_store' && entry.exportPathKey === 'assign')!;
	const native = nativeConformanceRunner('bmsx_heap_service_conformance_runner', { buildDirectory: join(directory, 'native') });
	for (const optLevel of [0, 3] as const) await t.test(`O${optLevel}`, () => {
		const program = compileLuaChunkToProgram(parseLuaChunk(source, 'table-erase.lua'), [], {
			entrySource: source, optLevel, biosFunctions: bios.functions,
		});
		const linked = linkCartBlua32Image(bios, encodeCompiledProgramObject(program), program.metadata,
			CART_ROM_BASE + 0x100, PSX_MACHINE_SPEC.ramBytes);
		const cart = writeTestBlua32Rom(linked), cartPath = join(directory, `O${optLevel}.rom`);
		writeFileSync(cartPath, cart);
		const runtime = new Runtime({ systemRomBytes: system, cartridgeSlots: cartridgeSlots(cart), machineModel: PSX_MACHINE_SPEC }, input);
		runtime.boot();
		const { cpu, memory, gxGpu, scheduler } = runtime.machine, tables = nativeHeapReference(cpu).gc.tables, { heapAllocator: arena } = nativeHeapReference(cpu);
		for (let i = 0; i < 1024 && !(cpu.activeCartridgeSlot() === 0 && cpu.isHaltedUntilIrq()); ++i) {
			if (gxGpu.backendCommandDrainPending()) gxGpu.retireExecutedCommands();
			runtime.frameScheduler.runCyclesToNextLogicalTick(65536);
		}
		assert.equal(cpu.activeCartridgeSlot(), 0);
		assert.ok(cpu.isHaltedUntilIrq());
		const receiver = valuePayload(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.find('table_owner')!));
		assert.equal(tables.metatableAddress(receiver), 0, 'the receiver itself is used as a metatable but has no metatable');
		const hash = tables.hashSize(receiver), backing = tables.hashAddress(receiver);
		assert.equal(hash, 128, 'exercise the large hash live-count lane');
		const bytes = TableRecords.hashStorageBytes(hash), liveWord = backing + bytes - 4;
		const readProof = () => memory.readRamRecordByte(receiver + TableHeader.NewIndexAbsent);
		assert.equal(readProof(), 0);

		const seed = join(directory, `O${optLevel}.state`), trace = join(directory, `O${optLevel}.trace`);
		writeFileSync(seed, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
		const command = linked.layout.header.bssAddress;
		memory.writeRamRecordWord(command, 1);
		cpu.clearHaltUntilIrq();
		const commands = ['X', `W ${command} 1`, 'h'], rows: string[] = [];
		const observe = (cmd: string, value: string | number) => { commands.push(cmd); rows.push(String(value)); };
		const grant = (cycles: number) => {
			const result = scheduler.runCpuSlice(0, cycles, 0, CpuRunKind.Scheduled);
			const paid = cycles - cpu.instructionBudgetRemaining;
			observe(`E ${cycles}`, [result, paid, memory.ramBusEnd(), cpu.activeCartridgeSlot()].join(' '));
			if (paid > 0) {
				advanceRuntimeTime(runtime, paid);
				observe(`v ${paid}`, scheduler.nowCycles);
			}
			return result;
		};
		const digest = () => hashBytes(memory.ramData(), backing - RAM_BASE, bytes);
		const observeErase = () => {
			observe(`H ${backing - RAM_BASE} ${backing - RAM_BASE + bytes}`, digest());
			const first = receiver - RAM_BASE;
			observe(`H ${first} ${first + TableRecords.HEADER_BYTES}`, hashBytes(memory.ramData(), first, TableRecords.HEADER_BYTES));
		};
		const stages = [
			{ fn: 'erase_other', key: 'other', missing: false, proof: 0 },
			{ fn: 'erase_missing', key: 'missing', missing: true, proof: 0 },
			{ fn: 'erase_method', key: '__newindex', missing: false, proof: 1 },
			{ fn: 'erase_proved', key: 'proved', missing: false, proof: 1 },
		];
		// Both cores execute the real warm-up before attempting each erase.
		for (let i = 0; i < 64 && !cpu.isHaltedUntilIrq(); ++i) grant(4096);
		assert.ok(cpu.isHaltedUntilIrq());
		memory.writeRamRecordWord(command, 2);
		cpu.clearHaltUntilIrq();
		commands.push(`W ${command} 2`, 'h');
		for (const stage of stages) {
			const index = linked.symbols.metadata.functionIds.findIndex(id => id.endsWith(`/decl:${stage.fn}`));
			assert.ok(index >= 0);
			const fn = linked.layout.functions[index];
			const [call] = linked.symbols.metadata.softwareFramesByFunction[index]!.calls;
			assert.equal(call.biosTarget?.path, assign.path);
			const callPc = fn.codeAddress + call.wordOffset * INSTRUCTION_BYTES;
			const successor = fn.codeAddress + call.continuationWordOffset * INSTRUCTION_BYTES;
			const instruction = decodeBlua32InstructionAtPc(cart, CART_ROM_BASE, callPc);
			assert.equal(instruction.op, OpCode.JREG);
			assert.equal(instruction.c, RegisterJumpMode.Link);
			const atStore = () => {
				const frame = cpu.activeThread.currentFrame!;
				return frame.functionAddress === fn.address && frame.pc === callPc;
			};
			for (let i = 0; i < 4096 && !atStore(); ++i) assert.equal(grant(1), RunResult.Yielded);
			assert.ok(atStore(), stage.fn);
			const thread = cpu.activeThread, depth = cpu.getFrameDepth();
			const keyId = nativeHeapReference(cpu).stringPool.find(stage.key)!;
			const old = tables.getStringKey(receiver, keyId);
			assert.equal(old === valueNil(), stage.missing);
			const before = digest(), oldProof = readProof(), oldLive = memory.readRamRecordWord(liveWord);
			const occupied = arena.occupiedBytes(), charged = nativeHeapReference(cpu).luaHeap.usedBytes();

			assert.equal(grant(1), RunResult.Yielded);
			assert.equal(1 - cpu.instructionBudgetRemaining, BASE_CYCLES[OpCode.JREG]);
			assert.equal(cpu.readFramePc(depth - 1), assign.codeAddress);
			assert.equal(cpu.activeThread.address, thread.address);
			assert.equal(cpu.fixedInterruptActive(), false);
			assert.equal(digest(), before, 'the linked jump changed no hash lane or occupancy');
			assert.equal(readProof(), oldProof, 'the linked jump did not publish a proof');
			observeErase();
			for (let i = 0; i < 4096 && cpu.readFramePc(depth - 1) !== successor; ++i) {
				assert.equal(grant(1), RunResult.Yielded);
				assert.equal(cpu.fixedInterruptActive(), false);
				assert.equal(cpu.activeThread.address, thread.address);
				assert.equal(cpu.getFrameDepth(), depth);
			}
			assert.equal(cpu.readFramePc(depth - 1), successor);
			assert.equal(tables.getStringKey(receiver, keyId), valueNil());
			assert.equal(readProof(), stage.proof);
			assert.equal(memory.readRamRecordWord(liveWord), oldLive - +!stage.missing);
			assert.equal(arena.occupiedBytes(), occupied, 'an erasure never grows or rebuilds the hash');
			assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), charged);
			assert.equal(tables.hashAddress(receiver), backing);
			if (stage.missing) assert.equal(digest(), before);
			observeErase();
		}
		for (let i = 0, result = RunResult.Yielded; i < 1024 && result === RunResult.Yielded; ++i) result = grant(4096);
		assert.deepEqual(runtime.readCompletionValues(), [valueInteger(67)], 'deleting the method changes the next ordinary assignment');
		observe('c', `1 ${ValueTag.Integer} 67`);
		writeFileSync(trace, commands.join('\n'));
		assert.deepEqual(execFileSync(native, [systemPath, trace, seed, cartPath], { encoding: 'utf8' }).trimEnd().split('\n'), rows);
	});
});
