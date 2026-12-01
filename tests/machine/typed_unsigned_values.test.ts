import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { BASE_FIRMWARE_MODULES, COROUTINE_FIRMWARE_MODULES } from '../helpers/firmware_modules';

const source = `
require('base')
local co<const> = require('coroutine')
record scalar value:u32 end
struct pair first:u32 second:u32 end
bss result:u32[56]
data input:u32[2] = {0xffffffff,3}
local a:u32=u32.bits(input[0])
local b:u32=u32.bits(input[1])
result[0],result[1],result[2]=a+b,a-b,a*b
result[3],result[4]=a//b,a%b
result[5],result[6],result[7]=a&b,a|b,a~b
result[8],result[9],result[10]=~a,-a,a>>1
result[11],result[12],result[13]=a<<1,a>>-1,a<<-1
result[14],result[15]=a>>32,a<<-32
result[16],result[17],result[18]=(a>b) and 1 or 0,(a>=b) and 1 or 0,(a<b) and 1 or 0
result[19],result[20],result[21]=(a<=b) and 1 or 0,(a==b) and 1 or 0,(a~=b) and 1 or 0
result[22]=f32.bits(f32(a))
result[23]=u32(f32.from_bits(u32(0x4f000000)))
result[24]=f32.bits(a/b)
result[25]=i32.bits(a)
local next<const> = function(number:u32):u32 return number+1 end
local literal<const> = function():u32 return 4294967295 end
local tuple<const> = function():(u32,u32) return 4294967295,2147483648 end
result[26],result[27]=next(a),literal()
local high:u32,half:u32=tuple()
result[28],result[29]=high,half
local owner<const> = scalar{value=4294967295}
local values<const> = array<u32>{0,2147483648,4294967295}
owner.value+=1
values[1]=4294967295
values[2]+=1
local structs<const> = array<pair>{pair{first=0xffffffff,second=2147483648}}
structs[1].first-=1
collectgarbage('collect')
result[30],result[31],result[32],result[33],result[34]=owner.value,values[1],values[2],structs[1].first,structs[1].second
local captured:u32=a
local increment<const> = function():u32 captured+=1 collectgarbage('collect') return captured end
result[35],result[36]=increment(),increment()
local make<const> = function(seed:u32)
 return function():i32 collectgarbage('collect') return i32.bits(seed//3) end
end
local closed<const> = make(a)
collectgarbage('collect')
result[37]=closed()
local x:u32=4
x*=3
x%=5
result[38]=x
result[39]=f32.bits(u32(3)^u32(2))
local defaults<const> = array<u32>(3)
local fill<const> = array<u32>(2,4294967295)
result[40],result[41]=defaults[2],fill[2]
result[42]=u32(17)
result[43]=0x1234
local shared:u32=0xfffffffe
local worker<const> = co.create(function()
 local retained:u32=0x80000000
 shared+=1
 co.yield(i32.bits(shared))
 collectgarbage('collect')
 retained+=1
 shared+=1
 return i32.bits(retained),i32.bits(shared)
end)
local started<const>,marker<const> = co.resume(worker)
result[44],result[45]=started and 1 or 0,marker
collectgarbage('collect')
result[46]=shared
local resumed<const>,retained<const>,wrapped<const> = co.resume(worker)
result[47],result[48],result[49]=resumed and 1 or 0,retained,wrapped
local outside:u32=0xfffffffe
local surviving = function():i32 return 0 end
local succeeded<const> = pcall(function()
 local closed:u32=0x80000001
 outside+=1
 surviving=function():i32 closed+=1 return i32.bits(closed) end
 collectgarbage('collect')
 error('unsigned unwind')
end)
collectgarbage('collect')
result[50],result[51],result[52],result[53]=succeeded and 1 or 0,outside,surviving(),surviving()
result[54]=shared
result[55]=0x5678
halt_until_irq`;

for (const optLevel of [0, 3] as const) test(`O${optLevel}: typed unsigned words survive calls, storage, captures, coroutine suspension and unwind`, () => {
	const linked = linkManagedTestSystem(source, optLevel,[...BASE_FIRMWARE_MODULES,...COROUTINE_FIRMWARE_MODULES,{path:'tty/console',source:'return {}'}]);
	const {cpu,memory} = bootManagedTestSystem(linked);
	const address = (name:string) => linked.layout.header.bssAddress + linked.object.sections.bss.symbols.find(symbol => symbol.name === `module:main/bss:${name}`)!.offset;
	const read=(index:number)=>memory.readMappedWord(address('result')+4*index);
	try { runGuestToHalt(cpu,65_000_000); }
	catch (error) { throw new Error(`unsigned execution pc=${cpu.pc.toString(16)} control=${Array.from(cpu.controlWords).join(',')} result=${Array.from({length:56},(_,index)=>read(index)).join(',')}`,{cause:error}); }
	assert.equal(read(55),0x5678,'complete ordinary execution');
	assert.deepEqual(Array.from({length:56},(_,index)=>read(index)),[
		2,0xfffffffc,0xfffffffd,1431655765,0,3,0xffffffff,0xfffffffc,
		0,1,0x7fffffff,0xfffffffe,0xfffffffe,0x7fffffff,0,0,
		1,1,0,0,0,1,0x4f800000,0x80000000,0x4eaaaaab,0xffffffff,
		0,0xffffffff,0xffffffff,0x80000000,0,0xffffffff,0x80000001,0xfffffffe,0x80000000,
		0,1,1431655765,2,0x41100000,0,0xffffffff,17,0x1234,
		1,0xffffffff,0xffffffff,1,0x80000001,0,0,0xffffffff,0x80000002,0x80000003,0,0x5678,
	]);
});
