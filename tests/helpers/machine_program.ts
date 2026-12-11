import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { asFloat, asInteger, asStringId } from '../../machine/ts/machine/cpu/value';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { renderGxGpuSoftwareFrame } from '../../machine/ts/render/backend/software/gx_gpu';
import { HeadlessGPUBackend } from '../../machine/ts/render/headless/backend';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET } from '../../machine/ts/spec/bmsx/rom_header';
import { ValueTag, valuePayload, valueTag } from '../../machine/ts/spec/blua32/value';
import { compileLuaChunkToProgram, type CompiledSystemProgram } from '../../toolchain/ts/lua/compiler';
import { collectLuaModuleDependencyClosure } from '../../toolchain/ts/lua/compiler/module_graph';
import { BLUA32_FIRMWARE_MODULE_SOURCE } from '../../toolchain/ts/rompack/blua32_firmware_module';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import type { OptimizationLevel } from '../../toolchain/ts/lua/compiler/optimizer';
import { linkTestBlua32Pair, linkTestSystemBlua32, testBiosImports } from './blua32';
import { cartridgeCard } from './cartridge';

/** What a program hands back, in host terms. A Float is written `{ float }` so that 1 and 1.0 stay apart. */
export type ProgramValue = null | boolean | number | string | { float: number } | { kind: 'table' | 'function' | 'thread' };
/** How a program ended: with its returned values, with the fault reason the CPU reports, or not at all within the frames it was given. */
export type ProgramOutcome = { values: ProgramValue[]; vibrations?: Vibration[] } | { fault: number } | { unfinished: true };
/** One vibration the program asked the host for: pad, duration in ms, intensity from 0 to 1. */
export type Vibration = [pad: number, milliseconds: number, intensity: number];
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

export const BACKENDS = [['interpreter', CpuExecutionBackend.Interpreter], ['generated code', CpuExecutionBackend.JavaScript]] as const;
export const LEVELS: readonly OptimizationLevel[] = [0, 3];

/** The names the BIOS gives the machine's own functions, for a program that runs without the BIOS. */
const PRELUDE = ['next', 'type', 'setmetatable', 'getmetatable', 'rawget', 'rawset', 'rawequal', 'select', 'error', 'pcall', 'xpcall']
	.map(name => `${name} = __bmsx_${name}`).join('\n');

/** Compile one program, with the modules it requires by path, as a whole system image: it runs on a machine without BIOS or cart. */
export function compileProgram(source: string, optLevel: OptimizationLevel, modules: Readonly<Record<string, string>> = {}): Uint8Array {
	const entry = `require('prelude')\n${source}`;
	const linked = Object.entries({ prelude: PRELUDE, ...modules }).map(([path, text]) => ({ path, source: text, chunk: parseLuaChunk(text, path).chunk }));
	return linkTestSystemBlua32(compileLuaChunkToProgram(parseLuaChunk(entry, 'program').chunk, linked, { entrySource: entry, optLevel, programDomain: 'system' })).romBytes;
}

/** A program ready to run: a system image, and the cart it starts if there is one. */
/** `picture` asks for the picture on the screen when the program has ended, `sound` for all sound until then. */
export type Program = { rom: Uint8Array; cart?: Uint8Array; input?: InputReadings; picture?: boolean; sound?: boolean };

