import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeBinary } from '../../../machine/ts/common/serializer/binencoder';
import type { InputControllerSnapshot } from '../../../machine/ts/machine/devices/input/contracts';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { StringPool } from '../../../machine/ts/machine/cpu/string_pool';
import { valueRecord } from '../../../machine/ts/machine/cpu/value';
import { SuspendedGuestSession } from '../../../ide/runtime/suspended_guest';
import { GuestValueSnapshot, type ValueSnapshot } from '../../../ide/runtime/value_snapshot';
import { HistoryMode, HistorySeekResult } from '../../../machine/ts/machine/runtime/history/history';
import { captureRuntimeSaveState, applyRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { encodeRuntimeSaveState, decodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { HeadlessGPUBackend } from '../../../machine/ts/render/headless/backend';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { RAM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { IO_INP_CTRL, IO_INP_PADS, IO_IRQ_MASK, IO_SYS_SUPERVISOR_FAULT_SEQUENCE } from '../../../machine/ts/spec/bmsx/io';
import { linkManagedTestSystem } from '../../helpers/managed_system';
import { writeTestBlua32Rom } from '../../helpers/blua32';

const source = `module<entry>
local gc<const> = require('kernel/gc_full')
local interrupts<const> = require('kernel/interrupts')
record leaf count: i32 end
struct item child: leaf? number: i32 end
local posted<const>: *word = interrupts.vblank_count
local mask<const>: *word = ${IO_IRQ_MASK}
local control<const>: *word = ${IO_INP_CTRL}
local buttons<const>: *word = ${IO_INP_PADS}
bss result: u32[12]
local samples<const> = array<i32>(8)
local children<const> = array<leaf?>(8)
local items<const> = array<item>(8)
local values<const> = array<value>(8, box(nil))
local nested<const> = array<array<i32>?>{samples, nil}
local unsigned<const> = buffer<u32>{0,2147483647,2147483648,4294967295}
local old<const> = unsigned.data
result[2], result[3] = blua32.payload(box(samples)), blua32.payload(box(children))
result[4], result[5] = blua32.payload(box(items)), blua32.payload(box(values))
result[6] = blua32.payload(box(nested))
result[7], result[8] = blua32.payload(box(unsigned)), blua32.payload(box(old))
local consumed = *posted
local count: i32 = 0
*mask = 4
cop0.status = cop0.status | 1
while true do
 *control = 1
 while consumed == *posted do halt_until_irq end
 consumed = *posted
 count = count + 1
 local index<const> = ((count - 1) & 7) + 1
 local pressed<const> = unbox<i32>(*buttons)
 local child<const> = leaf{count = count + pressed}
 unbox<array<i32>>(box(nested[1]))[index] = count + pressed
 children[index] = child
 items[index] = item{child = child, number = pressed}
 values[index] = box(child)
 buffer.resize(unsigned, u32(((count - 1) & 3) + 1), 2147483648)
 unsigned.data[1] = 4294967295 - u32(count)
 result[9], result[10], result[11] = blua32.payload(box(unsigned.data)), unsigned.length, unsigned.data[1]
 result[8] = blua32.payload(box(old))
 if (count & 3) == 0 then gc.collect_full() end
 result[0], result[1] = count, pressed
end
`;

test('recorded device input replays arrays and unsigned Buffer resize across checkpoint and input ring wrap', t => {
	const linked = linkManagedTestSystem(source, 3);
	let inputTick = 0, rejectLiveInput = false;
	const runtime = new Runtime({ systemRomBytes: writeTestBlua32Rom(linked), cartridgeSlots: [null, null], machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot(snapshot: InputControllerSnapshot) {
			assert.equal(rejectLiveInput, false, 'replay must use the recorded input snapshot');
			snapshot.pads[0].buttons = inputTick % 6 < 3 ? 1 : 16;
		},
		supervisorRequestLineHigh() { assert.equal(rejectLiveInput, false, 'replay must use the recorded request line'); return false; },
		applyInputControllerVibrationEffect() { assert.equal(rejectLiveInput, false, 'replay must not repeat host output'); },
	});
	const { gxGpu: gpu, memory } = runtime.machine;
	const backend = new HeadlessGPUBackend(256, 212, PSX_MACHINE_SPEC.gxGpuVramBytes);
	const result = linked.layout.header.bssAddress + linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	const words = () => Array.from({ length: 12 }, (_, index) => memory.readMappedWord(result + 4 * index));
	const drain = () => {
		while (gpu.backendServicePending()) {
			if (gpu.backendCommandDrainPending()) backend.executeGxGpuCommandDrain(gpu);
			else backend.executeGxGpuReadback(gpu);
		}
		backend.executeGxGpuCommandDrain(gpu);
		gpu.retirePresentedCommands();
		runtime.machine.audioController.synchronizeOutput().clear();
	};
	const guest = new SuspendedGuestSession(runtime), snapshotter = new GuestValueSnapshot(new StringPool(memory), guest.tables, guest.records);
	const observations = new Map<ReturnType<typeof captureRuntimeSaveState>, ValueSnapshot>();
	const capture = () => {
		backend.captureGxGpuVramSnapshot(gpu);
		const state = captureRuntimeSaveState(runtime); snapshotter.begin();
		observations.set(state, snapshotter.readValue(valueRecord(words()[7])));
		return state;
	};
	const tick = () => {
		inputTick = runtime.frameScheduler.lastTickSequence;
		let completed = false;
		for (let attempt = 0; !completed && attempt < 32; attempt++) {
			drain();
			completed = runtime.frameScheduler.runToNextLogicalTick();
		}
		assert.equal(completed, true, 'the real scheduler reaches the next video/input boundary');
		drain();
		assert.equal(memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE), 0);
		if (runtime.history.checkpointPending) {
			backend.captureGxGpuVramSnapshot(gpu);
			runtime.history.captureCheckpoint();
		}
	};
	const verify = (expected: ReturnType<typeof capture>) => {
		const actual = capture();
		assert.deepEqual(actual.ram, expected.ram, 'every physical RAM byte, including array bodies, roots and TypeIds');
		assert.deepEqual(observations.get(actual), observations.get(expected), 'typed unsigned Buffer snapshots retain the same values and identities after restore/replay');
		assert.deepEqual(encodeBinary(actual.cpuState), encodeBinary(expected.cpuState), 'complete CPU state');
		assert.deepEqual(actual.machineState.machine, expected.machineState.machine, 'all device state');
		assert.equal(actual.machineState.schedulerNowCycles, expected.machineState.schedulerNowCycles);
		assert.equal(actual.machineState.frameScheduler.lastTickSequence, expected.machineState.frameScheduler.lastTickSequence);
	};
	runtime.boot();
	for (let index = 0; index < 4; index++) tick();
	assert.ok(words()[0] > 0, 'the ordinary guest consumed device input and filled its arrays');
	const saved = capture(), serialized = encodeRuntimeSaveState(saved);
	for (let index = 0; index < 6; index++) tick();
	const forward = capture();
	assert.ok(words()[0] > new DataView(saved.ram.buffer).getUint32(result - RAM_BASE, true));
	for (const state of [saved, decodeRuntimeSaveState(serialized, PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes)]) {
		applyRuntimeSaveState(runtime, state);
		for (let index = 0; index < 6; index++) tick();
		verify(forward);
	}
	const history = runtime.history;
	history.start({ checkpointCapacity: 3, inputCapacity: 12, checkpointIntervalCycles: runtime.timing.cycleBudgetPerFrame * 4 });
	backend.captureGxGpuVramSnapshot(gpu);
	history.captureCheckpoint();
	const initialCycles = history.earliestCycles;
	const references = new Map<number, ReturnType<typeof capture>>();
	for (let index = 1; index <= 22; index++) {
		tick();
		if (index === 16 || index === 19 || index === 22) references.set(index, capture());
	}
	assert.equal(history.checkpointCount, 3);
	assert.ok(history.earliestCycles > initialCycles, 'the checkpoint ring has evicted its initial snapshots');
	assert.ok(history.inputJournal.endSequence > history.inputJournal.capacity, 'the recorded input ring has wrapped');
	const future = history.latestCycles;
	rejectLiveInput = true;
	for (const [index, playback] of [[22, false], [16, false], [22, true], [19, false]] as const) {
		const expected = references.get(index)!;
		if (playback) history.beginPlayback();
		else history.beginSeek(expected.machineState.schedulerNowCycles);
		let steps = 0;
		while (history.mode === HistoryMode.Replaying && steps++ < 10_000) {
			if (playback) history.advancePlayback(1000 / 60);
			else assert.notEqual(history.advanceSeek(16_384), HistorySeekResult.Stopped);
			drain();
		}
		// An exact-checkpoint seek also restores VRAM and requests presentation,
		// even when no CPU replay grant was needed.
		drain();
		assert.equal(history.mode, HistoryMode.Reviewing);
		assert.equal(history.latestCycles, future, 'seeking keeps the recorded future');
		verify(expected);
	}
	const addresses = words().slice(2, 7);
	for (const [index, address] of addresses.entries()) {
		assert.equal(memory.readMappedWord(address) & 0xffff00ff, 14);
		assert.equal(memory.readMappedWord(address + 12), index === 4 ? 2 : 8);
	}
	const final = words(), bufferType = linked.layout.types.find(type => type.name === 'buffer<u32>')!;
	const unsignedType = linked.layout.types.find(type => type.name === 'array<u32>')!;
	assert.equal(memory.readMappedWord(final[7] + 8), bufferType.address);
	assert.equal(memory.readMappedWord(final[7] + 16), final[9]); assert.equal(memory.readMappedWord(final[7] + 20), final[10]);
	assert.equal(final[10], ((final[0] - 1) & 3) + 1); assert.equal(final[11], 4294967295 - final[0]);
	assert.notEqual(final[8], final[9]);
	for (const address of [final[8], final[9]]) assert.equal(memory.readMappedWord(address + 8), unsignedType.address);
	assert.deepEqual(Array.from({ length: 4 }, (_, i) => memory.readMappedWord(final[8] + 16 + i * 4)), [0,2147483647,2147483648,4294967295]);
	const detached = observations.get(capture())!;
	assert.deepEqual(JSON.parse(JSON.stringify(detached)), detached);
	assert.ok(detached.kind === 'record'); assert.deepEqual(detached.fields[1].value, { kind: 'u32', value: final[10] });
	const data = detached.fields[0].value; assert.ok(data.kind === 'array');
	assert.deepEqual(data.fields[0].value, { kind: 'u32', value: final[11] });
	t.diagnostic(`source arrays and unsigned Buffers restored and replayed; ${history.inputJournal.endSequence} input boundaries, ${history.checkpointCount} retained checkpoints`);
	history.stop();
});
