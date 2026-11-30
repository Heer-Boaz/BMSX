import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { INSTRUCTION_BYTES } from '../../../machine/ts/spec/blua32/instruction_format';
import { RAM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { STOCK_TABLE_ASSIGNMENT, STOCK_TABLE_INDEX } from '../../../toolchain/ts/lua/compiler/program';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { cartridgeSlots } from '../../helpers/cartridge';
import { linkManagedTestSystem } from '../../helpers/managed_system';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

// The observed interval contains only the loop and accesses to existing
// non-nil entries. Allocation and deletion occur outside it. O3 also verifies
// that those accesses never enter the generic BIOS get/set services.
const source = `module<entry>
bss phase: word
bss result: word[28]
bss published: word[11]
data array_key: word = 1
data wide_word: word = 0x80000001
local key<const> = *array_key
local function select_word(word, enabled) return enabled and word or 0 end
local function above_limit(word) return word > 64 end
local hot<const> = {7, x = 11, flag = false}
local joined<const> = {x = 7}
local fraction<const> = {x = 1.5}
local outside<const> = {x = 0}
local fields, indexed, flags, scaled, selected = 0, 0, 0, 0, 0
local branch_integers, branch_booleans, branch_floats, outside_sum = 0, 0, 0, 0
*phase = 1
for i = 1, 128 do
	hot.x = i
	hot[key] = i + 1
	hot.flag = (i & 1) == 0
	fields = fields + hot.x
	indexed = indexed + hot[key]
	if hot.flag then flags = flags + 1 end
	scaled = scaled + 2 * i
	selected = selected + ((i & 1) == 0 and 0 or i)
end
*phase = 2
for i = 1, 128 do
	if (i & 1) == 0 then
		joined.x = false
		fraction.x = 2.5
	else
		joined.x = i
		fraction.x = 1.5
	end
	local value<const> = joined.x
	if value == false then branch_booleans = branch_booleans + 1
	else branch_integers = branch_integers + value end
	branch_floats = branch_floats + fraction.x
	outside.x = i
	outside_sum = outside_sum + outside.x
end
local fresh<const> = {21, x = 19}
fresh.x = 42
fresh[1] = 43
local alias<const> = fresh
alias.x = 77
alias[1] = nil
result[4] = #fresh
fresh[1] = false
local child<const> = {x = 91}
hot.x = child
local dense<const> = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16}
local mixed<const> = {1, false, nil, 3.5, 5, true, nil, 8, 9, false, 11.5, 12, 13, 14, 15, 16}
local strings<const> = {'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p'}
result[0], result[1], result[2] = fields, indexed, flags
result[3], result[5] = fresh.x, fresh[1] == false and 1 or 0
result[6], result[7] = hot.x.x, hot[key]
result[8] = dense[1] + dense[16] + #dense
result[9] = mixed[2] == false and mixed[3] == nil and mixed[4] == 3.5
	and mixed[6] == true and mixed[8] == 8 and mixed[11] == 11.5 and mixed[16] == 16 and #mixed == 2 and 1 or 0
result[10] = strings[1] == 'a' and strings[16] == 'p' and #strings == 16 and 1 or 0
result[11], result[12] = scaled, selected
result[13] = 2 * (*wide_word)
local below, above = 17, 19
result[14] = select_word(below + 6, key == 1) + select_word(above + 10, key ~= 1)
below, above = above_limit(key), above_limit(key + 128)
result[15] = below == false and above == true and blua32.tag(below) == 1 and blua32.tag(above) == 2 and 1 or 0
local method_count = 0
local method_object = { bias = 7, add = function(self, n) return self.bias + n end }
local function receiver() method_count = method_count + 1; return method_object end
local method_result = receiver():add(11)
if method_count == 1 then result[16] = method_result end
result[17] = method_count
result[18], result[19] = branch_integers, branch_booleans
result[20] = branch_floats == 256 and fraction.x == 2.5 and 1 or 0
result[21] = outside_sum
local original<const> = {x = 0}
local previous = original
local old_sum, old_booleans, initial_sum, current_sum = 0, 0, 0, 0
for i = 1, 8 do
	local current<const> = {x = i}
	local older<const> = previous
	previous = current
	if (i & 1) == 0 then older.x = false else older.x = i + 100 end
	initial_sum = initial_sum + current.x
	current.x = 2 * i
	current_sum = current_sum + current.x
	local old_value<const> = older.x
	if old_value == false then old_booleans = old_booleans + 1
	else old_sum = old_sum + old_value end
end
result[22], result[23], result[24], result[25] = old_sum, old_booleans, initial_sum, current_sum
result[26], result[27] = previous.x, original.x
published[0], published[1], published[2] = blua32.payload(hot), blua32.payload(fresh), blua32.payload(child)
published[3], published[4], published[5] = blua32.payload(dense), blua32.payload(mixed), blua32.payload(strings)
published[6], published[7], published[8] = blua32.payload(joined), blua32.payload(fraction), blua32.payload(outside)
published[9], published[10] = blua32.payload(previous), blua32.payload(original)
halt_until_irq
`;

const expected = [8256, 8384, 64, 77, 0, 1, 91, 129, 33, 1, 1, 16512, 4096, 2, 23, 1, 18, 1,
	4096, 64, 1, 8256, 416, 4, 36, 72, 16, 101];
const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };

