import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StringPool } from '../../machine/ts/machine/cpu/string_pool';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { runGuestToHalt } from '../helpers/cpu_execution';

// Direct calls keep fault oracles independent of the reproduced R1 O3 generic
// wrapper argument-copy defect. Its source and differential evidence are recorded.
const failure = (index: number, args: string) => `do
 local ok, message = protect(${args})
 result[${index}],result[${40+index}],result[${60+index}] = blua32.tag(ok),blua32.payload(message),blua32.tag(message)
end`;

const source = `
local entries<const> = require('bmsx/startup')
local protect<const> = blua32.code_function(entries.protected_call)
local layout<const> = require('kernel/gc_runtime_layout')
struct wide x:i32 y:i32 z:i32 w:i32 end
record holder data:array<i32> end
bss result:u32[80]
local values<const> = array<i32>{11,13}
local empty<const> = array<i32>(0)
local read<const> = function(index:i32):i32 return values[index] end
local write<const> = function(index:i32):i32 values[index] = 17 return values[index] end
local empty_read<const> = function(index:i32):i32 return empty[index] end
local allocate<const> = function(length:i32):array<i32> return array<i32>(length) end
local allocate_values<const> = function(length:i32):array<value> return array<value>(length,box(nil)) end
local allocate_wide<const> = function(length:i32):array<wide> return array<wide>(length) end
local cast<const> = function(v:value):i32 return unbox<array<i32>>(v)[1] end
local warm<const>, value<const> = protect(read,1)
result[30] = value
local gc<const>:*gc_control = layout.ram_base + layout.management_offset + layout.control_offset
result[31] = gc.object_count
${failure(0, 'read,0')}
${failure(1, 'read,-1')}
${failure(2, 'read,3')}
${failure(3, 'read,(-2147483647 - 1)')}
${failure(4, 'read,2147483647')}
${failure(5, 'write,0')}
${failure(6, 'write,-1')}
${failure(7, 'write,3')}
${failure(8, 'empty_read,1')}
${failure(9, 'allocate,-1')}
${failure(10, 'allocate,(-2147483647 - 1)')}
${failure(11, 'allocate,2147483647')}
${failure(12, 'allocate,1073741824')}
${failure(13, 'allocate_values,536870912')}
${failure(14, 'allocate_wide,268435456')}
result[32] = gc.object_count
${failure(15, 'cast,box(array<f32>{1.0})')}
${failure(16, 'cast,box(nil)')}
${failure(17, 'cast,box({1,2})')}
local f<const> = array<array<i32>>{values}
local wrong_nested<const> = function(v:value):i32 return #unbox<array<array<f32>>>(v) end
${failure(18, 'wrong_nested,box(f)')}
result[33],result[34] = values[1],values[2]
local current<const> = holder{data=values}
local previous<const> = current.data
local grown<const> = array<i32>(4)
for i=1,#previous do grown[i] = previous[i] end
grown[3],grown[4] = 19,23
current.data = grown
local collector<const> = require('kernel/gc_full')
collector.collect_full()
result[35],result[36],result[37],result[38] = #previous,#current.data,previous[2],current.data[4]
result[39] = 19
halt_until_irq`;

for (const optLevel of [0,3] as const) test(`O${optLevel}: array bounds, overflow and exact-type faults preserve live storage and old aliases`, () => {
	const linked = linkManagedTestSystem(source,optLevel);
	const {cpu,memory} = bootManagedTestSystem(linked);
	runGuestToHalt(cpu,30_000_000);
	const output = linked.layout.header.bssAddress + linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	const read = (index:number) => memory.readMappedWord(output + index*4);
	assert.equal(read(39),19,'every protected failure returned through the ordinary continuation');
	const strings = new StringPool(memory);
	for (let index=0;index<19;index++) {
		assert.equal(read(index),1,`case ${index}: protected call returned false`);
		assert.equal(read(60+index),5,`case ${index}: protected failure returned a string`);
		assert.equal(strings.toString(read(40+index)), index >= 11 && index <= 14 ? 'Out of memory.' : 'Invalid argument.', `case ${index}`);
	}
	assert.equal(read(30),11);
	assert.equal(read(32),read(31),'invalid extents publish no object or partial array');
	assert.deepEqual([read(33),read(34),read(35),read(36),read(37),read(38)],[11,13,2,4,13,23]);
});
