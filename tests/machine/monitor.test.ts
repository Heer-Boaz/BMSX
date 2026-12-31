import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CART_BUS_END, CART_ROM_BASE } from 'bmsx-spec/bmsx/memory_map';
import { BLUA32_DIAGNOSTIC_DIRECTORY_FILE_TABLE_OFFSET } from 'bmsx-spec/blua32/diagnostics';
import { parseCartHeader } from 'bmsx-spec/rompack/format';
import { afterTest } from '../helpers/test_cleanup';
import { ConsoleScript, consoleSession } from '../helpers/monitor_session';

// The BIOS monitor (docs/book1/bios-monitor.md) with the built BIOS and cart, typed at as a person types. What a case checks is the diagnostic output:
// what the BIOS prints and the monitor's own lines. The C++ machine must give the same bytes.

/** The part of a transcript after the line `marker`, which the session prints with `LUA print(...)`. */
function after(transcript: string, marker: string): string {
	const index = transcript.indexOf(`\n${marker}\n`);
	assert.notEqual(index, -1, `the transcript reaches ${marker}`);
	return transcript.slice(index + marker.length + 2);
}

test('a memory fault stops the cart in the monitor; MEM, FAULT and CONT', () => {
	const transcript = consoleSession('dist/memory_fault_manual.rom', new ConsoleScript().wait(150)
		.type('MEM 08010208 3').type('FAULT').type('FAULT CLEAR').type('FAULT').type('MEM 08010208 3').type('CONT', 60));
	const entry = after(transcript, 'CARTRIDGE READY');
	assert.match(entry, /^BMSX BIOS MONITOR\nEXCEPTION DBE {2}DATA BUS ERROR\nCAUSE {3}0000001C\nEPC {5}([0-9A-F]{8})\n/, 'the fault, its cause and EPC');
	assert.match(entry, /\nentry\.lua:7:23\n/, 'the source position of the load');
	const [report] = /EXCEPTION DBE[^]*?entry\.lua:7:23\n/.exec(entry)!;
	const words = '08010208: 00000001 01000000 00000801\n';
	// MEM shows CODE, ADDR and ACCESS; FAULT shows the report, which FAULT CLEAR deletes
	// without touching the bus-fault registers; CONT retries the load, which faults again.
	assert.equal(entry.slice(entry.indexOf(report) + report.length), words + report + words + 'BMSX BIOS MONITOR\n' + report);
});

test('a frame repaired with LUA --FRAME continues past the fault', () => {
	// `source` is in register 0 of the faulting frame. Point it at the bus-fault CODE and ADDR words.
	const transcript = consoleSession('dist/memory_recovery_manual.rom', new ConsoleScript().wait(150)
		.type('FRAMES').type('LUA --FRAME 0x00000000 return reg(0)').type('LUA --FRAME 0x00000000 setreg(0, 0x08010208)').type('CONT', 60));
	const entry = after(transcript, 'CARTRIDGE READY');
	assert.match(entry, /\ncart\.lua:21:16\n/);
	assert.match(entry, /\n0x00000000 [0-9A-F]{8} ([0-9A-F]{8}) [0-9A-F]{8} [0-9A-F]{8}\n16777216\n/, 'FRAMES lists the faulting frame; reg(0) holds 01000000H');
	assert.ok(entry.endsWith('RECOVERED\nWORDS 00000001 01000000\nFAULT 00000001 -> 00000000\n'), 'the program continues at EPC with the repaired register');
});

test('a bus fault in LUA can be repaired before continuing the cart', () => {
	const cart = 'dist/monitor_test.rom';
	const script = new ConsoleScript().wait(150).request()
		.type('LUA local p: *word = 0x01000000; return *p').type('FRAMES');
	// Use the frame the monitor lists at EPC, not a fixed depth of the BIOS call chain.
	const [, , index] = /EPC +([0-9A-F]{8})\n[^]*?INDEX[^\n]*\n(0x[0-9A-F]{8}) [0-9A-F]{8} \1 /.exec(consoleSession(cart, script))!;
	const transcript = consoleSession(cart, script.type(`LUA --FRAME ${index} setreg(0, 0x08010208)`)
		.type('CONT').type('FRAMES').type('LUA resumed="RESUMED"').type('CONT'));
	assert.match(transcript, /EXCEPTION DBE [^]*\n1\nINDEX[^\n]*\n0x00000000 1[0-9A-F]{7} [^\n]*\nRESUMED\n$/);
});

