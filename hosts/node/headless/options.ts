import * as path from 'node:path';

/** What the host does with the machine: play it, replay an input timeline, or serve host control. */
export type HeadlessMode =
	| { kind: 'plain' }
	| { kind: 'timeline'; path: string }
	| { kind: 'control'; port: number; stepped: boolean };

export interface HeadlessOptions {
	debug: boolean;
	romPath: string;
	systemRomPath: string;
	frameIntervalMs: number;
	/** 0 when not given: each mode has its own default. */
	ttlMs: number;
	/** Undefined when not given: captures go beside their source. */
	captureDirectory: string | undefined;
	mode: HeadlessMode;
}

/** Takes an argument the host does not know; returns how many arguments it consumed, 0 for none. */
export type HeadlessOptionExtension = (argv: readonly string[], index: number) => number;

export const HEADLESS_OPTIONS_HELP = `  --rom, -r <path>           Cartridge ROM.
  --system-rom <path>        System ROM (default: system/bmsx-bios[.debug].rom beside the cartridge).
  --frame-interval <ms>      Override the host frame interval.
  --debug                    Use debug ROM artifacts.
  --no-debug                 Use release ROM artifacts.
  --ttl <seconds>            Stop after the given duration.
  --input-timeline <file>    Replay a JSON input and capture timeline.
  --capture-dir <dir>        Store captures here instead of beside their source.
  --control <port>           Live host control on loopback TCP (0 chooses a port).
  --stepped-control          Advance the virtual host clock only for frame requests from --control.
  --help, -h                 Show this help.`;

export function requiredOptionValue(argv: readonly string[], index: number, option: string): string {
	const value = argv[index + 1];
	if (!value) throw new Error(`Expected a value after ${option}.`);
	return value;
}

function positiveOptionNumber(value: string, option: string): number {
	const parsed = Number(value);
	if (!(parsed > 0 && parsed < Infinity)) throw new Error(`Invalid ${option} value: ${value}`);
	return parsed;
}

/** Where a mode's captures go: the given directory, else `screenshots` beside the source. */
export function captureDirectoryFor(options: HeadlessOptions, source: string): string {
	return options.captureDirectory === undefined ? path.join(path.dirname(source), 'screenshots') : options.captureDirectory;
}

/** The host's options, or 'help'. A positional cart name selects `dist/<cart>[.debug].rom`. */
function selectMode(current: HeadlessMode, next: HeadlessMode): HeadlessMode {
	if (current.kind !== 'plain') throw new Error('Only one host mode can be selected.');
	return next;
}

export function parseHeadlessOptions(
	argv: readonly string[],
	artifactDebug: boolean,
	defaultFrameIntervalMs: number,
	extension?: HeadlessOptionExtension,
): HeadlessOptions | 'help' {
	let romPath = '';
	let romFolder = '';
	let systemRomPath = '';
	let debug = artifactDebug;
	let ttlMs = 0;
	let frameIntervalMs = defaultFrameIntervalMs;
	let captureDirectory: string | undefined;
	let mode: HeadlessMode = { kind: 'plain' };
	let stepped = false;
	let help = false;
	let index = 0;
	while (index < argv.length) {
		const argument = argv[index];
		switch (argument) {
			case '--rom':
			case '-r':
				romPath = requiredOptionValue(argv, index, argument);
				index += 2;
				continue;
			case '--system-rom':
				systemRomPath = requiredOptionValue(argv, index, argument);
				index += 2;
				continue;
			case '--frame-interval':
				frameIntervalMs = positiveOptionNumber(requiredOptionValue(argv, index, argument), 'frame interval');
				index += 2;
				continue;
			case '--debug':
				debug = true;
				index += 1;
				continue;
			case '--no-debug':
				debug = false;
				index += 1;
				continue;
			case '--ttl':
				ttlMs = positiveOptionNumber(requiredOptionValue(argv, index, argument), 'TTL') * 1000;
				index += 2;
				continue;
			case '--input-timeline':
				mode = selectMode(mode, { kind: 'timeline', path: path.resolve(requiredOptionValue(argv, index, argument)) });
				index += 2;
				continue;
			case '--capture-dir':
				captureDirectory = path.resolve(requiredOptionValue(argv, index, argument));
				index += 2;
				continue;
			case '--control': {
				const port = Number(requiredOptionValue(argv, index, argument));
				if (!(port >= 0 && port <= 65535 && port % 1 === 0)) throw new Error(`Invalid control port: ${argv[index + 1]}`);
				mode = selectMode(mode, { kind: 'control', port, stepped: false });
				index += 2;
				continue;
			}
			case '--stepped-control':
				stepped = true;
				index += 1;
				continue;
			case '--help':
			case '-h':
				help = true;
				index += 1;
				continue;
		}
		if (extension !== undefined) {
			const consumed = extension(argv, index);
			if (consumed !== 0) {
				index += consumed;
				continue;
			}
		}
		if (!argument.startsWith('-') && !romFolder) {
			romFolder = argument;
			index += 1;
			continue;
		}
		throw new Error(`Unrecognized argument: ${argument}`);
	}
	if (help) return 'help';
	if (stepped) {
		if (mode.kind !== 'control') throw new Error('--stepped-control requires --control.');
		mode = { kind: 'control', port: mode.port, stepped: true };
	}
	if (!romPath && !romFolder) throw new Error('ROM path is required. Pass --rom <path> or supply a romFolder.');
	const resolvedRomPath = romPath ? path.resolve(romPath) : path.resolve('dist', `${romFolder}${debug ? '.debug' : ''}.rom`);
	return {
		debug,
		romPath: resolvedRomPath,
		systemRomPath: systemRomPath
			? path.resolve(systemRomPath)
			: path.join(path.dirname(resolvedRomPath), 'system', debug ? 'bmsx-bios.debug.rom' : 'bmsx-bios.rom'),
		frameIntervalMs,
		ttlMs,
		captureDirectory,
		mode,
	};
}
