import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { createRuntimeFaultState, recordSupervisorFault } from '../../ide/runtime/fault_state';
import { createBlua32SystemSourceImage } from '../../ide/runtime/sources';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import type { ValueSnapshot } from '../../ide/runtime/value_snapshot';
import { linkManagedTestSystem } from '../helpers/managed_system';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { runToSupervisorFault } from '../helpers/supervisor_fault';

const source = `record message count: i32 active: bool end
local raise<const> = require('kernel/raise')
bss result: i32
local item<const> = message { count = 17, active = true }
raise('record snapshot')
*result = item.count
halt_until_irq`;

for (const optLevel of [0, 3] as const) test(`O${optLevel}: actual guest fault retains detached typed record locals`, () => {
	const linked = linkManagedTestSystem(source, optLevel, [], [], 'fault_probe');
	const runtime = new Runtime({ systemRomBytes: writeTestBlua32Rom(linked), cartridgeSlots: [null, null], machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	runtime.boot();
	runToSupervisorFault(runtime);
	const sources = { currentBlua32Media: { system: createBlua32SystemSourceImage(linked.layout, linked.symbols, linked.biosImports,
		new Map([['fault_probe', { displayPath: 'fault_probe.lua', content: { kind: 'text' as const, text: source } }]]), 'system'),
		cartridgeSlots: [null, null] as const } };
	const before = runtime.machine.cpu.captureRuntimeState(), ram = runtime.machine.memory.ramData().slice();
	const state = createRuntimeFaultState();
	recordSupervisorFault(state, sources, runtime, new SuspendedGuestSession(runtime));
	assert.deepEqual(runtime.machine.cpu.captureRuntimeState(), before);
	assert.deepEqual(runtime.machine.memory.ramData(), ram, 'fault inspection executes no guest writes');
	let captured: ValueSnapshot | undefined;
	for (const frame of state.lastCpuFaultSnapshot) {
		const slots = frame.toolingImage.symbols!.metadata.localSlotsByFunction[frame.functionIndex];
		const index = slots.findIndex(slot => slot.name === 'item');
		if (index < 0 || frame.locals[index] === null) continue;
		const value = frame.locals[index]!;
		captured = value.kind === 'reference' ? frame.objects.get(value.id) : value;
	}
	assert.ok(captured && captured.kind === 'record');
	assert.equal(captured.typeName, 'fault_probe.message');
	assert.deepEqual(captured.fields, [{ name: 'count', value: { kind: 'integer', value: 17 } },
		{ name: 'active', value: { kind: 'boolean', value: true } }]);
	assert.equal(captured.omitted, false);
	const detached = JSON.parse(JSON.stringify(captured));
	runtime.machine.memory.writeRamRecordWord(captured.id + 16, 99);
	assert.deepEqual(captured, detached, 'a retained fault never reads a later heap incarnation');
});
