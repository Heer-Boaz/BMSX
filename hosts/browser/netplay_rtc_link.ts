import type { HostNetplay, NetplayLink } from '../common/netplay/host';

/** What the players say to each other through the room, each to one other player, or to whoever is there. */
type Signal = { from: string; to?: string } & (
	| { kind: 'hello' }
	| { kind: 'description'; description: RTCSessionDescriptionInit }
	| { kind: 'candidate'; candidate: RTCIceCandidateInit });

/** Where players find each other, as the site that serves the player says. */
export type NetplayConfig = {
	/** A WebSocket address. Everything a player sends to a path of it reaches the others on that path. */
	readonly signal: string;
	readonly iceServers: RTCIceServer[];
};

type SessionMessage =
	| { kind: 'state'; from: number; session: number; bytes: number }
	| { kind: 'pause'; paused: boolean }
	| { kind: 'leave' };

// A message every browser takes whole.
const CHUNK_BYTES = 16 << 10;
const BUFFERED_BYTES = 1 << 20;
const HELLO_MS = 1000;
/** How long a guest calls for the host. */
const HELLOS = 10;
/** How long two players who met in the room look for a path between their browsers. */
const REACH_MS = 20000;

async function recode(bytes: Uint8Array, coder: CompressionStream | DecompressionStream): Promise<Uint8Array> {
	return new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(coder)).arrayBuffer());
}

/** Two players over the internet, browser to browser. Both open the same room of the signal
 * address, which passes on what the browsers need to find each other and nothing after that. The
 * player who invited is the host and shares their machine; the player who opened the invitation
 * is the guest, who calls for the host until the host answers.
 *
 * The machine, a pause and a leave go over a channel that delivers everything in order; the pads go
 * over one that never sends again, because every pad packet repeats what the other end still lacks. */
export class RtcNetplayLink implements NetplayLink {
	private readonly connection: RTCPeerConnection;
	private readonly signal: WebSocket;
	private readonly id = crypto.getRandomValues(new Uint32Array(1))[0].toString(16);
	/** The player this one talks to, once there is one. */
	private peer: string | undefined;
	private found = false;
	private session!: RTCDataChannel;
	private pads!: RTCDataChannel;
	/** The other player's number: the host is player 0. */
	private readonly other: number;
	private sending = Promise.resolve();
	private incoming: { from: number; session: number; bytes: Uint8Array; filled: number } | null = null;

	/** `closed` is called once, when the players are no longer together or never got to be; with
	 * a line for the player when they never got to be. */
	public constructor(private readonly netplay: HostNetplay, config: NetplayConfig, room: string, hosting: boolean,
		private readonly closed: (notice: string | null) => void) {
		this.other = hosting ? 1 : 0;
		const connection = this.connection = new RTCPeerConnection({ iceServers: config.iceServers });
		const signal = this.signal = new WebSocket(`${config.signal}/${room}`);
		const send = (message: Signal): void => signal.send(JSON.stringify(message));
		const describe = async (): Promise<void> => {
			await connection.setLocalDescription();
			send({ kind: 'description', from: this.id, to: this.peer, description: connection.localDescription! });
		};
		// The players met in the room, and their browsers found no path to each other.
		const unreachable = (): void => {
			if (this.found) return;
			this.close();
			closed('PLAYER CANNOT BE REACHED');
		};
		signal.onopen = (): void => {
			if (hosting) return;
			let hellos = 0;
			const call = (): void => {
				if (this.peer !== undefined || signal.readyState !== WebSocket.OPEN) return;
				if (hellos === HELLOS) {
					signal.close();
					return;
				}
				hellos += 1;
				send({ kind: 'hello', from: this.id });
				setTimeout(call, HELLO_MS);
			};
			call();
		};
		signal.onmessage = async ({ data }: MessageEvent<string>): Promise<void> => {
			const message = JSON.parse(data) as Signal;
			switch (message.kind) {
				case 'hello':
					// The first guest to call is the one.
					if (!hosting || this.peer !== undefined) return;
					this.peer = message.from;
					setTimeout(unreachable, REACH_MS);
					this.adopt(connection.createDataChannel('session'));
					this.adopt(connection.createDataChannel('pads', { ordered: false, maxRetransmits: 0 }));
					await describe();
					break;
				case 'description':
					if (message.to !== this.id) return;
					if (this.peer === undefined) setTimeout(unreachable, REACH_MS);
					this.peer = message.from;
					await connection.setRemoteDescription(message.description);
					if (message.description.type === 'offer') await describe();
					break;
				case 'candidate':
					if (message.to === this.id) await connection.addIceCandidate(message.candidate);
					break;
			}
		};
		// The room closed before the players were together: it cannot be reached, or nobody answered.
		signal.onclose = (): void => {
			if (!this.found) closed(hosting || this.peer !== undefined ? 'ONLINE PLAY CANNOT BE REACHED' : 'HOST UNAVAILABLE');
		};
		connection.onicecandidate = ({ candidate }): void => {
			if (candidate !== null && signal.readyState === WebSocket.OPEN) send({ kind: 'candidate', from: this.id, to: this.peer, candidate: candidate.toJSON() });
		};
		connection.ondatachannel = ({ channel }): void => this.adopt(channel);
		connection.onconnectionstatechange = (): void => {
			if (connection.connectionState !== 'failed') return;
			if (this.found) netplay.left();
			else unreachable();
		};
	}

