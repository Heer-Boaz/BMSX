import type { HostNetplay, NetplayLink } from '../common/netplay/host';

type Signal =
	| { kind: 'peer' }
	| { kind: 'description'; description: RTCSessionDescriptionInit }
	| { kind: 'candidate'; candidate: RTCIceCandidateInit };

type SessionMessage =
	| { kind: 'state'; from: number; session: number; bytes: number }
	| { kind: 'pause'; paused: boolean }
	| { kind: 'leave' };

const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
// A message every browser takes whole.
const CHUNK_BYTES = 16 << 10;
const BUFFERED_BYTES = 1 << 20;

async function recode(bytes: Uint8Array, coder: CompressionStream | DecompressionStream): Promise<Uint8Array> {
	return new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(coder)).arrayBuffer());
}

/** Two players over the internet, browser to browser. Both open the same room of the signal
 * server, which passes on what the browsers need to find each other and nothing after that. The
 * player who was in the room first shares their machine.
 *
 * The machine, a pause and a leave go over a channel that delivers everything in order; the pads go
 * over one that never sends again, because every pad packet repeats what the other end still lacks. */
export class RtcNetplayLink implements NetplayLink {
	private readonly connection = new RTCPeerConnection({ iceServers: ICE_SERVERS });
	private readonly signal: WebSocket;
	private session!: RTCDataChannel;
	private pads!: RTCDataChannel;
	/** The other player's number: the one who was in the room first is player 0. */
	private other = 0;
	private sending = Promise.resolve();
	private incoming: { from: number; session: number; bytes: Uint8Array; filled: number } | null = null;

	/** `closed` is called once, when the players are no longer together or never got to be. */
	public constructor(private readonly netplay: HostNetplay, signalUrl: string, room: string, private readonly closed: (found: boolean) => void) {
		const { connection } = this;
		const signal = this.signal = new WebSocket(`${signalUrl}/${room}`);
		const send = (message: Signal): void => signal.send(JSON.stringify(message));
		signal.onmessage = async ({ data }: MessageEvent<string>): Promise<void> => {
			const message = JSON.parse(data) as Signal;
			switch (message.kind) {
				case 'peer':
					this.other = 1;
					this.adopt(connection.createDataChannel('session'));
					this.adopt(connection.createDataChannel('pads', { ordered: false, maxRetransmits: 0 }));
					await connection.setLocalDescription();
					send({ kind: 'description', description: connection.localDescription! });
					break;
				case 'description':
					await connection.setRemoteDescription(message.description);
					if (message.description.type === 'offer') {
						await connection.setLocalDescription();
						send({ kind: 'description', description: connection.localDescription! });
					}
					break;
				case 'candidate':
					await connection.addIceCandidate(message.candidate);
					break;
			}
		};
		// The players never found each other: the signal server cannot be reached.
		signal.onerror = (): void => closed(false);
		connection.onicecandidate = ({ candidate }): void => {
			if (candidate !== null && signal.readyState === WebSocket.OPEN) send({ kind: 'candidate', candidate: candidate.toJSON() });
		};
		connection.ondatachannel = ({ channel }): void => this.adopt(channel);
		connection.onconnectionstatechange = (): void => {
			if (connection.connectionState === 'failed') netplay.left();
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
			this.signal.close();
			if (this.other === 1) this.netplay.share(this);
		};
		channel.onclose = (): void => {
			this.netplay.left();
			this.closed(true);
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
		this.signal.close();
		this.connection.close();
	}

	public sendLeave(): void {
		this.tell({ kind: 'leave' });
		this.connection.close();
	}
}
