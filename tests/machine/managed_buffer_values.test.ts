import assert from 'node:assert/strict';
import test from 'node:test';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { BASE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { runGuestToHalt } from '../helpers/cpu_execution';

const source = `require('base')
record child x:i32 end
struct slot x:i32 child:child? dynamic:value end
struct empty end
bss result:u32[24]
bss order:i32[1]
local scalar=buffer<i32>{3,5}
local alias=scalar.data
buffer.resize(scalar,4,7)
result[0],result[1],result[2],result[3]=#alias,alias[2],i32(scalar.length),scalar.data[4]
result[4],result[5]=scalar.data[1],scalar.data[2]
local grown=scalar.data
buffer.resize(scalar,1)
result[6],result[7],result[8]=#grown,grown[4],scalar.data[1]
local before=scalar.data
buffer.resize(scalar,1)
result[9]=box(before)~=box(scalar.data) and 1 or 0
buffer.resize(scalar,0)
result[10]=#scalar.data
local refs=buffer<child?>{child{x=11}}
local old_refs=refs.data
local make=function():child
 order[0]=order[0]+1
 collectgarbage('collect')
 return child{x=13}
end
buffer.resize(refs,3,make())
collectgarbage('collect')
result[11],result[12]=order[0],unbox<child>(box(old_refs[1])).x
result[13],result[14]=unbox<child>(box(refs.data[1])).x,unbox<child>(box(refs.data[3])).x
result[15]=box(refs.data[2])==box(refs.data[3]) and 1 or 0
local inline=buffer<slot>{slot{x=17,child=child{x=19},dynamic=box(refs)}}
local previous=inline.data
buffer.resize(inline,3,slot{x=23,child=child{x=29},dynamic=box(old_refs)})
collectgarbage('collect')
result[16],result[17],result[18]=previous[1].x,inline.data[2].x,unbox<child>(box(inline.data[2].child)).x
result[19]=unbox<buffer<child?>>(inline.data[1].dynamic).data[3]==refs.data[3] and 1 or 0
local no_default=buffer<child>{child{x=31},child{x=37}}
buffer.resize(no_default,1)
result[20]=no_default.data[1].x
local zero=buffer<empty>(2147483647)
buffer.resize(zero,0)
result[21]=#zero.data
local initial=buffer<i32>(3)
result[22]=initial.data[3]
buffer.resize(initial,5)
result[23]=initial.data[5]
halt_until_irq`;

for (const optLevel of [0, 3] as const) test(`O${optLevel}: buffers preserve aliases, initialization, inline payloads and references across resize and GC`, () => {
	const linked = linkManagedTestSystem(source, optLevel, [...BASE_FIRMWARE_MODULES, { path: 'tty/console', source: 'return {}' }]);
	const { cpu, memory } = bootManagedTestSystem(linked);
	runGuestToHalt(cpu, 60_000_000);
	const output = linked.layout.header.bssAddress + linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	assert.deepEqual(Array.from({ length: 24 }, (_, index) => memory.readMappedWord(output + index * 4)),
		[2,5,4,7,3,5,4,7,3,1,0,1,11,11,13,1,17,23,29,1,31,0,0,0]);
});
