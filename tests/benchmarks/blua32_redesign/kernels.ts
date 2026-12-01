import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createCartlibProgramHarness } from '../../helpers/cartlib_cpu';
import { hashCanonicalTableKey } from '../../../toolchain/ts/firmware/stock_table_key';
import { valueInteger } from '../../../machine/ts/machine/cpu/value';
import { observe } from './observe';
import { environment } from './host';

const keys = Array.from({length:64},(_,i)=>-i-1);
const home = (key:number) => hashCanonicalTableKey(valueInteger(key)) & 3;
const [anchor,displaced] = keys.filter(key=>home(key)===0);
const incoming = keys.find(key=>home(key)===3)!;
const source = readFileSync('tests/benchmarks/blua32_redesign/kernels.lua','utf8')
  .replaceAll('__anchor__',String(anchor)).replaceAll('__displaced__',String(displaced)).replaceAll('__incoming__',String(incoming));
const {cpu,images,cart} = createCartlibProgramHarness(source,{optLevel:3});
const memory=cpu.memory;
const address = (name:string) => images.cartImage.header.bssAddress + cart.bss.symbols.find(s=>s.name.endsWith(`/bss:${name}`))!.offset;
const extra = () => Array.from({length:5},(_,i)=>{
  const record=memory.readMappedWord(address('inspected')+4*i);
  return record===0?null:{record,hash:memory.readMappedWord(record+12),array:memory.readMappedWord(record+32),
    hashCapacity:memory.readMappedWord(record+20),arrayCapacity:memory.readMappedWord(record+16),color:memory.readMappedU8(record+1)&3};
});
const report = observe(cpu,[{domain:-1,layout:images.systemImage,symbols:images.systemSymbols},
  {domain:0,layout:images.cartImage,symbols:images.cartSymbols}],address('phase'),'entry',source,
  ['setup','scalar-and-branch','fixed-call','record-equivalent-scalar-write','record-equivalent-scalar-read',
    'scalar-array-equivalent','reference-array-equivalent','allocating-rhs-constructor','dynamic-hash-hit',
    'collision-chain-hit','insert-without-growth','true-growth','inline-struct-write','inline-struct-read',
    'recursion','mutable-capture','prepare-natural-black-owner','black-owner-reference-write','collect-and-observe','suspended-frame-root','halt'],extra);
const result=Array.from({length:22},(_,i)=>memory.readMappedWord(address('result')+4*i));
assert.deepEqual(result.slice(0,17),[34,131,37,42,42,77,12,1,2,42,22,33,44,42,131,45,91]);
assert.ok(result[17]>0&&result[17]<256);
assert.deepEqual(result.slice(18),[16384,8,7,73]);
const before=report.boundaries.find(b=>b.phase===10)!.heap.observations as ReturnType<typeof extra>;
const after=report.boundaries.find(b=>b.phase===11)!.heap.observations as ReturnType<typeof extra>;
assert.deepEqual(before[0],after[0],'insertion preserves backing, capacity and GC color');
assert.equal(report.phases[10].allocation.allocations,0,'no allocator on usable same-backing insertion');
const grown=report.boundaries.find(b=>b.phase===12)!.heap.observations as ReturnType<typeof extra>;
assert.ok(grown[1]!.hashCapacity>after[1]!.hashCapacity,'full hash requires real growth');
assert.equal((report.boundaries.find(b=>b.phase===17)!.heap.observations as ReturnType<typeof extra>)[2]!.color,3);
assert.ok([1,2].includes(report.boundaries.find(b=>b.phase===17)!.heap.phase),
  'reference overwrite occurs during active marking, before sweep');
assert.notEqual((report.boundaries.find(b=>b.phase===17)!.heap.observations as ReturnType<typeof extra>)[4]!.color,3,
  'new reference is not already black before the overwrite');
const output={baseCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),environment:environment(),
  sourceSha256:createHash('sha256').update(source).digest('hex'),keys:{anchor,displaced,incoming},result,
  codeBytes:{system:images.systemImage.textBytes.length,cart:images.cartImage.textBytes.length},...report};
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(output,null,2)+'\n');
console.log(JSON.stringify({result,cycles:report.totalCycles,gc:report.gc.starts}));
