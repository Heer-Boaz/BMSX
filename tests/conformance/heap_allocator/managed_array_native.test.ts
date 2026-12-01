import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { captureRuntimeSaveState, applyRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { encodeRuntimeSaveState, decodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { RAM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../../machine/ts/spec/blua32/execution_domain';
import { linkManagedTestSystem } from '../../helpers/managed_system';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

const source = `module<entry>
local gc<const> = require('kernel/gc_full')
record leaf count: i32 end
struct item child: leaf? count: i32 payload: value end
struct branch children: array<branch> count: i32 end
record state
 count: i32
 samples: array<i32>
 fractions: array<f32>
 flags: array<bool>
 children: array<leaf?>
 items: array<item>
 values: array<value>
 nested: array<array<i32>?>
 branches: array<branch>
 unsigned: buffer<u32>
end
bss phase: u32
bss result: u32[32]
local child<const> = leaf{count = 3}
local samples<const> = array<i32>(8)
local unsigned<const> = buffer<u32>{0,2147483647,2147483648,4294967295}
local alias<const> = unsigned.data
local r<const> = state{count = 0, samples = samples, fractions = array<f32>{1.5, 1.5}, flags = array<bool>(2),
 children = array<leaf?>(2, child), items = array<item>{item{child = child, count = 4, payload = box(child)}, item{child = nil, count = 5, payload = box(0)}},
 values = array<value>{box(child), box(0)}, nested = array<array<i32>?>{samples, nil},
 branches = array<branch>{branch{children = array<branch>{}, count = 0}}, unsigned = unsigned}
r.branches[1].children = r.branches
*phase = 1
for i = 1, 256 do
 r.count = r.count + i
 r.samples[(i & 7) + 1] = i
 r.fractions[(i & 1) + 1] = r.fractions[(i & 1) + 1] + 0.5
 r.flags[(i & 1) + 1] = (i & 1) == 0
 if (i & 1) == 0 then r.children[1] = nil else r.children[1] = child end
 r.values[2] = box(r.count)
 r.items[1].count = i
 r.branches[1].count = i
 r.unsigned.data[1] = r.unsigned.data[1] + 1
 if i == 64 then buffer.resize(r.unsigned,8,4294967295) end
 if i == 128 then buffer.resize(r.unsigned,2) end
 if i == 192 then buffer.resize(r.unsigned,4,2147483648) end
end
*phase = 2
gc.collect_full()
result[0], result[1] = r.count, unbox<leaf>(box(r.children[2])).count
result[2], result[3] = blua32.tag(box(r.flags[1])), blua32.payload(box(r.fractions[1]))
result[4] = blua32.tag(box(r.children[1]))
result[5] = unbox<i32>(r.values[2])
result[6], result[7] = r.samples[1], r.samples[8]
result[8], result[9] = blua32.tag(box(r.samples)), #r.samples
result[10], result[11] = r.items[1].count, unbox<leaf>(r.items[1].payload).count
result[12], result[13] = r.children.length, r.items.length
result[14], result[15] = unbox<array<i32>>(box(r.nested[1]))[1], blua32.tag(box(r.nested[2]))
result[16] = blua32.tag(box(r))
result[17], result[18] = unbox<array<branch>>(box(r.branches[1].children))[1].count, #r.branches
result[19], result[20] = r.branches[1].children == r.branches and 1 or 0, blua32.tag(box(r.branches[1].children))
result[21] = blua32.payload(box(r.branches))
result[22], result[23], result[24], result[25] = r.unsigned.data[1], r.unsigned.data[2], r.unsigned.data[3], r.unsigned.data[4]
result[26], result[27], result[28] = r.unsigned.length, alias[1], alias[4]
result[29], result[30], result[31] = blua32.payload(box(r.unsigned)), blua32.payload(box(r.unsigned.data)), blua32.payload(box(alias))
halt_until_irq
`;
const expected = [32896, 3, 2, 0x42830000, 0, 32896, 256, 255, 14, 8, 256, 3, 2, 2, 256, 0, 13, 256, 1, 1, 14, 256, 2147483647, 2147483648, 2147483648, 4, 64, 4294967295];
const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };

for (const optLevel of [0, 3] as const) test(`native arrays, unsigned Buffer resize and saved TypeIds preserve exact RAM and cycles at O${optLevel}`, t => {
	const linked = linkManagedTestSystem(source, optLevel);
	const bytes = writeTestBlua32Rom(linked);
	const resultOffset = linked.layout.header.bssAddress - RAM_BASE
		+ linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	const branchType = linked.layout.types.find(type => type.name === 'array<main.branch>');
	const bufferType = linked.layout.types.find(type => type.name === 'buffer<u32>')!;
	const unsignedType = linked.layout.types.find(type => type.name === 'array<u32>')!;
	assert.ok(branchType, 'the recursive element graph has one concrete array descriptor');
	const results = (ram: Uint8Array) => {
		const view = new DataView(ram.buffer, ram.byteOffset, ram.byteLength);
		const address = view.getUint32(resultOffset + 21 * 4, true), offset = address - RAM_BASE;
		assert.equal(view.getUint32(offset, true) & 0xffff00ff, 14, 'the recursive owner is an Array body');
		assert.equal(view.getUint32(offset + 8, true), branchType.address, 'the exact recursive array TypeId survives execution and save restore');
		assert.equal(view.getUint32(offset + 12, true), 1);
		assert.equal(view.getUint32(offset + 16, true), address, 'the inline element retains its reference cycle');
		const buffer = view.getUint32(resultOffset + 29 * 4, true) - RAM_BASE;
		const data = view.getUint32(resultOffset + 30 * 4, true), old = view.getUint32(resultOffset + 31 * 4, true);
		assert.equal(view.getUint32(buffer + 8, true), bufferType.address, 'Buffer retains its ordinary nominal record TypeId');
		assert.equal(view.getUint32(buffer + 16, true), data); assert.equal(view.getUint32(buffer + 20, true), 4);
		assert.notEqual(data, old, 'the alias keeps its original physical array after three replacements');
		for (const array of [data, old]) assert.equal(view.getUint32(array - RAM_BASE + 8, true), unsignedType.address);
		return expected.map((_, i) => view.getUint32(resultOffset + 4 * (i < 21 ? i : i + 1), true));
	};
	const marker = (text: string) => {
		const line = source.slice(0, source.indexOf(text)).split('\n').length;
		const index = linked.symbols.metadata.debugRanges.findIndex(range => range?.path === 'main' && range.start.line === line);
		assert.notEqual(index, -1);
		return linked.layout.header.textAddress + index * 4;
	};
	const first = marker('*phase = 1'), last = marker('*phase = 2');
	const directory = mkdtempSync(join(tmpdir(), 'bmsx-array-native-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const romPath = join(directory, 'system.rom');
	writeFileSync(romPath, bytes);
	const native = nativeConformanceRunner('bmsx_word_rom_runner', {
		buildDirectory: 'build-cpp-r2-tests', parallel: '2',
		configure: ['-DCMAKE_BUILD_TYPE=Release', '-DBMSX_ENABLE_NATIVE_BLOCKS=ON', '-DBMSX_DIAGNOSTIC_CPU_SLICES=ON',
			'-DBMSX_BUILD_LIBRETRO=OFF', '-DBMSX_ENABLE_GLES2=OFF', '-DBMSX_ENABLE_ZLIB=OFF'],
	});
	const boot = () => {
		const runtime = new Runtime({ systemRomBytes: bytes, cartridgeSlots: [null, null], machineModel: PSX_MACHINE_SPEC }, input);
		runtime.boot(); return runtime;
	};
	for (const grant of [1, 1_000_000]) {
		const checkpointRuntime = boot(), checkpointCpu = checkpointRuntime.machine.cpu;
		checkpointCpu.setExecutionHook((_domain, pc) => pc === first, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		let result = RunResult.Yielded, used = 0;
		while (result === RunResult.Yielded && used < 20_000_000) {
			result = checkpointCpu.run(grant); used += grant - checkpointCpu.instructionBudgetRemaining;
		}
		assert.equal(result, RunResult.ExecutionStopped);
		checkpointCpu.setExecutionHook(null, 0, 0);
		const checkpoint = captureRuntimeSaveState(checkpointRuntime);
		const checkpointPath = join(directory, `checkpoint-${grant}.state`);
		writeFileSync(checkpointPath, encodeRuntimeSaveState(checkpoint));
		for (const resumed of [false, true]) {
			const runtime = boot();
			if (resumed) applyRuntimeSaveState(runtime, checkpoint);
			const { cpu, memory } = runtime.machine;
			let result = RunResult.Yielded, cycles = 0;
			while (result === RunResult.Yielded && cycles < 20_000_000) {
				result = cpu.run(grant); cycles += grant - cpu.instructionBudgetRemaining;
			}
			assert.equal(result, RunResult.Halted);
			assert.deepEqual(results(memory.ramData()), expected);
			const tsSaved = encodeRuntimeSaveState(captureRuntimeSaveState(runtime));
			for (const mode of ['scalar', 'native'] as const) {
				const output = join(directory, `${mode}-${grant}-${resumed}.ram`), state = output + '.state';
				const report = execFileSync(native, [romPath, output, mode, String(grant), String(first), String(last),
					resumed ? checkpointPath : '-', state], { encoding: 'utf8' });
				const actualCycles = Number(/\bcycles=(\d+)/.exec(report)?.[1]);
				const nativeCycles = Number(/\bnative_cycles=(\d+)/.exec(report)?.[1]);
				assert.equal(actualCycles, cycles, `${mode}, grant ${grant}, resumed ${resumed}: guest cycle parity`);
				assert.deepEqual(new Uint8Array(readFileSync(output)), memory.ramData(), 'complete physical RAM parity');
				assert.ok(mode === 'scalar' ? nativeCycles === 0 : nativeCycles > 0, 'the selected execution backend ran');
				const encoded = new Uint8Array(readFileSync(state));
				assert.deepEqual(encoded, tsSaved, 'TS and C++ write the same current save payload');
				const roundTrip = boot();
				applyRuntimeSaveState(roundTrip, decodeRuntimeSaveState(encoded, PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes));
				assert.deepEqual(roundTrip.machine.memory.ramData(), memory.ramData(), 'C++ save resumes with identical array bodies and TypeIds in TS');
				assert.deepEqual(results(roundTrip.machine.memory.ramData()), expected, 'recursive element graph and exact TypeId round trip');
				t.diagnostic(`O${optLevel}, ${mode}, grant ${grant}, resumed ${resumed}: ${cycles} cycles, ${nativeCycles} native loop cycles`);
			}
		}
	}
});
