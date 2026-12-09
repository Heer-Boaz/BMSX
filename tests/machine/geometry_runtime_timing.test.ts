import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { compiledEntryAt } from '../helpers/cpu_execution';
import { advanceRuntimeTime, runDueRuntimeTimers } from '../../machine/ts/machine/runtime/cpu_executor';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { applyRuntimeSaveState, captureRuntimeSaveState } from '../../machine/ts/machine/runtime/save_state';
import { decodeRuntimeSaveState, encodeRuntimeSaveState } from '../../machine/ts/machine/runtime/save_state/codec';
import { LUA_BOOT_PRIMITIVES } from '../../machine/ts/spec/blua32/builtin';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { geometryVectors } from '../conformance/geometry/vectors';
import { linkRawTestSystemBlua32, writeAD, writeAJ } from '../helpers/blua32';
import { cartridgeSlots } from '../helpers/cartridge';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
function createRuntime(mode: CpuExecutionBackend): Runtime {
	const code = new Uint8Array(4 * INSTRUCTION_BYTES);
	writeAJ(code, 0, Bc.JMP, 0, 0); // a two-cycle instruction, so a one-cycle grant overruns
	writeAJ(code, 1, Bc.JMP, 0, -2);
	writeAD(code, 2, Bc.HALT, 0, 0);
	writeAJ(code, 3, Bc.JMP, 0, -2);
	const system = linkRawTestSystemBlua32({
		text: code,
		functions: [{ firstWord: 0, wordCount: 2 }, { firstWord: 2, wordCount: 2 }],
		systemGlobalNames: LUA_BOOT_PRIMITIVES.map(primitive => primitive.name),
		startupFunctionIndex: 0,
		irqFunctionIndex: 1,
		exceptionFunctionIndex: 1,
	}, 0x11000); // BSS covers the overlap vector's mapped operands and results.
	const runtime = new Runtime({
		systemRomBytes: system.romBytes,
		cartridgeSlots: cartridgeSlots(),
		machineModel: PSX_MACHINE_SPEC,
		cpuExecutionBackend: mode,
	}, {
		sampleInputControllerSnapshot() {},
		supervisorRequestLineHigh() { return false; },
		applyInputControllerVibrationEffect() {},
	});
	runtime.boot();
	runtime.frameScheduler.runCyclesToNextLogicalTick(512);
	const frame = runtime.machine.cpu.activeThread.currentFrame!;
	const entry = system.image.functions[0].codeAddress;
	if (mode === CpuExecutionBackend.JavaScript) {
		assert.ok(compiledEntryAt(frame, entry), 'generated entry is installed before the boundary');
	}
	frame.pc = entry;
	return runtime;
}

for (const mode of [CpuExecutionBackend.Interpreter]) {
	for (const restore of [false, true]) {
		test(`GEO advances during a completed CPU instruction overrun, mode ${mode}, restore ${restore}`, () => {
			const runtime = createRuntime(mode);
			const vector = geometryVectors().find(vector => vector.name === 'overlap-overlap')!;
			for (const [address, word] of vector.writes) runtime.machine.memory.writeMappedWord(address, word);
			runDueRuntimeTimers(runtime);
			const geo = runtime.machine.geometryController;
			assert.equal(geo.captureState().pendingCycles, 4);
			advanceRuntimeTime(runtime, 3);
			assert.equal(geo.captureState().pendingCycles, 1);
			if (restore) {
				const saved = encodeRuntimeSaveState(captureRuntimeSaveState(runtime));
				const decoded = decodeRuntimeSaveState(saved, PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes);
				applyRuntimeSaveState(runtime, decoded);
				assert.equal(geo.captureState().pendingCycles, 1, 'runtime restore preserves the device deadline');
			}
			const before = runtime.machine.scheduler.nowCycles;
			runtime.frameScheduler.runCyclesToNextLogicalTick(1);
			assert.equal(runtime.machine.scheduler.nowCycles - before, BASE_CYCLES[OpCode.JMP], 'the instruction completes despite a one-cycle grant');
			assert.equal(geo.captureState().pendingCycles, 25, 'the next 26-cycle header has already progressed one cycle');
		});
	}
}
