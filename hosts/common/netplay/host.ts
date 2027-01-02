import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import {
	applyRuntimeCheckpointState, applyRuntimeSaveState, captureRuntimeCheckpointState, captureRuntimeSaveState,
	RuntimeRestoreOrigin, type RuntimeCheckpointState,
} from 'bmsx-machine/machine/runtime/save_state';
import { decodeRuntimeSaveState, encodeRuntimeSaveState } from 'bmsx-machine/machine/runtime/save_state/codec';
import type { VideoMemoryImage } from 'bmsx-common/memory_image';
import { APU_SAMPLE_RAM_BYTES } from 'bmsx-spec/audio/apu';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { HostAudioOutput } from '../audio_output';
import type { HostFrameSession } from '../frame_session';
import { LogLevel, type LogOutput } from '../log';
import type { RenderPresentationState } from '../presentation_state';
import { executeHostLogicalTick, executeHostUpdate, serviceNextGxBackendRequest, type HostUpdate } from '../machine_step';
import type { Input } from '../input/manager';
import type { NetplayInput } from './input';
import { NETPLAY_WINDOW, NetplaySession } from './session';

/** The way to the other players. What arrives from them goes to `receivePads` and `join`. */
export interface NetplayLink {
	/** A pad packet. It may be lost, repeated or overtaken. */
	sendPads(player: number, packet: Uint32Array): void;
	/** The machine a player goes on from, and the number of the session that starts there. It arrives whole. */
	sendState(player: number, session: number, state: Uint8Array): void;
	/** This player's host has stopped running frames, or runs them again. It arrives, in order with the machines. */
	sendPause(paused: boolean): void;
	/** This player plays on alone. */
	sendLeave(): void;
}

// The machine at the start of a frame, whole: a rollback copies it back. One is kept per frame of
// the window and its two ends, and each is written over when its frame is too old to go back to.
const KEPT_FRAMES = NETPLAY_WINDOW + 2;
type KeptFrame = {
	frame: number;
	ram: Uint8Array;
	samples: Uint8Array;
	cartridge: Uint8Array | null;
	video: VideoMemoryImage;
	state: RuntimeCheckpointState | undefined;
};
/** Frames between kept machine states: keeping one costs about as much as running two frames. */
const CHECKPOINT_FRAMES = 1;
const CATCH_UP_FRAMES = 3;
const LEAD_FRAMES = 2;
const LEAD_PACE = 0.75;
const PLAYERS = 2;
/** A player is told of a wait that lasts longer than a hitch in the link. */
const WAIT_NOTICE_MS = 500;

/** Runs a machine that players on other hosts share: every player's host runs it, on the same pads.
 * The session says which pads each frame has; this keeps the machine at every frame's start, and
 * when a frame ran on a wrong guess it puts the machine back there and runs the frames again,
 * unseen and unheard.
 *
 * A player whose host stops running frames, in its menu, says so and the others stand still. A player
 * who puts another machine in its place, by a load or a reboot, sends that machine to the others,
 * and a new session starts from it. */
export class HostNetplay {
	/** The session the machine is in, or null. */
	public session: NetplaySession | null = null;
	private link!: NetplayLink;
	private local = 0;
	/** The number of the newest session this player started or was sent. */
	private sessions = 0;
	/** Frames the machine has run since the session started. */
	private frame = 0;
	/** The frame the players have seen up to; below it the machine is running frames again. */
	private present = 0;
	private tickOpen = false;
	private owedMs = 0;
	private waitedMs = 0;
	private paused = false;
	private otherPaused = false;
	private kept: KeptFrame[] = [];

	public constructor(
		private readonly runtime: Runtime,
		private readonly presenter: VideoPresenter,
		private readonly presentation: RenderPresentationState,
		private readonly input: NetplayInput,
		/** The player's own devices: what played the first player alone plays their place in a session. */
		private readonly devices: Input,
		private readonly frameSession: HostFrameSession,
		private readonly audioOutput: HostAudioOutput,
		private readonly logOutput: LogOutput,
		/** Shows the player a line about the session. */
		private readonly notify: (text: string) => void,
	) {}

	/** Take a second player in: they get this machine as it stands, and from there both share it. */
	public share(link: NetplayLink): void {
		this.link = link;
		this.local = 0;
		this.send();
	}

