import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HostAudioDevice } from 'bmsx-hosts/common/audio_device';
import { runHostFrame } from 'bmsx-hosts/common/host_frame';
import { createHostServices, createPresentedMachine } from 'bmsx-hosts/common/host_machine';
import { HostOnScreenKeyboard } from 'bmsx-hosts/common/host_on_screen_keyboard';
import { HostOverlayMenu } from 'bmsx-hosts/common/host_overlay_menu';
import { HostKeyboardInteraction } from 'bmsx-hosts/common/input/host_keyboard_interaction';
import { Input } from 'bmsx-hosts/common/input/manager';
import { OnScreenKeyboard } from 'bmsx-hosts/common/input/on_screen_keyboard';
import { NATIVE_KEYBOARD_PAGES } from 'bmsx-hosts/common/input/on_screen_keyboard_keys';
import { HostNetplay } from 'bmsx-hosts/common/netplay/host';
import { NetplayInput } from 'bmsx-hosts/common/netplay/input';
import { NetplaySession } from 'bmsx-hosts/common/netplay/session';
import { HostSaves } from 'bmsx-hosts/common/saves';
import { OffscreenVideoOutput } from 'bmsx-hosts/common/offscreen_video_output';
import { VirtualHeadlessClock } from 'bmsx-hosts/node/headless/clock';
import { HeadlessInputHub } from 'bmsx-hosts/node/headless/input';
import type { InputControllerInputSource, InputControllerSnapshot } from 'bmsx-machine/machine/devices/input/contracts';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import { IO_SYS_SUPERVISOR_FAULT_SEQUENCE } from 'bmsx-spec/bmsx/io';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';

const systemRom = readFileSync('dist/system/bmsx-bios.rom');
const cartRom = readFileSync('dist/netplay_test.rom');
const PLAYED = 30;
const PAD_WORDS = 7;
const DIRECTIONS = [0, 0x1000, 0x2000, 0x4000, 0x8000];

/** A host as the player hosts build it, on the headless backend. In a session `pad` is what this
 * host's first pad of the machine reads per frame. */
class Host {
	public readonly netplay: HostNetplay;
	public readonly saves: HostSaves;
	public readonly notices: string[] = [];
	public rollbacks = 0;
	private readonly clock = new VirtualHeadlessClock();
	private readonly input = new Input(this.clock, new HeadlessInputHub(), -1);
	private readonly backend = new HeadlessGPUBackend(PSX_MACHINE_SPEC.gxGpuVramBytes);
	private readonly machine;
	private readonly services;
	private readonly menu;
	private readonly errors: string[] = [];
	private readonly log = { log: (level: number, message: string): void => { if (level === 3) this.errors.push(message); } };

	public constructor(pad: (frame: number) => number) {
		const live: InputControllerInputSource = {
			sampleInputControllerSnapshot: (snapshot: InputControllerSnapshot, context): void => {
				this.input.sampleInputControllerSnapshot(snapshot, context);
				const session = this.netplay.session;
				if (session !== null) snapshot.pads[31 - Math.clz32(session.mine & -session.mine)].buttons = pad(session.frame);
			},
			supervisorRequestLineHigh: () => false,
			applyInputControllerVibrationEffect(): void {},
		};
		const source = new NetplayInput(live);
		this.machine = createPresentedMachine(systemRom, cartRom, PSX_MACHINE_SPEC, source, new OffscreenVideoOutput(320, 240), this.backend, false);
		const { runtime, presenter, presentation } = this.machine;
		const sink = { sampleRate: 48000, active: false, setRuntimeAudioPuller(): void {}, pumpRuntimeAudio(): void {}, resume(): void {}, suspend(): void {}, setEmulationFrameTimeSec(): void {} };
		this.services = createHostServices(this.machine, new HostAudioDevice(sink), this.log);
		const keyboardModel = new OnScreenKeyboard(this.input, NATIVE_KEYBOARD_PAGES);
		const keyboard = new HostKeyboardInteraction(this.input, keyboardModel, presenter, new HostOnScreenKeyboard(presenter, keyboardModel));
		this.menu = new HostOverlayMenu(presenter, runtime, this.input, this.services.rewind, this.services.execution, keyboard);
		this.netplay = new HostNetplay(runtime, presenter, presentation, source, this.services.frameSession, this.services.audioOutput, this.log,
			text => { if (this.notices.at(-1) !== text) this.notices.push(text); }, () => 1);
		const saved: Uint8Array[] = [];
		this.saves = new HostSaves({
			readPicture: async () => undefined,
			readState: async slot => saved[slot],
			write: async (slot, _picture, state) => { saved[slot] = state; },
		}, runtime, presenter, presentation, this.services.frameSession, this.services.audioOutput, this.log);
		const restore = this.backend.restoreGxGpuVramCheckpoint.bind(this.backend);
		this.backend.restoreGxGpuVramCheckpoint = video => { this.rollbacks += 1; restore(video); };
		runtime.boot();
		this.services.audioOutput.device.select(this.services.audioOutput);
	}

