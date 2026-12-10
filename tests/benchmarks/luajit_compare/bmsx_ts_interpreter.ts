import { type Value, valuePayload } from '../../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CallFrame } from '../../../machine/ts/machine/cpu/call_state';
import { CpuExecutionBackend } from '../../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { valueInteger } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';

const [romPath, checksum, mode] = process.argv.slice(2);
assert.ok(romPath && checksum, 'usage: bmsx_ts_interpreter.ts FIXTURE.rom INTEGER_CHECKSUM [pc-writes]');
const expected = valueInteger(Number(checksum));
const runtime = new Runtime({
	systemRomBytes: readFileSync(romPath), cartridge: null, machineModel: PSX_MACHINE_SPEC,
	cpuExecutionBackend: CpuExecutionBackend.Interpreter,
}, { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} });
const cpu = runtime.machine.cpu, results: Value[] = [], grant = 100_000_000;
runtime.boot();
assert.equal(cpu.run(grant), RunResult.Halted);
cpu.readCompletionValues(results);
const closure = valuePayload(results[0]);
cpu.setGlobalByKey(cpu.stringPool.intern('__bmsx_compare_benchmark'), results[0]);

function call(): number {
	cpu.beginCompletionCall(closure);
	assert.equal(cpu.run(grant), RunResult.Halted);
	cpu.readCompletionValues(results);
	assert.equal(results.length, 1);
	assert.equal(results[0], expected);
	return grant - cpu.instructionBudgetRemaining;
}
const guestCycles = call();
for (let n = 1; n < 64; ++n) assert.equal(call(), guestCycles);

if (mode === 'pc-writes') {
	// Separate process from timing. Count real frame-PC stores, not an interpreter contract.
	const pc = Object.getOwnPropertyDescriptor(CallFrame.prototype, 'pc')!;
	let writes = 0;
	Object.defineProperty(CallFrame.prototype, 'pc', { ...pc, set(value) { ++writes; pc.set!.call(this, value); } });
	assert.equal(call(), guestCycles);
	console.log(JSON.stringify({ guestCycles, writes }));
} else {
	const msPerCall: number[] = [];
	for (let batch = 0; batch < 9; ++batch) {
		const start = performance.now();
		for (let n = 0; n < 32; ++n) assert.equal(call(), guestCycles);
		msPerCall.push((performance.now() - start) / 32);
	}
	msPerCall.sort((a, b) => a - b);
	console.log(JSON.stringify({ node: process.version, guestCycles, medianMs: msPerCall[4], msPerCall }));
}