	/** The others get this machine as it stands, and a new session starts from it. */
	private readonly send = (): void => {
		void this.frameSession.rewind.tasks.schedule(async () => {
			const runtime = this.runtime;
			await this.presenter.backend.captureGxGpuVramSnapshot(runtime.machine.gxGpu);
			const state = encodeRuntimeSaveState(captureRuntimeSaveState(runtime));
			this.sessions += 1;
			for (let player = 0; player < PLAYERS; player += 1) {
				if (player !== this.local) this.link.sendState(player, this.sessions, state);
			}
			this.start();
		}, this.onError);
	};

	/** Play on the machine a player sent: at first as the second player, later as who this player
	 * already is. When two players send a machine at once, the lower-numbered player's is the one. */
	public join(from: number, session: number, state: Uint8Array, link: NetplayLink): void {
		if (this.session === null) this.local = 1;
		else if (session < this.sessions || (session === this.sessions && from > this.local)) return;
		this.link = link;
		this.sessions = session;
		void this.frameSession.rewind.tasks.schedule(() => {
			if (session !== this.sessions) return;
			const runtime = this.runtime;
			applyRuntimeSaveState(runtime, decodeRuntimeSaveState(state,
				runtime.machine.memory.ramByteCount(), runtime.machine.gxGpu.readVramSnapshotBytes().byteLength));
			this.presentation.reset(this.presenter, runtime);
			this.presentation.requestRestoredPresentation();
			this.frameSession.syncMachineOutput(runtime, this.audioOutput);
			this.audioOutput.restart(runtime.timing.ufpsScaled);
			// The controls move with the player: what they had as the first player is now their own place's.
			if (this.session === null) this.devices.swapPlayerDevices(1, this.local + 1);
			this.start();
		}, this.onError);
	}

	public receivePads(player: number, packet: Uint32Array): void {
		if (this.session !== null) this.session.receive(player, packet);
	}

	/** This player's host stops running frames, or runs them again. */
	public pause(paused: boolean): void {
		if (this.session === null || paused === this.paused) return;
		this.paused = paused;
		this.link.sendPause(paused);
	}

	/** Another player's host stops running frames, or runs them again. */
	public otherPause(paused: boolean): void {
		this.otherPaused = paused;
	}

	/** This player plays on alone, on the machine as it stands. */
	public leave(): void {
		if (this.session === null) return;
		this.link.sendLeave();
		this.stop();
	}

	/** Another player plays on alone, and so does this one. */
	public left(): void {
		if (this.session === null) return;
		this.stop();
		this.notify('PLAYER LEFT');
	}

	/** From here the machine is the session's. Every player starts from the same machine state. */
	private start(): void {
		const runtime = this.runtime, frameSession = this.frameSession;
		frameSession.rewind.setEnabled(false);
		frameSession.onMachineReplaced = this.send;
		this.input.session = this.session = new NetplaySession(this.local, PLAYERS, this.sessions);
		this.frame = 0;
		this.present = 0;
		this.tickOpen = false;
		this.owedMs = 0;
		this.waitedMs = 0;
		if (this.kept.length === 0) {
			const ramBytes = runtime.machine.memory.ramByteCount(), cartBytes = runtime.machine.cartridgeController.ramByteCount();
			// A backend that holds VRAM itself keeps it per slot; the others get the bytes.
			const videoBytes = this.presenter.backend.type === 'headless' ? runtime.model.gxGpuVramBytes : 0;
			for (let slot = 0; slot < KEPT_FRAMES; slot += 1) {
				this.kept[slot] = {
					frame: -1, ram: new Uint8Array(ramBytes), samples: new Uint8Array(APU_SAMPLE_RAM_BYTES),
					cartridge: cartBytes === 0 ? null : new Uint8Array(cartBytes), video: { slot, bytes: new Uint8Array(videoBytes) }, state: undefined,
				};
			}
		}
		this.capture();
	}

	private stop(): void {
		if (this.local !== 0) this.devices.swapPlayerDevices(1, this.local + 1);
		this.input.session = this.session = null;
		this.paused = this.otherPaused = false;
		this.kept = [];
		this.presenter.backend.releaseGxGpuVramCheckpoints();
		this.frameSession.onMachineReplaced = null;
		this.frameSession.rewind.setEnabled(true);
	}

	/** The machine stands still for a player who is not there yet or has not been heard from. */
	private wait(elapsedMs: number): void {
		this.owedMs = 0;
		this.waitedMs += elapsedMs;
		if (this.waitedMs >= WAIT_NOTICE_MS) this.notify('WAITING FOR PLAYER');
	}