	public get session(): NetplaySession { return this.netplay.session!; }

	/** One display frame of the host; `elapsed` says whether its clock moved a frame on. */
	public async frame(elapsed: boolean): Promise<void> {
		const { runtime, presenter, presentation } = this.machine;
		const { frameSession, audioOutput, systemOutput } = this.services;
		if (elapsed) this.clock.advance(runtime.timing.frameDurationMs);
		const sound = runtime.machine.audioController, waiting = sound.synchronizeOutput().queuedFrames(), rollbacks = this.rollbacks;
		runHostFrame(frameSession, runtime, presenter, this.input, audioOutput, systemOutput, this.log, presentation, this.menu, this.netplay.update, this.clock.now());
		if (this.rollbacks !== rollbacks) assert.ok(sound.synchronizeOutput().queuedFrames() >= waiting, 'the sound that waited to be played is still there after the machine went back');
		await new Promise<void>(resolve => setImmediate(resolve));
		assert.equal(runtime.machine.memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE), 0, 'guest fault');
		assert.deepEqual(this.errors, []);
	}

	/** Host work that is not a frame, such as a save, a load or a machine on its way, has ended. */
	public get ready(): boolean { return this.services.runtimeTasks.ready; }

	public get settled(): boolean {
		return this.ready && this.session.rollbackFrame < 0 && this.session.confirmed === this.session.frame;
	}

	public digest(): string {
		const { runtime } = this.machine;
		const hash = createHash('sha256');
		hash.update(runtime.machine.memory.ramData());
		this.backend.captureGxGpuVramSnapshot(runtime.machine.gxGpu);
		hash.update(runtime.machine.gxGpu.readVramSnapshotBytes());
		return hash.digest('hex');
	}
}

