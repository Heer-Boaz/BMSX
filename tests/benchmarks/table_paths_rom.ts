// npm run test:exec -- node --import tsx tests/benchmarks/table_paths_rom.ts [output-prefix]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { OPCODE_NAMES } from '../../toolchain/ts/lua/opcode_metadata';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import { describeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/disassembler';
import { linkManagedTestSystem, bootManagedTestSystem } from '../helpers/managed_system';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { writeTestBlua32Rom } from '../helpers/blua32';

const source = `module<entry>
bss phase: word
bss branch_observed: word
bss result: word[9]
bss published: word
data input: word = 42
data other: word = 43
data key: word = 1
data condition: word = 1
probe_read = function(t, k) return t[k] end
probe_write = function(t, k, v) t[k] = v end
local read<const>, write<const> = probe_read, probe_write
local n<const>, next_value<const>, k<const>, flag<const> = *input, *other, *key, *condition
local t<const> = {7, x = 11}
*phase = 1
t.x = n
*phase = 2
local field<const> = t.x
*phase = 3
t[1] = n
*phase = 4
local integer<const> = t[1]
*phase = 5
if flag ~= 0 then *branch_observed = 1 end
*phase = 6
local after_branch<const> = t.x
*phase = 7
t.x = n
*phase = 8
t[k] = next_value
*phase = 9
local dynamic_integer<const> = t[k]
*phase = 10
*published = blua32.payload(t)
*phase = 11
local unknown_field<const> = read(t, 'x')
*phase = 12
local unknown_integer<const> = read(t, k)
*phase = 13
write(t, 'x', 44)
*phase = 14
write(t, k, 45)
*phase = 15
result[0], result[1], result[2] = field, integer, dynamic_integer
result[3], result[4], result[5] = after_branch, unknown_field, unknown_integer
result[6], result[7], result[8] = t.x, t[1], *branch_observed
halt_until_irq
`;

const names = ['setup', 'private field write', 'private field read', 'private integer write', 'private integer read',
  'pure branch', 'field read after branch', 'field write after branch', 'known table runtime integer write',
  'known table runtime integer read', 'publication', 'unknown receiver field read call', 'unknown receiver integer read call',
  'unknown receiver field write call', 'unknown receiver integer write call', 'observations'];
const linked = linkManagedTestSystem(source, 3);
const { cpu, memory } = bootManagedTestSystem(linked);
const textAddress = linked.layout.header.textAddress;
const address = (name: string) => linked.layout.header.bssAddress
  + linked.object.sections.bss.symbols.find(symbol => symbol.name === `module:main/bss:${name}`)!.offset;
const phaseAddress = address('phase');
const markerLines = new Set(source.split('\n').flatMap((line, i) => /^\*phase = \d+$/.test(line) ? [i + 1] : []));
const owners = new Int32Array(linked.layout.textBytes.length / INSTRUCTION_BYTES).fill(-1);
for (let index = 0; index < linked.layout.functions.length; ++index) {
  const row = linked.layout.functions[index];
  owners.fill(index, (row.codeAddress - textAddress) / INSTRUCTION_BYTES,
    (row.codeAddress + row.codeByteCount - textAddress) / INSTRUCTION_BYTES);
}
type Counts = { instructions: number; cycles: number; opcodes: Record<string, number> };
const counts = (): Counts => ({ instructions: 0, cycles: 0, opcodes: {} });
const phases = names.map(name => ({ name, raw: counts(), marker: counts(), bodies: new Map<number, Counts>() }));
const traces: string[][] = names.map(() => []);
let previousPhase = 0, previousPc = 0, previousOwner = -1, previousOpcode = '', previousMarker = false, budget = 0;
cpu.setExecutionHook((_domain, pc) => {
  if (budget && budget !== cpu.instructionBudgetRemaining) {
    const phase = phases[previousPhase];
    const consumed = budget - cpu.instructionBudgetRemaining;
    const add = (item: Counts) => {
      ++item.instructions;
      item.cycles += consumed;
      item.opcodes[previousOpcode] = (item.opcodes[previousOpcode] ?? 0) + 1;
    };
    add(phase.raw);
    if (previousMarker) add(phase.marker);
    else if (previousOwner !== -1) {
      let body = phase.bodies.get(previousOwner);
      if (!body) phase.bodies.set(previousOwner, body = counts());
      add(body);
    }
    if (previousPhase > 0 && previousPhase < 15 && !previousMarker) {
      const row = describeBlua32InstructionAtPc(linked.layout, linked.symbols, previousPc, { pcRadix: 16, pcPrefix: '0x' });
      traces[previousPhase].push(`${row.pcText} | ${linked.symbols.metadata.functionIds[previousOwner]} | ${row.sourceRange?.path}:${row.sourceRange?.start.line} | ${row.instructionText}`);
    }
  }
  previousPhase = memory.readMappedWord(phaseAddress);
  previousPc = pc;
  const word = (pc - textAddress) / INSTRUCTION_BYTES;
  const range = linked.symbols.metadata.debugRanges[word];
  previousMarker = range?.path === 'main' && markerLines.has(range.start.line);
  previousOpcode = OPCODE_NAMES[decodeBlua32InstructionAtPc(linked.layout.textBytes, textAddress, pc).op];
  previousOwner = owners[word];
  budget = cpu.instructionBudgetRemaining;
  return false;
}, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
runGuestToHalt(cpu, 1_000_000);
const results = Array.from({length: 9}, (_, i) => memory.readMappedWord(address('result') + 4 * i));
assert.deepEqual(results, [42, 42, 43, 42, 42, 43, 44, 45, 1]);
const rom = writeTestBlua32Rom(linked);
const report = { romBytes: rom.byteLength, textBytes: linked.layout.textBytes.byteLength, results, phases: phases.slice(1, 15).map(phase => ({
  name: phase.name, instructions: phase.raw.instructions - phase.marker.instructions,
  cycles: phase.raw.cycles - phase.marker.cycles,
  raw: phase.raw, marker: phase.marker,
  bodies: Array.from(phase.bodies, ([index, body]) => ({ function: linked.symbols.metadata.functionIds[index], ...body })),
})) };
const prefix = process.argv[2];
if (prefix) {
  writeFileSync(prefix + '.rom', rom);
  writeFileSync(prefix + '.lua', source);
  writeFileSync(prefix + '.json', JSON.stringify(report, null, 2) + '\n');
  writeFileSync(prefix + '.trace.txt', traces.map((rows, i) => rows.length ? names[i] + '\n' + rows.join('\n') : '').filter(Boolean).join('\n\n') + '\n');
}
console.log(JSON.stringify(report, null, 2));