test('a second bus fault during source lookup stops at DOUBLE FAULT', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-double-fault-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const cart = await readFile('dist/memory_fault_manual.rom');
	// The first unmapped load is in the cart. Only the BIOS report reads this file table.
	const map = parseCartHeader(cart).blua32DiagnosticDirectoryOffset;
	cart.writeUInt32LE(CART_BUS_END - CART_ROM_BASE - map, map + BLUA32_DIAGNOSTIC_DIRECTORY_FILE_TABLE_OFFSET);
	const path = join(directory, 'fault.rom');
	await writeFile(path, cart);
	assert.equal(after(consoleSession(path, new ConsoleScript().wait(150).type('FAULT')), 'CARTRIDGE READY'), 'DOUBLE FAULT\n');
});

test('a Lua fault shows its message and source position', () => {
	const entry = after(consoleSession('dist/monitor_fault_probe.rom', new ConsoleScript().wait(150)), 'MONITOR FAULT PROBE BOOTED');
	assert.match(entry, /^BMSX BIOS MONITOR\nEXCEPTION TRAP {2}LUA RUNTIME FAULT\n/);
	assert.match(entry, /\nLUA {5}00000001 Attempted to call a non-function value\.\n/);
	assert.match(entry, /\nentry\.lua:8:3\n/);
});

