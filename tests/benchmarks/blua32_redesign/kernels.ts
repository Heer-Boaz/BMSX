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
const variant = process.argv[3] ?? 'array';
assert.ok(['array','record','table','table-original'].includes(variant), 'expected array, record, table or table-original variant');
const sourceFile = `tests/benchmarks/blua32_redesign/${variant === 'array' ? 'kernels.lua' : variant === 'record' ? 'kernels-records.lua' : 'kernels-table.lua'}`;
const original = readFileSync(sourceFile,'utf8');
let fixture = original;
const retainedConstructor = variant !== 'table-original';
const retainedSuspendedRoot = retainedConstructor;
if (retainedConstructor) {
  // The original Table constructor was scalar-replaced. Observe its raw address
  // on both sides so the compared phase includes the actual containing object.
  // A raw BSS word does not register a GC root or keep the object alive later.
  assert.ok(fixture.includes('bss inspected: u32[5]'));
  fixture = fixture.replace('bss inspected: u32[5]', 'bss inspected: u32[7]');
  const constructor = fixture.match(/^local constructed<const> = .+$/m);
  assert.ok(constructor, 'the retained constructor observation has an exact source anchor');
  fixture = fixture.replace(constructor[0], constructor[0] + '\ninspected[5] = blua32.payload('
    + ((variant === 'record' || variant === 'array') ? 'box(constructed)' : 'constructed') + ')');
  const suspended = fixture.match(/^  local only_here<const> = .+$/m);
  assert.ok(suspended, 'the suspended-frame root observation has an exact source anchor');
  fixture = fixture.replace(suspended[0], suspended[0] + '\n  inspected[6] = blua32.payload('
    + ((variant === 'record' || variant === 'array') ? 'box(only_here)' : 'only_here') + ')');
}
const source = fixture
  .replaceAll('__anchor__',String(anchor)).replaceAll('__displaced__',String(displaced)).replaceAll('__incoming__',String(incoming));
const {cpu,images,cart} = createCartlibProgramHarness(source,{optLevel:3});
const memory=cpu.memory;
const address = (name:string) => images.cartImage.header.bssAddress + cart.bss.symbols.find(s=>s.name.endsWith(`/bss:${name}`))!.offset;
type Observation = {record:number;kind:number;color:number;hash?:number;array?:number;hashCapacity?:number;arrayCapacity?:number;
  descriptor?:number;bodyBytes?:number;reserved?:number;length?:number;stride?:number};
const extra = () => Array.from({length:retainedConstructor?7:5},(_,i):Observation|null=>{
  const record=memory.readMappedWord(address('inspected')+4*i);
  if(record===0)return null;
  const kind=memory.readMappedU8(record),color=memory.readMappedU8(record+1)&3;
  if(kind===6)return {record,kind,color,hash:memory.readMappedWord(record+12),array:memory.readMappedWord(record+32),
    hashCapacity:memory.readMappedWord(record+20),arrayCapacity:memory.readMappedWord(record+16)};
  if(kind===13){
    const descriptor=memory.readMappedWord(record+8);
    return {record,kind,color,descriptor,bodyBytes:memory.readMappedWord(descriptor+4),reserved:memory.readMappedWord(record+12)};
  }
  if(kind===14){
    const descriptor=memory.readMappedWord(record+8),length=memory.readMappedWord(record+12),stride=memory.readMappedWord(descriptor+12);
    return {record,kind,color,descriptor,length,stride,bodyBytes:Math.ceil((16+length*stride)/8)*8};
  }
  return {record,kind,color}; // an observed raw address can have been swept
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
assert.equal(grown[1]!.kind,6);
assert.ok(grown[1]!.hashCapacity!>after[1]!.hashCapacity!,'full hash requires real growth');
assert.equal((report.boundaries.find(b=>b.phase===17)!.heap.observations as ReturnType<typeof extra>)[2]!.color,3);
assert.ok([1,2].includes(report.boundaries.find(b=>b.phase===17)!.heap.phase),
  'reference overwrite occurs during active marking, before sweep');
assert.notEqual((report.boundaries.find(b=>b.phase===17)!.heap.observations as ReturnType<typeof extra>)[4]!.color,3,
  'new reference is not already black before the overwrite');
if(retainedConstructor){
  const constructed=(report.boundaries.find(b=>b.phase===8)!.heap.observations as ReturnType<typeof extra>)[5]!;
  assert.equal(constructed.kind,(variant==='record'||variant==='array')?13:6,'the containing constructor has a real allocated body');
  const kind=(variant==='record'||variant==='array')?'13':'6';
  assert.equal(report.phases[19].objects[kind].count,1,'the suspended frame retains a real heap object across collection');
}
if(variant==='record'||variant==='array'){
  for(const phase of [3,4])assert.equal(report.phases[phase].allocation.allocations,0,'fixed record field access allocates nothing');
  const constructed=report.phases[7].objects['13'];
  assert.equal(constructed.count,3,'two allocating RHS records plus their containing record');
  assert.equal(constructed.declaredBodyBytes,72,'three independently charged 24-byte record bodies');
  assert.equal(constructed.backings,0,'records have no backing allocations');
  assert.equal(report.phases[7].allocation.allocations,3,'each record reserves exactly one physical chunk');
  const black=(report.boundaries.find(b=>b.phase===17)!.heap.observations as ReturnType<typeof extra>)[2]!;
  assert.equal(black.kind,13);assert.equal(black.bodyBytes,32);assert.equal(black.reserved,0);
  assert.ok(report.phases.some(phase=>phase.tracing.recordEdges>0),'the collector traces declared record edges');
}
if(variant==='array'){
  const refs=(report.boundaries.find(b=>b.phase===1)!.heap.observations as ReturnType<typeof extra>)[3]!;
  assert.equal(refs.kind,14);assert.equal(refs.length,2);assert.equal(refs.stride,4);assert.equal(refs.bodyBytes,24);
  for(const phase of [5,6]){
    assert.equal(report.phases[phase].allocation.allocations,0,'fixed array access allocates nothing');
    assert.equal(report.phases[phase].categories.table?.cycles??0,0,'typed array access has no Table path');
  }
  assert.equal(report.phases[5].categories['gc.barrier']?.cycles??0,0,'scalar array store has no reference barrier');
  assert.ok(report.phases.some(p=>p.tracing.arrayEdges>0),'reference arrays are traced');
  assert.ok(report.phases.some(p=>p.tracing.scalarArrayPops>0),'scalar arrays receive an accounted object visit');
}
const output={baseCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),environment:environment(),
  variant,sourceFile,retainedConstructor,retainedSuspendedRoot,originalSourceSha256:createHash('sha256').update(original).digest('hex'),
  sourceSha256:createHash('sha256').update(source).digest('hex'),keys:{anchor,displaced,incoming},result,
  codeBytes:{system:images.systemImage.textBytes.length,cart:images.cartImage.textBytes.length},...report};
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(output,null,2)+'\n');
console.log(JSON.stringify({result,cycles:report.totalCycles,gc:report.gc.starts}));
