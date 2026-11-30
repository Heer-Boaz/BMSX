import assert from 'node:assert/strict';
import test from 'node:test';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { CPU_CAUSE_CODE_REGISTER_WINDOW } from '../../machine/ts/spec/blua32/cop0';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { runGuestToHalt } from '../helpers/cpu_execution';

for (const level of [0, 3] as const) test(`O${level}: grow the backing without scanning the faulting activation`, () => {
	const system = linkManagedTestSystem(`
bss completed: word
local function descend(depth)
	local object = { depth }
	if depth == 0 then return object[1] end
	return object[1] + descend(depth - 1)
end
*completed = descend(130)
halt_until_irq
`, level);
	const { cpu, memory } = bootManagedTestSystem(system);
	const { metadata } = system.symbols, { textAddress } = system.layout.header;
	const ranges = metadata.debugRanges;
	const entries = new Set(system.layout.functions.map(fn => fn.codeAddress));
	const grow = metadata.functionIds.indexOf('module:kernel/thread_frame_storage/module/static:kernel__thread_frame_storage__reserve_backing');
	assert.notEqual(grow, -1);
	const growPc = system.layout.functions[grow].codeAddress;
	const scan = metadata.functionIds.findIndex(id => id.startsWith('module:kernel/gc_thread_trace/') && id.endsWith('trace_thread'));
	assert.notEqual(scan, -1);
	const scanPc = system.layout.functions[scan].codeAddress;
	let grows = 0;
	cpu.setExecutionHook((_domain, pc) => {
		if (!cpu.fixedInterruptActive() || cpu.readCauseWord() !== CPU_CAUSE_CODE_REGISTER_WINDOW) return false;
		assert.notEqual(pc, scanPc, 'a register-window exception has no compiler safe point');
		if (pc !== growPc) return false;
		++grows;
		const epc = cpu.readEpcWord();
		const caller = ranges[(epc - textAddress) >>> 2];
		assert.ok(caller?.path !== 'kernel/dlmalloc' || entries.has(epc),
			`window handler is growing the backing with dlmalloc line ${caller?.start.line} interrupted`);
		return false;
	}, SYSTEM_EXECUTION_DOMAIN_MASK, SYSTEM_EXECUTION_DOMAIN_MASK);
	runGuestToHalt(cpu, 20_000_000);
	assert.ok(grows > 0);
	const completed = metadata.staticScopes.declarations.find(d => d.name === 'completed')!;
	assert.ok('address' in completed);
	assert.equal(memory.readRamRecordWord(completed.address), 8515);
});
