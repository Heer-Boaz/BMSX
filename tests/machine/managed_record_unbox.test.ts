import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { runCpuWithinBudget } from '../helpers/cpu_execution';

const source = `
local entries<const> = require('bmsx/startup')
local protect<const> = blua32.code_function(entries.protected_call)
record first x: i32 end
record second x: i32 end
bss result: u32[20]
local read_first<const> = function(v: value): i32 return unbox<first>(v).x end
local read_integer<const> = function(v: value): i32 return unbox<i32>(v) end
local read_float<const> = function(v: value): f32 return unbox<f32>(v) end
local read_boolean<const> = function(v: value): bool return unbox<bool>(v) end
local convert_integer<const> = function(v: value): i32 return i32(unbox<f32>(v)) end
local good<const> = first{x = 17}
local wrong<const> = second{x = 17}
local ok, value = protect(read_first, box(good))
result[0], result[1] = blua32.tag(ok), value
ok, value = protect(read_first, box(wrong))
result[2], result[3] = blua32.tag(ok), blua32.tag(value)
ok, value = protect(read_first, box(nil))
result[4] = blua32.tag(ok)
ok, value = protect(read_first, box({x = 17}))
result[5] = blua32.tag(ok)
ok, value = protect(read_integer, box(1.0))
result[6] = blua32.tag(ok)
ok, value = protect(read_float, box(1))
result[7] = blua32.tag(ok)
ok, value = protect(read_boolean, box(true))
result[8], result[9] = blua32.tag(ok), blua32.tag(value)
ok, value = protect(read_boolean, box(false))
result[10], result[11] = blua32.tag(ok), blua32.tag(value)
ok, value = protect(read_boolean, box(0))
result[12] = blua32.tag(ok)
ok, value = protect(convert_integer, box(1.5))
result[13] = blua32.tag(ok)
ok, value = protect(convert_integer, blua32.float_from_bits(0x7f800000))
result[14] = blua32.tag(ok)
ok, value = protect(convert_integer, blua32.float_from_bits(0x7fc00000))
result[15] = blua32.tag(ok)
ok, value = protect(convert_integer, box(2147483648.0))
result[16] = blua32.tag(ok)
ok, value = protect(convert_integer, box(-2147483648.0))
result[17], result[18] = blua32.tag(ok), value
result[19] = good.x
halt_until_irq
`;

for (const optLevel of [0, 3] as const) test(`exact unboxing and i32 conversion faults cross the ordinary protected boundary at O${optLevel}`, () => {
	const linked = linkManagedTestSystem(source, optLevel);
	const { cpu, memory } = bootManagedTestSystem(linked);
	assert.equal(runCpuWithinBudget(cpu, 10_000_000), RunResult.Halted);
	const address = linked.layout.header.bssAddress + linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	assert.deepEqual(Array.from({ length: 20 }, (_, i) => memory.readMappedWord(address + 4 * i)), [
		ValueTag.True, 17, ValueTag.False, ValueTag.String, ValueTag.False, ValueTag.False, ValueTag.False, ValueTag.False,
		ValueTag.True, ValueTag.True, ValueTag.True, ValueTag.False, ValueTag.False, ValueTag.False, ValueTag.False,
		ValueTag.False, ValueTag.False, ValueTag.True, 0x80000000, 17,
	]);
	assert.equal(cpu.captureRuntimeState().hardHalted, false);
	assert.equal(cpu.captureRuntimeState().exceptionActive, false);
});
