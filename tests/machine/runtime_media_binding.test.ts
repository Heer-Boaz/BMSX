import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { applyRuntimeSaveState, captureRuntimeSaveState } from '../../machine/ts/machine/runtime/save_state';
import { decodeRuntimeSaveState, encodeRuntimeSaveState } from '../../machine/ts/machine/runtime/save_state/codec';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { cartridgeSlots } from '../helpers/cartridge';

const system = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8);
const cart0 = Uint8Array.of(10, 11, 12, 13);
const cart1 = Uint8Array.of(20, 21, 22, 23);
function runtime(): Runtime {
	return new Runtime({ systemRomBytes: system.slice(), cartridgeSlots: cartridgeSlots(cart0.slice(), cart1.slice()),
		machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
}

test('portable state binds exact System and physical cartridge bytes', () => {
	const source = runtime();
	source.machine.memory.writeRamRecordWord(0x200, 0x12345678);
	const captured = captureRuntimeSaveState(source);
	assert.equal(captured.media.systemRom, source.machine.memory.systemRomStorage().bytes);
	const encoded = encodeRuntimeSaveState(captured);
	const decoded = decodeRuntimeSaveState(encoded, PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes);
	assert.deepEqual(decoded.media, captured.media);
	assert.deepEqual(encodeRuntimeSaveState(decoded), encoded);
	const target = runtime();
	applyRuntimeSaveState(target, decoded);
	assert.equal(target.machine.memory.readRamRecordWord(0x200), 0x12345678);
	assert.deepEqual(target.machine.cpu.captureRuntimeState(), decoded.cpuState);
	assert.deepEqual(captureRuntimeSaveState(target).media, decoded.media);
});

for (const domain of ['system', 'slot0', 'slot1', 'swapped'] as const) {
	test(`save rejection leaves RAM, CPU and history intact for ${domain} image mismatch`, () => {
		const target = runtime();
		const saved = captureRuntimeSaveState(target);
		target.history.start({ checkpointCapacity: 2, inputCapacity: 8, checkpointIntervalCycles: 100 });
		target.history.captureCheckpoint();
		target.machine.memory.writeRamRecordWord(0x200, 91);
		const memory = target.machine.memory;
		if (domain === 'system') memory.installSystemRom(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 9));
		else if (domain === 'swapped') {
			memory.cartridgeController.installRom(0, cart1.slice());
			memory.cartridgeController.installRom(1, cart0.slice());
		} else memory.cartridgeController.installRom(domain === 'slot0' ? 0 : 1, Uint8Array.of(0, 0, 0, 0));
		const cpu = target.machine.cpu.captureRuntimeState();
		const mode = target.history.mode;
		assert.throws(() => applyRuntimeSaveState(target, saved), /image does not match/);
		assert.equal(memory.readRamRecordWord(0x200), 91);
		assert.deepEqual(target.machine.cpu.captureRuntimeState(), cpu);
		assert.equal(target.history.mode, mode);
		assert.equal(target.history.checkpointCount, 1);
		assert.throws(() => target.history.beginSeek(0), /image does not match/);
		assert.equal(memory.readRamRecordWord(0x200), 91);
		assert.deepEqual(target.machine.cpu.captureRuntimeState(), cpu);
		assert.equal(target.history.mode, mode);
		target.history.stop();
	});
}