test('players share a machine: one joins it over a slow link, both end as a host that never guessed, a load reaches the other, a pause holds the other, and a player who leaves lets both play on alone', async () => {
	// What each player's pad read per frame of the first session, as the other side and the reference learn it.
	const pads = [new Uint32Array(1024), new Uint32Array(1024)];
	const script = (player: number) => (frame: number): number => {
		const value = frame < PLAYED ? DIRECTIONS[(Math.imul(Math.floor(frame / 3) + 1 + player * 7, 2654435761) >>> 28) % 5] : 0;
		pads[player][frame] = value;
		return value;
	};
	const wire: { at: number; to: number; packet: Uint32Array }[] = [];
	let time = 0;
	let state: Uint8Array | undefined;
	const hosts = [new Host(script(0)), new Host(script(1))];
	const link = (local: number) => ({
		sendPads: (packet: Uint32Array): void => { wire.push({ at: time + 4, to: 1 - local, packet: packet.slice() }); },
		// The first machine goes to the second player and to the reference, by hand below.
		sendState: (session: number, owned: number, bytes: Uint8Array): void => {
			if (session === 1) state = bytes;
			else hosts[1 - local].netplay.join(session, owned, bytes, link(1 - local));
		},
		sendPause: (paused: boolean): void => { hosts[1 - local].netplay.otherPause(paused); },
		sendLeave: (): void => { hosts[1 - local].netplay.left(); },
	});
	const alone = { sendPads(): void {}, sendState(): void {}, sendPause(): void {}, sendLeave(): void {} };
	const deliver = (): void => {
		for (let index = 0; index < wire.length;) {
			if (wire[index].at > time) { index += 1; continue; }
			hosts[wire[index].to].netplay.receivePads(wire[index].packet);
			wire.splice(index, 1);
		}
	};
	/** Display frames for the players in `running`, until `done`. */
	const play = async (running: Host[], done: () => boolean): Promise<void> => {
		for (const start = time; !done(); time += 1) {
			assert.ok(time - start < 1000, 'the players get there');
			deliver();
			for (const host of running) await host.frame(true);
		}
	};
	/** Both players reach one frame, then every pad arrives and every wrong guess is put right. */
	const level = async (): Promise<number> => {
		const end = Math.max(hosts[0].session.frame, hosts[1].session.frame) + 4;
		for (const start = time; !hosts.every(host => host.session.frame === end && host.settled); time += 1) {
			assert.ok(time - start < 1000, 'the session settles');
			deliver();
			for (const host of hosts) await host.frame(host.session.frame < end);
		}
		assert.equal(hosts[0].digest(), hosts[1].digest());
		return end;
	};

	// The reference joins the same machine and holds the first player's pads before it runs a frame.
	const reference = new Host(frame => pads[1][frame]);
	// The first player has played alone for a while; the others have only just switched on.
	for (let frame = 0; frame < 12; frame += 1) await hosts[0].frame(true);
	for (const host of [hosts[1], reference]) await host.frame(true);
	hosts[0].netplay.share(link(0));
	await hosts[0].frame(true);
	assert.ok(state, 'the first player sends their machine');
	hosts[1].netplay.join(1, 1, state, link(1));
	reference.netplay.join(1, 1, state, alone);
	for (const host of [hosts[1], reference]) await host.frame(false);
	for (const host of hosts) assert.equal(host.digest(), reference.digest(), 'everyone starts from the first player\'s machine');

	await play(hosts, () => hosts.every(host => host.session.frame >= PLAYED + 8));
	const end = await level();
	// A packet of session 1 with one frame: the session, two words the reference has no use for, the frame, the count, the pad.
	const known = new Uint32Array(5 + PAD_WORDS);
	known[0] = 1;
	known[4] = 1;
	for (let frames = 0, fed = 0; reference.session.frame < end; frames += 1) {
		assert.ok(frames < 1000, 'the reference reaches the same frame');
		for (; fed < Math.min(end, reference.session.frame + 8); fed += 1) {
			known[3] = fed;
			known[5] = pads[0][fed];
			reference.netplay.receivePads(known);
		}
		await reference.frame(true);
	}
	assert.equal(reference.session.frame, end);
	assert.equal(reference.rollbacks, 0);
	for (const host of hosts) {
		assert.ok(host.rollbacks > 0, 'guesses were wrong and corrected');
		assert.equal(host.digest(), reference.digest(), `player ${hosts.indexOf(host)} equals the host that never guessed`);
	}

	// The second player saves, both play on, and the second player goes back to the save.
	assert.ok(await hosts[1].saves.save(0));
	await play(hosts, () => hosts.every(host => host.session.frame >= end + 6));
	await level();
	const before = hosts[0].digest();
	assert.ok(await hosts[1].saves.load(0));
	await play(hosts, () => hosts.every(host => host.ready && host.session.id === 2 && host.session.frame >= 6));
	await level();
	assert.notEqual(hosts[0].digest(), before, 'the first player is on the loaded machine too');

	// The first player's host stops running frames, as in its menu: the second stands still and is told why.
	hosts[0].netplay.pause(true);
	const held = hosts[1].session.frame;
	for (let frame = 0; frame < 10; frame += 1) await hosts[1].frame(true);
	assert.ok(hosts[1].session.frame - held <= 1, 'the second player stands still');
	assert.equal(hosts[1].notices.at(-1), 'PLAYER PAUSED');
	hosts[0].netplay.pause(false);
	await play(hosts, () => hosts[1].session.frame > held + 6);
	await level();

	// A first player who goes silent without a word holds the second within the window.
	const silent = hosts[1].session.frame;
	await play([hosts[1]], () => hosts[1].notices.at(-1) === 'WAITING FOR PLAYER');
	assert.ok(hosts[1].session.frame - silent <= 20);
	await play(hosts, () => hosts[1].session.frame > silent + 6);
	await level();

	hosts[0].netplay.leave();
	for (const host of hosts) assert.equal(host.netplay.session, null);
	assert.equal(hosts[1].notices.at(-1), 'PLAYER LEFT');
	// Alone, each machine runs on.
	for (let frame = 0; frame < 5; frame += 1) for (const host of hosts) await host.frame(true);
});
