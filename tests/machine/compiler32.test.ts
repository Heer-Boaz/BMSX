import { materializeCpuCompletionValues } from '../helpers/cpu_test_harness';
import { readLuaNumberLiteral, formatLuaNumberExpression } from '../../toolchain/ts/lua/syntax/number_expression';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LuaSyntaxKind } from '../../toolchain/ts/lua/syntax/ast';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import { integerConstant, parseNumberConstant } from '../../toolchain/ts/lua/number';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../machine/ts/spec/blua32/cop0';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { createTestSystemCpu, linkTestSystemBlua32 } from '../helpers/blua32';
import { applyBlua32LinkValues, linkSystemBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import * as v from '../../machine/ts/machine/cpu/value';
import { valueTag, valuePayload } from '../../machine/ts/spec/blua32/value';

function compile(source: string, optLevel: 0 | 1 | 2 | 3) {
	return compileLuaChunkToProgram(parseLuaChunk(source, 'numbers.lua').chunk, [], { entrySource: source, programDomain: 'system', optLevel });
}
function execute(source: string, opt: 0 | 1 | 2 | 3, backend: CpuExecutionBackend) {
	const image = linkTestSystemBlua32(compile(source, opt));
	const { cpu } = createTestSystemCpu(image, backend);
	assert.equal(cpu.run(100000), RunResult.Halted);
	const results = materializeCpuCompletionValues(cpu); return { cpu, results, image };
}

test('numeric spelling, not integrality, selects the Integer/Float constant representation', () => {
	for (const text of ['0', '2', '2147483647', '0xffffffff', '0x123456789abcdef012345678']) {
		const expected = text.startsWith('0x') ? Number(BigInt(text) & 0xffffffffn) : Number(text);
		assert.deepEqual(parseNumberConstant(text), integerConstant(expected));
	}
	for (const [text, word] of [['2.0', 0x40000000], ['2e0', 0x40000000], ['0x2p0', 0x40000000], ['2147483648', 0x4f000000], ['.5', 0x3f000000], ['1e-10000', 0], ['1e39', 0x7f800000], ['0x1p128', 0x7f800000]] as const)
		assert.deepEqual(parseNumberConstant(text), { kind: 'float', word });
});

test('scalar source entry follows word negation and retains Float negative zero', () => {
	const parsed = parseLuaChunk('return -0, -0.0, -0x80000000', 'entry.lua').chunk;
	const statement = parsed.body.get(0);
	assert.ok(statement.kind === LuaSyntaxKind.ReturnStatement);
	const values = statement.expressions.map(readLuaNumberLiteral);
	assert.deepEqual(values, [0, -0, -2147483648]);
	assert.equal(formatLuaNumberExpression(-0), '-0.0');
});

test('decimal and hexadecimal literals round directly to binary32, including midpoint tails', () => {
	assert.equal(parseNumberConstant('1.00000005960464477539062500000001').word, 0x3f800001);
	assert.equal(parseNumberConstant('1.00000005960464477539062499999999').word, 0x3f800000);
	assert.equal(parseNumberConstant('1.000000178813934326171875').word, 0x3f800002);
	assert.equal(parseNumberConstant('0x1.000001000000000000001p0').word, 0x3f800001);
	assert.equal(parseNumberConstant('0x1.000001p0').word, 0x3f800000);
	assert.equal(parseNumberConstant('0x1p-150').word, 0);
	assert.equal(parseNumberConstant('0x1'+'0'.repeat(500)+'p-2000').word,0x3f800000);
	assert.equal(parseNumberConstant('0x1.000000000000001p-150').word, 1);
	assert.equal(parseNumberConstant('0x1.ffffffp127').word, 0x7f800000);
	// An independent exact-decimal producer places each input immediately below,
	// at and above a known adjacent-float midpoint, over all exponent classes.
	for (let exponent = 0; exponent < 255; ++exponent) for (const mantissa of [0, 1, 0x3fffff, 0x7ffffe, 0x7fffff]) {
		const lower = (exponent << 23) | mantissa, significand = exponent === 0 ? mantissa : mantissa | 0x800000;
		const shift = exponent === 0 ? -150 : exponent - 151, places = Math.max(0, -shift) + 40;
		let middle = BigInt(significand * 2 + 1) * 10n ** BigInt(places);
		if (shift < 0) middle >>= BigInt(-shift); else middle <<= BigInt(shift);
		for (const delta of [-1n, 0n, 1n]) {
			const digits = (middle + delta).toString().padStart(places + 1, '0');
			const text = digits.slice(0, -places) + '.' + digits.slice(-places);
			const expected = delta < 0n ? lower : delta > 0n ? lower + 1 : (lower & 1) === 0 ? lower : lower + 1;
			assert.equal(parseNumberConstant(text).word, expected, text);
		}
	}
});

const source = readFileSync('tests/fixtures/compiler32/numbers.lua', 'utf8');
const expected = [v.valueInteger(2), v.valueFloat(2), v.valueInteger(0), v.valueFloatBits(0x80000000), v.valueInteger(-2147483648), v.valueFloatBits(0x4f000000), v.valueInteger(0),
v.valueFloat(16777216), v.valueInteger(1), v.valueInteger(0), v.valueInteger(0), v.valueFloatBits(0x7f800000), v.valueFloatBits(0x7fc00000), v.valueFloatBits(0xffc00000),
v.valueInteger(100000000), v.valueFloat(100000000), v.valueInteger(-2147483648), v.valueInteger(-2147483648), v.valueInteger(2), v.valueInteger(-2), v.valueBool(true), v.valueBool(false), v.valueBool(true),
	v.valueFloat(1),v.valueInteger(1),v.valueInteger(0xedcba987),v.valueInteger(-1),v.valueInteger(511),v.valueFloat(1),v.valueFloat(2),v.valueFloatBits(0x80000000)];
for (const opt of [3] as const) for (const backend of [CpuExecutionBackend.Interpreter]) {
	test(`O${opt} backend ${backend}: real source, linker and CPU retain subtype, rounding and word arithmetic`, () => {
		const { results, cpu, image } = execute(source, opt, backend);
		assert.deepEqual(results.slice(0, -1), expected);
		assert.equal(cpu.stringPool.toString(v.asStringId(results.at(-1)!)), '3.0/3');
		assert.ok(image.image.constants.some(c => c !== null && typeof c !== 'boolean' && typeof c !== 'string' && c.kind === 'integer' && c.word === 100000000));
		assert.ok(image.image.constants.some(c => c !== null && typeof c !== 'boolean' && typeof c !== 'string' && c.kind === 'float' && c.word === valuePayload(v.valueFloat(100000000))));
	});
}

const nativeRunner = process.env.BMSX_CPU32_RUNNER;
const functions = readFileSync('tests/fixtures/compiler32/functions.lua', 'utf8');
for (const [name, program] of [['numbers', source], ['functions', functions]] as const) for (const opt of [3] as const) test(`O${opt} ${name}: C++ CPU executes the same frontend-produced image`, { skip: !nativeRunner }, () => {
	const { image, cpu, results } = execute(program, opt, CpuExecutionBackend.Interpreter);
	const expected = [`budget ${cpu.instructionBudgetRemaining} fault ${cpu.readLuaFaultReasonWord()}`, ...results.map(value => v.valueIsString(value) ? 'S ' + cpu.stringPool.toString(v.asStringId(value)) : `${valueTag(value).toString(16)} ${valuePayload(value).toString(16)}`)].join('\n') + '\n';
	assert.equal(execFileSync(nativeRunner!, ['--execute-rom'], { input: image.romBytes, encoding: 'utf8' }), expected);
});

for (const opt of [3] as const) test(`O${opt}: invalid constant operations remain guest faults, not fabricated constants`, () => {
	for (const expression of ['1//0', '1%0', '2.5&1', '1<<0x80000000.0']) {
		const image = linkTestSystemBlua32(compile('return ' + expression, opt));
		const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
		cpu.setExecutionHook((_domain, pc) => pc === exceptionPc, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		const exceptionPc = image.image.functions.find(fn => fn.address === image.vectors.exceptionFunctionAddress)!.codeAddress;
		assert.equal(cpu.run(100000), RunResult.ExecutionStopped);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT, expression);
	}
});

for (const opt of [3] as const) test(`O${opt}: f32 and external f64 data initializers use the computed subtype`, () => {
	const compiled = compile('rodata values: f64[2]={16777217,16777217.0}\nrodata floats:f32[2]={-0.0,-(0/0)}\nreturn values', opt);
	const data = encodeCompiledProgramObject(compiled).sections.rodata.bytes;
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	assert.equal(view.getFloat64(0, true), 16777217); assert.equal(view.getFloat64(8, true), 16777216);
	assert.equal(view.getUint32(16, true), 0x80000000); assert.equal(view.getUint32(20, true), 0xffc00000);
});

for (const opt of [3] as const) test(`O${opt}: late ROM-address relocations update raw Integer/Float records`, () => {
	const source = "local assets<const> = require('assets')\nreturn assets.start+4,assets.start/2";
	const moduleSource = 'module<const>\nreturn {start=0}';
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source, 'entry.lua').chunk, [{ path: 'assets', source: moduleSource, chunk: parseLuaChunk(moduleSource, 'assets.lua').chunk, linkValues: new Map([['start', 0x7ffffffc]]) }], { entrySource: source, programDomain: 'system', optLevel: opt });
	const linked = linkSystemBlua32Image(encodeCompiledProgramObject(compiled), compiled.metadata, PSX_MACHINE_SPEC.ramBytes, []);
	for (const address of [0x7ffffffc, 0x1000000, 0xffffffff]) {
		applyBlua32LinkValues(linked, 'assets', new Map([['start', address]]));
		const { cpu } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) }); cpu.run(100000);
		const results = materializeCpuCompletionValues(cpu);
		assert.deepEqual(results, [v.valueInteger((address + 4) | 0), v.valueFloat(Math.fround(address | 0) / 2)]);
	}
});