for (const optLevel of [0, 3] as const) {
	test(`compiled tables and scalar expressions execute natively and preserve results at O${optLevel}`, t => {
		const linked = linkManagedTestSystem(source, optLevel);
		const bytes = writeTestBlua32Rom(linked);
		const resultSymbol = linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result');
		assert.ok(resultSymbol);
		const resultOffset = linked.layout.header.bssAddress + resultSymbol.offset - RAM_BASE;
		const readResults = (ram: Uint8Array) => {
			const view = new DataView(ram.buffer, ram.byteOffset, ram.byteLength);
			return expected.map((_, index) => view.getUint32(resultOffset + index * 4, true));
		};
		const markerPc = (marker: string) => {
			const line = source.slice(0, source.indexOf(marker)).split('\n').length;
			const word = linked.symbols.metadata.debugRanges.findIndex(range => range?.path === 'main' && range.start.line === line);
			assert.notEqual(word, -1, `source marker ${marker}`);
			return linked.layout.header.textAddress + word * INSTRUCTION_BYTES;
		};
		const firstPc = markerPc('*phase = 1'), lastPc = markerPc('*phase = 2');
		const interval = [firstPc, lastPc].map(String);
		const tableServices = [STOCK_TABLE_INDEX, STOCK_TABLE_ASSIGNMENT].map(target => {
			const service = linked.biosImports.functions.find(entry => entry.path === target.path && entry.exportPathKey === target.exportPathKey);
			assert.ok(service);
			const record = linked.layout.functions.find(record => record.address === service.functionAddress);
			assert.ok(record);
			return record.codeAddress;
		});
		const directory = mkdtempSync(join(tmpdir(), 'bmsx-compiled-table-native-'));
		t.after(() => rmSync(directory, { recursive: true, force: true }));
		const rom = join(directory, 'system.rom');
		writeFileSync(rom, bytes);
		const native = nativeConformanceRunner('bmsx_word_rom_runner', {
			buildDirectory: 'build-cpp-table-access-tests',
			configure: ['-DBMSX_ENABLE_NATIVE_BLOCKS=ON', '-DBMSX_DIAGNOSTIC_CPU_SLICES=ON',
				'-DBMSX_BUILD_LIBRETRO=OFF', '-DBMSX_ENABLE_GLES2=OFF', '-DBMSX_ENABLE_ZLIB=OFF'],
			parallel: '2',
		});
		for (const grant of [1, 1_000_000]) {
			const runtime = new Runtime({ systemRomBytes: bytes, cartridgeSlots: cartridgeSlots(), machineModel: PSX_MACHINE_SPEC }, input);
			runtime.boot();
			const { cpu, memory } = runtime.machine;
			let inInterval = false, biosCalls = 0;
			cpu.setInstructionObserver({
				points: [new Set([firstPc, lastPc, ...tableServices]), new Set(), new Set()],
				observe: (_domain, pc) => {
					if (pc === firstPc) inInterval = true;
					else if (pc === lastPc) inInterval = false;
					else if (inInterval) ++biosCalls;
				},
			});
			let result = RunResult.Yielded, used = 0;
			while (result === RunResult.Yielded && used < 20_000_000) {
				result = cpu.run(grant);
				used += grant - cpu.instructionBudgetRemaining;
			}
			assert.equal(result, RunResult.Halted);
			const state = cpu.captureRuntimeState();
			assert.equal(state.hardHalted, false);
			assert.equal(state.exceptionActive, false);
			assert.deepEqual(readResults(memory.ramData()), expected, `TypeScript O${optLevel}, grant ${grant}`);
			if (optLevel === 3) assert.equal(biosCalls, 0, 'ordinary own-hit accesses in the hot loop do not call the BIOS');
			else assert.ok(biosCalls > 0, 'the unoptimized baseline traverses the observed BIOS services');
			let scalarRam: Buffer | undefined;
			let scalarCycles: number | undefined;
			for (const mode of ['scalar', 'native'] as const) {
				const output = join(directory, `${mode}-${grant}.ram`);
				const report = execFileSync(native, [rom, output, mode, String(grant), ...interval], { encoding: 'utf8' });
				const cycles = Number(/\bcycles=(\d+)/.exec(report)?.[1]);
				const nativeCycles = Number(/\bnative_cycles=(\d+)/.exec(report)?.[1]);
				const ram = readFileSync(output);
				assert.deepEqual(readResults(ram), expected, `${mode} O${optLevel}, grant ${grant}`);
				assert.equal(cycles, used, `TypeScript and C++ charge the same guest cycles for grant ${grant}`);
				if (mode === 'scalar') {
					assert.equal(nativeCycles, 0);
					scalarRam = ram;
					scalarCycles = cycles;
				} else {
					assert.ok(nativeCycles > 0, 'the access loop, excluding allocation and deletion, actually executes native code');
					assert.equal(cycles, scalarCycles);
					// The grant controls firmware's saved budget words. Compare
					// full RAM only between executions with the same grant.
					assert.deepEqual(ram, scalarRam);
					t.diagnostic(`O${optLevel}, grant ${grant}: ${nativeCycles} guest cycles executed natively inside the access loop`);
				}
			}
		}
	});
}
