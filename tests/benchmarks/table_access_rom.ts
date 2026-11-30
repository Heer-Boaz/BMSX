// npm run test:exec -- npx tsx tests/benchmarks/table_access_rom.ts [output.rom]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { linkManagedTestSystem, bootManagedTestSystem } from '../helpers/managed_system';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { runGuestToHalt } from '../helpers/cpu_execution';

const linked = linkManagedTestSystem(`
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
`, 3);
if (process.argv[2]) writeFileSync(process.argv[2], writeTestBlua32Rom(linked));
const { cpu, memory } = bootManagedTestSystem(linked);
const address = (name: string) => linked.layout.header.bssAddress +
	linked.object.sections.bss.symbols.find(s => s.name === 'module:main/bss:' + name)!.offset;
const phase = address('phase'), result = address('result');
const instructions = new Uint32Array(10), cycles = new Uint32Array(10);
let previous = 0, budget = 0;
cpu.setExecutionHook(() => {
	// Attribute each completed instruction's charge to its pre-instruction phase.
	if (budget && budget !== cpu.instructionBudgetRemaining) {
		cycles[previous] += budget - cpu.instructionBudgetRemaining;
		instructions[previous]++;
	}
	previous = memory.readMappedWord(phase);
	budget = cpu.instructionBudgetRemaining;
	return false;
}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
runGuestToHalt(cpu, 1_000_000);
assert.deepEqual([memory.readMappedWord(result), memory.readMappedWord(result + 4), memory.readMappedWord(result + 8)], [42, 43, 42]);
for (const [i, name] of ['constructor', 'field write', 'field read', 'indexed write', 'indexed read', 'empty interval', 'struct write', 'struct read'].entries())
	console.log(name, instructions[i + 1], 'instructions,', cycles[i + 1], 'guest cycles (includes closing phase marker)');
