import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { captureRuntimeSaveState, applyRuntimeSaveState } from '../../machine/ts/machine/runtime/save_state';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { Blua32DebugValueKind as DebugKind } from '../../machine/ts/spec/blua32/debug_value';
import { Blua32TypeRefKind } from '../../machine/ts/spec/blua32/type_format';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { instructionOpcode, readInstructionWord } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { StringPool } from '../../machine/ts/machine/cpu/string_pool';
import { ValueTag } from '../../machine/ts/machine/cpu/value';
import { observedGuestValue, observedKind, observedWord, type ObservedValue } from '../../toolchain/ts/firmware/observed_value';
import { blua32DebugValueAtPc } from '../../toolchain/ts/rompack/blua32_symbols';
import { createBlua32SystemSourceImage } from '../../ide/runtime/sources';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import { InspectionValues } from '../../ide/runtime/inspection_values';
import { SuspendedValuePresentation } from '../../ide/runtime/value_presentation';
import { GuestValueSnapshot, formatValueSnapshot } from '../../ide/runtime/value_snapshot';
import { readDebugRegisterValue } from '../../ide/runtime/debug_values';
import { bindFunctionProbe } from '../../ide/runtime/function_probe';
import { readSoftwareStack } from '../../ide/runtime/stack_trace';
import { runtimeLuaFrameScopes } from '../../ide/runtime/lua_inspection';
import { createRuntimeFaultState, recordSupervisorFault } from '../../ide/runtime/fault_state';
import { RuntimeValueTree } from '../../ide/workbench/contrib/debugger/runtime_value_tree';
import { createWorkbenchPropertyTree } from '../../ide/workbench/ui/property_tree';
import { BehaviorRuntimeProperties } from '../../ide/workbench/contrib/behavior_lens/runtime_properties';
import { linkManagedTestSystem } from '../helpers/managed_system';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { BASE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { runCpuWithinBudget, runGuestToHalt } from '../helpers/cpu_execution';
import { runToSupervisorFault } from '../helpers/supervisor_fault';

const modules = [...BASE_FIRMWARE_MODULES, { path: 'tty/console', source: 'return {}' }];
const source = `require('base')
record holder word:u32 data:buffer<u32> next:holder? end
struct point word:u32 owner:holder end
bss seed:u32[1]
bss result:u32[6]
seed[0] = -1
local n:u32 = u32.bits(seed[0])
local constant:u32 = 2147483648
local data<const> = buffer<u32>{0,2147483647,2147483648,4294967295}
local old<const> = data.data
buffer.resize(data,6,2147483648)
local owner<const> = holder{word=n,data=data,next=nil}
owner.next = owner
local inline<const> = array<point>{point{word=4294967295,owner=owner}}
setglobal('unsigned_owner',box(owner))
setglobal('unsigned_inline',box(inline))
setglobal('unsigned_alias',box(old))
halt_until_irq
result[0],result[1],result[2] = n,constant,owner.word
result[3],result[4],result[5] = data.length,old[4],inline[1].word
`;

function fixture(source: string, optLevel: 0 | 3) {
	const linked = linkManagedTestSystem(source, optLevel, modules);
	const runtime = new Runtime({ systemRomBytes: writeTestBlua32Rom(linked), cartridgeSlots: [null, null], machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	const sources = { currentBlua32Media: { system: createBlua32SystemSourceImage(linked.layout, linked.symbols, linked.biosImports,
		new Map([['main', { displayPath: 'main.lua', content: { kind: 'text' as const, text: source } }]]), 'system'),
		cartridgeSlots: [null, null] as const } };
	return { linked, runtime, sources, guest: new SuspendedGuestSession(runtime) };
}

function suspend(f: ReturnType<typeof fixture>) {
	const { runtime, linked, sources } = f, { cpu } = runtime.machine, image = linked.layout;
	let pc = -1;
	for (let index = 0; index < linked.symbols.metadata.statementPointsByFunction.length; ++index) {
		const point = linked.symbols.metadata.statementPointsByFunction[index].find(point => point.range.path === 'main'
			&& instructionOpcode(readInstructionWord(image.textBytes, (image.functions[index].codeAddress - image.header.textAddress) / 4 + point.wordOffset)) === OpCode.HALT);
		if (point !== undefined) { pc = image.functions[index].codeAddress + point.wordOffset * 4; break; }
	}
	assert.notEqual(pc, -1, 'source suspension has a physical instruction');
	runtime.boot(); cpu.setExecutionHook((_domain, address) => address === pc, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	assert.equal(runCpuWithinBudget(cpu, 20_000_000), RunResult.ExecutionStopped);
	return readSoftwareStack(cpu.memory, sources.currentBlua32Media, cpu.activeCartridgeSlot(), cpu.pc,
		cpu.backingAddress, cpu.registerBase + cpu.registers.capacity(), cpu.registerBase).at(-1)!;
}

for (const optLevel of [0, 3] as const) test(`O${optLevel}: unsigned locals, managed leaves and Buffer views retain all 32 bits through snapshots and restore`, () => {
	const f = fixture(source, optLevel), frame = suspend(f), { runtime, guest, linked, sources } = f;
	const { cpu, memory } = runtime.machine, metadata = linked.symbols.metadata, fn = linked.layout.functions[frame.functionIndex];
	const before = memory.ramData().slice(), state = cpu.captureRuntimeState();
	const locals = new Map<string, ObservedValue>(), locations = new Map<string, DebugKind>();
	for (const slot of metadata.localSlotsByFunction[frame.functionIndex]) {
		const location = blua32DebugValueAtPc(slot.valueLocations, fn.codeAddress, cpu.pc);
		if (location === undefined) continue;
		const value = guest.frameValue(frame, location, slot.scalarType);
		assert.deepEqual(value, readDebugRegisterValue(cpu.registers, location, slot.scalarType), slot.name);
		locals.set(slot.name, value); locations.set(slot.name, location.kind);
	}
	assert.deepEqual(locals.get('n'), { kind: 'u32', word: 4294967295 });
	assert.deepEqual(locals.get('constant'), { kind: 'u32', word: 2147483648 });
	assert.ok([DebugKind.Unsigned, DebugKind.UnsignedConstant].includes(locations.get('n')!));
	assert.ok([DebugKind.Unsigned, DebugKind.UnsignedConstant].includes(locations.get('constant')!));
	assert.throws(() => observedGuestValue(locals.get('n')!), /no guest Value representation/);
	const owner = guest.global('unsigned_owner'), inline = guest.global('unsigned_inline'), old = guest.global('unsigned_alias');
	assert.equal(observedKind(owner), ValueTag.Record);
	const data = guest.readStringMember(owner, 'data'), elements = guest.readStringMember(data, 'data');
	assert.deepEqual(guest.readStringMember(data, 'length'), { kind: 'u32', word: 6 });
	const inspection = new InspectionValues('unsigned', guest), ownerView = inspection.describe(owner);
	assert.ok(ownerView.reference);
	const fields = inspection.read(ownerView.reference, 0, 8).entries;
	assert.deepEqual(fields[0].value, { kind: 'u32', display: '4294967295' });
	assert.equal(fields[2].value.reference, ownerView.reference, 'self-reference keeps the same guest identity');
	const bufferView = inspection.describe(data); assert.ok(bufferView.reference);
	const bufferFields = inspection.read(bufferView.reference, 0, 8).entries;
	assert.equal(bufferFields[1].value.kind, 'u32'); assert.equal(bufferFields[1].value.display, '6');
	const elementsView = inspection.describe(elements); assert.ok(elementsView.reference);
	assert.deepEqual(inspection.read(elementsView.reference, 0, 8).entries.map(entry => entry.value),
		[0,2147483647,2147483648,4294967295,2147483648,2147483648].map(word => ({ kind: 'u32', display: String(word) })));
	assert.notEqual(inspection.describe(old).reference, elementsView.reference, 'Buffer resize retains the old array as a distinct alias');
	assert.deepEqual(guest.records.readPath(observedWord(inline), ['[1]', 'word'], 0)!.value, { kind: 'u32', word: 4294967295 });
	const snapshots = new GuestValueSnapshot(new StringPool(memory), guest.tables, guest.records); snapshots.begin();
	const snapshot = snapshots.readValue(owner); assert.ok(snapshot.kind === 'record');
	assert.deepEqual(snapshot.fields[0].value, { kind: 'u32', value: 4294967295 });
	assert.deepEqual(snapshot.fields[2].value, { kind: 'reference', id: observedWord(owner) });
	assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot);
	assert.equal(formatValueSnapshot(snapshot.fields[0].value), '4294967295');
	const tree = createWorkbenchPropertyTree(), view = new RuntimeValueTree(tree, guest);
	view.updateRoot(0, 'Unsigned', locals.get('n')!, ''); view.finish(1);
	assert.equal(tree.roots[0].element.value, '4294967295');
	const properties = new BehaviorRuntimeProperties(sources, guest);
	properties.begin(); properties.field('scalar', 'u32', 'Unsigned', locals.get('n')!);
	assert.equal(properties.finish()[0].value, '4294967295');
	assert.equal(properties.finish()[0].valueTag, 'u32');
	const presentation = new SuspendedValuePresentation(guest);
	assert.equal(presentation.update(locals.get('n')!), '4294967295');
	assert.deepEqual(memory.ramData(), before, 'all observation paths leave every guest RAM byte unchanged');
	assert.deepEqual(cpu.captureRuntimeState(), state);
	const saved = captureRuntimeSaveState(runtime), identity = guest.identity(owner);
	memory.writeRamRecordWord(observedWord(owner) + 16, 0);
	assert.deepEqual(snapshot.fields[0].value, { kind: 'u32', value: 4294967295 }, 'the retained snapshot owns its unsigned scalar');
	applyRuntimeSaveState(runtime, saved); guest.invalidate('history-restored'); inspection.dispose();
	assert.equal(observedWord(guest.global('unsigned_owner')), observedWord(owner), 'restore keeps the physical guest address');
	assert.equal(guest.matchesIdentity(guest.global('unsigned_owner'), identity), false, 'restore ends the previous borrowed observation lifetime');
	snapshots.begin(); assert.deepEqual(snapshots.readValue(guest.global('unsigned_owner')), snapshot);
	cpu.setExecutionHook(null, 0, 0);
});

const captureSource = `require('base')
local make<const> = function()
 local captured:u32 = 4294967295
 return function()
  captured = captured - 1
  halt_until_irq
  return i32.bits(captured)
 end
end
setglobal('unsigned_capture',make())
getglobal('unsigned_capture')()
`;

for (const optLevel of [0, 3] as const) test(`O${optLevel}: closed unsigned captures use lexical type evidence in live scopes and fault snapshots`, () => {
	const f = fixture(captureSource, optLevel), frame = suspend(f), { guest } = f;
	const scope = runtimeLuaFrameScopes(frame, 0).find(scope => scope.kind === 'upvalues')!;
	assert.ok(scope.status === 'available');
	const binding = scope.bindings.find(binding => binding.name === 'captured')!;
	assert.ok(binding.kind === 'slot' && binding.location?.kind === 'capture');
	assert.equal(binding.location.scalarType, Blua32TypeRefKind.U32);
	assert.deepEqual(guest.readCapture(guest.frameCallable(frame), binding.location.index, binding.location.scalarType),
		{ kind: 'u32', word: 4294967294 });
	const inspection = new InspectionValues('captures', guest);
	const entries = inspection.read(inspection.frame('upvalues', frame, scope.bindings), 0, 16).entries;
	assert.deepEqual(entries.find(entry => entry.key.display === 'captured')!.value, { kind: 'u32', display: '4294967294' });
	inspection.dispose(); f.runtime.machine.cpu.setExecutionHook(null, 0, 0);
	const faultSource = captureSource.replace('halt_until_irq', "error('unsigned snapshot')");
	const fault = fixture(faultSource, optLevel); fault.runtime.boot(); runToSupervisorFault(fault.runtime);
	const state = createRuntimeFaultState(), ram = fault.runtime.machine.memory.ramData().slice();
	recordSupervisorFault(state, fault.sources, fault.runtime, fault.guest);
	const retained = state.lastCpuFaultSnapshot.flatMap(frame => frame.upvalues);
	assert.ok(retained.some(value => value.kind === 'u32' && value.value === 4294967294));
	assert.deepEqual(fault.runtime.machine.memory.ramData(), ram);
	assert.deepEqual(JSON.parse(JSON.stringify(retained)), retained);
});


test('formal unsigned argument probes bind the lexical source type before reading physical words', () => {
	const f = fixture(`require('base')
bss result:u32
local observe<const> = function(word:u32):i32
 local copy:u32 = word
 return i32.bits(copy)
end
*result = observe(4294967295)
halt_until_irq`, 0);
	const binding = bindFunctionProbe({ layout: f.linked.layout, symbols: f.linked.symbols }, 'main', 'observe', [0]);
	assert.ok(binding.status === 'bound');
	const locations = new Map(binding.points.map(point => [point.pc, point.locations])), seen: ObservedValue[] = [];
	const cpu = f.runtime.machine.cpu; f.runtime.boot();
	cpu.setInstructionObserver({ points: [new Set(locations.keys()), new Set(), new Set()], observe(_domain, pc, registers) {
		seen.push(readDebugRegisterValue(registers, locations.get(pc)![0]));
	} });
	runGuestToHalt(cpu, 10_000_000);
	assert.deepEqual(seen, [{ kind: 'u32', word: 4294967295 }]);
});
