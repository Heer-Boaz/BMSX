import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { compileCoroutineTest } from '../../helpers/coroutine';
import { exerciseGcPressure, gcPressureBody } from '../../helpers/gc_pressure';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

const buildDirectory = process.argv[2] ?? 'build-cpp-tests';
const nativeRunner = nativeConformanceRunner('bmsx_gc_stress_runner', {
	buildDirectory,
	parallel: '2',
});

const directory = mkdtempSync(join(tmpdir(), 'bmsx-gc-pressure-'));
try {
	const image = compileCoroutineTest(gcPressureBody, 3), path = join(directory, 'pressure-O3.rom');
	writeFileSync(path, image.romBytes);
	const runtime = new Runtime({
		systemRomBytes: image.romBytes, cartridge: null, machineModel: PSX_MACHINE_SPEC,
	}, {
		sampleInputControllerSnapshot: () => {}, supervisorRequestLineHigh: () => false,
		applyInputControllerVibrationEffect: () => {},
	});
	runtime.boot(); exerciseGcPressure(runtime.machine.cpu);
	assert.equal(spawnSync(nativeRunner, [path, 'pressure'], { stdio: 'inherit' }).status, 0);
	console.log('GC-PRESSURE-PARITY:PASS (O3 TS and C++, paced collection and observed checkpoint replay)');
} finally {
	rmSync(directory, { recursive: true, force: true });
}
