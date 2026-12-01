import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { runGuestToHalt } from '../helpers/cpu_execution';

const source = `
local gc<const> = require('kernel/gc_full')
record leaf x:i32 end
struct slot index:i32 link:leaf? data:value end
struct empty end
struct branch children:array<branch> value:i32 end
record container item:slot end
bss result:u32[42]
bss calls:i32[1]
local next<const> = function(number:i32):i32
 calls[0] = calls[0] * 10 + number
 gc.collect_full()
 return number
end
local literal<const> = array<i32>{next(1),next(2),next(3)}
result[0],result[1],result[2],result[3] = calls[0],literal[1],literal[2],literal[3]
local scalar<const> = array<i32>(7)
scalar[1],scalar[7] = 17,19
scalar[1] += 3
result[4],result[5],result[6],result[7] = scalar[1],scalar[2],scalar[7],#scalar + scalar.length
local filled<const> = array<f32>(3, f32(next(4)))
result[8],result[9] = calls[0],blua32.payload(box(filled[2]))
local booleans<const> = array<bool>{false,true,false}
booleans[1] = true
result[10],result[11] = blua32.tag(box(booleans[1])),blua32.tag(box(booleans[3]))
local default_float<const>, default_bool<const> = array<f32>(1), array<bool>(1)
result[12],result[13] = blua32.payload(box(default_float[1])),blua32.tag(box(default_bool[1]))
local refs<const> = array<leaf?>(3)
refs[1],refs[3] = leaf{x=41},leaf{x=43}
gc.collect_full()
result[14],result[15] = unbox<leaf>(box(refs[1])).x + unbox<leaf>(box(refs[3])).x,blua32.tag(box(refs[2]))
local filled_refs<const> = array<leaf>(3,leaf{x=47})
result[16] = filled_refs[1] == filled_refs[3] and 1 or 0
local values<const> = array<value>{box(filled_refs),box(leaf{x=53}),box(59)}
gc.collect_full()
result[17] = unbox<array<leaf>>(values[1])[2].x + unbox<leaf>(values[2]).x + unbox<i32>(values[3])
local nested<const> = array<array<i32>?>{scalar,nil,literal}
gc.collect_full()
result[18] = unbox<array<i32>>(box(nested[1]))[7]
nested[1] = nil
result[19] = blua32.tag(box(nested[1]))
local structs<const> = array<slot>{slot{index=61,link=leaf{x=67},data=box(71)},slot{index=73,link=nil,data=box(79)}}
structs[1],structs[2] = structs[2],structs[1]
structs[2] = structs[2]
structs[1].link = leaf{x=83}
local container<const> = container{item=structs[2]}
structs[2] = container.item
gc.collect_full()
result[20],result[21],result[22],result[23] = structs[1].index,unbox<leaf>(box(structs[1].link)).x,structs[2].index,unbox<leaf>(box(structs[2].link)).x
result[24] = unbox<i32>(structs[1].data) + unbox<i32>(container.item.data)
local default_struct<const> = array<empty>(2147483647)
result[25] = #default_struct
local empty_scalar<const> = array<i32>(0)
result[26],result[27] = #empty_scalar,blua32.tag(box(empty_scalar))
local nil_array:array<i32>? = unbox<array<i32>?>(box(nil))
result[28],result[29] = blua32.tag(box(nil_array)),blua32.payload(box(nil_array))
local fill_struct<const> = array<slot>(3,slot{index=89,link=leaf{x=97},data=box(101)})
gc.collect_full()
result[35],result[36] = fill_struct[1].index + fill_struct[3].index,unbox<leaf>(box(fill_struct[2].link)).x + unbox<i32>(fill_struct[2].data)
local recursive<const> = array<branch>{branch{children=array<branch>{},value=131}}
recursive[1].children = recursive
gc.collect_full()
result[40],result[41] = recursive[1].children[1].value,#recursive[1].children
result[30],result[31],result[32] = blua32.payload(box(scalar)),blua32.payload(box(filled)),blua32.payload(box(booleans))
result[33],result[34] = blua32.payload(box(empty_scalar)),blua32.payload(box(default_struct))
result[37],result[38] = blua32.payload(box(fill_struct)),blua32.payload(box(structs))
result[39] = 0x1234
halt_until_irq`;

for (const optLevel of [0, 3] as const) test(`O${optLevel}: managed arrays preserve initialization, exact values, nested owners and inline aliases`, () => {
	const linked = linkManagedTestSystem(source, optLevel);
	const { cpu, memory } = bootManagedTestSystem(linked);
	runGuestToHalt(cpu, 40_000_000);
	const output = linked.layout.header.bssAddress + linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	const read = (index:number) => memory.readMappedWord(output + index * 4);
	assert.equal(read(39), 0x1234, 'ordinary program completed');
	assert.deepEqual(Array.from({length:30},(_,index) => read(index)), [123,1,2,3,20,0,19,14,1234,0x40800000,
		ValueTag.True,ValueTag.False,0,ValueTag.False,84,ValueTag.Nil,1,159,19,ValueTag.Nil,73,83,61,67,150,
		2147483647,0,ValueTag.Array,ValueTag.Nil,0]);
	assert.deepEqual([read(35),read(36)], [178,198]);
	assert.deepEqual([read(40),read(41)], [131,1], 'managed array references break inline recursion and trace live cycles');
	for (const index of [30,31,32,33,34,37,38]) {
		const array = read(index);
		assert.equal(memory.readMappedWord(array) & 0xffff00ff, ValueTag.Array);
		const type = memory.readMappedWord(array + 8);
		assert.equal(memory.readMappedWord(type), 2, 'admitted descriptor is an array');
	}
	assert.deepEqual([read(30),read(31),read(32)].map(address => memory.readMappedWord(address + 12)),[7,3,3]);
	assert.equal(memory.readMappedWord(read(30) + 16 + 7 * 4),0,'default array tail padding');
	assert.equal(memory.readMappedWord(read(31) + 16 + 3 * 4),0,'fill array tail padding');
	assert.equal(memory.readMappedWord(read(32) + 16 + 3 * 4),0,'literal array tail padding');
	assert.equal(memory.readMappedWord(read(33) + 12),0);
	assert.equal(memory.readMappedWord(read(34) + 12),2147483647,'zero-stride extent does no per-element work');
});
