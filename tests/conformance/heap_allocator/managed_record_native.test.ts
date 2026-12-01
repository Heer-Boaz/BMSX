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
record state
 count: i32
 flag: bool
 fraction: f32
 child: leaf
 optional: leaf?
 payload: value
 history: table
end
bss phase: u32
bss result: u32[9]
local child<const> = leaf{count = 3}
local r<const> = state{count = 0, flag = false, fraction = 1.5, child = child, optional = child, payload = box(0), history = {0,0,0,0,0,0,0,0}}
*phase = 1
for i = 1, 256 do
 r.count = r.count + i
 r.flag = (i & 1) == 0
 r.fraction = r.fraction + 0.5
 if (i & 1) == 0 then r.optional = nil else r.optional = child end
 r.payload = box(r.count)
 r.history[(i & 7) + 1] = box(i)
end
*phase = 2
gc.collect_full()
result[0], result[1] = r.count, r.child.count
result[2], result[3] = blua32.tag(box(r.flag)), blua32.payload(box(r.fraction))
result[4] = blua32.tag(box(r.optional))
result[5] = unbox<i32>(r.payload)
result[6], result[7] = r.history[1], r.history[8]
result[8] = blua32.tag(box(r))
halt_until_irq
`;
const expected = [32896, 3, 2, 0x43018000, 0, 32896, 256, 255, 13];
const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };

for (const optLevel of [0, 3] as const) test(`native records and saved TypeIds preserve exact RAM and cycles at O${optLevel}`, t => {
	const linked = linkManagedTestSystem(source, optLevel);
	const bytes = writeTestBlua32Rom(linked);
	const resultOffset = linked.layout.header.bssAddress - RAM_BASE
		+ linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	const results = (ram: Uint8Array) => {
		const view = new DataView(ram.buffer, ram.byteOffset, ram.byteLength);
		return expected.map((_, i) => view.getUint32(resultOffset + 4 * i, true));
	};
	const marker = (text: string) => {
		const line = source.slice(0, source.indexOf(text)).split('\n').length;
		const index = linked.symbols.metadata.debugRanges.findIndex(range => range?.path === 'main' && range.start.line === line);
		assert.notEqual(index, -1);
		return linked.layout.header.textAddress + index * 4;
	};
	const first = marker('*phase = 1'), last = marker('*phase = 2');
	const directory = mkdtempSync(join(tmpdir(), 'bmsx-record-native-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const romPath = join(directory, 'system.rom');
	writeFileSync(romPath, bytes);
	const native = nativeConformanceRunner('bmsx_word_rom_runner', {
		buildDirectory: 'build-cpp-r1-tests', parallel: '2',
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
				assert.deepEqual(roundTrip.machine.memory.ramData(), memory.ramData(), 'C++ save resumes with identical record bodies and TypeIds in TS');
				t.diagnostic(`O${optLevel}, ${mode}, grant ${grant}, resumed ${resumed}: ${cycles} cycles, ${nativeCycles} native loop cycles`);
			}
		}
	}
});
