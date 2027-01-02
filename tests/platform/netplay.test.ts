import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NetplaySession, NETPLAY_WINDOW } from 'bmsx-hosts/common/netplay/session';
import { NetplayInput } from 'bmsx-hosts/common/netplay/input';
import { PadOwner } from 'bmsx-hosts/common/input/manager';
import { createInputControllerSnapshot, InputControllerSampleContext, type InputControllerInputSource, type InputControllerSnapshot } from 'bmsx-machine/machine/devices/input/contracts';

const FRAMES = 2000;

// A player holds a direction and a stick position for a few frames, then another.
function script(seed: number): Uint32Array {
	const pad = new Uint32Array(FRAMES);
	let random = seed, held = 0, left = 0;
	for (let frame = 0; frame < FRAMES; frame += 1) {
		if (left === 0) {
			random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
			held = random >>> 12;
			left = 1 + ((random >>> 8) % 9);
		}
		pad[frame] = held;
		left -= 1;
	}
	return pad;
}

/** The first host plays the machine's first pad; the second host has two players, at the next two pads. */
const MINE = [0b0001, 0b1110];

/** What a machine is to a session: a state that every frame's pads change, kept per frame. */
class Player {
	public readonly session: NetplaySession;
	public readonly states = new Uint32Array(FRAMES + 1);
	public rollbacks = 0;
	public stalls = 0;
	private readonly snapshot = createInputControllerSnapshot();
	private readonly own = createInputControllerSnapshot().pads;

	/** `truth` is what each pad of the machine holds per frame; this host reads those that are its own. */
	public constructor(public readonly local: number, private readonly truth: Uint32Array[]) {
		this.session = new NetplaySession(MINE[local], 1);
		this.states[0] = 0x2545f491;
	}

	public run(): void {
		const session = this.session, frame = session.frame, pads = this.snapshot.pads;
		if (frame === session.head) {
			for (let pad = 0; pad < this.truth.length; pad += 1) {
				this.own[pad].buttons = this.truth[pad][frame] & 0xffff;
				this.own[pad].axesQ16[5] = this.truth[pad][frame] >>> 16;
			}
		}
		session.latch(this.own, pads);
		let state = this.states[frame];
		for (const pad of pads) {
			state = Math.imul(state ^ pad.buttons, 0x9e3779b1) >>> 0;
			for (const axis of pad.axesQ16) state = Math.imul(state ^ axis, 0x85ebca6b) >>> 0;
		}
		this.states[frame + 1] = state;
	}

	public rollback(): void {
		const session = this.session, present = session.frame;
		assert.ok(present - session.rollbackFrame <= NETPLAY_WINDOW, 'a wrong guess is never older than the window');
		session.rollback(session.rollbackFrame);
		while (session.frame < present) this.run();
		this.rollbacks += 1;
	}
}

for (const [name, seed, lossOneIn, blackout] of [
	['a clean link', 1, 0, 0],
	['a link that loses one packet in five', 2, 5, 0],
	['a link that loses every other packet and goes silent for a second', 3, 2, 60],
] as const) {
	test(`players who guess each other's pads over ${name} end as a machine that never guessed`, () => {
		const truth = [script(17 * seed), script(99 * seed), script(41 * seed)];
		let state = 0x2545f491;
		for (let frame = 0; frame < FRAMES; frame += 1) {
			for (let player = 0; player < 4; player += 1) {
				const pad = player < 3 ? truth[player][frame] : 0;
				state = Math.imul(state ^ (pad & 0xffff), 0x9e3779b1) >>> 0;
				for (let axis = 0; axis < 6; axis += 1) state = Math.imul(state ^ (axis === 5 ? pad >>> 16 : 0), 0x85ebca6b) >>> 0;
			}
		}
		const players = [new Player(0, truth), new Player(1, truth)];
		// Every packet gets its own delay, so packets overtake each other; one in ten arrives twice.
		let random = seed;
		const next = (): number => (random = (Math.imul(random, 1103515245) + 12345) >>> 0) >>> 8;
		const link: { at: number; packet: Uint32Array }[][] = [[], []];
		let time = 0;
		for (; !players.every(player => player.session.frame === FRAMES && player.session.confirmed === FRAMES); time += 1) {
			assert.ok(time < FRAMES * 8, 'the session finishes');
			const silent = time >= 500 && time < 500 + blackout;
			for (const player of players) {
				const session = player.session, other = 1 - player.local;
				const queue = link[player.local];
				for (let index = 0; index < queue.length;) {
					if (queue[index].at > time) { index += 1; continue; }
					session.receive(queue[index].packet);
					queue.splice(index, 1);
				}
				if (session.rollbackFrame >= 0) player.rollback();
				if (session.frame < FRAMES) {
					if (session.open) player.run();
					else player.stalls += 1;
				}
				assert.ok(session.frame - session.confirmed <= NETPLAY_WINDOW, 'a player stays within the window');
				const packet = session.packet();
				if (silent) continue;
				if (lossOneIn === 0 || next() % lossOneIn !== 0) link[other].push({ at: time + 3 + next() % 6, packet: packet.slice() });
				if (next() % 10 === 0) link[other].push({ at: time + 3 + next() % 6, packet: packet.slice() });
			}
		}
		for (const player of players) {
			assert.ok(player.rollbacks > 0, 'guesses were wrong and corrected');
			assert.equal(player.stalls > 0, blackout !== 0, 'a player waits only while the other is silent');
			assert.equal(player.states[FRAMES], state, `player ${player.local} equals the machine that never guessed`);
		}
	});
}