test('the request line opens the monitor on a running cart; commands, Lua, the pager, leaving and REBOOT', () => {
	const script = new ConsoleScript().wait(150).request()
		.type('LUA print("COMMANDS")').type('HELP').type('HELP MEM').type('NOPE')
		.type('LUA print("LUA")')
		.type('LUA --SESSION counter=40;return counter,nil,false').type('LUA --SESSION counter').type('LUA counter').type('LUA return resumed')
		.type('LUA fn=function()return 7,nil,false end').type('LUA fn()').type('LUA return select("#",fn())')
		.type('LUA error("boom")').type('LUA local x=;').type('LUA Value=1').type('LUA 2*21')
		.type('LUA print("FRAMES")').type('FRAMES').type('LUA --FRAME 0x00000000 return reg(0)==nil').type('LUA --FRAME 0x00000999 return 1')
		.type('LUA print("PAGER")').type('MEM 08000000 400', 40).key('KeyQ').type('LUA print("QUIT")')
		.type('LUA resumed="RESUMED"').request().wait(20)
		.request().type('REBOOT', 200);
	const transcript = consoleSession('dist/monitor_test.rom', script);
	assert.match(transcript, /\nCARTRIDGE READY\nMONITOR TEST RUNNING\nBMSX BIOS MONITOR\nCOMMANDS\n/, 'the request line stops the running cart in the monitor');

	const commands = after(transcript, 'COMMANDS');
	for (const command of ['CLS', 'CONT', 'FAULT', 'FRAMES', 'HELP', 'LUA', 'MEM', 'REBOOT', 'REGS']) assert.match(commands, new RegExp(`\\n${command} +[A-Z]`), `HELP lists ${command}`);
	assert.match(commands, /\nUSAGE: MEM <HEX ADDRESS> \[WORDS\]\nREAD MEMORY WORDS\nUNKNOWN COMMAND\nLUA\n/);

	// A session has its own globals; without --SESSION the chunk sees the cart's. A chunk that
	// ends without return has no results; an error or a refused chunk leaves the monitor running.
	const lua = after(transcript, 'LUA');
	assert.match(lua, /^40\tnil\tfalse\n40\nnil\nfalse\n7\tnil\tfalse\n3\nboom\n\[load:[^\n]*\n[^\n]*upper-case identifiers are not allowed[^\n]*\n42\nFRAMES\n/);

	const frames = after(transcript, 'FRAMES');
	assert.match(frames, /^INDEX[^\n]*\n0x00000000 [0-9A-F]{8} [0-9A-F]{8} [0-9A-F]{8} [0-9A-F]{8}\n(?:0x[0-9A-F]{8}[^\n]*\n)*false\nUSAGE: LUA [^\n]*\nPAGER\n/);

	// A page of output waits; Q ends it and the next command runs.
	const pager = after(transcript, 'PAGER').split('QUIT\n')[0];
	const rows = pager.split('\n').filter(line => /^080[0-9A-F]{5}: /.test(line)).length;
	assert.ok(rows > 0 && rows < 100, `the pager stops after a page (${rows} of 100 rows)`);

	// The second request leaves the monitor: the cart runs on and prints what LUA gave it.
	// The third opens it again; REBOOT starts the console from the boot screen.
	assert.match(after(transcript, 'QUIT'), /^RESUMED\nBMSX BIOS MONITOR\nBMSX SYSTEM ROM\n[^]*CARTRIDGE READY\nMONITOR TEST RUNNING\n$/);
});

test('the monitor capitalizes code on screen, not strings, comments or output', () => {
	const prefix = 'LUA --SESSION PRINT';
	const literal = prefix + ' MiXeD MIXED';
	const command = `lua --session print("${literal}") -- MiXeD`;
	const script = new ConsoleScript().wait(150).request().type('cls').type(command);
	const transcript = consoleSession('dist/monitor_test.rom', script, vram => {
		// Compare the prompt line with the literal printed just below it, in 4x6 terminal cells.
		const cells = (row: number, column: number, count: number) => Array.from({ length: 6 }, (_, y) => {
			const start = ((720 + row * 6 + y) * 1024 + 704 + column * 4) * 2;
			return vram.subarray(start, start + count * 4 * 2);
		});
		const input = '> ' + command;
		assert.deepEqual(cells(0, 2, prefix.length), cells(1, 0, prefix.length));
		assert.deepEqual(cells(0, input.indexOf('"') + 1, literal.length), cells(1, 0, literal.length));
		const mixed = cells(1, literal.indexOf('MiXeD'), 5);
		assert.notDeepEqual(mixed, cells(1, literal.indexOf('MIXED'), 5));
		assert.deepEqual(cells(0, input.lastIndexOf('MiXeD'), 5), mixed);
	});
	assert.ok(transcript.endsWith(literal + '\n'));
});

test('the boot tune leaves the voices as reset left them', () => {
	// The cart starts every voice with the words a plain sound needs: each is at full level and at its own pitch.
	const transcript = consoleSession('dist/monitor_test.rom', new ConsoleScript().wait(150).request().type('LUA boot_tune_left'));
	assert.equal(after(transcript, 'BMSX BIOS MONITOR'), 'LEVEL 00000000 PITCH 00000000 LATE 0 DROPPED 0\n');
});

test('the test screen gives the same results in TypeScript and C++, and boots the cart on Enter', () => {
	// Tab opens it during the countdown; it runs every test once and Tab then repeats the sound.
	const script = new ConsoleScript().wait(10).key('Tab', 160).key('Tab', 60).key('Enter', 60);
	const transcript = consoleSession('dist/monitor_test.rom', script);
	const results = [...after(transcript, 'TEST SCREEN').matchAll(/^([A-Z]+) ([0-9A-F]{8}H)$/gm)].map(([, name, value]) => [name, value] as const);
	const tests = new Map(results);
	assert.deepEqual([...tests.keys()].sort(), ['BLENDING', 'FLOAT', 'INTEGER', 'LINES', 'PITCH', 'RECTANGLE', 'REVERB', 'SHADING', 'TEXTURE', 'VOICES']);
	assert.equal(results.length, tests.size + 3, 'the sound ran twice');
	assert.ok(results.every(([name, value]) => tests.get(name) === value), 'the second run gives the same results');
	assert.equal(new Set(tests.values()).size, tests.size, 'every test has its own result');
	assert.match(transcript, /\nMONITOR TEST RUNNING\n$/);
});
