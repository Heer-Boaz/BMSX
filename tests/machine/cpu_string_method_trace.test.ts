import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { MAPPED_PAGE_BYTE_MASK, MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { BUILTIN_CYCLES, BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { valueBool, valueBuiltinFunction, valueInteger, valueString } from '../../machine/ts/machine/cpu/value';
import { createTestSystemCpu, linkRawTestSystemBlua32, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { parseLuaChunk, materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';

test('a mutable String method keeps the original self, byte contents, callbacks and escaping results', () => {
	const source = String.raw`
local boot = require('test/boot')
local original = { alias = boot.sub }
boot.index(original)
local row = 'a#\0\xff'
local function scan(s)
	local n = 0
	for i = 1, 4 do
		if s:alias(i, i) == '#' then n = n + 1 end
		if '\xff' == s:alias(i, i) then n = n + 4 end
	end
	return n
end
local hits = 0
for lap = 1, 48 do hits = hits + scan(row) end
local escaped = { row:alias(3, 4) }
local multi = row:alias(0, -2)
local lib = {}
boot.meta(lib, { __index = original })
boot.index(lib)
hits = hits + scan(row)
original.alias = boot.byte
hits = hits + scan(row)
local calls = 0
lib.alias = function(self, first, last)
	if self == row and first == last then calls = calls + 1 end
	return first == 1 and '#' or '.'
end
hits = hits + scan(row)
lib.alias = nil
original.alias = boot.sub
return hits, calls, escaped[1] == '\0\xff' and multi == 'a#\0' and row:alias(7, 7) == ''`;
	const boot = 'return { sub=__bmsx_string_sub, byte=__bmsx_string_byte, meta=__bmsx_setmetatable, index=__bmsx_set_string_index }';
	const image = linkTestSystemBlua32(compileLuaChunkToProgram(parseLuaChunk(source, 'string-method.lua'),
		[{ path: 'test/boot', source: boot, chunk: parseLuaChunk(boot, 'test/boot') }],
		{ entrySource: source, optLevel: 3, programDomain: 'system' }));
	const grant = 2_000_000;
	const [remaining, jsRemaining] = [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript].map(backend => {
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.installBootPrimitives();
		runGuestToHalt(cpu, grant);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(246), valueInteger(8), valueBool(true)]);
		return cpu.instructionBudgetRemaining;
	});
	assert.equal(jsRemaining, remaining);
	const runner = process.env.BMSX_CPU32_RUNNER;
	if (runner) {
		const output = execFileSync(runner, ['--execute-rom', '--boot-primitives', String(grant)],
			{ input: image.romBytes, encoding: 'utf8' }).trimEnd().split('\n');
		assert.equal(output[0], `budget ${remaining} fault 0`);
		assert.deepEqual(output.slice(1, 3).map(line => line.split(' ').map(word => parseInt(word, 16))), [[3, 246], [3, 8]]);
		assert.match(output[3], /^2 [0-9a-f]+$/);
	}
});

test('a funded CALL can consume its byte past a WIDE page boundary; a stop at CALL publishes the String', () => {
	const text = new Uint8Array(2 * MAPPED_PAGE_BYTE_SIZE);
	const fn = { firstWord: 0, wordCount: 6, maxStack: 6, slotLimits: [{ wordOffset: 3, liveSlots: 1 }] };
	const source = { verifiedControlFlow: true, text, functions: [fn], constants: ['#'] };
	const { textAddress } = linkRawTestSystemBlua32(source).image.header;
	fn.firstWord = (MAPPED_PAGE_BYTE_SIZE - (textAddress & MAPPED_PAGE_BYTE_MASK)) / INSTRUCTION_BYTES - 2;
	const start = fn.firstWord, pc = textAddress + start * INSTRUCTION_BYTES;
	writeInstruction(text, start, OpCode.CALL, 1, 4, 2);
	writeInstruction(text, start + 1, OpCode.WIDE, 0, 0, 0);
	writeInstruction(text, start + 2, OpCode.LOADK, 5, 0, 0);
	writeInstruction(text, start + 3, OpCode.EQ, 0, 1, 5);
	writeInstruction(text, start + 4, OpCode.K0, 0, 0, 0);
	writeInstruction(text, start + 5, OpCode.RET, 0, 2, 0);
	const image = linkRawTestSystemBlua32(source);
	assert.equal(image.image.header.textAddress, textAddress);
	const call = BASE_CYCLES[OpCode.CALL] + BUILTIN_CYCLES[BuiltinFunctionId.StringSub];
	const throughCompare = call + BASE_CYCLES[OpCode.LOADK] + BASE_CYCLES[OpCode.EQ];
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(image, backend), strings = cpu.stringPool;
		const row = valueString(strings.intern('X#')), first = valueString(strings.intern('X'));
		const frame = cpu.rootThread.currentFrame!;
		const execute = (i: number, grant: number) => {
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
			frame.registers.set(1, valueBuiltinFunction(BuiltinFunctionId.StringSub)); frame.registers.set(2, row);
			frame.registers.setInteger(3, i); frame.registers.setInteger(4, i);
			assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
			assert.equal(cpu.instructionBudgetRemaining, 0);
		};
		for (let n = 0; n < 64; ++n) {
			const position = 1 + (n & 1);
			execute(position, throughCompare);
			assert.equal(frame.pc, pc + (position === 2 ? 5 : 4) * INSTRUCTION_BYTES);
		}
		// Count invocations of the real string primitive, not generated-source
		// spelling. A byte is enough on the funded arm, never on a CALL stop.
		let slices = 0;
		const intern = strings.internSlice;
		strings.internSlice = function(id, start, count) { ++slices; return intern.call(this, id, start, count); };
		execute(1, throughCompare);
		assert.equal(slices, backend === CpuExecutionBackend.JavaScript ? 0 : 1);
		execute(1, call);
		assert.equal(slices, backend === CpuExecutionBackend.JavaScript ? 1 : 2);
		assert.equal(frame.pc, pc + INSTRUCTION_BYTES); // Next dispatch is the WIDE head, not its body.
		assert.equal(frame.registers.get(1), first);
	}
});
