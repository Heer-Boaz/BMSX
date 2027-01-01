import {
	INPUT_CONTROLLER_PAD_AXIS_COUNT, INPUT_CONTROLLER_PAD_COUNT,
	type InputControllerPadSnapshot, type InputControllerPadSnapshots,
} from 'bmsx-machine/machine/devices/input/contracts';

/** Frames a machine may run past the newest frame it holds every player's pad of. */
export const NETPLAY_WINDOW = 16;

const PAD_WORDS = 1 + INPUT_CONTROLLER_PAD_AXIS_COUNT;
// A peer stops NETPLAY_WINDOW frames past what it holds of us, and so do we: its frames stay within
// two windows of the oldest frame that is still open.
const RING_FRAMES = 64;
const RING_MASK = RING_FRAMES - 1;
const PACKET_FRAMES = 32;
// Packet: the session it belongs to, the count of the receiver's frames the sender holds without a gap, how many frames the
// sender is past the newest frame it has seen of the receiver, the first frame carried, the number
// of frames, then PAD_WORDS words per frame.
const PACKET_SESSION = 0;
const PACKET_ACK = 1;
const PACKET_LEAD = 2;
const PACKET_FIRST = 3;
const PACKET_COUNT = 4;
const PACKET_PADS = 5;

/** The pads of one shared machine, frame by frame: this player's own, and the other players' as far
 * as they have arrived. A frame that runs before a player's pad arrived repeats that player's newest
 * pad; when the pad arrives and differs, the machine goes back to that frame. */
export class NetplaySession {
	/** The frame the machine latches next. */
	public frame = 0;
	/** The frames this player's pad was read for. Below it a frame runs again. */
	public head = 0;
	/** The oldest frame that ran on a wrong guess, or -1. */
	public rollbackFrame = -1;
	private readonly words = new Uint32Array(RING_FRAMES * INPUT_CONTROLLER_PAD_COUNT * PAD_WORDS);
	/** Per ring slot: the frame whose real pad it holds. */
	private readonly held = new Int32Array(RING_FRAMES * INPUT_CONTROLLER_PAD_COUNT).fill(-1);
	/** Per player: the frames held of them without a gap. */
	private readonly received = new Int32Array(INPUT_CONTROLLER_PAD_COUNT);
	/** Per player: the frames they hold of this player without a gap. */
	private readonly acked = new Int32Array(INPUT_CONTROLLER_PAD_COUNT);
	/** Per player: the newest count of their frames a packet showed, and how far past this player's
	 * frames they said they were in that packet. */
	private readonly seen = new Int32Array(INPUT_CONTROLLER_PAD_COUNT);
	private readonly theirLead = new Int32Array(INPUT_CONTROLLER_PAD_COUNT);
	/** Bit per player a packet came from. */
	private heard = 0;
	private readonly packet = new Uint32Array(PACKET_PADS + PACKET_FRAMES * PAD_WORDS);

	/** `id` tells this session's packets from those of the session the players were in before. */
	public constructor(public readonly local: number, public readonly players: number, public readonly id: number) {}

	/** The frames every player's pad is held of: the machine state before this frame is final. */
	public get confirmed(): number {
		let confirmed = this.head;
		for (let player = 0; player < this.players; player += 1) {
			if (player !== this.local && this.received[player] < confirmed) confirmed = this.received[player];
		}
		return confirmed;
	}

	/** Whether every player is there: a packet came from each. */
	public get joined(): boolean { return (this.heard | 1 << this.local) === (1 << this.players) - 1; }

	/** How many frames this player runs ahead of the player who is furthest behind. Both ends of a
	 * link see the other through the same delay, so half the difference of what they see is the lead. */
	public get ahead(): number {
		let ahead = 0;
		for (let player = 0; player < this.players; player += 1) {
			if (player === this.local) continue;
			const lead = (this.head - this.seen[player] - this.theirLead[player]) >> 1;
			if (lead > ahead) ahead = lead;
		}
		return ahead;
	}

	/** Whether the machine may latch its next frame. */
	public get open(): boolean { return this.frame - this.confirmed < NETPLAY_WINDOW; }

