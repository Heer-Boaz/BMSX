import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { Blua32DebugValueKind } from '../../machine/ts/spec/blua32/debug_value';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import { linkManagedTestSystem } from '../helpers/managed_system';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { runCpuWithinBudget } from '../helpers/cpu_execution';

const helper = `module<const>
bss trace: u32[64]
local run<const> = function(number: i32): (i32, bool)
${Array.from({ length: 64 }, (_, i) => `trace[${i}] = ${i + 1}`).join('\n')}
 local observed: i32 = number + 1
 local flag: bool = number > 0
 halt_until_irq
 return observed, flag
end
return {run = run}
`;

for (const optLevel of [0, 3] as const) test(`borrowed source locals retain their physical value locations at O${optLevel}`, () => {
	const linked = linkManagedTestSystem(`local helper<const> = require('helper')
bss output: u32[2]
local number, flag = helper.run(17)
output[0], output[1] = number, blua32.tag(flag)
halt_until_irq`, optLevel, [{ path: 'helper', source: helper }]);
	const index = linked.symbols.metadata.functionDisplayNames.findIndex(name => name === 'run');
	assert.ok(index >= 0);
	const fn = linked.layout.functions[index];
	let halt = -1;
	for (let pc = fn.codeAddress; pc < fn.codeAddress + fn.codeByteCount;) {
		const instruction = decodeBlua32InstructionAtPc(linked.layout.textBytes, linked.layout.header.textAddress, pc);
		if (instruction.op === OpCode.HALT) { halt = pc; break; }
		pc = instruction.pc + 4;
	}
	assert.notEqual(halt, -1, 'the source helper remains a separate physical body');
	const runtime = new Runtime({ systemRomBytes: writeTestBlua32Rom(linked), cartridgeSlots: [null, null], machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	runtime.boot();
	const cpu = runtime.machine.cpu;
	cpu.setExecutionHook((_domain, pc) => pc === halt, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	assert.equal(runCpuWithinBudget(cpu, 10_000_000), RunResult.ExecutionStopped);
	for (const [name, expected] of [['observed', 18], ['flag', 1]] as const) {
		const slot = linked.symbols.metadata.localSlotsByFunction[index].find(slot => slot.name === name)!;
		const offset = (halt - fn.codeAddress) / 4;
		const location = slot.valueLocations.find(range => range.start <= offset && offset < range.end)?.location;
		assert.ok(location, name + ' is materialized at the halt');
		assert.ok(location.kind === Blua32DebugValueKind.Scalar || location.kind === Blua32DebugValueKind.Boolean);
		if (location.kind === Blua32DebugValueKind.Scalar) assert.equal(location.tag, ValueTag.Integer);
		assert.equal(cpu.registers.readWord(location.registerIndex), expected, name);
	}
	cpu.setExecutionHook(null, 0, 0);
});
