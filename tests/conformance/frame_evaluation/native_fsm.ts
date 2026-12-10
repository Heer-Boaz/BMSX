import { valueTag, ValueTag } from '../../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { valueInteger } from '../../../machine/ts/machine/cpu/value';
import { RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { CpuExecutionBackend } from '../../../machine/ts/machine/cpu/compiled_block';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { compileCartlibProgram } from '../../helpers/cartlib_cpu';
import { cartridgeCard } from '../../helpers/cartridge';

// The cartlib FSM evaluator runs to the same checkpoints with the same guest
// cycles on the native and interpreter C++ cores and both TypeScript backends.
const suppliedRunners = process.argv.slice(2);
const directory = suppliedRunners[2] ?? mkdtempSync(join(tmpdir(), 'bmsx-firmware-fsm-'));
const runners = suppliedRunners.length === 0
	? ['build-firmware-fsm-native/bmsx_firmware_fsm_runner', 'build-firmware-fsm-interpreter/bmsx_firmware_fsm_runner']
	: suppliedRunners.slice(0, 2);
assert.equal(runners.length, 2, 'provide native and genuinely native-OFF runner binaries');
if (suppliedRunners.length === 0) for (const [index, enabled] of ['ON', 'OFF'].entries()) {
	const build = index === 0 ? 'build-firmware-fsm-native' : 'build-firmware-fsm-interpreter';
	for (const args of [
		['-S', 'machine/cpp', '-B', build, '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Debug', '-DBMSX_BUILD_TESTS=ON',
			'-DBMSX_BUILD_LIBRETRO=OFF', '-DBMSX_ENABLE_GLES2=OFF', `-DBMSX_ENABLE_NATIVE_BLOCKS=${enabled}`],
		['--build', build, '--target', 'bmsx_firmware_fsm_runner', '--parallel', '2'],
	]) assert.equal(spawnSync('cmake', args, { stdio: 'inherit' }).status, 0);
}
const phases = ['before-bind', 'first-bind', 'first-warm', 'repeat-warm', 'same-shape-bindings',
	'new-topology-bound', 'new-topology-warm', 'new-topology-repeat', 'completed'];
type Observation = { phase: number; activeCycles: number; remainingCycles: number };
console.log(`Firmware FSM evidence: ${directory}`);

for (const optLevel of [0, 3] as const) {
	const body = readFileSync('tests/conformance/frame_evaluation/native_fsm.lua', 'utf8');
	const { images } = compileCartlibProgram(`return pcall(function()\n${body}\nend)`, { optLevel });
	const romPath = join(directory, `fsm-O${optLevel}.system.rom`);
	const cartPath = join(directory, `fsm-O${optLevel}.cart.rom`);
	writeFileSync(romPath, images.systemRomBytes);
	writeFileSync(cartPath, images.cartRomBytes);
	const observations = runners.map((runner, index) => {
		const backend = index === 0 ? 'cpp-native' : 'cpp-interpreter';
		const prefix = join(directory, `O${optLevel}-${backend}`);
		const run = spawnSync(runner, [romPath, cartPath], { encoding: 'utf8' });
		writeFileSync(`${prefix}.jsonl`, run.stdout);
		writeFileSync(`${prefix}.err`, run.stderr);
		assert.equal(run.status, 0, `${backend} O${optLevel}: ${run.stderr}\n${run.stdout}`);
		const records = run.stdout.trim().split('\n').map(line => JSON.parse(line) as Observation);
		assert.equal(records.length, phases.length);
		return records;
	});
	for (let phase = 0; phase < phases.length; phase++) {
		assert.equal(observations[0][phase].activeCycles, observations[1][phase].activeCycles, `O${optLevel} ${phases[phase]}: C++ guest cycles`);
		assert.equal(observations[0][phase].remainingCycles, observations[1][phase].remainingCycles, `O${optLevel} ${phases[phase]}: C++ HALT budget`);
	}
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const name = backend === CpuExecutionBackend.Interpreter ? 'ts-interpreter' : 'ts-generated';
		const runtime = new Runtime({ systemRomBytes: images.systemRomBytes, cartridge: cartridgeCard(images.cartRomBytes), machineModel: PSX_MACHINE_SPEC,
			cpuExecutionBackend: backend }, {
			sampleInputControllerSnapshot: () => {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect: () => {},
		});
		runtime.boot();
		const { cpu } = runtime.machine;
		let activeCycles = 0;
		for (let phase = 0; phase < phases.length; phase++) {
			const grant = 1_000_000;
			assert.equal(cpu.run(grant), RunResult.Halted, `${name} phase ${phase}`);
			assert.equal(cpu.readLuaFaultReasonWord(), 0, `${name} phase ${phase}: guest fault`);
			activeCycles += grant - cpu.instructionBudgetRemaining;
			assert.equal(cpu.readExceptionReturnFrameDepth(), -1);
			assert.equal(cpu.isHaltedUntilIrq(), phase !== 8);
			if (phase !== 8) assert.equal(cpu.getGlobalByKey(cpu.stringPool.find('fsm_phase')!), valueInteger(phase));
			else assert.deepEqual(runtime.readCompletionValues().map(valueTag), [ValueTag.True, ValueTag.True]);
			const reference = observations[0][phase];
			assert.equal(activeCycles, reference.activeCycles, `${name} O${optLevel} ${phases[phase]}: exact guest cycles`);
			assert.equal(cpu.instructionBudgetRemaining, reference.remainingCycles, `${name} O${optLevel} ${phases[phase]}: HALT budget`);
			if (phase !== 8) cpu.clearHaltUntilIrq();
		}
	}
}
console.log('FIRMWARE-FSM-NATIVE-PARITY:PASS (2 ROM optimization levels, 4 backends, 9 checkpoints each)');
