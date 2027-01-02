import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import {
	applyRuntimeCheckpointState, applyRuntimeSaveState, captureRuntimeCheckpointState, captureRuntimeSaveState,
	RuntimeRestoreOrigin, type RuntimeCheckpointState,
} from 'bmsx-machine/machine/runtime/save_state';
import { decodeRuntimeSaveState, encodeRuntimeSaveState } from 'bmsx-machine/machine/runtime/save_state/codec';
import { INPUT_CONTROLLER_PAD_COUNT } from 'bmsx-machine/machine/devices/input/contracts';
import type { VideoMemoryImage } from 'bmsx-common/memory_image';
import { APU_SAMPLE_RAM_BYTES } from 'bmsx-spec/audio/apu';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { HostAudioOutput } from '../audio_output';
import type { HostFrameSession } from '../frame_session';
import { LogLevel, type LogOutput } from '../log';
import type { RenderPresentationState } from '../presentation_state';
import { executeHostLogicalTick, executeHostUpdate, serviceNextGxBackendRequest, type HostUpdate } from '../machine_step';
import type { NetplayInput } from './input';
import { NETPLAY_WINDOW, NetplaySession } from './session';

/** The way to the other host. What arrives from it goes to `receivePads` and `join`. */
export interface NetplayLink {
	/** A pad packet. It may be lost, repeated or overtaken. */
	sendPads(packet: Uint32Array): void;
	/** The machine the other host goes on from, the number of the session that starts there, and
	 * the pads of the machine that are the sender's. It arrives whole. */
	sendState(session: number, pads: number, state: Uint8Array): void;
	/** This host has stopped running frames, or runs them again. It arrives, in order with the machines. */
	sendPause(paused: boolean): void;
	/** This host plays on alone. */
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
const CATCH_UP_FRAMES = 3;
const LEAD_FRAMES = 2;
const LEAD_PACE = 0.75;
const ALL_PADS = (1 << INPUT_CONTROLLER_PAD_COUNT) - 1;
/** A player is told of a wait that lasts longer than a hitch in the link. */
const WAIT_NOTICE_MS = 500;

/** Runs a machine that two hosts share: both run it, on the same pads. Every pad of the machine is
 * one host's: the host that shared it keeps a pad for each of its players, and the rest are the other's.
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
	/** A bit per pad of the machine that this host plays. */
	private mine = 0;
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
	/** The sound that waited to be played when the machine went back: it is the players', and running frames again makes none. */
	private waitingSound = new Int16Array(0);
	private waitingSoundFrames = -1;
	private waitingSoundSequence = 0;
	/** The players share a machine from here: after the first machine and after every later one. */
	public onTogether: () => void = () => {};
	/** Sending or taking a machine failed. The machine may be half another's: the session cannot go on. */
	public onFailed: (error: unknown) => void = () => {};

	public constructor(
		private readonly runtime: Runtime,
		private readonly presenter: VideoPresenter,
		private readonly presentation: RenderPresentationState,
		private readonly input: NetplayInput,
		private readonly frameSession: HostFrameSession,
		private readonly audioOutput: HostAudioOutput,
		private readonly logOutput: LogOutput,
		/** Shows the player a line about the session. */
		private readonly notify: (text: string) => void,
		/** How many players sit at this host. */
		private readonly players: () => number,
	) {}

	/** Take another host in: it gets this machine as it stands, and from there both share it. This
	 * host keeps the first pads, one for each of its players, and leaves at least one. */
	public share(link: NetplayLink): void {
		this.link = link;
		this.mine = (1 << Math.min(this.players(), INPUT_CONTROLLER_PAD_COUNT - 1)) - 1;
		this.send();
	}

	/** The others get this machine as it stands, and a new session starts from it. */
	private readonly send = (): void => {
		void this.frameSession.rewind.tasks.schedule(async () => {
			const runtime = this.runtime;
			await this.presenter.backend.captureGxGpuVramSnapshot(runtime.machine.gxGpu);
			const state = encodeRuntimeSaveState(captureRuntimeSaveState(runtime));
			this.sessions += 1;
			this.link.sendState(this.sessions, this.mine, state);
			this.start();
		}, this.onError);
	};

	/** Play on the machine the other host sent, at the pads that are not its own. When both send a
	 * machine at once, that of the host with the first pad is the one. */
	public join(session: number, pads: number, state: Uint8Array, link: NetplayLink): void {
		if (this.session !== null && (session < this.sessions || (session === this.sessions && (this.mine & 1) !== 0))) return;
		this.mine = ALL_PADS & ~pads;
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
			this.start();
		}, this.onError);
	}

	public receivePads(packet: Uint32Array): void {
		if (this.session !== null) this.session.receive(packet);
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
		this.input.session = this.session = new NetplaySession(this.mine, this.sessions);
		this.frame = 0;
		this.present = 0;
		this.tickOpen = false;
		this.owedMs = 0;
		this.waitedMs = 0;
		this.waitingSoundFrames = -1;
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
		this.onTogether();
	}

	private stop(): void {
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
		this.onFailed(error);
	};

	/** Back to the start of the oldest frame that ran on a wrong guess. */
	private restore(session: NetplaySession): void {
		const runtime = this.runtime;
		this.frame = session.rollbackFrame;
		session.rollback(this.frame);
		const kept = this.kept[this.frame % KEPT_FRAMES];
		// Going back empties the machine's sound output. What waited there was made before and is still to be heard.
		if (this.waitingSoundFrames < 0) {
			const sound = runtime.machine.audioController.synchronizeOutput();
			const frames = this.waitingSoundFrames = sound.queuedFrames();
			// It grows to what the output can hold at most, and then stays.
			if (this.waitingSound.length < frames * 2) this.waitingSound = new Int16Array(frames * 2);
			const waiting = this.waitingSound;
			this.waitingSoundSequence = sound.firstFrameSequence();
			for (let frame = 0; frame < frames; frame += 1) {
				const pair = sound.readFramePacked();
				waiting[frame * 2] = pair;
				waiting[frame * 2 + 1] = pair >>> 16;
			}
		}
		runtime.machine.memory.ramData().set(kept.ram);
		applyRuntimeCheckpointState(runtime, kept.state!, RuntimeRestoreOrigin.HistorySeek);
		runtime.frameScheduler.reset();
		runtime.frameLoop.abandonFrameState();
		this.presenter.backend.restoreGxGpuVramCheckpoint(kept.video);
	}

	/** The machine has run a frame. Its state is kept unless no rollback can come back here: every pad of the frame is already held. */
	private ran(session: NetplaySession): void {
		this.frame += 1;
		if (this.frame >= session.confirmed) this.capture();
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
		this.link.sendPads(session.packet());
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
			const sound = runtime.machine.audioController.synchronizeOutput();
			sound.clear();
			if (this.waitingSoundFrames > 0) sound.write(this.waitingSound, this.waitingSoundFrames, this.waitingSoundSequence);
			this.waitingSoundFrames = -1;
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
