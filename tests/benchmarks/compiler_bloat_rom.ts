// npm run test:exec -- node --import tsx tests/benchmarks/compiler_bloat_rom.ts [output-prefix]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, ValueMoveKind, signExtend } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode, OPCODE_COUNT } from '../../machine/ts/spec/blua32/opcode';
import { RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { StockTableField } from '../../toolchain/ts/firmware/stock_object_layout';
import { OPCODE_NAMES } from '../../toolchain/ts/lua/opcode_metadata';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import { describeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/disassembler';
import { linkManagedTestSystem, bootManagedTestSystem } from '../helpers/managed_system';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { runGuestToHalt } from '../helpers/cpu_execution';

// Explicit firmware exports exercise the real BIOS bodies rather than table
// syntax lowered to an own-hit path. Entry hooks verify that those calls occur.
// The mutable store wrapper separately exercises an unknown runtime receiver.
const source = `module<entry>
bss phase: word
bss result: word[13]
bss published: word[8]
data input: word = 42
data key: word = 1
local table_read<const> = require('kernel/table_read')
local table_store<const> = require('kernel/bios_table_store')
bloat_store = function(t, k, v) t[k] = v end
local store<const> = bloat_store
local n<const>, k<const> = *input, *key
local subject<const> = {7, x = 11}
local growing<const> = {}
*phase = 1
local own<const> = table_read.read_own(blua32.payload(subject), 3, k)
*phase = 2
local indexed<const> = table_read.index(subject, k)
*phase = 3
local field<const> = table_read.index(subject, 'x')
*phase = 4
table_store.assign(subject, k, n + 1, 0)
*phase = 5
table_store.assign(subject, 'x', n + 2, 0)
*phase = 6
store(subject, k, n + 3)
*phase = 7
local record<const> = {a = n, b = n + 1, c = n + 2, d = n + 3, e = n + 4, f = n + 5, g = n + 6, h = n + 7}
*phase = 8
local staged<const> = {}
staged.a = n
staged.b = n + 1
staged.c = n + 2
staged.d = n + 3
staged.e = n + 4
staged.f = n + 5
staged.g = n + 6
staged.h = n + 7
*phase = 9
for i = 1, 32 do store(growing, i, i) end
*phase = 10
local dense16<const> = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16}
*phase = 11
local dense32<const> = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32}
*phase = 12
local mixed<const> = {1, false, nil, 3.5, 5, true, nil, -8, 9, false, 11.5, 12, 13, 14, 15, 16}
*phase = 13
local strings<const> = {'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p'}
*phase = 14
result[0], result[1], result[2] = own, indexed, field
result[3], result[4] = subject[1], subject.x
result[5], result[6] = record.a + record.h, staged.a + staged.h
result[7], result[8] = growing[1] + growing[32], #growing
dense16[1], dense32[1], mixed[1], strings[1] = n, n, n, n
result[9], result[10] = dense16[16], dense32[32]
result[11] = mixed[2] == false and mixed[3] == nil and mixed[4] == 3.5
	and mixed[6] == true and mixed[8] == -8 and mixed[11] == 11.5 and mixed[16] == 16 and #mixed == 2 and 1 or 0
result[12] = strings[2] == 'b' and strings[16] == 'p' and #strings == 16 and 1 or 0
published[0], published[1], published[2], published[3] = blua32.payload(subject), blua32.payload(growing), blua32.payload(record), blua32.payload(staged)
published[4], published[5], published[6], published[7] = blua32.payload(dense16), blua32.payload(dense32), blua32.payload(mixed), blua32.payload(strings)
halt_until_irq
`;

const names = ['setup', 'forced read_own array', 'forced index array', 'forced index field',
	'forced assign array', 'forced assign field', 'unknown receiver store hit',
	'eight-field constructor', 'eight staged field stores', '32 dynamic insertions',
	'16 integer literals', '32 integer literals', '16 mixed literals', '16 string literals', 'observations'];
const linked = linkManagedTestSystem(source, 3);
const rom = writeTestBlua32Rom(linked);
const { cpu, memory } = bootManagedTestSystem(linked);
const textAddress = linked.layout.header.textAddress;
const address = (name: string) => linked.layout.header.bssAddress
	+ linked.object.sections.bss.symbols.find(symbol => symbol.name === `module:main/bss:${name}`)!.offset;
const phaseAddress = address('phase'), resultAddress = address('result');
const markerLines = new Set(source.split('\n').flatMap((line, i) => /^\*phase = \d+$/.test(line) ? [i + 1] : []));
assert.equal(markerLines.size, names.length - 1);
const targets = [
	['kernel/table_read', 'index'], ['kernel/table_read', 'read_own'], ['kernel/bios_table_store', 'assign'],
	['kernel/bios_create_table', 'construct'], ['kernel/table_grow', 'store_own'], ['kernel/table_grow', 'grow_table'],
] as const;
const functions = targets.map(([path, name]) => {
	const index = linked.symbols.metadata.functionDefinitions.findIndex((range, i) => range?.path === path
		&& linked.symbols.metadata.functionDisplayNames[i] === name);
	assert.notEqual(index, -1, `${path}:${name}`);
	return { path, name, index, record: linked.layout.functions[index] };
});
const ownerByWord = new Int32Array(linked.layout.textBytes.byteLength / INSTRUCTION_BYTES).fill(-1);
const entries = new Map<number, number>();
const histogram = () => new Uint32Array(OPCODE_COUNT);
const counts = () => ({ instructions: 0, cycles: 0, histogram: histogram() });
const phases = names.map(name => ({ name, raw: counts(), marker: counts(), body: functions.map(counts), calls: new Uint32Array(functions.length) }));
const functionStats = functions.map(({ path, name, record }, index) => {
	const ops = histogram();
	let instructions = 0, ksmi3 = 0, addBase = 0, zeroAddBase = 0, inverseWindowPairs = 0;
	let previous = decodeBlua32InstructionAtPc(linked.layout.textBytes, textAddress, record.codeAddress);
	let previousPc = -1;
	for (let pc = record.codeAddress; pc < record.codeAddress + record.codeByteCount;) {
		const row = decodeBlua32InstructionAtPc(linked.layout.textBytes, textAddress, pc);
		++instructions;
		++ops[row.op];
		if (row.op === OpCode.KSMI && row.sbx === 3) ++ksmi3;
		if (row.op === OpCode.MOV && row.c === ValueMoveKind.AddBase) {
			++addBase;
			if (row.b === 0) ++zeroAddBase;
			if (previousPc >= 0 && previous.op === OpCode.MOV && previous.c === ValueMoveKind.AddBase
				&& signExtend(previous.b, previous.rkBitsB) + signExtend(row.b, row.rkBitsB) === 0) ++inverseWindowPairs;
		}
		previous = row;
		previousPc = pc;
		pc = row.pc + INSTRUCTION_BYTES;
	}
	ownerByWord.fill(index, (record.codeAddress - textAddress) / INSTRUCTION_BYTES,
		(record.codeAddress + record.codeByteCount - textAddress) / INSTRUCTION_BYTES);
	entries.set(record.codeAddress, index);
	return { path, name, codeBytes: record.codeByteCount, codeWords: record.codeByteCount / INSTRUCTION_BYTES,
		instructions, ksmi3, addBase, zeroAddBase, inverseWindowPairs, opcodes: ops };
});
const trace: string[] = [];
let previousPhase = 0, previousPc = 0, previousOpcode = 0, previousOwner = -1, previousMarker = false, budget = 0;
cpu.setExecutionHook((_domain, pc) => {
	if (budget && budget !== cpu.instructionBudgetRemaining) {
		const phase = phases[previousPhase];
		const consumed = budget - cpu.instructionBudgetRemaining;
		const add = (count: ReturnType<typeof counts>) => {
			++count.instructions;
			count.cycles += consumed;
			++count.histogram[previousOpcode];
		};
		add(phase.raw);
		if (previousMarker) add(phase.marker);
		if (previousOwner !== -1) {
			add(phase.body[previousOwner]);
		}
		if (previousPhase === 1 || previousPhase === 2 || previousPhase === 4) {
			const row = describeBlua32InstructionAtPc(linked.layout, linked.symbols, previousPc, { pcRadix: 16, pcPrefix: '0x' });
			const owner = previousOwner === -1 ? row.sourceRange?.path : functions[previousOwner].name;
			trace.push(`${names[previousPhase]} | ${owner} | ${row.pcText}: ${row.instructionText}`);
		}
	}
	previousPhase = memory.readMappedWord(phaseAddress);
	previousPc = pc;
	const word = (pc - textAddress) / INSTRUCTION_BYTES;
	const range = linked.symbols.metadata.debugRanges[word];
	previousMarker = range?.path === 'main' && markerLines.has(range.start.line);
	previousOpcode = decodeBlua32InstructionAtPc(linked.layout.textBytes, textAddress, pc).op;
	previousOwner = ownerByWord[word];
	const entry = entries.get(pc);
	if (entry !== undefined) ++phases[previousPhase].calls[entry];
	budget = cpu.instructionBudgetRemaining;
	return false;
}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
runGuestToHalt(cpu, 5_000_000);
const expected = [7, 7, 11, 45, 44, 91, 91, 33, 32, 16, 32, 1, 1];
const results = expected.map((_, i) => memory.readMappedWord(resultAddress + i * 4));
const mixedRecord = memory.readMappedWord(address('published') + 6 * 4);
const mixedStorage = memory.readMappedWord(mixedRecord + StockTableField.ArrayStorage);
const mixedCapacity = memory.readMappedWord(mixedRecord + StockTableField.ArrayCapacity);
const mixedState = { capacity: mixedCapacity, length: memory.readMappedWord(mixedRecord + StockTableField.LengthHint),
	values: Array.from({ length: mixedCapacity }, (_, i) => ({ word: memory.readMappedWord(mixedStorage + i * 4),
		tag: memory.ramData()[mixedStorage + mixedCapacity * 4 + i - RAM_BASE] })) };
assert.deepEqual(results, expected, JSON.stringify(mixedState));
for (const [phase, target] of [[1, 1], [2, 0], [3, 0], [4, 2], [5, 2]])
	assert.equal(phases[phase].calls[target], 1, `${names[phase]} entered the real BIOS routine`);
const serializeHistogram = (ops: Uint32Array) => Object.fromEntries(Array.from(ops, (count, op) => [OPCODE_NAMES[op], count] as const).filter(([, count]) => count));
const measured = phases.slice(1, -1).map(phase => ({
	name: phase.name, instructions: phase.raw.instructions - phase.marker.instructions, cycles: phase.raw.cycles - phase.marker.cycles,
	marker: { instructions: phase.marker.instructions, cycles: phase.marker.cycles },
	calls: Object.fromEntries(functions.map(({ name }, i) => [name, phase.calls[i]])),
	bodies: Object.fromEntries(functions.map(({ name }, i) => [name, { instructions: phase.body[i].instructions,
		cycles: phase.body[i].cycles, opcodes: serializeHistogram(phase.body[i].histogram) }])),
}));
const report = {
	romBytes: rom.byteLength, textBytes: linked.layout.textBytes.byteLength, resultAddress, results,
	functions: functionStats.map(stats => ({ ...stats, opcodes: serializeHistogram(stats.opcodes) })),
	phases: measured,
};
for (const stats of report.functions)
	console.log(`${stats.path}:${stats.name}: ${stats.codeBytes} bytes, ${stats.codeWords} words, ${stats.instructions} instructions; KSMI(3)=${stats.ksmi3}, AddBase=${stats.addBase}, AddBase(0)=${stats.zeroAddBase}, inverse adjacent windows=${stats.inverseWindowPairs}`);
for (const phase of measured) {
	console.log(`${phase.name}: ${phase.instructions} instructions, ${phase.cycles} guest cycles; entries ${JSON.stringify(phase.calls)}`);
	for (const [name, body] of Object.entries(phase.bodies)) if (body.instructions)
		console.log(`  ${name} body: ${body.instructions} instructions, ${body.cycles} guest cycles; ${JSON.stringify(body.opcodes)}`);
}
console.log(`ROM ${report.romBytes} bytes; text ${report.textBytes} bytes; results ${results.join(',')}`);
if (process.argv[2]) {
	writeFileSync(`${process.argv[2]}.rom`, rom);
	writeFileSync(`${process.argv[2]}.json`, JSON.stringify(report, null, 2) + '\n');
	writeFileSync(`${process.argv[2]}.trace.txt`, trace.join('\n') + '\n');
}
