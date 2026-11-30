import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { ValueTag, valueInteger, valuePayload, valueTag } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { CPU_CAUSE_CODE_MASK, CPU_CAUSE_CODE_STORAGE_WINDOW } from '../../../machine/ts/spec/blua32/cop0';
import { SYSTEM_EXECUTION_DOMAIN_MASK, executionDomainBit } from '../../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, RegisterJumpMode } from '../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { StockTableField } from '../../../toolchain/ts/firmware/stock_object_layout';
import { decodeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { cartridgeSlots } from '../../helpers/cartridge';
import { compileCartlibProgram } from '../../helpers/cartlib_cpu';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

const source = `
local leaf, target, other = {}, {}, {}
local observed_tag, callback_count, captured = 0, 0, 70
local function read_capture() return captured end
local rhs = 12
setmetatable(leaf, { __newindex = function(receiver, key, value)
	assert(receiver == leaf)
	observed_tag = blua32.tag(key)
	callback_count = callback_count + 1
	captured = captured + 1
	rhs = 390
	rawset(receiver, key, value)
end })
setmetatable(target, { __newindex = leaf })
target[4.0], other.field = 85, rhs
target[4] = 86
other.removed = 77
other.removed = nil
local edges = {}
for i = 1, 257 do edges[i] = i end
edges[256] = 61
edges[257] = 62
assert(edges[255] == 255 and edges[256] == 61 and edges[257] == 62)
local tail = #edges
edges[tail] = nil
assert(#edges == 256)
edges[tail] = 91
assert(#edges == 257)
edges[tail - 1] = 90
assert(#edges == 257 and edges[tail] == 91)
local function put(t, k, v) t[k] = v end
put(edges, tail, nil)
assert(#edges == 256 and edges[tail] == nil)
put(edges, tail, false)
assert(#edges == 257 and edges[tail] == false)
put(edges, tail - 1, nil)
assert(#edges == 257)
local function field(x) return x end
local small = {field(5), field(nil), field(false), field(19)}
assert(small[1] == 5 and small[2] == nil and small[3] == false and small[4] == 19)
local erased = 0
local watched = setmetatable({}, {__newindex = function(t, k, v)
	if k == 1000000 and v == nil then erased = erased + 1 end
end})
watched[1000000] = nil
assert(erased == 1)
local prior = {13}
local function prior_slot() return prior[1] end
prior = {prior_slot(), [prior_slot()] = prior}
assert(prior[1] == 13 and prior[13][1] == 13)
return other.removed == nil and leaf[4], other.field, observed_tag, callback_count, read_capture(), rhs
`;
const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };

for (const optLevel of [0, 3] as const) test(`AOT table stores keep the original key, live RHS and open captures at O${optLevel}`, t => {
	const { images } = compileCartlibProgram(source, { optLevel });
	const { cartImage, cartRomBytes, systemRomBytes } = images;
	for (const [name, image] of [['BIOS', images.systemImage], ['cartridge', cartImage]] as const) {
		let jumps = 0, lastDisplacementStores = 0, predicatedFrontiers = 0;
		for (const fn of image.functions) {
			let predicate = false;
			for (let pc = fn.codeAddress; pc < fn.codeAddress + fn.codeByteCount;) {
				const row = decodeBlua32InstructionAtPc(image.textBytes, image.header.textAddress, pc);
				assert.ok(row.op !== OpCode.SETI && row.op !== OpCode.SETT && row.op !== OpCode.SETFIELD,
					`${name} emitted a hardware table store at ${pc.toString(16)}`);
				if (row.op === OpCode.STORE_MEM_D && row.disp === 255) ++lastDisplacementStores;
				if (predicate && row.op === OpCode.STORE_MEM_D && row.disp === StockTableField.LengthHint >>> 2) ++predicatedFrontiers;
				predicate = row.op === OpCode.IEQ && row.a === 1;
				if (row.op === OpCode.JREG && row.c === RegisterJumpMode.Link) ++jumps;
				pc = row.pc + INSTRUCTION_BYTES;
			}
		}
		if (image === cartImage) {
			assert.ok(jumps > 0);
			assert.ok(predicatedFrontiers > 0, 'dynamic literal stores predicate the frontier write without a jump');
			assert.ok(lastDisplacementStores > 0, 'array index 256 uses the largest encodable word displacement');
		}
	}
	const runtime = new Runtime({ systemRomBytes, cartridgeSlots: cartridgeSlots(cartRomBytes), machineModel: PSX_MACHINE_SPEC }, input);
	runtime.boot();
	const { cpu, memory, scheduler } = runtime.machine;
	const target = images.systemBiosImports.functions.find(symbol => symbol.path === 'kernel/bios_table_store')!;
	let assignments = 0;
	cpu.setExecutionHook((_domain, pc) => {
		if (pc === target.codeAddress && cpu.isUserMode()) ++assignments;
		if (cpu.fixedInterruptActive()) assert.notEqual(cpu.readCauseWord() & CPU_CAUSE_CODE_MASK, CPU_CAUSE_CODE_STORAGE_WINDOW);
		return false;
	}, SYSTEM_EXECUTION_DOMAIN_MASK | executionDomainBit(0), 0);
	const commands: string[] = [], observations: string[] = [];
	let result = RunResult.Yielded;
	for (let grant = 0; grant < 2048 && result === RunResult.Yielded; ++grant) {
		result = scheduler.runCpuSlice(0, 4096, undefined, CpuRunKind.Scheduled);
		commands.push('E 4096');
		observations.push(`${result} ${4096 - cpu.instructionBudgetRemaining} ${memory.ramBusEnd()} ${cpu.activeCartridgeSlot()}`);
	}
	assert.equal(result, RunResult.Halted);
	assert.ok(assignments >= 3);
	const expected = [86, 12, ValueTag.Float, 1, 71, 390].map(valueInteger);
	assert.deepEqual(runtime.readCompletionValues(), expected);
	commands.push('c');
	observations.push([expected.length, ...expected.flatMap(value => [valueTag(value), valuePayload(value)])].join(' '));
	const output = mkdtempSync(join(tmpdir(), 'bmsx-aot-table-store-'));
	t.after(() => rmSync(output, { recursive: true, force: true }));
	const system = join(output, 'system'), cart = join(output, 'cart'), trace = join(output, 'trace');
	writeFileSync(system, systemRomBytes);
	writeFileSync(cart, cartRomBytes);
	writeFileSync(trace, commands.join('\n'));
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner');
	assert.deepEqual(execFileSync(native, [system, trace, '-', cart], { encoding: 'utf8' }).trimEnd().split('\n'), observations);
});
