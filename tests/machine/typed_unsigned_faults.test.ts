import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StringPool } from '../../machine/ts/machine/cpu/string_pool';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CPU_CAUSE_CODE_INTEGER_DIVIDE_BY_ZERO } from '../../machine/ts/spec/blua32/cop0';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { captureCpuCheckpoint, restoreCpuCheckpoint, runCpuWithinBudget, runGuestToHalt } from '../helpers/cpu_execution';

const cases = [
	'from_signed,-1', 'from_signed,(-2147483647-1)',
	'to_signed,-1', 'to_signed,(-2147483647-1)',
	'from_float,-1.0', 'from_float,0.5', 'from_float,-0.5', 'from_float,4294967296.0',
	'from_float,f32.from_bits(u32(0x7f800000))', 'from_float,f32.from_bits(u32(0xff800000))',
	'from_float,f32.from_bits(u32(0x7fc00001))', 'from_float,f32.from_bits(u32(1))',
	'signed_float,2147483648.0', 'signed_float,-2147483904.0', 'signed_float,0.5',
	'signed_float,f32.from_bits(u32(0x7fc00001))',
];
const probes = cases.map((arguments_,index) => `do
 local ok,message=protect(${arguments_})
 result[${index}],result[${20+index}],result[${40+index}]=blua32.tag(ok),blua32.payload(message),blua32.tag(message)
end`).join('\n');

const source = `
local entries<const> = require('bmsx/startup')
local protect<const> = blua32.code_function(entries.protected_call)
bss result:u32[68]
bss mailbox:u32[4]
local from_signed<const> = function(n:i32):i32 return i32.bits(u32(n)) end
local to_signed<const> = function(n:i32):i32 return i32(u32.bits(n)) end
local from_float<const> = function(n:f32):i32 return i32.bits(u32(n)) end
local signed_float<const> = function(n:f32):i32 return i32(n) end
${probes}
result[60]=u32(f32.from_bits(u32(0x80000000)))
result[61]=u32(f32.from_bits(u32(0x4f7fffff)))
result[62]=i32(u32(2147483647))
result[63]=i32(f32.from_bits(u32(0xcf000000)))
result[64]=f32.bits(f32.from_bits(u32(0xffc00001)))
result[65]=f32.bits(f32.from_bits(u32(0x80000000)))
result[66]=${cases.length}
while true do
 halt_until_irq
 local left:u32=u32.bits(mailbox[1])
 local right:u32=u32.bits(mailbox[2])
 if mailbox[0]==0 then mailbox[3]=left//right else mailbox[3]=left%right end
 result[67]+=1
end`;

for (const optLevel of [0,3] as const) test(`O${optLevel}: unsigned checked casts and division faults preserve their exact boundaries`, () => {
	const linked=linkManagedTestSystem(source,optLevel);
	const {cpu,memory}=bootManagedTestSystem(linked);
	runGuestToHalt(cpu,30_000_000);
	const address=(name:string)=>linked.layout.header.bssAddress+linked.object.sections.bss.symbols.find(symbol=>symbol.name===`module:main/bss:${name}`)!.offset;
	const read=(index:number)=>memory.readMappedWord(address('result')+4*index);
	assert.equal(read(66),cases.length,'every checked conversion fault returned normally');
	const strings=new StringPool(memory);
	for(let index=0;index<cases.length;++index) {
		assert.equal(read(index),1,`case ${index}: protected failure`);
		assert.equal(read(40+index),5,`case ${index}: string error`);
		assert.equal(strings.toString(read(20+index)),'Invalid argument.',`case ${index}: checked conversion error`);
	}
	assert.deepEqual(Array.from({length:6},(_,index)=>read(60+index)),[0,0xffffff00,0x7fffffff,0x80000000,0xffc00001,0x80000000]);
	const checkpoint=captureCpuCheckpoint(cpu);
	for(const operation of [0,1]) for(const left of [0,1,0x80000000,0xffffffff]) {
		restoreCpuCheckpoint(cpu,checkpoint);
		memory.writeMappedWord(address('mailbox'),operation);
		memory.writeMappedWord(address('mailbox')+4,left);
		memory.writeMappedWord(address('mailbox')+8,0);
		cpu.setExecutionHook(()=>cpu.fixedInterruptActive(),SYSTEM_EXECUTION_DOMAIN_MASK,0);
		cpu.clearHaltUntilIrq();
		assert.equal(runCpuWithinBudget(cpu,1_000_000),RunResult.ExecutionStopped);
		cpu.setExecutionHook(null,0,0);
		assert.equal(cpu.captureRuntimeState().causeWord,CPU_CAUSE_CODE_INTEGER_DIVIDE_BY_ZERO);
		assert.equal(read(67),0,'faulting unsigned division publishes no result or following statement');
	}
});
