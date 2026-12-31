#!/usr/bin/env node
import * as fs from 'node:fs/promises';

import { runHostFrame } from '../../common/host_frame';
import { executeHostUpdate } from '../../common/machine_step';
import { RemoteInput } from '../../common/input/remote_input';
import { HostControlSession } from './control_session';
import { bootHeadlessMachine, createHeadlessFrames, createHeadlessMachine, headlessControlCaptureDirectory, playHeadless,
	playHeadlessTimeline, serveHeadlessControl, type HeadlessFrame } from './host';
import { HEADLESS_DEFAULT_FRAME_INTERVAL_MS } from './frame_loop';
import { HEADLESS_OPTIONS_HELP, parseHeadlessOptions } from './options';

declare const BMSX_BOOTROM_TARGET: 'cli' | 'headless';

async function main(): Promise<void> {
	const options = parseHeadlessOptions(process.argv.slice(2), HEADLESS_DEFAULT_FRAME_INTERVAL_MS);
	if (options === 'help') {
		console.log(`Run a BMSX ROM in a Node host.\n\nUsage: node <bundle>.js [options] [romFolder]\n\nOptions:\n${HEADLESS_OPTIONS_HELP}`);
		return;
	}
	console.log(`[${BMSX_BOOTROM_TARGET}] Loading ROM: ${options.romPath}`);
	console.log(`[${BMSX_BOOTROM_TARGET}] Loading system ROM: ${options.systemRomPath}`);
	const [systemRom, cartridgeRom] = await Promise.all([fs.readFile(options.systemRomPath), fs.readFile(options.romPath)]);
	const { clock, frames, stepped } = createHeadlessFrames(options.mode, options.frameIntervalMs, BMSX_BOOTROM_TARGET === 'cli');
	const machine = createHeadlessMachine(systemRom, cartridgeRom, clock, true);
	bootHeadlessMachine(machine);
	const frame: HeadlessFrame = currentTime => runHostFrame(machine.frameSession, machine.runtime, machine.presenter, machine.input,
		machine.audioOutput, machine.systemOutput, machine.logOutput, machine.presentation, machine.hostOverlayMenu, executeHostUpdate, currentTime);
	switch (options.mode.kind) {
		case 'plain':
			await playHeadless(machine, clock, frames, options.ttlMs, frame);
			return;
		case 'timeline':
			await playHeadlessTimeline(machine, clock, frames, options, options.mode.path, frame);
			return;
		case 'control': {
			const captureDirectory = await headlessControlCaptureDirectory();
			const control = new HostControlSession(new RemoteInput(machine.input, clock), machine.videoBackend, captureDirectory, undefined);
			await serveHeadlessControl(machine, clock, frames, stepped, options.mode.port, options.ttlMs, control, frame, captureDirectory);
		}
	}
}

main().then(() => process.exit(0), error => {
	console.error(`[${BMSX_BOOTROM_TARGET}] Fatal error:`, error);
	process.exit(1);
});
