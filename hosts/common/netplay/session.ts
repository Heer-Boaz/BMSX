import {
	INPUT_CONTROLLER_PAD_AXIS_COUNT, INPUT_CONTROLLER_PAD_COUNT,
	type InputControllerPadSnapshots,
} from 'bmsx-machine/machine/devices/input/contracts';

/** Frames a machine may run past the newest frame it holds the other host's pads of. */
export const NETPLAY_WINDOW = 16;

const PAD_WORDS = 1 + INPUT_CONTROLLER_PAD_AXIS_COUNT;
// A peer stops NETPLAY_WINDOW frames past what it holds of us, and so do we: its frames stay within
// two windows of the oldest frame that is still open.
const RING_FRAMES = 64;
const RING_MASK = RING_FRAMES - 1;
const PACKET_FRAMES = 32;
// Packet: the session it belongs to, the count of the receiver's frames the sender holds without a gap, how many frames the
// sender is past the newest frame it has seen of the receiver, the first frame carried, the number
// of frames, then per frame PAD_WORDS words for each of the sender's pads, lowest pad first.
const PACKET_SESSION = 0;
const PACKET_ACK = 1;
const PACKET_LEAD = 2;
const PACKET_FIRST = 3;
const PACKET_COUNT = 4;
const PACKET_PADS = 5;

const FRAME_WORDS = INPUT_CONTROLLER_PAD_COUNT * PAD_WORDS;

/** The pads of one machine that two hosts share, frame by frame. Every pad of the machine is one
 * host's: this host's own are read here, the other host's arrive. A frame that runs before the
 * other's pads arrived repeats their newest pads; when the pads arrive and differ, the machine
 * goes back to that frame. */
export class NetplaySession {
	/** The frame the machine latches next. */
	public frame = 0;
	/** The frames this host's pads were read for. Below it a frame runs again. */
	public head = 0;
	/** The oldest frame that ran on a wrong guess, or -1. */
	public rollbackFrame = -1;
	/** Whether the other host is there: a packet came from it. */
	public joined = false;
	private readonly words = new Uint32Array(RING_FRAMES * FRAME_WORDS);
	/** Per ring slot: the frame whose pads of the other host it holds. */
	private readonly held = new Int32Array(RING_FRAMES).fill(-1);
	/** The frames held of the other host without a gap. */
	private received = 0;
	/** The frames the other host holds of this one without a gap. */
	private acked = 0;
	/** The newest count of the other host's frames a packet showed, and how far past this host's
	 * frames it said it was in that packet. */
	private seen = 0;
	private theirLead = 0;
	private readonly minePads: number[] = [];
	private readonly theirPads: number[] = [];
	private readonly packetWords = new Uint32Array(PACKET_PADS + PACKET_FRAMES * FRAME_WORDS);

	/** `mine` has a bit for every pad of the machine that this host plays; the others are the other
	 * host's. `id` tells this session's packets from those of the session the hosts were in before. */
	public constructor(public readonly mine: number, public readonly id: number) {
		for (let pad = 0; pad < INPUT_CONTROLLER_PAD_COUNT; pad += 1) ((mine >> pad & 1) !== 0 ? this.minePads : this.theirPads).push(pad);
	}

	/** The frames both hosts' pads are held of: the machine state before this frame is final. */
	public get confirmed(): number { return Math.min(this.head, this.received); }

	/** How many frames this host runs ahead of the other. Both ends of a link see the other through
	 * the same delay, so half the difference of what they see is the lead. */
	public get ahead(): number { return Math.max(0, (this.head - this.seen - this.theirLead) >> 1); }

	/** Whether the machine may latch its next frame. */
	public get open(): boolean { return this.frame - this.confirmed < NETPLAY_WINDOW; }