for (const opt of [3] as const) for (const backend of [CpuExecutionBackend.Interpreter])
	test(`O${opt} backend ${backend}: source calls, captures, tables and loops consume compact values`, () => {
		const { results } = execute(functions, opt, backend);
		assert.deepEqual(results, [v.valueInteger(11), v.valueFloat(3), v.valueFloat(2 / 3), v.valueInteger(87), v.valueInteger(3)]);
	});

test('the first for variable is read-only, including assignments in a nested function', () => {
	for (const source of ['for i=1,3 do i=0 end', 'for i=1,3 do local function f() i=0 end end',
		'for k,v in pairs({}) do k=0 end']) assert.throws(() => compile(source, 0));
});

test('numeric for chooses its subtype at entry; only the integer loop stops on overflow', () => {
	const source = `local a,b=0,0
		for i=0x7ffffffe,0x7fffffff do a=a+1; if a==4 then break end end
		for i=16777216.0,16777218.0,1.0 do b=b+1; if b==4 then break end end
		local function first(start,stop,step) for i=start,stop,step do return i end end
		return a,b,first(1,'3',1),first('1',3,1),first(1,3,1.0)`;
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		assert.deepEqual(execute(source, 3, backend).results, [v.valueInteger(2), v.valueInteger(4), v.valueInteger(1), v.valueFloat(1), v.valueFloat(1)]);
	}
});

