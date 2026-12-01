import { pathToFileURL } from 'node:url';
const root = process.argv[2];
const { linkManagedTestSystem, bootManagedTestSystem } = await import(pathToFileURL(root+'/tests/helpers/managed_system.ts').href);
const { runGuestToHalt } = await import(pathToFileURL(root+'/tests/helpers/cpu_execution.ts').href);
const source = `local entries<const> = require('bmsx/startup')
local protect<const> = blua32.code_function(entries.protected_call)
bss result:u32[100]
bss cursor:i32[1]
local values<const> = {11,13}
local read<const> = function(index:i32):i32
 if index < 1 or index > 2 then blua32.fault(0x10024,10) end
 return unbox<i32>(values[index])
end
local write<const> = function(index:i32):i32
 if index < 1 or index > 2 then blua32.fault(0x10024,10) end
 values[index]=17 return unbox<i32>(values[index])
end
local allocate<const> = function(length:i32):table
 blua32.fault(0x10024, length < 0 and 10 or 9)
 return {}
end
local check<const> = function(fn, value)
 result[20+cursor[0]] = value
 local ok,message = protect(fn,value)
 result[cursor[0]] = blua32.tag(message)
 result[40+cursor[0]],result[60+cursor[0]],result[80+cursor[0]] = blua32.tag(ok),blua32.payload(message),value
 cursor[0] += 1
end
check(read,0)
check(read,-1)
check(read,3)
check(write,0)
check(write,-1)
check(allocate,-1)
check(allocate,-2147483648)
check(allocate,2147483647)
check(allocate,1073741824)
halt_until_irq`;
for(const opt of [0,3]){
const linked=linkManagedTestSystem(source,opt);
const {cpu,memory}=bootManagedTestSystem(linked);runGuestToHalt(cpu,10000000);
const address=linked.layout.header.bssAddress+linked.object.sections.bss.symbols.find(s=>s.name==='module:main/bss:result').offset;
const read=i=>memory.readMappedWord(address+i*4);
console.log(JSON.stringify({root,opt,output:Array.from({length:9},(_,i)=>[read(i),read(20+i),read(40+i),read(60+i),read(80+i)])}));
}