	/** Keep the machine as it stands at the start of `frame`: one copy, into memory the session holds. */
	private capture(): void {
		const runtime = this.runtime, kept = this.kept[this.frame % KEPT_FRAMES];
		kept.frame = this.frame;
		kept.state = captureRuntimeCheckpointState(runtime, kept.state?.cpuState.completionValues, kept.samples, kept.cartridge);
		kept.ram.set(runtime.machine.memory.ramData());
		this.presenter.backend.captureGxGpuVramCheckpoint(runtime.machine.gxGpu, kept.video);
	}

	private readonly onError = (error: unknown): void => {
		this.logOutput.log(LogLevel.Error, error instanceof Error ? error.message : String(error));
	};

	/** Back to the newest kept frame start at or before the oldest frame that ran on a wrong guess. */
	private restore(session: NetplaySession): void {
		const runtime = this.runtime, wrong = session.rollbackFrame;
		this.frame = wrong - wrong % CHECKPOINT_FRAMES;
		session.rollback(this.frame);
		const kept = this.kept[this.frame % KEPT_FRAMES];
		runtime.machine.memory.ramData().set(kept.ram);
		applyRuntimeCheckpointState(runtime, kept.state!, RuntimeRestoreOrigin.HistorySeek);
		runtime.frameScheduler.reset();
		runtime.frameLoop.abandonFrameState();
		this.presenter.backend.restoreGxGpuVramCheckpoint(kept.video);
	}

	/** The machine has run a frame. Its state is kept where a later rollback can still need it: at
	 * every CHECKPOINT_FRAMES frames, unless every pad up to the next kept frame is already held. */
	private ran(session: NetplaySession): void {
		this.frame += 1;
		if (this.frame % CHECKPOINT_FRAMES === 0 && this.frame + CHECKPOINT_FRAMES > session.confirmed) this.capture();
	}

	/** A frame nobody sees or hears: it ran before, on a wrong guess. */
	private rerun(): boolean {
		const runtime = this.runtime, gpu = runtime.machine.gxGpu;
		let completed = runtime.frameScheduler.runToNextLogicalTick();
		while (gpu.backendServicePending()) {
			serviceNextGxBackendRequest(runtime, this.presenter.backend);
			if (!completed) completed = runtime.frameScheduler.runToNextLogicalTick();
		}
		return completed;
	}

	public readonly update: HostUpdate = (frameSession, runtime, presenter, audioOutput, screen, hostDeltaMs) => {
		const session = this.session;
		if (session === null) {
			executeHostUpdate(frameSession, runtime, presenter, audioOutput, screen, hostDeltaMs);
			return;
		}
		const frameMs = runtime.timing.frameDurationMs;
		const elapsedMs = frameSession.execution.consumeElapsedTime(hostDeltaMs);
		// A player who runs ahead does all the guessing: their machine takes its time until the others are level.
		this.owedMs = Math.min(this.owedMs + (session.ahead >= LEAD_FRAMES ? elapsedMs * LEAD_PACE : elapsedMs), CATCH_UP_FRAMES * frameMs);
		for (let player = 0; player < session.players; player += 1) {
			if (player !== session.local) this.link.sendPads(player, session.packetFor(player));
		}
		if (!session.joined) {
			// A player who shared the machine from the menu has not run a frame of it yet.
			if (this.otherPaused) this.notify('PLAYER PAUSED');
			else this.wait(elapsedMs);
			return;
		}
		// A readback in flight holds the machine and refers to the state that would go: it ends first.
		if (session.rollbackFrame >= 0 && !this.tickOpen) {
			if (runtime.machine.gxGpu.backendServiceBlocksMachine()) return;
			this.restore(session);
		}
		if (this.frame < this.present) {
			while (this.frame < this.present) {
				this.tickOpen = !this.rerun();
				if (this.tickOpen) return;
				this.ran(session);
			}
			runtime.machine.audioController.synchronizeOutput().clear();
			runtime.machine.systemDebugTransmit.clearOutput();
			runtime.frameScheduler.clearPendingTickCompletion();
			screen.requestRestoredPresentation();
		}
		if (this.otherPaused && !this.tickOpen) {
			this.owedMs = 0;
			this.notify('PLAYER PAUSED');
			return;
		}
		while (this.owedMs >= frameMs || this.tickOpen) {
			if (!this.tickOpen && !session.open) {
				this.wait(elapsedMs);
				return;
			}
			this.tickOpen = !executeHostLogicalTick(frameSession, runtime, presenter, audioOutput, screen);
			if (this.tickOpen) return;
			this.owedMs -= frameMs;
			this.ran(session);
			this.present = this.frame;
			this.waitedMs = 0;
		}
	};
}
