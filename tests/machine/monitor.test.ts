import test from 'node:test';
import assert from 'node:assert/strict';
import { ConsoleScript, consoleSession } from '../helpers/monitor_session';

// The BIOS monitor (docs/book1/bios-monitor.md) on the debug BIOS build, with the debug
// build of a cart, typed at as a person types. What a case checks is the diagnostic output:
// what the BIOS prints and the monitor's own lines. The C++ machine must give the same bytes.

/** The part of a transcript after the line `marker`, which the session prints with `LUA print(...)`. */
function after(transcript: string, marker: string): string {
	const index = transcript.indexOf(`\n${marker}\n`);
	assert.notEqual(index, -1, `the transcript reaches ${marker}`);
	return transcript.slice(index + marker.length + 2);
}

test('a memory fault stops the cart in the monitor; MEM, FAULT and CONT', () => {
	const transcript = consoleSession('memory_fault_manual', new ConsoleScript().wait(150)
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
	const transcript = consoleSession('memory_recovery_manual', new ConsoleScript().wait(150)
		.type('FRAMES').type('LUA --FRAME 0x00000000 return reg(0)').type('LUA --FRAME 0x00000000 setreg(0, 0x08010208)').type('CONT', 60));
	const entry = after(transcript, 'CARTRIDGE READY');
	assert.match(entry, /\ncart\.lua:21:16\n/);
	assert.match(entry, /\n0x00000000 [0-9A-F]{8} ([0-9A-F]{8}) [0-9A-F]{8} [0-9A-F]{8}\n16777216\n/, 'FRAMES lists the faulting frame; reg(0) holds 01000000H');
	assert.ok(entry.endsWith('RECOVERED\nWORDS 00000001 01000000\nFAULT 00000001 -> 00000000\n'), 'the program continues at EPC with the repaired register');
});

test('a Lua fault shows its message and source position', () => {
	const entry = after(consoleSession('monitor_fault_probe', new ConsoleScript().wait(150)), 'MONITOR FAULT PROBE BOOTED');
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
	const transcript = consoleSession('monitor_test', script);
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
	assert.match(after(transcript, 'QUIT'), /^RESUMED\nBMSX BIOS MONITOR\nBMSX SYSTEM ROM\n[^]*\nCARTRIDGE READY\nMONITOR TEST RUNNING\n$/);
});

test('the monitor capitalizes code on screen, not strings, comments or output', () => {
	const prefix = 'LUA --SESSION PRINT';
	const literal = prefix + ' MiXeD MIXED';
	const command = `lua --session print("${literal}") -- MiXeD`;
	const script = new ConsoleScript().wait(150).request().type('cls').type(command);
	const transcript = consoleSession('monitor_test', script, vram => {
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
