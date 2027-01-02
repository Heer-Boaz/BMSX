import type { HostNetplay, NetplayLink } from '../common/netplay/host';

/** What the players say to each other through the room, each to one other player, or to whoever is there. */
type Signal = { from: string; to?: string } & (
	| { kind: 'hello'; call: string }
	| { kind: 'full' }
	| { kind: 'description'; description: RTCSessionDescriptionInit }
	| { kind: 'candidate'; candidate: RTCIceCandidateInit });

/** Where players find each other, as the site that serves the player says. */
export type NetplayConfig = {
	/** A WebSocket address. Everything a player sends to a path of it reaches the others on that path. */
	readonly signal: string;
	readonly iceServers: RTCIceServer[];
};

type SessionMessage =
	| { kind: 'state'; session: number; pads: number; bytes: number }
	| { kind: 'pause'; paused: boolean }
	| { kind: 'leave' };

// A message every browser takes whole.
const CHUNK_BYTES = 16 << 10;
const BUFFERED_BYTES = 1 << 20;
/** How often a guest calls for the host. */
const HELLO_MS = 1000;
/** How often, and how many times in a row, a player tries to get back into the room. */
const ROOM_RETRY_MS = 2000;
const ROOM_TRIES = 5;
/** How long two players who met in the room look for a path between their browsers. */
const REACH_MS = 20000;

async function recode(bytes: Uint8Array, coder: CompressionStream | DecompressionStream): Promise<Uint8Array> {
	return new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(coder)).arrayBuffer());
}

/** Two players over the internet, browser to browser. Both open the same room of the signal
 * address, which passes on what the browsers need to find each other and nothing after that. The
 * player who invited is the host and shares their machine; the player who opened the invitation
 * is the guest, who calls for the host until the host answers or the guest gives up: the host may
 * be away to send the invitation, and how long to wait for them is the guest's to say.
 *
 * A guest keeps one name for a room as long as its tab lives, and every link of it calls with a
 * word of its own. A browser that loads the guest's page again, as a phone does after the player
 * looked at something else, calls under that name with another word, and the host, who stays in
 * the room to hear it, knows that its guest is at the door again: before the players were
 * together as much as after.
 *
 * A host plays with the first guest who calls, and tells any other that the game is full.
 *
 * A host is in the room for as long as the invitation stands, and a guest until the players are
 * together. A phone drops the room while its player looks at something else, to send the invitation
 * for one, and the room's server drops who says nothing for a while: a player goes back in when
 * the room closes on them and when their page shows again.
 *
 * The machine, a pause and a leave go over a channel that delivers everything in order; the pads go
 * over one that never sends again, because every pad packet repeats what the other end still lacks. */
export class RtcNetplayLink implements NetplayLink {
	private readonly connection: RTCPeerConnection;
	private signal!: WebSocket;
	private readonly shown: () => void;
	private readonly id: string;
	/** The player this one talks to, once there is one. */
	private peer: string | undefined;
	/** The word the guest's link calls with: the guest's own, or the one the host answered. */
	private call = crypto.getRandomValues(new Uint32Array(1))[0].toString(16);
	private found = false;
	private over = false;
	private session!: RTCDataChannel;
	private pads!: RTCDataChannel;
	private sending = Promise.resolve();
	private incoming: { session: number; pads: number; bytes: Uint8Array; filled: number } | null = null;

