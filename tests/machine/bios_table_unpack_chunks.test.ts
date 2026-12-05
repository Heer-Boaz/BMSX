import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueTag, ValueTag } from '../../machine/ts/machine/cpu/value';
import { createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { readFileSync } from 'node:fs';
import { runGuestToHalt } from '../helpers/cpu_test_harness';

for (const optLevel of [3] as const) {
	test('BIOS table.copy duplicates own entries without following metatables', () => {
		const { cpu } = createCartlibProgramHarness(`
local function verify()
 local shared<const> = {name='shared'}
 local source<const> = {11,nil,33,[shared]=false,tag=shared,gone=99}
 source.gone = nil
 setmetatable(source, {__index=function() error('copy called __index') end})
 local copy<const> = table.copy(source)
 assert(copy ~= source and getmetatable(copy) == nil)
 assert(copy[1] == 11 and copy[2] == nil and copy[3] == 33)
 assert(copy[shared] == false and copy.tag == shared and copy.gone == nil)
 copy[1] = 22
 source.tag = 17
 assert(source[1] == 11 and copy.tag == shared)
 local count = 0
 for key,value in pairs(copy) do count = count + 1 end
 assert(count == 4)
 local empty<const> = table.copy({})
 assert(next(empty) == nil)
 assert(select('#',table.copy(source)) == 1)
 assert(not pcall(table.copy) and not pcall(table.copy,17))
end
observed_ok,observed_error=pcall(verify)
`, {optLevel});
		assert.equal(cpu.runUntilDepth(0, 20_000_000), RunResult.Halted);
		assert.equal(valueTag(cpu.getGlobalByKey(cpu.stringPool.intern('observed_ok'))), ValueTag.True);
	});
	test('Lua lists, numeric select and print preserve their results and errors', () => {
		const { cpu } = createCartlibProgramHarness(readFileSync('tests/fixtures/lua_library_contracts.lua', 'utf8'), {optLevel});
		runGuestToHalt(cpu, 20_000_000);
	});
	test('table.pack and list constructors preserve a large unpack with holes', () => {
		const { cpu } = createCartlibProgramHarness(`
local source = {}
for i=1,1024 do if i % 7 ~= 0 then source[i]=i end end
local values = table.pack(table.unpack(source,1,1024))
assert(values.n == 1024)
local grown = {keep=source, 'prefix', table.unpack(source,1,1024)}
assert(grown.keep == source and grown[1] == 'prefix')
for i=1,1024 do
 assert(values[i] == source[i] and grown[i+1] == source[i])
end
`, {optLevel});
		runGuestToHalt(cpu, 20_000_000);
	});

	test(`BIOS mapped byte spans preserve raw bytes and stop at the supplied length (O${optLevel})`, () => {
		const {cpu} = createCartlibProgramHarness(`
rodata text: u8[8] = {0x41,0xc3,0xa9,0,0xf0,0x9f,0x99,0x82}
rodata overlong: u8[2] = {0xc0,0xaf}
rodata surrogate: u8[3] = {0xed,0xa0,0x80}
bss long_ascii: u8[257]
local value<const> = string.from_bytes(text,8)
assert(#value==8 and string.byte(value,1)==65 and string.byte(value,2)==195
 and string.byte(value,4)==0 and string.byte(value,8)==130, 'binary bytes')
assert(string.from_bytes(text,0)=='', 'zero-byte span')
assert(string.from_bytes(text+1,1)==string.char(195), 'no continuation read beyond supplied span')
assert(string.from_bytes(overlong,2)==string.char(192,175), 'retain noncanonical bytes')
assert(string.from_bytes(surrogate,3)==string.char(237,160,128), 'retain even invalid UTF-8')
assert(utf8.char(65,233,0,0x1f642)==value, 'Unicode encoding is explicit')
local raw<const> = '\\xff\\xc0\\x80\\x00'
assert(raw==string.char(255,192,128,0), 'ROM literals retain arbitrary bytes')
assert(#'é'==2 and '\\xc3\\xa9'=='é' and '\\xe9'~='é', 'only source text is encoded as UTF-8')
local chunk<const> = assert(load([[return '\\255\\192\\128\\000']]))
assert(chunk()==raw, 'the firmware lexer reads the same bytes')
local letters<const> = {}
for code=0,255 do letters[code+1]=string.char(code) end
local all<const> = table.concat(letters)
assert(#all==256)
for code=0,255 do assert(string.byte(all,code+1)==code) end
for i=0,256 do long_ascii[i]=65 end
local long<const> = string.from_bytes(long_ascii,257)
assert(#long==257 and string.byte(long,1)==65 and string.byte(long,256)==65 and string.byte(long,257)==65,
 'chunk boundary')
`, {optLevel});
		assert.equal(cpu.runUntilDepth(0, 20_000_000), RunResult.Halted);
		assert.equal(cpu.captureRuntimeState().hardHalted, false);
		assert.equal(cpu.getFrameDepth(), 0);
	});
}
