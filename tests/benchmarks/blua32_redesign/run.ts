import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createCartlibProgramHarness } from '../../helpers/cartlib_cpu';
import { WORLD_CPU_SETUP } from '../../helpers/world_cpu';
import { observe } from './observe';
import { environment, unobserved } from './host';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const sourceFile = 'tests/benchmarks/blua32_redesign/world.lua';
const original = readFileSync(sourceFile, 'utf8');
const source = original.replace('-- WORLD_CPU_SETUP is prepended by run.ts, using the existing production fixture.', WORLD_CPU_SETUP);
const modules = ['model', 'actor', 'simulation'].map(path => ({ path, source: readFileSync(`carts/runtime_bench/${path}.lua`, 'utf8') }));
modules.push({ path: 'cartlib/world/base_system', source: readFileSync('cartlib/world/base_system.lua', 'utf8') });
const start = performance.now();
const { cpu, cart, images } = createCartlibProgramHarness(source, { optLevel: 3, modules });
const address = (name: string) => images.cartImage.header.bssAddress + cart.bss.symbols.find(symbol => symbol.name.endsWith(`/bss:${name}`))!.offset;
const phaseAddress = address('phase');
const compileBootMs = performance.now() - start;
assert.ok(process.argv[3] === undefined || process.argv[3] === 'host');
const report = process.argv[3] === 'host' ? unobserved(cpu) : observe(cpu, [{domain:-1,layout:images.systemImage,symbols:images.systemSymbols},
  {domain:0,layout:images.cartImage,symbols:images.cartSymbols}], phaseAddress, 'entry.lua', source,
  ['module-setup','install','construct-512','activate-512','one-update','reconstruct-512','second-update','collect-live','dispose','collect-dead','halt']);
const result = Array.from({length: 8}, (_, i) => cpu.memory.readMappedWord(address('result') + 4*i));
assert.deepEqual(result,[512,3030768,1,1,512,0,1,512]);
const output = {baseCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  environment:environment(),
  workload:'runtime_bench world/reset(2,3), start, update, reset(2,3), update, live collection, clear, dead collection',
  sourceSha256:createHash('sha256').update(source).digest('hex'),compileBootMs,result,
  codeBytes:{system:images.systemImage.textBytes.length,cart:images.cartImage.textBytes.length},...report};
const destination=process.argv[2];
if(destination)writeFileSync(destination,JSON.stringify(output,null,2)+'\n');
console.log(JSON.stringify({result,cycles:report.totalCycles,mode:report.mode}));
