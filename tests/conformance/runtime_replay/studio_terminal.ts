import { StockThreadField, STOCK_CURRENT_THREAD_ADDRESS, STOCK_MONITOR_THREAD_ADDRESS } from '../../../toolchain/ts/firmware/stock_thread';
import { inputFocus } from '../../../ide/input/focus';
import { IO_SYS_STATUS, SYS_STATUS_SUPERVISOR_ACTIVE, SYS_STATUS_SUPERVISOR_RESUMABLE } from '../../../machine/ts/spec/bmsx/io';
import { check, type StudioFixture } from './studio_fixture';
import { reachNemesisTitle } from './studio_nemesis_navigation';
import { numberToHost } from '../../../machine/ts/machine/cpu/value';

/** Physical BIOS shell, real HID input and the ordinary scheduler on all renderers. */
export async function runStudioTerminal(test: StudioFixture) {
	const { ide, runtime, frame, until, cycles } = test;
	await until(() => cycles() > runtime.timing.cpuHz * 13, 'BIOS terminal: boot real cartridge');
	await reachNemesisTitle(test);
	test.harness.openLuaSource('title_screen.lua'); await frame();
	await test.runMenuCommand('pause');
	const media = ide.sources.currentBlua32Media;
	await test.runPaletteCommand('View: BIOS Terminal');
	const terminal = ide.editor.editorParts.activeGroup.model.activeTab;
	if (terminal.kind !== 'terminal') throw new Error('registered view opens the BIOS terminal');
	await until(() => (runtime.machine.memory.readIoU32(IO_SYS_STATUS) & SYS_STATUS_SUPERVISOR_RESUMABLE) !== 0,
		'BIOS terminal: physical supervisor entry');
	for (let index = 0; index < 20; index++) await frame();
	await test.click({ left: terminal.layout.left + 1, right: terminal.layout.left + 2,
		top: terminal.layout.top + 1, bottom: terminal.layout.top + 2 });
	check(inputFocus.target?.guestInput?.bounds === undefined && ide.editor.guestInputRecipient === null && ide.editor.terminal.active,
		'clicking terminal chrome releases guest input without closing the physical shell');
	await test.capture?.('bios-chrome-focused');
	await test.runPaletteCommand('View: BIOS Terminal');
	check(inputFocus.target?.guestInput?.bounds === terminal.frameBounds,
		'reopening the terminal focuses its existing shell through the registered command');
	await test.press('ShiftLeft', 'F1');
	await test.click(terminal.frameBounds);
	check(inputFocus.target?.guestInput?.bounds === terminal.frameBounds && ide.editor.guestInputRecipient !== null,
		'clicking the actual terminal scanout restores guest keyboard input');
	const command = async (text: string) => {
		// Hold both edges across guest samples, just like the native HID conformance runner.
		for (const char of text) {
			const code = char === ' ' ? 'Space' : char === '=' ? 'Equal' : char === '_' ? 'Minus'
				: /[0-9]/.test(char) ? `Digit${char}` : `Key${char.toUpperCase()}`;
			if (char === '_') test.setKey('ShiftLeft', true);
			test.setKey(code, true); await frame(); await frame();
			test.setKey(code, false); test.setKey('ShiftLeft', false); await frame(); await frame();
		}
		test.setKey('Enter', true); await frame(); await frame();
		test.setKey('Enter', false);
		for (let index = 0; index < 20; index++) await frame();
	};
	await command('help'); await test.capture?.('bios-help');
	await command('regs'); await test.capture?.('bios-registers');
	await command('lua bios_terminal_probe=42');
	check(numberToHost(ide.guest.global('bios_terminal_probe')) === 42, 'physical LUA command writes the cartridge global');
	check(ide.sources.currentBlua32Media === media,
		'BIOS commands leave the installed source image unchanged');
	await test.capture?.('bios-lua');
	await test.press('ShiftLeft', 'F1');
	await test.runPaletteCommand('View: Game');
	const suspended = cycles();
	for (let index = 0; index < 6; index++) await frame();
	check(cycles() === suspended && (runtime.machine.memory.readIoU32(IO_SYS_STATUS) & SYS_STATUS_SUPERVISOR_ACTIVE) !== 0,
		'leaving the terminal suspends, rather than unwinds, the physical shell');
	await test.clickTab(terminal.id);
	for (let index = 0; index < 5; index++) await frame();
	await command('lua bios_terminal_probe'); await test.capture?.('bios-reopened');
	const { memory, cpu } = runtime.machine;
	const monitor = memory.readRamRecordWord(STOCK_MONITOR_THREAD_ADDRESS);
	const resumer = memory.readRamRecordWord(monitor + StockThreadField.Resumer);
	check(resumer !== 0 && resumer !== monitor, 'the monitor retains its interrupted caller');
	await command('cont');
	await until(() => !ide.editor.terminal.active && test.tasks.ready, 'BIOS terminal: CONT returns to held cartridge');
	check(memory.readRamRecordWord(STOCK_CURRENT_THREAD_ADDRESS) === resumer
		&& cpu.pc === memory.readRamRecordWord(resumer + StockThreadField.Pc)
		&& cpu.backingAddress === memory.readRamRecordWord(resumer + StockThreadField.Backing)
		&& cpu.registerBase === memory.readRamRecordWord(resumer + StockThreadField.Basis),
		'CONT stops at the interrupted instruction on its restored register window');
	check((runtime.machine.memory.readIoU32(IO_SYS_STATUS) & SYS_STATUS_SUPERVISOR_ACTIVE) === 0
		&& !ide.debugger.plans.controlActive && test.execution.userPaused,
		'CONT leaves the physical supervisor without clearing independent host pause (the caller may still be an IRQ)');
	const held = cycles();
	ide.editor.editorParts.activeGroup.panes.activePane!.focus();
	await test.click({ left: terminal.layout.left + 1, right: terminal.layout.left + 2,
		top: terminal.layout.top + 1, bottom: terminal.layout.top + 2 });
	await test.clickTab(terminal.id);
	for (let index = 0; index < 6; index++) await frame();
	check(cycles() === held && !ide.editor.terminal.active && !ide.debugger.plans.controlActive,
		'focus restoration, background clicks and tab reselection admit no CPU work after CONT');
	await test.capture?.('bios-closed');
	await test.runPaletteCommand('View: BIOS Terminal');
	await until(() => (runtime.machine.memory.readIoU32(IO_SYS_STATUS) & SYS_STATUS_SUPERVISOR_RESUMABLE) !== 0,
		'BIOS terminal: explicit command reopens the closed view');
	for (let index = 0; index < 20; index++) await frame();
	await command('lua bios_terminal_probe');
	await command('cont');
	await until(() => !ide.editor.terminal.active && test.tasks.ready, 'BIOS terminal: second CONT returns to held cartridge');
	await test.runPaletteCommand('View: Game');
	const resource = { contextId: ide.sources.currentBlua32Media.cartridgeSlots[0]!.sourceContextId, path: 'cartlib/irq.lua' };
	const source = ide.sources.catalog.resolveLuaSource(resource)!.record.src;
	const line = source.split('\n').findIndex(text => text.includes('local pending = flags')) + 1;
	check(line > 0, 'frame admission: installed cartridge IRQ source exists');
	ide.debugger.breakpoints.toggle(resource, line);
	check(ide.debugger.breakpoints.bindings.pcs[1].size !== 0, 'frame admission: breakpoint bound to installed cartridge');
	const continued = ide.debuggerExecution.resume('continue', 'workbench');
	await until(() => continued.result !== undefined, 'frame admission: real cartridge IRQ source stop');
	check(ide.debugger.source.stop !== undefined, `frame admission: Continue reached source stop: ${JSON.stringify(continued.result)}`);
	const stop = ide.debugger.source.stop!;
	await test.runPaletteCommand('View: BIOS Terminal');
	await until(() => (runtime.machine.memory.readIoU32(IO_SYS_STATUS) & SYS_STATUS_SUPERVISOR_RESUMABLE) !== 0,
		'BIOS terminal: supervisor entry from a source stop');
	for (let index = 0; index < 20; index++) await frame();
	const interrupted = memory.readRamRecordWord(monitor + StockThreadField.Resumer);
	check(interrupted !== 0 && ide.debugger.source.stop === undefined,
		'physical admission retires the old source/frame context, rather than promising pinned evaluation semantics');
	const returnPc = memory.readRamRecordWord(interrupted + StockThreadField.Pc);
	const returnBasis = memory.readRamRecordWord(interrupted + StockThreadField.Basis);
	await command('cont');
	await until(() => !ide.editor.terminal.active && test.tasks.ready, 'BIOS terminal: hold the physical NMI return');
	check(memory.readRamRecordWord(STOCK_CURRENT_THREAD_ADDRESS) === interrupted
		&& cpu.pc === returnPc && cpu.registerBase === returnBasis
		&& cpu.backingAddress === memory.readRamRecordWord(interrupted + StockThreadField.Backing)
		&& ide.debugger.source.stop !== stop,
		'CONT holds the real NMI caller before execution, without resurrecting the retired breakpoint');
	return { renderer: 'shared', terminal: true };
}