	/** The pads of the next frame. `local` holds this host's pads, and is read only for a frame that runs for the first time. */
	public latch(local: InputControllerPadSnapshots, pads: InputControllerPadSnapshots): void {
		const frame = this.frame, words = this.words;
		const base = (frame & RING_MASK) * FRAME_WORDS;
		if (frame === this.head) {
			for (const pad of this.minePads) {
				const offset = base + pad * PAD_WORDS;
				words[offset] = local[pad].buttons;
				words.set(local[pad].axesQ16, offset + 1);
			}
			this.head = frame + 1;
		}
		if (this.held[frame & RING_MASK] !== frame) {
			const newest = this.received - 1;
			for (const pad of this.theirPads) {
				const offset = base + pad * PAD_WORDS;
				if (newest < 0) words.fill(0, offset, offset + PAD_WORDS);
				else {
					const source = (newest & RING_MASK) * FRAME_WORDS + pad * PAD_WORDS;
					words.copyWithin(offset, source, source + PAD_WORDS);
				}
			}
		}
		for (let pad = 0; pad < INPUT_CONTROLLER_PAD_COUNT; pad += 1) {
			const offset = base + pad * PAD_WORDS;
			pads[pad].buttons = words[offset];
			pads[pad].axesQ16.set(words.subarray(offset + 1, offset + PAD_WORDS));
		}
		this.frame = frame + 1;
	}

	/** Go back to `frame`, at or before the oldest frame that ran on a wrong guess. The caller
	 * restores the machine to it. */
	public rollback(frame: number): void {
		this.rollbackFrame = -1;
		this.frame = frame;
	}

	/** What to send the other host now: every frame of ours it does not hold yet. */
	public packet(): Uint32Array {
		const packet = this.packetWords, first = this.acked;
		const count = Math.min(this.head - first, PACKET_FRAMES);
		packet[PACKET_SESSION] = this.id;
		packet[PACKET_ACK] = this.received;
		packet[PACKET_LEAD] = this.head - this.seen;
		packet[PACKET_FIRST] = first;
		packet[PACKET_COUNT] = count;
		let at = PACKET_PADS;
		for (let index = 0; index < count; index += 1) {
			const base = ((first + index) & RING_MASK) * FRAME_WORDS;
			for (const pad of this.minePads) {
				packet.set(this.words.subarray(base + pad * PAD_WORDS, base + (pad + 1) * PAD_WORDS), at);
				at += PAD_WORDS;
			}
		}
		return packet.subarray(0, at);
	}

	/** A packet from the other host. Packets may be lost, repeated and out of order. */
	public receive(packet: Uint32Array): void {
		if (packet[PACKET_SESSION] !== this.id) return;
		const words = this.words, held = this.held, theirPads = this.theirPads;
		this.joined = true;
		// The other end is another person's machine: its numbers stay inside what this end holds.
		if (packet[PACKET_ACK] > this.acked && packet[PACKET_ACK] <= this.head) this.acked = packet[PACKET_ACK];
		const first = packet[PACKET_FIRST], frameWords = theirPads.length * PAD_WORDS;
		const count = Math.min(packet[PACKET_COUNT], Math.floor((packet.length - PACKET_PADS) / frameWords));
		if (first + count >= this.seen) {
			this.seen = first + count;
			this.theirLead = packet[PACKET_LEAD] | 0;
		}
		let received = this.received;
		// The ring holds the frames from the newest one both hosts' pads are held of: guesses copy from
		// it, and a rollback goes no further back. A frame a full ring past it would take its place.
		const limit = this.confirmed + RING_FRAMES - 1;
		for (let index = 0; index < count; index += 1) {
			const frame = first + index, slot = frame & RING_MASK;
			if (frame < received || frame >= limit || held[slot] === frame) continue;
			let wrong = frame >= this.frame || (this.rollbackFrame >= 0 && frame >= this.rollbackFrame) ? -1 : 0;
			for (let their = 0; their < theirPads.length; their += 1) {
				const offset = slot * FRAME_WORDS + theirPads[their] * PAD_WORDS, source = PACKET_PADS + index * frameWords + their * PAD_WORDS;
				for (let word = 0; wrong === 0 && word < PAD_WORDS; word += 1) {
					if (words[offset + word] !== packet[source + word]) wrong = 1;
				}
				words.set(packet.subarray(source, source + PAD_WORDS), offset);
			}
			if (wrong === 1) this.rollbackFrame = frame;
			held[slot] = frame;
		}
		while (held[received & RING_MASK] === received) received += 1;
		this.received = received;
	}
}
