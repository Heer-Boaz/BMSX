// npm run test:exec -- node --import tsx tests/benchmarks/rom_instruction_census.ts system|cart ROM OUTPUT_JSON
// Static code size and opcode census. These counts do not measure executed work.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCartridgePackage, parseSystemRomImage } from '../../machine/ts/rompack/image';
import { INSTRUCTION_BYTES, ValueMoveKind, signExtend } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode, OPCODE_COUNT } from '../../machine/ts/spec/blua32/opcode';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { OPCODE_NAMES } from '../../toolchain/ts/lua/opcode_metadata';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import { loadBlua32ToolingImage } from '../../toolchain/ts/rompack/blua32_media';

const [domain, filename, output] = process.argv.slice(2);
assert.ok((domain === 'system' || domain === 'cart') && filename && output,
	'Expected system|cart ROM OUTPUT_JSON (--debug ROMs additionally expose source ownership)');
const bytes = readFileSync(filename);
const rom = domain === 'system' ? parseSystemRomImage(bytes) : parseCartridgePackage(bytes);
const image = loadBlua32ToolingImage(rom, domain === 'system' ? SYSTEM_ROM_BASE : CART_ROM_BASE, (domain === 'system' ? SYSTEM_ROM_BASE : CART_ROM_BASE) < 0x10000000 ? -1 : 0);
assert.ok(image, 'ROM must contain an executable');
const { layout, symbols } = image;
const makeCounts = () => ({ codeBytes: 0, instructions: 0, widePrefixes: 0,
	ksmi3: 0, wordCopies: 0, addBase: 0, zeroAddBase: 0, inverseAddBasePairs: 0, opcodes: new Uint32Array(OPCODE_COUNT) });
type Counts = ReturnType<typeof makeCounts>;
const modules = new Map<string, Counts>();
const total = makeCounts();
const addCounts = (target: Counts, source: Counts) => {
	for (const key of ['codeBytes', 'instructions', 'widePrefixes', 'ksmi3', 'wordCopies', 'addBase', 'zeroAddBase', 'inverseAddBasePairs'] as const)
		target[key] += source[key];
	for (let op = 0; op < OPCODE_COUNT; ++op) target.opcodes[op] += source.opcodes[op];
};
const serialize = (counts: Counts) => ({ ...counts, codeWords: counts.codeBytes / INSTRUCTION_BYTES,
	opcodes: Object.fromEntries(Array.from(counts.opcodes, (count, op) => [OPCODE_NAMES[op], count] as const).filter(([, count]) => count)) });
const functions = layout.functions.map((fn, i) => {
	const counts = makeCounts();
	counts.codeBytes = fn.codeByteCount;
	let previousMove: { pc: number; delta: number } | undefined;
	const inverseAddBaseSites: { firstPc: number; secondPc: number; delta: number }[] = [];
	for (let pc = fn.codeAddress; pc < fn.codeAddress + fn.codeByteCount;) {
		const row = decodeBlua32InstructionAtPc(layout.textBytes, layout.header.textAddress, pc);
		++counts.instructions;
		counts.widePrefixes += (row.pc - pc) / INSTRUCTION_BYTES;
		++counts.opcodes[row.op];
		if (row.op === OpCode.KSMI && row.sbx === 3) ++counts.ksmi3;
		if (row.op === OpCode.MOV && row.c === ValueMoveKind.Copy) ++counts.wordCopies;
		if (row.op === OpCode.MOV && row.c === ValueMoveKind.AddBase) {
			++counts.addBase;
			if (row.b === 0) ++counts.zeroAddBase;
			const delta = signExtend(row.b, row.rkBitsB);
			if (previousMove && delta !== 0 && previousMove.delta + delta === 0) {
				++counts.inverseAddBasePairs;
				inverseAddBaseSites.push({ firstPc: previousMove.pc, secondPc: pc, delta: previousMove.delta });
			}
			previousMove = { pc, delta };
		} else previousMove = undefined;
		pc = row.pc + INSTRUCTION_BYTES;
	}
	assert.equal(counts.instructions + counts.widePrefixes, counts.codeBytes / INSTRUCTION_BYTES);
	const path = symbols ? symbols.metadata.functionDefinitions[i]?.path ?? '<generated>' : '<symbols omitted>';
	let module = modules.get(path);
	if (!module) { module = makeCounts(); modules.set(path, module); }
	addCounts(module, counts);
	addCounts(total, counts);
	return { index: i, id: symbols?.metadata.functionIds[i], name: symbols?.metadata.functionDisplayNames[i], path,
		...serialize(counts), inverseAddBaseSites };
});
const report = {
	domain, romBytes: bytes.byteLength, textBytes: layout.textBytes.byteLength, functionCount: functions.length, hasSymbols: symbols !== null,
	totals: serialize(total),
	modules: [...modules].map(([path, counts]) => ({ path, ...serialize(counts) })).sort((a, b) => b.codeBytes - a.codeBytes),
	functions,
	publicExports: domain === 'system' ? readBlua32BiosImports(bytes).functions.map(entry => {
		const index = layout.functions.findIndex(fn => fn.address === entry.functionAddress);
		assert.notEqual(index, -1, `${entry.path}:${entry.exportPathKey}`);
		return { ...functions[index], path: entry.path, name: entry.exportPathKey };
	}) : [],
};
assert.equal(total.codeBytes, layout.textBytes.byteLength, 'all executable text belongs to a function');
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(`${filename}: ROM ${report.romBytes} bytes; text ${report.textBytes} bytes; ${total.instructions} instructions; ${total.widePrefixes} WIDE prefixes; ${functions.length} functions`);
console.log(`KSMI(3)=${total.ksmi3}; word copies=${total.wordCopies}; AddBase=${total.addBase}; AddBase(0)=${total.zeroAddBase}; adjacent inverse AddBase pairs=${total.inverseAddBasePairs}`);
for (const module of report.modules.slice(0, 12))
	console.log(`${module.path}: ${module.codeBytes} bytes; ${module.instructions} instructions; KSMI(3)=${module.ksmi3}; copies=${module.wordCopies}; AddBase=${module.addBase}; inverse pairs=${module.inverseAddBasePairs}`);
for (const entry of report.publicExports.filter(fn => ['kernel/table_read', 'kernel/bios_table_store', 'kernel/bios_create_table'].includes(fn.path)))
	console.log(`Export ${entry.path}:${entry.name}: ${entry.codeBytes} bytes; ${entry.instructions} instructions; KSMI(3)=${entry.ksmi3}; copies=${entry.wordCopies}; AddBase=${entry.addBase}`);
for (const fn of report.functions.filter(fn => fn.inverseAddBasePairs))
	console.log(`Inverse windows in function ${fn.index} (${fn.id ?? 'symbols omitted'}): ${fn.inverseAddBasePairs}; sites ${JSON.stringify(fn.inverseAddBaseSites.slice(0, 4))}`);
