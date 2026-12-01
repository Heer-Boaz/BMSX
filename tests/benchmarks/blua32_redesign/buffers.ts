import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createCartlibProgramHarness } from '../../helpers/cartlib_cpu';
import { environment } from './host';
import { observe } from './observe';

const sourceFile = 'tests/benchmarks/blua32_redesign/buffers.lua';
const source = readFileSync(sourceFile, 'utf8');
const { cpu, images, cart } = createCartlibProgramHarness(source, { optLevel: 3 });
const address = (name: string) => images.cartImage.header.bssAddress + cart.bss.symbols.find(symbol => symbol.name.endsWith(`/bss:${name}`))!.offset;
const extra = () => Array.from({ length: 3 }, (_, index) => {
	const owner = cpu.memory.readMappedWord(address('inspected') + index * 4);
	if (owner === 0) return null;
	const data = cpu.memory.readMappedWord(owner + 16), descriptor = cpu.memory.readMappedWord(owner + 8);
	return { owner, data, kind: cpu.memory.readMappedU8(owner), bodyBytes: cpu.memory.readMappedWord(descriptor + 4),
		length: cpu.memory.readMappedWord(owner + 20), arrayKind: cpu.memory.readMappedU8(data), arrayLength: cpu.memory.readMappedWord(data + 12) };
});
const report = observe(cpu, [{ domain: -1, layout: images.systemImage, symbols: images.systemSymbols },
	{ domain: 0, layout: images.cartImage, symbols: images.cartSymbols }], address('phase'), 'entry', source,
	['setup', 'scalar-construction', 'scalar-grow-8-to-32', 'scalar-access', 'scalar-shrink-32-to-4',
		'reference-construction', 'reference-grow-2-to-1024', 'reference-access', 'inline-construction', 'inline-grow-1-to-4', 'collect-aliases', 'halt'], extra);
const result = Array.from({ length: 14 }, (_, index) => cpu.memory.readMappedWord(address('result') + index * 4));
assert.deepEqual(result, [8,0,32,7,11,4,43,1024,2,1,17,13,43,1]);
for (const phase of [1,5,8]) {
	assert.equal(report.phases[phase].objects['13'].count, 1, 'one Buffer record');
	assert.equal(report.phases[phase].objects['13'].declaredBodyBytes, 24);
	assert.equal(report.phases[phase].objects['14'].count, 1, 'one data-array');
	assert.equal(report.phases[phase].allocation.allocations, 2);
}
for (const phase of [2,4,6,9]) {
	assert.equal(report.phases[phase].allocation.allocations, 1, 'resize reserves one new array');
	assert.equal(report.phases[phase].objects['14'].count, 1);
	assert.equal(report.phases[phase].objects['14'].backings, 0);
	assert.equal(report.phases[phase].categories.table?.cycles ?? 0, 0, 'resize has no Table path');
}
for (const phase of [3,7]) {
	assert.equal(report.phases[phase].allocation.allocations, 0, 'element access does not allocate');
	assert.equal(report.phases[phase].categories.table?.cycles ?? 0, 0);
}
assert.equal(report.phases[3].categories['gc.barrier']?.cycles ?? 0, 0, 'scalar access has no barrier');
assert.ok(report.phases[10].tracing.arrayEdges > 0);
assert.ok(report.phases[10].tracing.recordEdges > 0);
for (const snapshot of extra()) {
	assert.equal(snapshot!.kind, 13);
	assert.equal(snapshot!.bodyBytes, 24);
	assert.equal(snapshot!.arrayKind, 14);
	assert.equal(snapshot!.length, snapshot!.arrayLength);
}
const output = { baseCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), environment: environment(),
	sourceFile, sourceSha256: createHash('sha256').update(source).digest('hex'), result,
	codeBytes: { system: images.systemImage.textBytes.length, cart: images.cartImage.textBytes.length }, ...report };
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(output, null, 2) + '\n');
console.log(JSON.stringify({ result, cycles: report.totalCycles, phases: report.phases.map(phase => ({ name: phase.name, cycles: phase.raw.cycles, allocations: phase.allocation.allocations })) }));
