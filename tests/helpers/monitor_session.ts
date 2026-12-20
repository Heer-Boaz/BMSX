import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cartridgeMediaFromImage } from 'bmsx-hosts/common/cartridge_media';
import { hidKeyUsageForCode } from 'bmsx-hosts/common/input/hid_keys';
import type { InputControllerSnapshot } from 'bmsx-machine/machine/devices/input/contracts';
import { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import { parseSystemRomImage } from 'bmsx-spec/rompack/image';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import { nativeConformanceRunner } from './native_conformance.mjs';

const BIOS = 'dist/system/bmsx-bios.debug.rom';

const PUNCTUATION: Readonly<Record<string, readonly [code: string, shift: boolean]>> = {
	' ': ['Space', false], '(': ['Digit9', true], ')': ['Digit0', true], '"': ['Quote', true], '=': ['Equal', false], '+': ['Equal', true],
	'#': ['Digit3', true], '&': ['Digit7', true], '-': ['Minus', false], '_': ['Minus', true], '.': ['Period', false], ';': ['Semicolon', false],
	',': ['Comma', false], '*': ['Digit8', true],
};

/**
 * What a person does at the console: rows of `frames usage shift request`, each held for its
 * frames. `usage` is the HID key held (0 for none), `shift` whether Shift is held, `request`
 * the monitor request line. tests/cpp/monitor_runner.cpp reads the same rows.
 */
export class ConsoleScript {
	readonly rows: string[] = [];

	/** Let the machine run with nothing pressed. */
	wait(frames: number): this {
		this.rows.push(`${frames} 0 0 0`);
		return this;
	}

	/** Raise the monitor request line for a moment, then wait. */
	request(): this {
		this.rows.push('2 0 0 1');
		return this.wait(20);
	}

	/** Press and release one key, then wait. */
	key(code: string, frames = 20): this {
		this.rows.push(`2 ${hidKeyUsageForCode(code)} 0 0`);
		return this.wait(frames);
	}

	/** Type a line as a person does and press Enter; `frames` is the time the answer takes. */
	type(line: string, frames = 20): this {
		for (const character of line) {
			let code: string, shift: boolean;
			if (/[a-zA-Z]/.test(character)) { code = `Key${character.toUpperCase()}`; shift = character !== character.toLowerCase(); }
			else if (/[0-9]/.test(character)) { code = `Digit${character}`; shift = false; }
			else [code, shift] = PUNCTUATION[character];
			this.rows.push(`2 ${hidKeyUsageForCode(code)} ${shift ? 1 : 0} 0`, '2 0 0 0');
		}
		return this.key('Enter', frames);
	}
}

/** The diagnostic output of the TypeScript machine for one session at the console. */
function typescriptTranscript(cart: Uint8Array, script: ConsoleScript, inspectVram?: (bytes: Uint8Array) => void): string {
	let usage = 0, shift = 0, request = 0;
	const input = {
		sampleInputControllerSnapshot(snapshot: InputControllerSnapshot) {
			snapshot.keyWords.fill(0);
			if (usage !== 0) snapshot.keyWords[usage >>> 5] = 1 << (usage & 31);
			if (shift !== 0) snapshot.keyWords[7] |= 1 << 1; // HID Left Shift, 225.
		},
		supervisorRequestLineHigh: () => request !== 0,
		applyInputControllerVibrationEffect() {},
	};
	const runtime = new Runtime({ systemRomBytes: parseSystemRomImage(readFileSync(BIOS)).bytes,
		cartridge: cartridgeMediaFromImage(cart), machineModel: PSX_MACHINE_SPEC }, input);
	const backend = new HeadlessGPUBackend(256, 212, PSX_MACHINE_SPEC.gxGpuVramBytes), gpu = runtime.machine.gxGpu;
	const output = runtime.machine.systemDebugTransmit;
	runtime.boot();
	let transcript = '';
	for (const row of script.rows) {
		let frames: number;
		[frames, usage, shift, request] = row.split(' ').map(Number);
		for (let frame = 0; frame < frames; frame++) {
			// The machine's GPU records; the host backend draws and answers readbacks between ticks.
			let completed = false;
			for (let attempt = 0; (!completed || gpu.backendServicePending()) && attempt < 32; attempt++) {
				if (gpu.backendServicePending()) {
					if (gpu.backendCommandDrainPending()) backend.executeGxGpuCommandDrain(gpu);
					else backend.executeGxGpuReadback(gpu);
				}
				if (!completed) completed = runtime.frameScheduler.runToNextLogicalTick();
			}
			assert.ok(completed, 'the machine reaches the next frame');
			backend.executeGxGpuCommandDrain(gpu); gpu.retirePresentedCommands();
			runtime.machine.audioController.synchronizeOutput().clear();
			while (output.availableByteCount() !== 0) transcript += String.fromCharCode(output.readByte());
		}
	}
	if (inspectVram) {
		backend.captureGxGpuVramSnapshot(gpu);
		inspectVram(gpu.readVramSnapshotBytes());
	}
	return transcript;
}

/**
 * Boot the debug BIOS with the debug build of a cart, follow the script, and return the
 * diagnostic output: what the BIOS prints and the monitor's own lines. The C++ machine must
 * give the same bytes.
 */
export function consoleSession(cartName: string, script: ConsoleScript, inspectVram?: (bytes: Uint8Array) => void): string {
	const cartPath = `dist/${cartName}.debug.rom`;
	const transcript = typescriptTranscript(readFileSync(cartPath), script, inspectVram);
	const directory = mkdtempSync(join(tmpdir(), 'bmsx-console-'));
	try {
		const rows = join(directory, 'script.txt');
		writeFileSync(rows, script.rows.join('\n'));
		const native = execFileSync(nativeConformanceRunner('bmsx_monitor_runner'), [BIOS, cartPath, rows], { encoding: 'latin1', maxBuffer: 64 << 20 });
		assert.equal(native, transcript, 'the C++ machine gives the same diagnostic output');
	} finally {
		rmSync(directory, { recursive: true });
	}
	return transcript;
}
