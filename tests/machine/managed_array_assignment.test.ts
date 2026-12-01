import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { BASE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { runGuestToHalt } from '../helpers/cpu_execution';

const source = `require('base')
record child x:i32 end
struct slot x:i32 child:child? end
bss result:u32[6]
bss order:i32[1]
local weak<const> = setmetatable({}, {__mode='v'})
local make<const> = function():array<i32>
 order[0] = order[0] * 10 + 1
 local a<const> = array<i32>(1)
 weak.owner = box(a)
 return a
end
local index<const> = function():i32
 order[0] = order[0] * 10 + 2
 collectgarbage('collect')
 assert(weak.owner ~= nil)
 return 1
end
local rhs<const> = function():i32
 order[0] = order[0] * 10 + 3
 collectgarbage('collect')
 assert(weak.owner ~= nil)
 return 107
end
make()[index()] = rhs()
result[0],result[1] = order[0],unbox<array<i32>>(weak.owner)[1]
local make_structs<const> = function():array<slot>
 local a<const> = array<slot>(1)
 weak.structs = box(a)
 return a
end
local child_rhs<const> = function():child
 local c<const> = child{x=109}
 collectgarbage('collect')
 assert(weak.structs ~= nil)
 return c
end
make_structs()[1].child = child_rhs()
result[2] = unbox<child>(box(unbox<array<slot>>(weak.structs)[1].child)).x
local keep<const> = unbox<array<slot>>(weak.structs)
collectgarbage('collect')
result[3] = unbox<child>(box(keep[1].child)).x
local replace<const> = array<slot>(1)
replace[1].x = 113
replace[1].child = child{x=127}
keep[1] = replace[1]
collectgarbage('collect')
result[4],result[5] = keep[1].x,unbox<child>(box(keep[1].child)).x
halt_until_irq`;

for (const optLevel of [0,3] as const) test(`O${optLevel}: array assignment owners remain ordinary roots across allocating index and RHS evaluation`, () => {
	const linked = linkManagedTestSystem(source,optLevel,[...BASE_FIRMWARE_MODULES,{path:'tty/console',source:'return {}'}]);
	const {cpu,memory} = bootManagedTestSystem(linked);
	runGuestToHalt(cpu,40_000_000);
	const output = linked.layout.header.bssAddress + linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	assert.deepEqual(Array.from({length:6},(_,index) => memory.readMappedWord(output+index*4)),[123,107,109,109,113,127]);
});
