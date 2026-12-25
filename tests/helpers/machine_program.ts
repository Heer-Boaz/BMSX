import { BIOS_PUBLIC_MODULES, BIOS_STRING_INDEX_MODULE } from '../../toolchain/ts/rompack/system';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { nativeConformanceRunner } from './native_conformance.mjs';
import { asFloat, asInteger, asStringId } from 'bmsx-machine/machine/cpu/values/value';
import { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { renderGxGpuSoftwareFrame } from 'bmsx-machine/render/backend/software/gx_gpu';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import { CART_ROM_BASE } from 'bmsx-spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import { BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET } from 'bmsx-spec/bmsx/rom_header';
import { ValueTag, valuePayload, valueTag } from 'bmsx-spec/blua32/value';
import { compileLuaChunkToProgram, type CompiledSystemProgram } from '../../toolchain/ts/lua/compiler';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { LuaCompileError, LuaSyntaxError, syntaxDiagnostic, type LuaDiagnostic } from '../../toolchain/ts/lua/errors';
import type { LuaChunk } from '../../toolchain/ts/lua/syntax/ast';
import type { OptimizationLevel } from '../../toolchain/ts/lua/compiler/optimizer';
import { BIOS_DATA_OBJECTS, linkTestBlua32Pair, linkTestSystemBlua32, testBiosImports, type TestBlua32ImagePair } from './blua32';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { biosModules, type SourceModule } from './required_modules';
import { cartridgeCard } from './cartridge';
import type { Build, ProgramOutcome, ProgramValue, Vibration } from '../../toolchain/corpus';

/**
 * What the host's input devices hold at each reading the program takes, in register
 * order: 8 keyboard words, 4 pointer words, 7 words for each of the 4 pads, and the mask
 * of pads that can vibrate. The last reading stays for every later one.
 */
export type InputReadings = readonly (readonly number[])[];
/** The picture the PCRTC sends to the screen: one word per output pixel, R in bits 7-0, G 15-8, B 23-16, alpha 31-24. */
export type Picture = { width: number; height: number; pixels: Uint32Array };
/** The sound the APU sent to the host since the machine started: stereo output frames at 44,100 Hz, left sample first. */
export type Sound = Int16Array;
export const INPUT_READING_WORDS = 41;

export const LEVELS: readonly OptimizationLevel[] = [0, 3];

/** The names the BIOS gives the machine's own functions, for a program that runs without the BIOS. */
const PRELUDE = ['next', 'type', 'setmetatable', 'getmetatable', 'rawget', 'rawset', 'rawequal', 'select', 'error', 'pcall', 'xpcall']
	.map(name => `${name} = __bmsx_${name}`).join('\n');

/** Compile one program, with the modules it requires by path, as a whole system image: it runs on a machine without BIOS or cart. */
export function compileProgram(source: string, optLevel: OptimizationLevel, modules: Readonly<Record<string, string>> = {}, build: Build = {}): Uint8Array {
	return linkTestSystemBlua32(compileSystemProgram(source, optLevel, modules, build)).romBytes;
}

function compileSystemProgram(source: string, optLevel: OptimizationLevel, modules: Readonly<Record<string, string>> = {}, build: Build = {}): CompiledSystemProgram {
	const entry = `require('prelude')\n${source}`;
	const linked = Object.entries({ prelude: PRELUDE, ...modules }).map(([path, text]) => ({ path, source: text, chunk: parseLuaChunk(text, path).chunk }));
	return compileLuaChunkToProgram(parseLuaChunk(entry, 'program').chunk, linked, { entrySource: entry, optLevel, programDomain: 'system',
		preloadModules: build.preload, traceStatements: build.trace });
}

/** What the compiler refuses in a program at one optimisation level; the program is the entry as written. */
/** `externs` names the symbols a data object defines; the program is compiled and linked with it as a build does. */
export function refusals(source: string, optLevel: OptimizationLevel, modules: Readonly<Record<string, string>> = {},
	externs: readonly string[] = []): readonly LuaDiagnostic[] {
	let entry: LuaChunk;
	// disable-next-line silent_catch_fallback_pattern -- a refusal is this helper's result.
	try { entry = parseLuaChunk(source, 'program').chunk; } catch (error) {
		if (!(error instanceof LuaSyntaxError)) throw error;
		return [syntaxDiagnostic(error)];
	}
	const linked = Object.entries({ prelude: PRELUDE, ...modules }).map(([path, text]) => ({ path, source: text, chunk: parseLuaChunk(text, path).chunk }));
	const data = { rodata: { bytes: new Uint8Array(4 * externs.length), symbols: externs.map((name, index) => ({ name, offset: 4 * index, byteCount: 4, alignment: 4 })) },
		data: { bytes: new Uint8Array(0), symbols: [] }, storageRelocs: [] };
	// disable-next-line silent_catch_fallback_pattern -- a refusal is this helper's result.
	try { linkTestSystemBlua32(compileLuaChunkToProgram(entry, linked, { entrySource: source, optLevel, programDomain: 'system' }), null, [data]); } catch (error) {
		if (!(error instanceof LuaCompileError)) throw error;
		if (error.internalFault !== undefined) throw error.internalFault; // A refused program must not crash the compiler.
		return error.diagnostics;
	}
	return [];
}

/** A program ready to run: a system image, and the cart it starts if there is one. */
/** `picture` asks for the picture on the screen when the program has ended, `sound` for all sound until then. */
/** `card` fits the cart with RAM or a mailbox, or inserts a card without ROM. */
/** `requestLine` is the monitor request line at each VBlank, 1 for high; the last value stays. */
/** `grant` has the host grant the machine so many cycles at a time, as a libretro host does, instead of whole frames. */
export type Program = { rom: Uint8Array; cart?: Uint8Array; card?: Card; input?: InputReadings; requestLine?: readonly number[]; grant?: number;
	picture?: boolean; sound?: boolean };
/** What a card carries besides its ROM: RAM of so many bytes, and the mailbox. */
export type Card = { ramByteCount?: number; mailbox?: boolean };

// The BIOS library as the BIOS build links it: machine/bios/library.lua, the public modules
// and the string index with the modules they require, and the hand-over to the cart that the
// BIOS does after its boot screen.
const BIOS_HANDOVER = `require('library')\ncop0.exec = mem[${CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET}]\n`;
const compiledBiosLibraries = new Map<string, CompiledSystemProgram>();
/** The library is built once per firmware, as the BIOS is: the optimisation level under test is that of the cart.
 * `firmware` is BIOS code that runs before the hand-over, such as an exception handler. */
function biosLibrary(firmware = ''): CompiledSystemProgram {
	let compiled = compiledBiosLibraries.get(firmware);
	if (compiled !== undefined) return compiled;
	const source = firmware + BIOS_HANDOVER, entry = parseLuaChunk(source, 'bios').chunk;
	const modules = biosModules([entry], [], [...BIOS_PUBLIC_MODULES, BIOS_STRING_INDEX_MODULE]);
	compiled = compileLuaChunkToProgram(entry, modules, { entrySource: source, optLevel: 3, programDomain: 'system',
		publicModules: BIOS_PUBLIC_MODULES, stringIndexModule: BIOS_STRING_INDEX_MODULE });
	compiledBiosLibraries.set(firmware, compiled);
	return compiled;
}

/** Link a cart, compiled from its entry and modules, with the BIOS library that starts it. */
export function linkCart(source: string, optLevel: OptimizationLevel, modules: readonly SourceModule[], withPositions = false, firmware = '',
	dataObjects: readonly ProgramDataObject[] = []) {
	const bios = biosLibrary(firmware);
	const cart = compileLuaChunkToProgram(parseLuaChunk(source, 'program').chunk, modules, {
		entrySource: source, optLevel, programDomain: 'cart', system: testBiosImports(bios).system,
	});
	const diagnostics = withPositions ? new Map([['program', { displayPath: 'program.lua', source }],
		...modules.map(({ path, source: text }) => [path, { displayPath: `${path}.lua`, source: text }] as const)]) : null;
	return linkTestBlua32Pair(bios, cart, diagnostics, dataObjects);
}

/** Compile one program, with the modules it requires by path, as a cart that the BIOS library starts. */
export function compileCart(source: string, optLevel: OptimizationLevel, modules: Readonly<Record<string, string>> = {}, withPositions = false): Program {
	const linked = Object.entries(modules).map(([path, text]) => ({ path, source: text, chunk: parseLuaChunk(text, path).chunk }));
	const images = linkCart(source, optLevel, linked, withPositions);
	return { rom: images.systemRomBytes, cart: images.cartRomBytes };
}

const hex = (word: number, digits: number) => (word >>> 0).toString(16).padStart(digits, '0');

/**
 * Run a compiled program to its end on the TypeScript machine. `line` is the same
 * outcome with every value as its stored bits, the form tests/cpp/program_runner.cpp
 * prints for the C++ machine.
 */
export function runProgram(program: Program, frames = 200): { outcome: ProgramOutcome; line: string; picture?: Picture; sound?: Sound } {
	let taken = 0, lineSamples = 0;
	const { requestLine } = program;
	const vibrations: Vibration[] = [];
	const cartridge = program.card === undefined ? cartridgeCard(program.cart ?? null)
		: { rom: program.cart ?? null, ramByteCount: program.card.ramByteCount ?? null, mailboxPresent: program.card.mailbox ?? false };
	const runtime = new Runtime({ systemRomBytes: program.rom, cartridge, machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot(snapshot) {
			if (program.input === undefined) return;
			const reading = program.input[Math.min(taken++, program.input.length - 1)];
			snapshot.keyWords.set(reading.slice(0, 8));
			[snapshot.pointerButtons, snapshot.pointerXQ16, snapshot.pointerYQ16, snapshot.pointerWheelQ16] = reading.slice(8, 12);
			snapshot.pads.forEach((pad, index) => { pad.buttons = reading[12 + index * 7]; pad.axesQ16.set(reading.slice(13 + index * 7, 19 + index * 7)); });
			snapshot.rumbleSupportMask = reading[40];
		},
		supervisorRequestLineHigh: () => requestLine !== undefined && requestLine[Math.min(lineSamples++, requestLine.length - 1)] !== 0,
		applyInputControllerVibrationEffect(pad, milliseconds, intensity) { vibrations.push([pad, milliseconds, intensity]); },
	});
	runtime.boot();
	const { cpu } = runtime.machine;
	// Whole frames through the scheduler a host uses, so that devices and interrupts run.
	// The scheduler completes frames for as long as the CPU runs or waits for an interrupt.
	// The machine hands the host its GP0 commands and waits for the pixels of a readback;
	// the host answers between ticks, as hosts/common/machine_step.ts does.
	const { gxGpu } = runtime.machine;
	const video = new HeadlessGPUBackend(256, 212, runtime.model.gxGpuVramBytes);
	// The host takes the output frames the APU has mixed after every tick, as hosts/common/audio_output.ts does.
	const heard: number[] = [];
	const listen = () => {
		const ring = runtime.machine.audioController.synchronizeOutput();
		while (ring.queuedFrames() > 0) { const frame = ring.readFramePacked(); heard.push(frame << 16 >> 16, frame >> 16); }
	};
	const { grant } = program;
	const run = (cycles: number) => grant === undefined ? runtime.frameScheduler.runToNextLogicalTick() : runtime.frameScheduler.runCyclesToNextLogicalTick(cycles);
	for (let frame = 0; ;) {
		let completed = run(grant ?? 0);
		while (gxGpu.backendServicePending()) {
			if (gxGpu.backendCommandDrainPending()) video.executeGxGpuCommandDrain(gxGpu);
			else video.executeGxGpuReadback(gxGpu);
			runtime.frameScheduler.synchronizeBackendService();
			if (!completed) completed = run(0);
		}
		listen();
		// The program has returned or faulted; a tick that a system RESET abandons, or a grant that
		// ends before the tick does, completes nothing too, and the program goes on.
		if (!completed && (!cpu.hasFrame() || cpu.readLuaFaultReasonWord() !== 0)) break;
		if (completed && ++frame === frames) return { outcome: { unfinished: true }, line: 'unfinished' };
	}
	const words = ['values'], values: ProgramValue[] = [];
	for (const value of runtime.readCompletionValues()) {
		switch (valueTag(value)) {
			case ValueTag.Nil: words.push('nil'); values.push(null); break;
			case ValueTag.False: words.push('false'); values.push(false); break;
			case ValueTag.True: words.push('true'); values.push(true); break;
			case ValueTag.Integer: words.push('i' + hex(valuePayload(value), 8)); values.push(asInteger(value)); break;
			case ValueTag.Float: words.push('f' + hex(valuePayload(value), 8)); values.push({ float: asFloat(value) }); break;
			case ValueTag.String: {
				const id = asStringId(value), bytes = cpu.stringPool.bytes(id);
				let text = 's';
				for (let index = 0; index < bytes.length; index++) text += hex(bytes.charCodeAt(index), 2);
				words.push(text); values.push(cpu.stringPool.toString(id));
				break;
			}
			case ValueTag.Table: words.push('table'); values.push({ kind: 'table' }); break;
			case ValueTag.Thread: words.push('thread'); values.push({ kind: 'thread' }); break;
			default: words.push('function'); values.push({ kind: 'function' });
		}
	}
	// A program that stopped on a fault nothing handled returned nothing: report the reason the CPU kept.
	const fault = cpu.readLuaFaultReasonWord();
	if (values.length === 0 && fault !== 0) return { outcome: { fault }, line: `fault ${fault}` };
	for (const [pad, milliseconds, intensity] of vibrations) words.push(`vibration:${pad}:${milliseconds}:${intensity}`);
	let picture: Picture | undefined;
	if (program.picture) {
		// What the headless host's video pass does with the output the PCRTC latched at VBlank.
		const output = gxGpu.readDeviceOutput(), { outputWidth: width, outputHeight: height } = output.pcrtcScanout;
		picture = { width, height, pixels: new Uint32Array(width * height) };
		renderGxGpuSoftwareFrame(video.gxGpuSoftware, { width, height }, output, picture.pixels);
		// FNV-1a over the pixel words, low byte first.
		let hash = 0x811c9dc5;
		for (const pixel of picture.pixels) for (let shift = 0; shift < 32; shift += 8) hash = Math.imul(hash ^ (pixel >>> shift & 0xff), 0x01000193);
		words.push(`picture:${width}x${height}:${hex(hash, 8)}`);
	}
	let sound: Sound | undefined;
	if (program.sound) {
		sound = Int16Array.from(heard);
		let hash = 0x811c9dc5;
		for (const sample of sound) { hash = Math.imul(hash ^ (sample & 0xff), 0x01000193); hash = Math.imul(hash ^ (sample >> 8 & 0xff), 0x01000193); }
		words.push(`sound:${sound.length / 2}:${hex(hash, 8)}`);
	}
	return { outcome: vibrations.length === 0 ? { values } : { values, vibrations }, line: words.join(' '), picture, sound };
}

/** A Float result, rounded as the machine stores it. */
export const float = (value: number): ProgramValue => ({ float: Math.fround(value) });

/** Every program this file ran, for the C++ machine to run as well. */
const ran: { name: string; program: Program; line: string }[] = [];

/**
 * One result per optimisation level. The outcome is the same at every level, unless `same` is false.
 */
function agreed(name: string, compile: (level: OptimizationLevel) => Program, same = true): ReturnType<typeof runProgram>[] {
	const levels: ReturnType<typeof runProgram>[] = [];
	for (const level of LEVELS) {
		const program = compile(level);
		const interpreted = runProgram(program);
		if (same && levels.length > 0) assert.deepEqual(interpreted.outcome, levels[0].outcome, `O${level} differs from O${LEVELS[0]}`);
		levels.push(interpreted);
		ran.push({ name: `${name}, O${level}`, program, line: interpreted.line });
	}
	return levels;
}

/** The outcome of a system program with `cart` as the card's ROM, null for none; without `card` the slot holds only that ROM, or nothing. */
export function cardOutcome(name: string, source: string, cart: Uint8Array | null, card?: Card): ProgramOutcome {
	return agreed(name, level => ({ rom: compileProgram(source, level), cart: cart ?? undefined, card }))[0].outcome;
}

/**
 * The outcome of a system program linked with a cart compiled from `cartSource`, which the
 * program does not start: reset only validates it. `change` may alter the cart image first.
 */
export function imageOutcome(name: string, source: string, cartSource: string,
	change: (rom: Uint8Array, images: TestBlua32ImagePair) => void): ProgramOutcome {
	return agreed(name, level => {
		const cart = compileLuaChunkToProgram(parseLuaChunk(cartSource, 'cart').chunk, [], { entrySource: cartSource, optLevel: level, programDomain: 'cart' });
		const images = linkTestBlua32Pair(compileSystemProgram(source, level), cart);
		const rom = images.cartRomBytes.slice();
		change(rom, images);
		return { rom: images.systemRomBytes, cart: rom };
	})[0].outcome;
}

/** The outcome of one program with the monitor request line driven by the host. */
export function monitorOutcome(name: string, source: string, requestLine: readonly number[]): ProgramOutcome {
	return agreed(name, level => ({ rom: compileProgram(source, level), requestLine }))[0].outcome;
}

/** The outcome of one program at each optimisation level, which may differ; with `grant` the host grants the machine so many cycles at a time. */
export function levelOutcomes(name: string, source: string, grant?: number): ProgramOutcome[] {
	return agreed(name, level => ({ rom: compileProgram(source, level), grant }), false).map(run => run.outcome);
}

/** The outcome of one program at every optimisation level. */
export function outcome(name: string, source: string, modules?: Readonly<Record<string, string>>, input?: InputReadings, build?: Build): ProgramOutcome {
	return agreed(name, level => ({ rom: compileProgram(source, level, modules, build), input }))[0].outcome;
}

/** The same, with the picture that is on the screen when the program has ended. */
export function pictureOutcome(name: string, source: string): { outcome: ProgramOutcome; picture: Picture } {
	const levels = agreed(name, level => ({ rom: compileProgram(source, level), picture: true }));
	for (const { line } of levels) assert.equal(line, levels[0].line, 'the picture is the same at every optimisation level');
	return { outcome: levels[0].outcome, picture: levels[0].picture! };
}

/** The same, with all sound the host received until the program ended: one recording per optimisation level, since a faster program starts its voices earlier. */
export function soundOutcome(name: string, source: string, domain: 'system' | 'cart' = 'system', modules?: Readonly<Record<string, string>>): { outcome: ProgramOutcome; sounds: Sound[] } {
	const levels = agreed(name, level => domain === 'cart'
		? { ...compileCart(source, level, modules), sound: true }
		: { rom: compileProgram(source, level, modules), sound: true });
	return { outcome: levels[0].outcome, sounds: levels.map(level => level.sound!) };
}

/**
 * The outcome of one program linked with data objects, as a build links what a converter made:
 * a system image, or a cart on the BIOS library. The program names their symbols as externs.
 */
export function objectOutcome(name: string, source: string, modules: Readonly<Record<string, string>>, objects: readonly ProgramDataObject[],
	domain: 'system' | 'cart'): ProgramOutcome {
	return agreed(name, level => {
		if (domain === 'system') return { rom: linkTestSystemBlua32(compileSystemProgram(source, level, modules), null, [...BIOS_DATA_OBJECTS, ...objects]).romBytes };
		const linked = Object.entries(modules).map(([path, text]) => ({ path, source: text, chunk: parseLuaChunk(text, path).chunk }));
		const images = linkCart(source, level, linked, false, '', objects);
		return { rom: images.systemRomBytes, cart: images.cartRomBytes };
	})[0].outcome;
}

/** The same for a cart that runs on the BIOS library: it finds the globals a cart finds. */
export function cartOutcome(name: string, source: string, modules?: Readonly<Record<string, string>>, input?: InputReadings): ProgramOutcome {
	return agreed(name, level => ({ ...compileCart(source, level, modules), input }))[0].outcome;
}

/** cartOutcome for a cart built with its source positions. */
export function positionedCartOutcome(name: string, source: string, modules?: Readonly<Record<string, string>>): ProgramOutcome {
	return agreed(name, level => compileCart(source, level, modules, true))[0].outcome;
}

/**
 * Declare, after the cases of a file, the test that runs the same programs on the C++
 * machine.
 */
export function sameOnNativeMachine(): void {
	test('the C++ machine gives the same outcome for every program above', () => {
		const runner = nativeConformanceRunner('bmsx_program_runner');
		assert.ok(ran.length > 0, 'the cases ran first');
		const directory = mkdtempSync(join(tmpdir(), 'bmsx-programs-'));
		try {
			const written = new Map<Uint8Array, string>();
			const file = (rom: Uint8Array) => {
				let path = written.get(rom);
				if (path === undefined) { path = join(directory, `${written.size}.rom`); writeFileSync(path, rom); written.set(rom, path); }
				return path;
			};
			const inputs = new Map<InputReadings, string>();
			const inputFile = (input: InputReadings) => {
				let path = inputs.get(input);
				if (path === undefined) { path = join(directory, `${inputs.size}.input`); writeFileSync(path, input.map(reading => reading.map(word => hex(word, 8)).join(' ')).join('\n') + '\n'); inputs.set(input, path); }
				return path;
			};
			const card = ({ cart, card }: Program) => cart === undefined && card === undefined ? ''
				: `,${cart === undefined ? '' : file(cart)}${card?.ramByteCount === undefined ? '' : `;ram=${card.ramByteCount}`}${card?.mailbox ? ';mailbox' : ''}`;
			const paths = ran.map(({ program }) => file(program.rom) + card(program) + (program.input === undefined ? '' : `@${inputFile(program.input)}`)
				+ (program.requestLine === undefined ? '' : `^${program.requestLine.join('')}`) + (program.grant === undefined ? '' : `~${program.grant}`) + (program.picture ? '+picture' : '') + (program.sound ? '+sound' : ''));
			const lines = execFileSync(runner, paths, { encoding: 'utf8' }).trimEnd().split('\n');
			assert.deepEqual(lines.map((line, index) => `${ran[index].name}: ${line}`), ran.map(program => `${program.name}: ${program.line}`));
		} finally {
			rmSync(directory, { recursive: true });
		}
	});
}
