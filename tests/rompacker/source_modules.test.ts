import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { LuaCompileError } from '../../toolchain/ts/lua/errors';
import { buildRomAssetEntries } from '../../toolchain/ts/rompack/asset_entries';
import { parseBlua32SourceModules } from '../../toolchain/ts/rompack/blua32_image_builder';
import { romLuaSources } from '../../toolchain/ts/rompack/assets';

for (const optLevel of [3] as const) test(`Build sources recompile without persisted syntax at O${optLevel}`, () => {
	const source = 'module<entry>\r\n-- é😀\r\nlocal function f(n) return n + 2 end\r\nreturn f(3)';
	const assets = [
		{ resid: 'entry', type: 'lua' as const, program_module: true, source_path: 'entry.lua', buffer: Buffer.from(source) },
		// An unfinished source-only file must not enter the ordinary compilation.
		{ resid: 'test', type: 'lua' as const, program_module: false, source_path: 'test.lua', buffer: Buffer.from('return (') },
	];
	const modules = parseBlua32SourceModules(romLuaSources(buildRomAssetEntries(assets, true)));
	assert.equal(modules.length, 1);
	const module = modules[0];
	assert.equal(module.source, source);
	assert.equal(module.path, 'entry');
	assert.equal(module.displayPath, 'entry.lua');
	const options = { entrySource: source, optLevel };
	assert.deepEqual(compileLuaChunkToProgram(module.chunk, [], options),
		compileLuaChunkToProgram(parseLuaChunk(source, 'entry').chunk, [], options));
});

test('program source syntax errors name the module the build maps to its authored file', () => {
	assert.throws(() => parseBlua32SourceModules([{
		path: 'nested/broken', displayPath: 'nested/broken.lua', source: 'module<entry>\nreturn (',
	}]), (error: unknown) => error instanceof LuaCompileError
		&& error.diagnostics.map(({ code, range }) => [code, range.path, range.start.line]).join() === 'syntax,nested/broken,2');
});

test('empty sources remain outside physical assets', () => {
	const modules = parseBlua32SourceModules(romLuaSources(buildRomAssetEntries([
		{ resid: 'empty', type: 'lua', program_module: true, source_path: 'empty.lua', buffer: new Uint8Array(0) },
		{ resid: 'other', type: 'bin', buffer: new Uint8Array([0xff, 0xfe, 0xfd]) },
	], true)));
	assert.equal(modules.length, 1);
	assert.equal(modules[0].source, '');
	assert.equal(modules[0].chunk.body.length, 0);
});
