import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { STOCK_TABLE_ASSIGNMENT } from '../../toolchain/ts/lua/compiler/program';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { cartridgeSlots } from '../helpers/cartridge';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { linkManagedTestSystem } from '../helpers/managed_system';

const source = `module<entry>
bss phase: word
bss result: word[14]
*phase = 1
local dense<const> = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16}
local sparse<const> = {11, false, 3.5, nil, true, 6, nil, 8, 9, nil, 11, 12, 13, 14, nil, 16}
local empty<const> = {nil, nil, nil, nil, nil, nil, nil, nil}
local wide<const> = {${Array.from({ length: 258 }, (_, i) => i + 1).join(', ')}}
*phase = 2
local strings<const> = {'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'}
result[0], result[1], result[2], result[3] = #dense, #sparse, #empty, #wide
local sum = 0
for i = 1, 16 do sum = sum + dense[i] end
result[4] = sum
result[5] = sparse[2] == false and sparse[3] == 3.5 and sparse[4] == nil and sparse[5] == true and 1 or 0
result[6] = wide[257] + wide[258]
result[7] = strings[1] == 'a' and strings[8] == 'h' and #strings == 8 and 1 or 0
dense[16] = nil
result[8] = #dense
dense[16] = false
result[9] = #dense
dense[17] = 17
result[10] = #dense
empty[1] = true
result[11] = #empty
wide[258] = nil
result[12] = #wide
result[13] = sparse[16] == 16 and sparse[15] == nil and 1 or 0
halt_until_irq
`;

const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };

for (const optLevel of [0, 3] as const) {
	test(`literal array initialization preserves payloads, tags and the length frontier at O${optLevel}`, () => {
		const linked = linkManagedTestSystem(source, optLevel);
		const runtime = new Runtime({ systemRomBytes: writeTestBlua32Rom(linked), cartridgeSlots: cartridgeSlots(), machineModel: PSX_MACHINE_SPEC }, input);
		const address = (name: string) => {
			const symbol = linked.object.sections.bss.symbols.find(entry => entry.name === `module:main/bss:${name}`);
			assert.ok(symbol);
			return linked.layout.header.bssAddress + symbol.offset;
		};
		const phase = address('phase'), output = address('result');
		const service = linked.biosImports.functions.find(entry => entry.path === STOCK_TABLE_ASSIGNMENT.path
			&& entry.exportPathKey === STOCK_TABLE_ASSIGNMENT.exportPathKey);
		assert.ok(service);
		const entry = linked.layout.functions.find(record => record.address === service.functionAddress);
		assert.ok(entry);
		let stores = 0;
		const { cpu, memory } = runtime.machine;
		runtime.boot();
		cpu.setInstructionObserver({
			points: [new Set([entry.codeAddress]), new Set(), new Set()],
			observe: () => { if (memory.readMappedWord(phase) === 1) ++stores; },
		});
		runGuestToHalt(cpu, 20_000_000);
		const state = cpu.captureRuntimeState();
		assert.equal(state.exceptionActive, false);
		assert.equal(state.hardHalted, false);
		const expected = [16, 3, 0, 258, 136, 1, 515, 1, 15, 16, 17, 1, 257, 1];
		assert.deepEqual(expected.map((_, index) => memory.readMappedWord(output + index * 4)), expected);
		if (optLevel === 3) assert.equal(stores, 0, 'reserved literal scalar arrays initialize without dynamic BIOS stores');
		else assert.ok(stores > 0, 'the baseline observes the same dynamic store entry');
	});
}