	private adopt(channel: RTCDataChannel): void {
		channel.binaryType = 'arraybuffer';
		if (channel.label === 'pads') {
			this.pads = channel;
			channel.onmessage = ({ data }: MessageEvent<ArrayBuffer>): void => this.netplay.receivePads(this.other, new Uint32Array(data));
			return;
		}
		this.session = channel;
		channel.bufferedAmountLowThreshold = BUFFERED_BYTES;
		channel.onopen = (): void => {
			// The browsers have found each other.
			this.found = true;
			this.signal.close();
			if (this.other === 1) this.netplay.share(this);
		};
		channel.onclose = (): void => {
			this.netplay.left();
			this.closed(null);
		};
		channel.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>): void => {
			if (typeof data !== 'string') {
				this.receiveChunk(new Uint8Array(data));
				return;
			}
			const message = JSON.parse(data) as SessionMessage;
			switch (message.kind) {
				case 'state':
					this.incoming = { from: message.from, session: message.session, bytes: new Uint8Array(message.bytes), filled: 0 };
					break;
				case 'pause':
					this.netplay.otherPause(message.paused);
					break;
				case 'leave':
					this.netplay.left();
					this.connection.close();
					break;
			}
		};
	}

	private receiveChunk(chunk: Uint8Array): void {
		const incoming = this.incoming!;
		incoming.bytes.set(chunk, incoming.filled);
		incoming.filled += chunk.length;
		if (incoming.filled < incoming.bytes.length) return;
		this.incoming = null;
		void recode(incoming.bytes, new DecompressionStream('deflate-raw'))
			.then(state => this.netplay.join(incoming.from, incoming.session, state, this));
	}

	private tell(message: SessionMessage): void {
		if (this.session.readyState === 'open') this.session.send(JSON.stringify(message));
	}

	public sendPads(_player: number, packet: Uint32Array): void {
		if (this.pads.readyState === 'open') this.pads.send(packet as Uint32Array<ArrayBuffer>);
	}

	/** A machine is mostly memory that holds little: it goes packed, a piece at a time, and waits
	 * when the channel holds more than it has sent. One machine goes after another. */
	public sendState(_player: number, session: number, state: Uint8Array): void {
		this.sending = this.sending.then(async () => {
			const channel = this.session, packed = await recode(state, new CompressionStream('deflate-raw'));
			this.tell({ kind: 'state', from: 1 - this.other, session, bytes: packed.length });
			for (let offset = 0; offset < packed.length && channel.readyState === 'open'; offset += CHUNK_BYTES) {
				channel.send(packed.subarray(offset, offset + CHUNK_BYTES) as Uint8Array<ArrayBuffer>);
				if (channel.bufferedAmount > BUFFERED_BYTES) {
					await new Promise(resolve => channel.addEventListener('bufferedamountlow', resolve, { once: true }));
				}
			}
		});
	}

	public sendPause(paused: boolean): void {
		this.tell({ kind: 'pause', paused });
	}

	/** Nobody came, and nobody is waited for any longer. */
	public close(): void {
		this.found = true;
		this.signal.close();
		this.connection.close();
	}

	public sendLeave(): void {
		this.tell({ kind: 'leave' });
		this.connection.close();
	}
}
