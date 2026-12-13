import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hidKeyUsageForCode } from '../../../hosts/common/input/hid_keys';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';
import { runTerminalFixture } from './ts_runner';
import { readLE32, writeLE32 } from '../../../machine/ts/common/endian';
import { parseCartHeader } from '../../../machine/ts/rompack/format';
import { BLUA32_CONSTANT_TAG_OFFSET, BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET } from '../../../machine/ts/spec/blua32/image_format';
import { ValueTag } from '../../../machine/ts/spec/blua32/value';
import { CART_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';

function run(command: string, args: string[]): string {
	const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
	assert.equal(result.error, undefined);
	assert.equal(result.status, 0, `${command} ${args.join(' ')} (${result.signal ?? result.status})\n${result.stdout}\n${result.stderr}`);
	return result.stdout;
}
run('npm', ['run', 'build:bios', '--', '--debug']);
run('npm', ['run', 'build:cart', '--', 'edit_restart_test', '--debug']);
const nativeRunner = nativeConformanceRunner('bmsx_terminal_conformance_runner', { parallel: '2' });
const directory = mkdtempSync(join(tmpdir(), 'bmsx-terminal-parity-'));
const events = ['200 0 0 0', '2 0 0 1', '20 0 0 0'];
const commands = [
	'lua print("TERMINAL-BEGIN")',
	'lua 1+2',
	'lua counter=40;return counter,nil,false',
	'lua counter=counter+2;return counter',
	'lua local n=7;fn=function(x)return n+x end',
	'lua fn(5)',
	'lua Value=100;return Value,counter',
	'lua return "MiXeD",counter',
	'lua local transient=9;return transient',
	'lua transient',
	'lua counter=43;print("before error");error("terminal error")',
	'lua counter',
	'lua load("return counter+1")()',
	'lua local x=;',
	'lua print("GLOBALS-BEGIN")',
	'lua getglobal("edit_restart_new_game_count")',
	'lua setglobal("edit_restart_new_game_count",40)',
	'lua getglobal("new_game")();return getglobal("edit_restart_new_game_count")',
	'lua edit_restart_new_game_count',
	'lua object=table.pack(12);setglobal("shared",object)',
	'lua local live=getglobal("shared");live.x=23;return object.x',
	'lua setglobal("fresh",false);return getglobal("fresh")',
	'lua setglobal("fresh");return getglobal("fresh")',
	'lua setglobal("fresh",42);error("global error")',
	'lua getglobal("fresh")',
	'lua getglobal(3)',
	'lua setglobal(false,1)',
	'lua print("CART-BEGIN")',
	'lua counter',
	'lua edit_restart_new_game_count',
	'lua edit_restart_new_game_count=50;return edit_restart_new_game_count',
	'lua new_game();return edit_restart_new_game_count',
	'lua counter=80;return counter',
	'lua --session counter',
	'lua load("return counter+1")()',
	'lua local counter=7;return counter',
	'lua counter',
	'lua native_fn=function(x)return counter+x end',
	'lua native_fn(5)',
	'lua counter=90;return native_fn(5)',
	'lua counter=91;error("cart error")',
	'lua counter',
	'lua print("TUPLES-BEGIN")',
	'lua fn=function()return 7,nil,false,9,nil end',
	'lua fn()',
	'lua return 1,fn()',
	'lua return (fn())',
	'lua return select("#",fn())',
	'lua return select("#",1,fn())',
	'lua return pcall(fn)',
	'lua local x=table.pack(select(2,7));return x.n',
	'lua return string.find("abcd","bc")',
	'lua print("FRAMES-BEGIN")',
	'frames',
	'lua local name="frame";return load("return &name")==nil,name',
	'lua --frame 0 0 vblank_count=37;return vblank_count,nil,false',
	'lua --frame 0 0 vblank_count=38;error("frame error")',
	'lua --frame 0 0 return vblank_count',
	'lua --frame 0 999 return vblank_count',
	'lua --frame 999 0 return 999',
	'lua print("TERMINAL-END")',
];
// Earlier cases exercise the explicitly isolated session; the same physical
// monitor also exercises implicit globals without adding a host evaluator.
for (let index = 0; index < commands.indexOf('lua print("GLOBALS-BEGIN")'); index++) {
	commands[index] = commands[index].replace('lua ', 'lua --session ');
}
commands[commands.indexOf('lua edit_restart_new_game_count')] = 'lua --session edit_restart_new_game_count';
const punctuation: Record<string, [string, boolean]> = {
	' ': ['Space', false], '(': ['Digit9', true], ')': ['Digit0', true],
	'"': ['Quote', true], '=': ['Equal', false], '+': ['Equal', true],
	'#': ['Digit3', true], '&': ['Digit7', true],
	'-': ['Minus', false], '_': ['Minus', true], '.': ['Period', false], ';': ['Semicolon', false], ',': ['Comma', false],
};
for (const command of commands) {
	assert.ok(command.length <= 76, 'physical BIOS input capacity');
	for (const character of command) {
		let code: string, shifted: boolean;
		if (/[a-zA-Z]/.test(character)) { code = `Key${character.toUpperCase()}`; shifted = character === character.toUpperCase(); }
		else if (/[0-9]/.test(character)) { code = `Digit${character}`; shifted = false; }
		else [code, shifted] = punctuation[character];
		events.push(`2 ${hidKeyUsageForCode(code)} ${shifted ? 1 : 0} 0`, '2 0 0 0');
	}
	events.push(`2 ${hidKeyUsageForCode('Enter')} 0 0`, '20 0 0 0');
}
const input = join(directory, 'input.txt');
const inputText = events.join('\n');
writeFileSync(input, inputText);
try {
	const bios = 'dist/system/bmsx-bios.debug.rom', cart = 'dist/edit_restart_test.debug.rom';
	const ts = runTerminalFixture(readFileSync(bios), readFileSync(cart), inputText);
	writeFileSync(join(directory, 'typescript.txt'), ts);
	const cpp = run(nativeRunner, [bios, cart, input]);
	writeFileSync(join(directory, 'cpp.txt'), cpp);
	assert.equal(cpp, ts, 'same physical HID input must produce byte-identical firmware Terminal output');
	assert.match(ts.slice(0, ts.indexOf('TERMINAL-BEGIN\n')), /\nCARTRIDGE READY\n/, 'the BIOS boots a valid cart');
	// Reset's cart validation reaches the boot screen: a malformed constant
	// names its check and record on both machines, and nothing boots.
	const cartBytes = readFileSync(cart);
	const constants = readLE32(cartBytes, parseCartHeader(cartBytes).blua32ImageOffset + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET);
	writeLE32(cartBytes, constants - CART_ROM_BASE + BLUA32_CONSTANT_TAG_OFFSET, ValueTag.Table);
	const malformed = join(directory, 'malformed.rom'), bootInput = join(directory, 'boot.txt');
	const bootEvents = '100 0 0 0\n2 0 0 1\n20 0 0 0';
	writeFileSync(malformed, cartBytes);
	writeFileSync(bootInput, bootEvents);
	const verdict = runTerminalFixture(readFileSync(bios), cartBytes, bootEvents);
	assert.equal(run(nativeRunner, [bios, malformed, bootInput]), verdict, 'both machines show the same boot verdict');
	assert.match(verdict, new RegExp(`\\nCARTRIDGE NOT BOOTABLE\\nCONSTANT FAULT AT 0x${constants.toString(16).toUpperCase().padStart(8, '0')}\\n`));
	assert.doesNotMatch(verdict, /CARTRIDGE READY/);
	const result = ts.slice(ts.indexOf('TERMINAL-BEGIN\n'));
	// A chunk that falls through without return, and print, have no results and print nothing.
	assert.match(result, /^TERMINAL-BEGIN\n3\n40\tnil\tfalse\n42\n12\n/);
	assert.match(result, /upper-case identifiers are not allowed/, 'Shift reaches the case-sensitive firmware compiler');
	assert.match(result, /\nMiXeD\t42\n9\nnil\nbefore error\nterminal error\n43\n44\n/);
	assert.match(result, /\[load:/, 'syntax errors are protected by the shared firmware loader');
	// setglobal has no results; expression evaluation must not manufacture nil.
	assert.match(result, /GLOBALS-BEGIN\n1\n41\nnil\n23\nfalse\nnil\nglobal error\n42\nInvalid argument\.\nInvalid argument\.\n/);
	assert.match(result, /CART-BEGIN\nnil\n41\n50\n51\n80\n43\n81\n7\n80\n85\n95\ncart error\n91\n/);
	assert.match(result, /TUPLES-BEGIN\n7\tnil\tfalse\t9\tnil\n1\t7\tnil\tfalse\t9\tnil\n7\n5\n6\ntrue\t7\tnil\tfalse\t9\tnil\n0\n2\t3\n/);
	assert.match(result, /INDEX    FUNCTION PC \(HEX\)/);
	assert.match(result, /  DEPTH [0-9A-F]{8} .+/, 'FRAMES exposes selectable active source scopes');
	assert.match(result, /\ntrue\tframe\n37\tnil\tfalse/, 'the BIOS rejects address-of on a loaded local and returns the string unchanged');
	assert.match(result, /37\tnil\tfalse\nframe error\n38\nFrame source scope is unavailable/, 'selected native frame writes and pre-error side effects are real');
	assert.ok(result.endsWith('TERMINAL-END\n'), 'syntax error does not kill the physical monitor');
	console.log('TERMINAL-PARITY:PASS (real BIOS monitor, HID input, TypeScript and native C++)');
	rmSync(directory, { recursive: true });
} catch (error) { console.error(`Evidence retained: ${directory}`); throw error; }