	/** `closed` is called once, when the players are no longer together or never got to be; with a
	 * line for the player when they never got to be. It is not called for a link that this player
	 * closed or left. */
	public constructor(private readonly netplay: HostNetplay, config: NetplayConfig, room: string, private readonly hosting: boolean,
		private readonly closed: (notice: string | null) => void) {
		const name = `bmsx.netplay.${room}`;
		this.id = (hosting ? null : sessionStorage.getItem(name)) ?? crypto.getRandomValues(new Uint32Array(1))[0].toString(16);
		if (!hosting) sessionStorage.setItem(name, this.id);
		const connection = this.connection = new RTCPeerConnection({ iceServers: config.iceServers });
		const send = (message: Signal): void => {
			if (this.signal.readyState === WebSocket.OPEN) this.signal.send(JSON.stringify(message));
		};
		const describe = async (): Promise<void> => {
			await connection.setLocalDescription();
			send({ kind: 'description', from: this.id, to: this.peer, description: connection.localDescription! });
		};
		// The players met in the room, and their browsers found no path to each other.
		const unreachable = (): void => {
			if (!this.found) this.end('PLAYER CANNOT BE REACHED');
		};
		let failures = 0;
		const enter = (): void => {
			if (this.over) return;
			if (this.signal !== undefined) this.signal.close();
			const signal = this.signal = new WebSocket(`${config.signal}/${room}`);
			signal.onopen = (): void => {
				failures = 0;
				if (hosting) return;
				const call = (): void => {
					if (this.peer !== undefined || signal.readyState !== WebSocket.OPEN) return;
					send({ kind: 'hello', from: this.id, call: this.call });
					setTimeout(call, HELLO_MS);
				};
				call();
			};
			const hear = async (message: Signal): Promise<void> => {
				switch (message.kind) {
					case 'hello':
						if (!hosting) return;
						// The first guest to call is the one. When they call with another word, their page
						// was loaded again: the guest this link answered is gone, and they come in anew.
						if (this.peer !== undefined) {
							if (message.from !== this.peer) send({ kind: 'full', from: this.id, to: message.from });
							else if (message.call !== this.call) this.end(null);
							return;
						}
						this.peer = message.from;
						this.call = message.call;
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
					case 'full':
						if (message.to === this.id) this.end('THE GAME IS FULL');
						break;
				}
			};
			signal.onmessage = ({ data }: MessageEvent<string>): void => void hear(JSON.parse(data) as Signal).catch(this.failed);
			signal.onclose = (): void => {
				if (signal !== this.signal || this.over || (this.found && !hosting)) return;
				// Players who are together play on without the room; a room nobody can get into is over.
				failures += 1;
				if (failures === ROOM_TRIES && !this.found) this.end('ONLINE PLAY CANNOT BE REACHED');
				else setTimeout(enter, ROOM_RETRY_MS);
			};
		};
		enter();
		this.shown = (): void => {
			if (document.visibilityState === 'visible' && (hosting || !this.found)) enter();
		};
		document.addEventListener('visibilitychange', this.shown);
		connection.onicecandidate = ({ candidate }): void => {
			if (candidate !== null) send({ kind: 'candidate', from: this.id, to: this.peer, candidate: candidate.toJSON() });
		};
		connection.ondatachannel = ({ channel }): void => this.adopt(channel);
		connection.onconnectionstatechange = (): void => {
			if (connection.connectionState !== 'failed') return;
			if (this.found) this.end(null);
			else unreachable();
		};
	}

	/** Something the link does in its own time went wrong: the player is told, and the cause is for whoever has to find it. */
	private readonly failed = (error: unknown): void => {
		console.error(error);
		this.end('ONLINE PLAY FAILED');
	};

	/** The players are no longer together, or never got to be, and not by this player's doing. */
	private end(notice: string | null): void {
		if (this.over) return;
		this.close();
		this.netplay.left();
		this.closed(notice);
	}

	private adopt(channel: RTCDataChannel): void {
		channel.binaryType = 'arraybuffer';
		if (channel.label === 'pads') {
			this.pads = channel;
			channel.onmessage = ({ data }: MessageEvent<ArrayBuffer>): void => this.netplay.receivePads(new Uint32Array(data));
			return;
		}
		this.session = channel;
		channel.bufferedAmountLowThreshold = BUFFERED_BYTES;
		channel.onopen = (): void => {
			// The browsers have found each other. The host stays in the room, for a guest who comes back.
			this.found = true;
			if (!this.hosting) {
				this.signal.close();
				return;
			}
			this.netplay.share(this);
		};
		channel.onclose = (): void => this.end(null);
		channel.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>): void => {
			if (typeof data !== 'string') {
				this.receiveChunk(new Uint8Array(data));
				return;
			}
			const message = JSON.parse(data) as SessionMessage;
			switch (message.kind) {
				case 'state':
					this.incoming = { session: message.session, pads: message.pads, bytes: new Uint8Array(message.bytes), filled: 0 };
					break;
				case 'pause':
					this.netplay.otherPause(message.paused);
					break;
				case 'leave':
					this.end(null);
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
			.then(state => this.netplay.join(incoming.session, incoming.pads, state, this))
			.catch(this.failed);
	}

	private tell(message: SessionMessage): void {
		if (this.session.readyState === 'open') this.session.send(JSON.stringify(message));
	}

	public sendPads(packet: Uint32Array): void {
		if (this.pads.readyState === 'open') this.pads.send(packet as Uint32Array<ArrayBuffer>);
	}

	/** A machine is mostly memory that holds little: it goes packed, a piece at a time, and waits
	 * when the channel holds more than it has sent. One machine goes after another. */
	public sendState(session: number, pads: number, state: Uint8Array): void {
		this.sending = this.sending.then(async () => {
			const channel = this.session, packed = await recode(state, new CompressionStream('deflate-raw'));
			this.tell({ kind: 'state', session, pads, bytes: packed.length });
			for (let offset = 0; offset < packed.length && channel.readyState === 'open'; offset += CHUNK_BYTES) {
				channel.send(packed.subarray(offset, offset + CHUNK_BYTES) as Uint8Array<ArrayBuffer>);
				if (channel.bufferedAmount > BUFFERED_BYTES) {
					await new Promise(resolve => channel.addEventListener('bufferedamountlow', resolve, { once: true }));
				}
			}
		}).catch(this.failed);
	}

	public sendPause(paused: boolean): void {
		this.tell({ kind: 'pause', paused });
	}

	/** This player is done with the link, whether or not anybody came. */
	public close(): void {
		this.over = true;
		document.removeEventListener('visibilitychange', this.shown);
		this.signal.close();
		this.connection.close();
	}

	public sendLeave(): void {
		this.tell({ kind: 'leave' });
		this.close();
	}
}
