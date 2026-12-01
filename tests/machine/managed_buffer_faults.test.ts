import assert from 'node:assert/strict';
import test from 'node:test';
import { StringPool } from '../../machine/ts/machine/cpu/string_pool';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { BASE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { runGuestToHalt } from '../helpers/cpu_execution';

const source = `
require('base')
local entries<const> = require('bmsx/startup')
local protect<const> = blua32.code_function(entries.protected_call)
local layout<const> = require('kernel/gc_runtime_layout')
record child x:i32 end
struct empty end
bss result:u32[24]
local b=buffer<child>{child{x=43}}
local original=b.data
local grow_missing=function():i32 buffer.resize(b,2) return 1 end
local grow_overflow=function():i32 buffer.resize(b,4294967295,child{x=47}) return 1 end
local make_overflow=function():i32 local invalid=buffer<empty>(4294967295) return #invalid.data end
local make_oom=function():i32 local invalid=buffer<i32>(2147483647) return #invalid.data end
local warm=function():i32 return 1 end
local ok,value=protect(warm)
local gc<const>:*gc_control=layout.ram_base+layout.management_offset+layout.control_offset
result[20]=gc.object_count
do local good,message=protect(grow_missing)
 result[0],result[1],result[2]=blua32.tag(good),blua32.tag(message),blua32.payload(message)
end
do local good,message=protect(make_overflow)
 result[3],result[4],result[5]=blua32.tag(good),blua32.tag(message),blua32.payload(message)
end
do local good,message=protect(make_oom)
 result[6],result[7],result[8]=blua32.tag(good),blua32.tag(message),blua32.payload(message)
end
result[21]=gc.object_count
do local good,message=protect(grow_overflow)
 result[9],result[10],result[11]=blua32.tag(good),blua32.tag(message),blua32.payload(message)
end
collectgarbage('collect')
result[12],result[13],result[14],result[15]=i32(b.length),#b.data,b.data[1].x,box(original)==box(b.data) and 1 or 0
-- A length argument can resize the same owner. Read the current prefix only
-- after all arguments have completed, preserving ordinary evaluation order.
local reentrant=buffer<i32>{3,5}
local new_length=function():u32
 buffer.resize(reentrant,3,7)
 return 4
end
buffer.resize(reentrant,new_length(),11)
result[16],result[17],result[18],result[19]=reentrant.data[1],reentrant.data[2],reentrant.data[3],reentrant.data[4]
result[22]=1
halt_until_irq`;

for (const optLevel of [0, 3] as const) test(`O${optLevel}: buffer resize faults preserve the published owner and argument effects precede prefix selection`, () => {
	const linked = linkManagedTestSystem(source, optLevel, [...BASE_FIRMWARE_MODULES, { path: 'tty/console', source: 'return {}' }]);
	const { cpu, memory } = bootManagedTestSystem(linked);
	runGuestToHalt(cpu, 40_000_000);
	const output = linked.layout.header.bssAddress + linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	const read = (index: number) => memory.readMappedWord(output + index * 4);
	const strings = new StringPool(memory);
	for (let index = 0; index < 4; ++index) {
		assert.equal(read(index * 3), 1, `failure ${index} returns false`);
		assert.equal(read(index * 3 + 1), 5, `failure ${index} returns its message`);
		assert.equal(strings.toString(read(index * 3 + 2)), index === 0 ? 'Invalid argument.' : 'Out of memory.');
	}
	assert.equal(read(20), read(21), 'preflight faults publish neither a partial buffer nor an array');
	assert.deepEqual(Array.from({ length: 8 }, (_, index) => read(12 + index)), [1,1,43,1,3,5,7,11]);
	assert.equal(read(22), 1);
});
