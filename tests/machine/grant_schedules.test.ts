import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { nativeConformanceRunner } from '../helpers/native_conformance.mjs';
import { test } from 'node:test';
import { CPU } from '../../machine/ts/machine/cpu/cpu';
import { RunResult } from '../../machine/ts/machine/cpu/run_result';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import * as v from '../../machine/ts/machine/cpu/values/value';
import { ValueTag, type Value, valueFromTag, valueTag, valuePayload } from '../../machine/ts/spec/blua32/value';
const runner = nativeConformanceRunner('bmsx_cpu32_tests');

type Scenario = 'chain' | 'table' | 'memory' | 'words' | 'control' | 'loop';
function machine(rom: Uint8Array) {
	const memory = new Memory({ systemRom: rom, cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	const cpu = new CPU(memory, new IrqController(memory), new ExecutionAddressSpace(memory));
	cpu.reset();
	const table = cpu.createTable(1, 1), field = cpu.stringPool.find('field')!;
	function setup(scenario: Scenario, value = v.valueInteger(3), source = 'normal') {
		const frame = cpu.activeThread.currentFrame!, r = frame.registers;
		for (let i = 0; i < r.capacity(); ++i) r.setInteger(i, 900 + i);
		r.set(0, value);r.setInteger(1, source==='zero-divisor'?0:2);r.setInteger(4, 1);r.setInteger(5, 7);
		if (scenario === 'words') {
			r.setInteger(0,RAM_BASE+0x200);r.set(1,value);r.set(2,source==='partial'?v.valueBool(true):v.valueInteger(-1));r.setFloat(3,-2.5);
			for (const offset of [0x200, 0x204, 0x208]) memory.writeMappedU32LE(RAM_BASE + offset, 0);
		}
		if (scenario === 'control') { r.setInteger(0,-2147483648);r.set(1,value); }
		if (scenario === 'loop') { r.setInteger(0,3);r.setInteger(1,1);r.setInteger(2,0);r.setInteger(3,0); }
		if (scenario === 'table') {
			cpu.gc.tables.setInteger(table, 1, v.valueInteger(9));cpu.gc.tables.setStringKey(table, field, v.valueInteger(9));
			r.setTable(0, table);r.set(1, value);r.setFloat(7, 1);
		}
		if (scenario === 'memory') {
			r.setInteger(0, RAM_BASE + 0x100);r.setInteger(1, RAM_BASE + 0x200);
			memory.writeMappedF64LE(RAM_BASE + 0x100, 16777217);
			memory.writeMappedF64LE(RAM_BASE + 0x200, 0);
		}

	}
	return { cpu, table, field, setup };
}

// Every schedule names its final settlement grant explicitly. No test helper
// advances one backend to match the other's intermediate PC or remaining budget.
const grantSchedules = [
	{ name: 'one grant', grants: [1000] },
	{ name: 'single instruction then finish', grants: [1, 1000] },
	{ name: 'growing small grants', grants: [2, 3, 7, 1000] },
	{ name: 'empty and fragmented grants', grants: [0, 1, 1, 1, 5, 17, 1000] },
	{ name: 'generous first grant', grants: [100, 1, 1000] },
];

for (const scenario of ['chain', 'table', 'memory', 'words', 'control', 'loop'] as const) {
	test(`compact ${scenario}: grant schedules preserve completion and published faults`, () => {
		const rom = new Uint8Array(execFileSync(runner, ['--rom-region', scenario]));
		let faults = 0;
		const values = scenario === 'chain' ? [v.valueInteger(3),v.valueInteger(-2147483648),v.valueFloat(-2.5),v.valueBool(true)]
			: scenario === 'control' ? [v.valueInteger(0),v.valueInteger(-2147483648),v.valueFloatBits(0xffa12345),valueFromTag(ValueTag.True,37)]
			: [v.valueInteger(-2147483648),v.valueFloatBits(0xffa12345),valueFromTag(ValueTag.True,37)];
		for (const source of scenario==='chain'?['normal','zero-divisor']:scenario==='words'?['normal','partial']:['normal']) for (const value of values) {
			let expected: unknown;
			for (const schedule of grantSchedules) {
				const label = `${scenario} ${source}, value ${valueTag(value)}:${valuePayload(value)}, ${schedule.name}`;
				const m = machine(rom);
				m.setup(scenario, value, source);
				// Both boundaries halt: the completion returns, or the exception handler
				// reaches its HALT. Where a grant ends before that is not an outcome.
				let result: RunResult | undefined;
				for (const grant of schedule.grants) {
					result = m.cpu.run(grant);
					if (result === RunResult.Halted) break;
					assert.equal(result, RunResult.Yielded, `${label}: unfinished execution must yield`);
				}
				assert.equal(result, RunResult.Halted, `${label}: the declared schedule must reach a semantic boundary`);
				const faulted = m.cpu.readExceptionReturnFrameDepth() - 1;
				const boundary = faulted >= 0 ? 'fault' : 'completion';
				if (boundary === 'fault') ++faults;
				else assert.equal(m.cpu.getFrameDepth(), 0, `${label}: a successful boundary must be a return`);
				const completion: Value[] = []; m.cpu.readCompletionValues(completion);
				const observed = {
					boundary, completion,
					faultFrame: boundary === 'fault' ? {
						pc: m.cpu.readFramePc(faulted),
						registers: Array.from({ length: m.cpu.getFrameRegisterCount(faulted) }, (_, i) => m.cpu.readFrameRegister(faulted, i)),
					} : null,
					epc: m.cpu.readEpcWord(), cause: m.cpu.readCauseWord(), fault: m.cpu.readLuaFaultReasonWord(),
					badAddress: m.cpu.readBadAddressWord(), exceptionDomain: m.cpu.readExceptionDomainWord(),
					saved: m.cpu.getGlobalByKey(m.cpu.stringPool.find('saved')!),
					table: [m.cpu.gc.tables.getInteger(m.table, 1), m.cpu.gc.tables.getStringKey(m.table, m.field)],
					memory: [0x200, 0x204, 0x208].map(offset => m.cpu.memory.readMappedU32LE(RAM_BASE + offset)),
				};
				expected ??= observed;
				assert.deepEqual(observed, expected, `${label}: interpreter outcome is independent of the grant schedule`);
			}
		}
		if (scenario === 'chain' || scenario === 'words' || scenario === 'control')
			assert.ok(faults > 0, 'invalid inputs must exercise published fault state');
	});
}
