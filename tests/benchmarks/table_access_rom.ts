// npm run test:exec -- npx tsx tests/benchmarks/table_access_rom.ts [output.rom]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { linkManagedTestSystem, bootManagedTestSystem } from '../helpers/managed_system';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { runGuestToHalt } from '../helpers/cpu_execution';

const source = 'module<entry>\n' + `
bss phase: word
struct fixed_record
 x: word
end
bss fixed: fixed_record
bss result: word[3]
bss published: word
data key: word = 1
data input: word = 42
data other: word = 43
local v<const> = *key
local n<const> = *input
local next_value<const> = *other
*phase = 1
local t<const> = { 7, x = 11 }
*phase = 2
t.x = n
*phase = 3
local field<const> = t.x
*phase = 4
t[v] = next_value
*phase = 5
local indexed<const> = t[v]
*phase = 6
*phase = 7
fixed.x = n
*phase = 8
local direct<const> = fixed.x
*phase = 9
*published = blua32.payload(t)
result[0], result[1], result[2] = field, indexed, direct
halt_until_irq
`;
const linked = linkManagedTestSystem(source, 3);
const rom = writeTestBlua32Rom(linked);
if (process.argv[2]) writeFileSync(process.argv[2], rom);
const { cpu, memory } = bootManagedTestSystem(linked);
const address = (name: string) => linked.layout.header.bssAddress +
	linked.object.sections.bss.symbols.find(s => s.name === 'module:main/bss:' + name)!.offset;
const phase = address('phase'), result = address('result');
const instructions = new Uint32Array(10), cycles = new Uint32Array(10);
const markerInstructions = new Uint32Array(10), markerCycles = new Uint32Array(10);
const markerLines = new Set(source.split('\n').flatMap((line, index) => /^\*phase = \d+$/.test(line) ? [index + 1] : []));
assert.equal(markerLines.size, 9);
let previous = 0, budget = 0, marker = false;
cpu.setExecutionHook((_domain, pc) => {
	// Attribute each completed instruction's charge to its pre-instruction phase.
	if (budget && budget !== cpu.instructionBudgetRemaining) {
		const consumed = budget - cpu.instructionBudgetRemaining;
		cycles[previous] += consumed;
		instructions[previous]++;
		if (marker) {
			markerCycles[previous] += consumed;
			markerInstructions[previous]++;
		}
	}
	previous = memory.readMappedWord(phase);
	budget = cpu.instructionBudgetRemaining;
	// Register allocation can give each phase marker different setup costs.
	// Attribute its actual executed source-owned instructions instead of
	// subtracting the cost of a different, empty measurement interval.
	const range = linked.symbols.metadata.debugRanges[(pc - linked.layout.header.textAddress) / INSTRUCTION_BYTES];
	marker = range?.path === 'main' && markerLines.has(range.start.line);
	return false;
}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
runGuestToHalt(cpu, 1_000_000);
assert.deepEqual([memory.readMappedWord(result), memory.readMappedWord(result + 4), memory.readMappedWord(result + 8)], [42, 43, 42]);
assert.equal(instructions[6] - markerInstructions[6], 0, 'the empty interval contains only marker instructions');
assert.equal(cycles[6] - markerCycles[6], 0, 'the empty interval charges only marker cycles');
for (const [i, name] of ['constructor', 'field write', 'field read', 'indexed write', 'indexed read', 'empty interval', 'struct write', 'struct read'].entries()) {
	const phase = i + 1;
	console.log(`${name}: raw ${instructions[phase]} instructions, ${cycles[phase]} guest cycles; `
		+ `operation ${instructions[phase] - markerInstructions[phase]} instructions, ${cycles[phase] - markerCycles[phase]} guest cycles; `
		+ `marker ${markerInstructions[phase]} instructions, ${markerCycles[phase]} guest cycles`);
}
const functionBytes = (name: string) => {
	const index = linked.symbols.metadata.functionIds.indexOf(`module:main/${name}`);
	assert.notEqual(index, -1);
	const record = linked.layout.functions.find(record => record.address === linked.symbols.functionAddresses[index]);
	assert.ok(record);
	return record.codeByteCount;
};
console.log(`ROM ${rom.byteLength} bytes; text ${linked.layout.textBytes.byteLength} bytes; `
	+ `measured entry ${functionBytes('entry')} bytes; managed startup ${functionBytes('startup')} bytes`);