test('a faulting closed link expression is rejected, never encoded as a replacement Number', () => {
	const source = "local assets<const> = require('assets')\nreturn 1//assets.start";
	const moduleSource = 'module<const>\nreturn {start=1}';
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source, 'entry.lua').chunk, [{ path: 'assets', source: moduleSource, chunk: parseLuaChunk(moduleSource, 'assets.lua').chunk, linkValues: new Map([['start', 1]]) }], { entrySource: source, programDomain: 'system', optLevel: 0 });
	const linked = linkSystemBlua32Image(encodeCompiledProgramObject(compiled), compiled.metadata, PSX_MACHINE_SPEC.ramBytes, []);
	assert.throws(() => applyBlua32LinkValues(linked, 'assets', new Map([['start', 0]])), /Invalid numeric operation/);
});

test('constructor and assignment lists consume the adjusted Lua result tuple', () => {
	const source = readFileSync('tests/fixtures/lua_list_results.lua', 'utf8');
	for (const opt of [0, 3] as const) for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript])
		assert.deepEqual(execute(source, opt, backend).results, [v.valueBool(true)]);
});

test('a local that holds a machine builtin is a constant to the functions that use it', () => {
	const moduleSource = `local kind<const> = __bmsx_type
local alias = __bmsx_select
local function make() return function(v) return kind(v), alias('#', v, v) end end
return { make = make, same = kind == __bmsx_type }`;
	const source = "local kinds<const> = require('kinds')\nlocal f = kinds.make()\nlocal _, n = f(1)\nreturn f == kinds.make(), kinds.same, n";
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source, 'entry.lua').chunk, [{ path: 'kinds', source: moduleSource, chunk: parseLuaChunk(moduleSource, 'kinds.lua').chunk }], { entrySource: source, programDomain: 'system', optLevel: 3 });
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(linkTestSystemBlua32(compiled), backend);
		assert.equal(cpu.run(100000), RunResult.Halted);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [v.valueBool(true), v.valueBool(true), v.valueInteger(2)]);
	}
});

test('a system program cannot assign a machine builtin', () => {
	assert.throws(() => compile('__bmsx_type = nil', 0), /machine builtin/);
	assert.throws(() => compile('local function f() __bmsx_error = f end', 0), /machine builtin/);
});