	/** The pads of the next frame. `local` is read only for a frame that runs for the first time. */
	public latch(local: InputControllerPadSnapshot, pads: InputControllerPadSnapshots): void {
		const frame = this.frame, words = this.words, held = this.held;
		const base = (frame & RING_MASK) * INPUT_CONTROLLER_PAD_COUNT;
		if (frame === this.head) {
			const offset = (base + this.local) * PAD_WORDS;
			words[offset] = local.buttons;
			words.set(local.axesQ16, offset + 1);
			held[base + this.local] = frame;
			this.head = frame + 1;
		}
		for (let player = 0; player < INPUT_CONTROLLER_PAD_COUNT; player += 1) {
			const pad = pads[player];
			if (player >= this.players) {
				pad.buttons = 0;
				pad.axesQ16.fill(0);
				continue;
			}
			const offset = (base + player) * PAD_WORDS;
			if (held[base + player] !== frame) {
				const newest = this.received[player] - 1;
				if (newest < 0) words.fill(0, offset, offset + PAD_WORDS);
				else {
					const source = ((newest & RING_MASK) * INPUT_CONTROLLER_PAD_COUNT + player) * PAD_WORDS;
					words.copyWithin(offset, source, source + PAD_WORDS);
				}
			}
			pad.buttons = words[offset];
			pad.axesQ16.set(words.subarray(offset + 1, offset + PAD_WORDS));
		}
		this.frame = frame + 1;
	}

	/** Go back to `frame`, at or before the oldest frame that ran on a wrong guess. The caller
	 * restores the machine to it. */
	public rollback(frame: number): void {
		this.rollbackFrame = -1;
		this.frame = frame;
	}

	/** What to send a player now: every frame of ours they do not hold yet. */
	public packetFor(player: number): Uint32Array {
		const packet = this.packet, first = this.acked[player];
		const count = Math.min(this.head - first, PACKET_FRAMES);
		packet[PACKET_SESSION] = this.id;
		packet[PACKET_ACK] = this.received[player];
		packet[PACKET_LEAD] = this.head - this.seen[player];
		packet[PACKET_FIRST] = first;
		packet[PACKET_COUNT] = count;
		for (let index = 0; index < count; index += 1) {
			const source = (((first + index) & RING_MASK) * INPUT_CONTROLLER_PAD_COUNT + this.local) * PAD_WORDS;
			packet.set(this.words.subarray(source, source + PAD_WORDS), PACKET_PADS + index * PAD_WORDS);
		}
		return packet.subarray(0, PACKET_PADS + count * PAD_WORDS);
	}

	/** A packet from a player. Packets may be lost, repeated and out of order. */
	public receive(player: number, packet: Uint32Array): void {
		if (packet[PACKET_SESSION] !== this.id) return;
		const words = this.words, held = this.held;
		this.heard |= 1 << player;
		// The other end is another person's machine: its numbers stay inside what this end holds.
		if (packet[PACKET_ACK] > this.acked[player] && packet[PACKET_ACK] <= this.head) this.acked[player] = packet[PACKET_ACK];
		const first = packet[PACKET_FIRST];
		const count = Math.min(packet[PACKET_COUNT], Math.floor((packet.length - PACKET_PADS) / PAD_WORDS));
		if (first + count >= this.seen[player]) {
			this.seen[player] = first + count;
			this.theirLead[player] = packet[PACKET_LEAD] | 0;
		}
		let received = this.received[player];
		// The ring holds the frames from the newest one every player's pad is held of: guesses copy from
		// it, and a rollback goes no further back. A frame a full ring past it would take its place.
		const limit = this.confirmed + RING_FRAMES - 1;
		for (let index = 0; index < count; index += 1) {
			const frame = first + index;
			if (frame < received || frame >= limit) continue;
			const slot = (frame & RING_MASK) * INPUT_CONTROLLER_PAD_COUNT + player;
			if (held[slot] === frame) continue;
			const offset = slot * PAD_WORDS, source = PACKET_PADS + index * PAD_WORDS;
			if (frame < this.frame && (this.rollbackFrame < 0 || frame < this.rollbackFrame)) {
				for (let word = 0; word < PAD_WORDS; word += 1) {
					if (words[offset + word] !== packet[source + word]) {
						this.rollbackFrame = frame;
						break;
					}
				}
			}
			words.set(packet.subarray(source, source + PAD_WORDS), offset);
			held[slot] = frame;
		}
		while (held[(received & RING_MASK) * INPUT_CONTROLLER_PAD_COUNT + player] === received) received += 1;
		this.received[player] = received;
	}
}
