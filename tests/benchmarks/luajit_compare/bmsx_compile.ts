import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { INSTRUCTION_BYTES, readInstructionWord } from '../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { parseLuaChunk } from '../../../toolchain/ts/lua/analysis/parse';
import { compileLuaChunkToProgram } from '../../../toolchain/ts/lua/compiler';
import { describeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/disassembler';
import { linkTestSystemBlua32 } from '../../helpers/blua32';

// Compile the exact LuaJIT input with the production Lua frontend and linker.
// The chunk returns a no-argument benchmark function; it is not rewritten or
// replaced with hand-assembled BLUA32 instructions by this harness.
const [sourcePath, directory, optimization = '3'] = process.argv.slice(2);
assert.ok(sourcePath && directory, 'usage: bmsx_compile.ts SOURCE.lua OUTPUT_DIRECTORY [0|3]');
const optLevel = Number(optimization);
assert.ok(optLevel === 0 || optLevel === 3, 'optimization level must be 0 or 3');
const source = readFileSync(sourcePath, 'utf8');
const modulePath = `luajit_compare/${basename(sourcePath, '.lua')}`;
const compiled = compileLuaChunkToProgram(parseLuaChunk(source, modulePath).chunk, [], {
	entrySource: source,
	programDomain: 'system',
	optLevel,
});
const linked = linkTestSystemBlua32(compiled,
	new Map([[modulePath, { displayPath: sourcePath, source }]]));
const sourceLines = source.split('\n');
const functions = linked.image.functions.map((fn, index) => {
	const instructions = [];
	for (let pc = fn.codeAddress; pc < fn.codeAddress + fn.codeByteCount;) {
		const instruction = describeBlua32InstructionAtPc(linked.image, linked.symbols, pc);
		const offset = pc - linked.image.header.textAddress;
		const word = readInstructionWord(linked.image.textBytes, offset / INSTRUCTION_BYTES);
		const bytes = ((word >>> 18) & 0x3f) === OpCode.WIDE ? 2 * INSTRUCTION_BYTES : INSTRUCTION_BYTES;
		const range = instruction.sourceRange;
		instructions.push({
			...instruction,
			pc,
			bodyPc: instruction.pc,
			pcText: `0x${pc.toString(16).toUpperCase()}`,
			encodedBytes: bytes,
			bytes: Buffer.from(linked.image.textBytes.subarray(offset, offset + bytes)).toString('hex'),
			sourceText: range === null ? null : sourceLines.slice(range.start.line - 1, range.end.line).join('\n'),
		});
		pc += bytes;
	}
	return {
		index,
		id: linked.symbols.metadata.functionIds[index],
		name: linked.symbols.metadata.functionDisplayNames[index],
		definition: linked.symbols.metadata.functionDefinitions[index],
		address: linked.symbols.functionAddresses[index],
		codeAddress: fn.codeAddress,
		codeBytes: fn.codeByteCount,
		parameters: fn.numParams,
		maxStack: fn.maxStack,
		upvalueCount: fn.upvalues.length,
		instructions,
	};
});
const manifest = {
	sourcePath,
	sourceSha256: createHash('sha256').update(source).digest('hex'),
	modulePath,
	optLevel,
	contract: 'Chunk returns a no-argument function; each call resets its own mutable state and returns one numeric checksum.',
	vectors: linked.vectors,
	textAddress: linked.image.header.textAddress,
	textBytes: linked.image.header.textByteCount,
	functions,
};
const listing = functions.flatMap(fn => [
	`; ${fn.name} (${fn.id}) record=0x${fn.address.toString(16)} code=0x${fn.codeAddress.toString(16)} bytes=${fn.codeBytes} stack=${fn.maxStack}`,
	...fn.instructions.map(instruction => {
		const range = instruction.sourceRange;
		const location = range === null ? 'compiler-generated' : `${range.path}:${range.start.line}:${range.start.column}`;
		return `${instruction.pcText}: ${instruction.instructionText.padEnd(60)} ; ${location}`;
	}),
	'',
]).join('\n');
mkdirSync(directory, { recursive: true });
writeFileSync(join(directory, 'fixture.rom'), linked.romBytes);
writeFileSync(join(directory, 'source.lua'), source);
writeFileSync(join(directory, 'bytecode.json'), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(join(directory, 'bytecode.txt'), listing);
console.log(JSON.stringify({ directory, sourceSha256: manifest.sourceSha256, optLevel,
	romBytes: linked.romBytes.length, bytecodeBytes: manifest.textBytes, functions: functions.length }));
