import { valueInteger } from '../../machine/ts/machine/cpu/values/value';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { readLE32 } from '../../machine/ts/common/endian';
import { LuaLexer } from '../../toolchain/ts/lua/syntax/lexer';
import { LuaParser } from '../../toolchain/ts/lua/syntax/parser';
import { compileLuaChunkToProgram, encodeCompiledProgramObject, type CompiledSystemProgram } from '../../toolchain/ts/lua/compiler';
import type { OptimizationLevel } from '../../toolchain/ts/lua/compiler/optimizer';
import { runCompiledTestSystem } from '../helpers/blua32';
import { materializeCpuCompletionValues } from '../helpers/cpu_test_harness';

const SIN_TURN32_PATH = 'math/sin';

const buildExpectedSineQuarter = (): number[] => {
	const out: number[] = [];
	for (let index = 0; index <= 256; index += 1) {
		out.push(Math.trunc(Math.sin((Math.PI * index) / 512) * 65536));
	}
	return out;
};

function parseSource(source: string, path: string) {
	const lexer = new LuaLexer(source, path);
	const parser = new LuaParser(lexer.scanTokens(), path, source);
	return parser.parseChunk();
}

function compileWithModule(entrySource: string, modulePath: string, moduleSource: string, optLevel: OptimizationLevel = 0): CompiledSystemProgram {
	return compileLuaChunkToProgram(
		parseSource(entrySource, 'entry.lua'),
		[{ path: modulePath, chunk: parseSource(moduleSource, `${modulePath}.lua`), source: moduleSource }],
		{ entrySource, optLevel, programDomain: 'system' },
	);
}

function runColdCompiled(compiled: CompiledSystemProgram) {
	const cpu = runCompiledTestSystem(compiled, 100000);
	return materializeCpuCompletionValues(cpu);
}

test('sin_turn32 is a const module function backed by visible rodata', () => {
	const moduleSource = readFileSync('machine/bios/math/sin.lua', 'utf8');
	const entrySource = `
local s0<const> = require("${SIN_TURN32_PATH}")(0)
local s90<const> = require("${SIN_TURN32_PATH}")(1073741824)
local s180<const> = require("${SIN_TURN32_PATH}")(0x80000000)
local s270<const> = require("${SIN_TURN32_PATH}")(0xc0000000)
local s360<const> = require("${SIN_TURN32_PATH}")(0xffffffff + 1)
local s45<const> = require("${SIN_TURN32_PATH}")(536870912)
local sn45<const> = require("${SIN_TURN32_PATH}")(-536870912)
return s0, s90, s180, s270, s360, s45, sn45
`;
	const compiled = compileWithModule(entrySource, SIN_TURN32_PATH, moduleSource);
	const image = encodeCompiledProgramObject(compiled);
	assert.deepEqual(image.sections.rodata.symbols, [{
		name: 'module:math/sin/rodata:sin_quarter_lut',
		offset: 0,
		byteCount: 257 * 4,
		alignment: 4,
	}]);
	const expectedQuarter = buildExpectedSineQuarter();
	assert.equal(image.sections.rodata.bytes.byteLength, expectedQuarter.length * 4);
	for (let index = 0; index < expectedQuarter.length; index += 1) {
		assert.equal(readLE32(image.sections.rodata.bytes, index * 4), expectedQuarter[index] >>> 0);
	}
	assert.deepEqual(runColdCompiled(compiled), [
		0,
		65536,
		0,
		-65536,
		0,
		46340,
		-46340,
	].map(valueInteger));
});

test('sin_turn32 rodata relocations survive O3 constant folding', () => {
	const moduleSource = readFileSync('machine/bios/math/sin.lua', 'utf8');
	const entrySource = `
return require("${SIN_TURN32_PATH}")(0)
`;
	const compiled = compileWithModule(entrySource, SIN_TURN32_PATH, moduleSource, 3);
	assert.deepEqual(runColdCompiled(compiled), [valueInteger(0)]);
});