test('a player who runs ahead of the other knows by how many frames', () => {
	const truth = [script(5), script(6), script(7)];
	const players = [new Player(0, truth), new Player(1, truth)];
	const link: { at: number; packet: Uint32Array }[][] = [[], []];
	// Four steps of delay each way; the second player's machine runs nine frames before the first starts.
	for (let frame = 0; frame < 9; frame += 1) players[1].run();
	for (let time = 0; time < 60; time += 1) {
		for (const player of players) {
			const session = player.session, other = 1 - player.local;
			const queue = link[player.local];
			while (queue.length !== 0 && queue[0].at <= time) session.receive(queue.shift()!.packet);
			if (session.rollbackFrame >= 0) player.rollback();
			if (session.open) player.run();
			link[other].push({ at: time + 4, packet: session.packet().slice() });
		}
	}
	assert.equal(players[0].session.ahead, 0);
	assert.ok(Math.abs(players[1].session.ahead - 9) <= 1, `nine frames ahead, measured ${players[1].session.ahead}`);
});

/** A packet of one frame from a host with three pads: the session, two words these tests have no use for, the frame, the count, the first pad's buttons. */
function onePad(session: number, frame: number, buttons: number): Uint32Array {
	const packet = new Uint32Array(5 + 3 * 7);
	packet[0] = session;
	packet[3] = frame;
	packet[4] = 1;
	packet[5] = buttons;
	return packet;
}

test('frames too far ahead of what a player can still use are left out, not put over frames it needs', () => {
	const player = new Player(0, [script(3)]);
	// The other player's pad for 200 frames arrives before this player has run one.
	for (let frame = 0; frame < 200; frame += 1) player.session.receive(onePad(1, frame, frame + 1));
	const pads = createInputControllerSnapshot().pads;
	player.session.latch(pads, pads);
	assert.equal(pads[1].buttons, 1, 'the first frame still has the pad that came for it');
});

test('a packet of the session the players were in before is left out', () => {
	const player = new Player(0, [script(3)]);
	player.session.receive(onePad(7, 0, 5));
	assert.equal(player.session.joined, false, 'the other player has not been heard in this session');
	player.session.receive(onePad(1, 0, 9));
	const pads = createInputControllerSnapshot().pads;
	player.session.latch(pads, pads);
	assert.equal(pads[1].buttons, 9);
});

test('a host\'s players sit at the pads of the machine that are its own, first to last', () => {
	const live: InputControllerInputSource = {
		sampleInputControllerSnapshot: (snapshot: InputControllerSnapshot): void => {
			snapshot.pads[0].buttons = 0x10;
			snapshot.pads[1].buttons = 0x20;
			snapshot.pads[2].buttons = 0x40;
		},
		supervisorRequestLineHigh: () => false,
		applyInputControllerVibrationEffect(): void {},
	};
	const input = new NetplayInput(live);
	assert.deepEqual([0, 1, 2, 3].map(pad => input.seatOfPad(pad)), [0, 1, 2, 3], 'alone, a host\'s players are the machine\'s');
	assert.deepEqual([0, 1, 2, 3].map(pad => input.ownerOfPad(pad)), [PadOwner.Here, PadOwner.Here, PadOwner.Here, PadOwner.Here]);
	input.session = new NetplaySession(0b1110, 1);
	assert.deepEqual([0, 1, 2, 3].map(pad => input.seatOfPad(pad)), [3, 0, 1, 2], 'a guest\'s first player is the machine\'s second');
	assert.deepEqual([0, 1, 2, 3].map(pad => input.ownerOfPad(pad)), [PadOwner.Elsewhere, PadOwner.Here, PadOwner.Here, PadOwner.Here]);
	const machine = createInputControllerSnapshot();
	input.sampleInputControllerSnapshot(machine, InputControllerSampleContext.Normal);
	assert.deepEqual(machine.pads.map(pad => pad.buttons), [0, 0x20, 0x40, 0], 'the machine gets the pads this host fills, and not what it holds for another\'s');
});