// The BIOS library alone: machine/bios/library.lua with the modules it requires, and
// the hand-over to the cart that the BIOS does after its boot screen.
const BIOS_HANDOVER = `require('library')\ncop0.exec = mem[${CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET}]\n`;
let compiledBiosLibrary: CompiledSystemProgram | undefined;
/** The library is built once, as the BIOS is: the optimisation level under test is that of the cart. */
function biosLibrary(): CompiledSystemProgram {
	if (compiledBiosLibrary !== undefined) return compiledBiosLibrary;
	const modules = new Map<string, { path: string; source: string; chunk: ReturnType<typeof parseLuaChunk>['chunk'] }>();
	// bmsx/blua32 is written by the BIOS build; every other module is a file of machine/bios.
	const load = (path: string) => {
		const source = path === 'bmsx/blua32' ? BLUA32_FIRMWARE_MODULE_SOURCE : readFileSync(`machine/bios/${path}.lua`, 'utf8');
		const module = { path, source, chunk: parseLuaChunk(source, path).chunk };
		modules.set(path, module);
		return module.chunk;
	};
	const entry = parseLuaChunk(BIOS_HANDOVER, 'bios').chunk;
	const paths = new Set(readdirSync('machine/bios', { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.lua')).map(file => file.slice(0, -4)));
	collectLuaModuleDependencyClosure([entry], paths.add('bmsx/blua32'), load);
	return compiledBiosLibrary = compileLuaChunkToProgram(entry, [...modules.values()], { entrySource: BIOS_HANDOVER, optLevel: 3, programDomain: 'system' });
}

/** Compile one program, with the modules it requires by path, as a cart that the BIOS library starts. */
/** `debug` builds the cart as a debug build does: with its source positions (program.lua). */
export function compileCart(source: string, optLevel: OptimizationLevel, modules: Readonly<Record<string, string>> = {}, debug = false): Program {
	const linked = Object.entries(modules).map(([path, text]) => ({ path, source: text, chunk: parseLuaChunk(text, path).chunk }));
	const bios = testBiosImports(biosLibrary());
	const cart = compileLuaChunkToProgram(parseLuaChunk(source, 'program').chunk, linked, {
		entrySource: source, optLevel, programDomain: 'cart', biosFunctions: bios.functions, biosConstGlobals: bios.constGlobals,
	});
	const diagnostics = debug ? new Map([['program', { displayPath: 'program.lua', source }],
		...linked.map(({ path, source: text }) => [path, { displayPath: `${path}.lua`, source: text }] as const)]) : null;
	const images = linkTestBlua32Pair(biosLibrary(), cart, diagnostics);
	return { rom: images.systemRomBytes, cart: images.cartRomBytes };
}

const hex = (word: number, digits: number) => (word >>> 0).toString(16).padStart(digits, '0');

/**
 * Run a compiled program to its end on the TypeScript machine. `line` is the same
 * outcome with every value as its stored bits, the form tests/cpp/program_runner.cpp
 * prints for the C++ machine.
 */
export function runProgram(program: Program, backend: CpuExecutionBackend, frames = 200): { outcome: ProgramOutcome; line: string; picture?: Picture; sound?: Sound } {
	let taken = 0;
	const vibrations: Vibration[] = [];
	const runtime = new Runtime({ systemRomBytes: program.rom, cartridge: cartridgeCard(program.cart ?? null), machineModel: PSX_MACHINE_SPEC, cpuExecutionBackend: backend }, {
		sampleInputControllerSnapshot(snapshot) {
			if (program.input === undefined) return;
			const reading = program.input[Math.min(taken++, program.input.length - 1)];
			snapshot.keyWords.set(reading.slice(0, 8));
			[snapshot.pointerButtons, snapshot.pointerXQ16, snapshot.pointerYQ16, snapshot.pointerWheelQ16] = reading.slice(8, 12);
			snapshot.pads.forEach((pad, index) => { pad.buttons = reading[12 + index * 7]; pad.axesQ16.set(reading.slice(13 + index * 7, 19 + index * 7)); });
			snapshot.rumbleSupportMask = reading[40];
		},
		supervisorRequestLineHigh: () => false,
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
	for (let frame = 0; ;) {
		let completed = runtime.frameScheduler.runToNextLogicalTick();
		while (gxGpu.backendServicePending()) {
			if (gxGpu.backendCommandDrainPending()) video.executeGxGpuCommandDrain(gxGpu);
			else video.executeGxGpuReadback(gxGpu);
			runtime.frameScheduler.synchronizeBackendService();
			if (!completed) completed = runtime.frameScheduler.runToNextLogicalTick();
		}
		listen();
		if (!completed) break;
		if (++frame === frames) return { outcome: { unfinished: true }, line: 'unfinished' };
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
 * One result per optimisation level. The outcome is the same at every level and on both
 * backends. Picture and sound follow the time the program took, so they are the same on
 * both backends of one level, and each level has its own.
 */
function agreed(name: string, compile: (level: OptimizationLevel) => Program): ReturnType<typeof runProgram>[] {
	const levels: ReturnType<typeof runProgram>[] = [];
	for (const level of LEVELS) {
		const program = compile(level);
		const [interpreted, generated] = BACKENDS.map(([, id]) => runProgram(program, id));
		assert.deepEqual([generated.outcome, generated.line], [interpreted.outcome, interpreted.line], `O${level}: generated code differs from the interpreter`);
		if (levels.length > 0) assert.deepEqual(interpreted.outcome, levels[0].outcome, `O${level} differs from O${LEVELS[0]}`);
		levels.push(interpreted);
		ran.push({ name: `${name}, O${level}`, program, line: interpreted.line });
	}
	return levels;
}

/** The outcome of one program at every optimisation level, interpreted and as generated code; they must all agree. */
export function outcome(name: string, source: string, modules?: Readonly<Record<string, string>>, input?: InputReadings): ProgramOutcome {
	return agreed(name, level => ({ rom: compileProgram(source, level, modules), input }))[0].outcome;
}

/** The same, with the picture that is on the screen when the program has ended. */
export function pictureOutcome(name: string, source: string): { outcome: ProgramOutcome; picture: Picture } {
	const levels = agreed(name, level => ({ rom: compileProgram(source, level), picture: true }));
	for (const { line } of levels) assert.equal(line, levels[0].line, 'the picture is the same at every optimisation level');
	return { outcome: levels[0].outcome, picture: levels[0].picture! };
}

/** The same, with all sound the host received until the program ended: one recording per optimisation level, since a faster program starts its voices earlier. */
export function soundOutcome(name: string, source: string): { outcome: ProgramOutcome; sounds: Sound[] } {
	const levels = agreed(name, level => ({ rom: compileProgram(source, level), sound: true }));
	return { outcome: levels[0].outcome, sounds: levels.map(level => level.sound!) };
}

/** The same for a cart that runs on the BIOS library: it finds the globals a cart finds. */
export function cartOutcome(name: string, source: string, modules?: Readonly<Record<string, string>>, input?: InputReadings): ProgramOutcome {
	return agreed(name, level => ({ ...compileCart(source, level, modules), input }))[0].outcome;
}

/** cartOutcome for a cart built with its source positions, as a debug build is. */
export function debugCartOutcome(name: string, source: string, modules?: Readonly<Record<string, string>>): ProgramOutcome {
	return agreed(name, level => compileCart(source, level, modules, true))[0].outcome;
}

/**
 * Declare, after the cases of a file, the test that runs the same programs on the C++
 * machine. The runner is built by the `machine` suite; a file run on its own uses the
 * runner that is there.
 */
export function sameOnNativeMachine(): void {
	test('the C++ machine gives the same outcome for every program above', () => {
		const runner = resolve(process.env.BMSX_TEST_NATIVE_BUILD_DIR ?? 'build-cpp-tests', 'bmsx_program_runner');
		assert.ok(existsSync(runner), `${runner} is not built: run the machine suite, or build the target bmsx_program_runner`);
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
			const paths = ran.map(({ program }) => file(program.rom) + (program.cart === undefined ? '' : `,${file(program.cart)}`) + (program.input === undefined ? '' : `@${inputFile(program.input)}`) + (program.picture ? '+picture' : '') + (program.sound ? '+sound' : ''));
			const lines = execFileSync(runner, paths, { encoding: 'utf8' }).trimEnd().split('\n');
			assert.deepEqual(lines.map((line, index) => `${ran[index].name}: ${line}`), ran.map(program => `${program.name}: ${program.line}`));
		} finally {
			rmSync(directory, { recursive: true });
		}
	});
}
