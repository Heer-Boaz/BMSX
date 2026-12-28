import type { VideoMemoryImage } from 'bmsx-common/memory_image';
import { clamp } from 'bmsx-common/clamp';
import type { InputControllerInputSource } from '../../devices/input/contracts';
import type { Runtime } from '../runtime';
import { captureRuntimeCheckpointState, requirePublishedRuntimeState, type RuntimeCheckpointState } from '../save_state';
import { CheckpointArchive } from './archive';
import { InputJournal, STORED_RECORD_WORD_COUNT } from './input_journal';
import { HistoryInputSource } from './input_source';

export const enum HistoryMode { Disabled, Recording, Replaying, Reviewing }
export const enum HistorySeekResult { Progressed, BackendPending, Complete, Stopped }

export type HistoryOptions = {
	checkpointCapacity: number;
	inputCapacity: number;
	checkpointIntervalCycles: number;
	bankBudget: number;
	residentVideo: boolean;
	background: boolean;
};

type Checkpoint = {
	id: number;
	cycles: number;
	/** Exclusive end of the original continuation after a live branch. */
	seekUntilCycles: number;
	inputSequence: number;
	state: RuntimeCheckpointState;
};

/** Runtime timeline; deliberately excluded from machine/save-state capture. */
export class RuntimeHistory {
	/** Recording admission reports whether it branches, independently of review lifetime. */
	public onWillResumeRecording: ((branched: boolean) => void) | undefined;
	/** Reconcile host bookmarks before the reviewed heap can be mutated or replaced. */
	public onWillEndReview: (() => void) | undefined;
	public mode = HistoryMode.Disabled;
	public checkpointPending = false;
	public readonly inputJournal = new InputJournal();
	public readonly input: HistoryInputSource;
	private checkpoints: (Checkpoint | null)[] = [];
	private archive: CheckpointArchive;
	private first = 0;
	private next = 0;
	private nextCheckpointId = 0;
	private intervalCycles = 0;
	private nextCheckpointCycles = 0;
	private latestCheckpointInputSequence = 0;
	private endCycles = 0;
	private targetTick = 0;
	public targetCycles = 0;

	public constructor(private readonly runtime: Runtime, liveInput: InputControllerInputSource) {
		this.input = new HistoryInputSource(this, liveInput);
	}

	public get checkpointCount(): number { return this.next - this.first; }
	public checkpointCycles(index: number): number { return this.checkpoints[(this.first + index) % this.checkpoints.length]!.cycles; }
	public get earliestCycles(): number { return this.next === this.first ? 0 : this.checkpoints[this.first % this.checkpoints.length]!.cycles; }
	public get latestCycles(): number { return this.endCycles; }
	/** Provenance for host observations, not a save-state or guest identity. */
	public get recordingCheckpoint(): number {
		return this.mode === HistoryMode.Recording && this.next !== this.first
			? this.checkpoints[(this.next - 1) % this.checkpoints.length]!.id : -1;
	}
	/** The originating checkpoint and its continuation must still be retained. */
	public canSeekFrom(checkpoint: number, cycles: number): boolean {
		if (cycles < this.earliestCycles || cycles > this.endCycles) return false;
		let first = this.first, end = this.next;
		while (first < end) {
			const middle = first + Math.trunc((end - first) / 2);
			const candidate = this.checkpoints[middle % this.checkpoints.length]!;
			if (candidate.id < checkpoint) first = middle + 1;
			else if (candidate.id > checkpoint) end = middle;
			else return cycles >= candidate.cycles && cycles < candidate.seekUntilCycles;
		}
		return false;
	}
	public get executionPaused(): boolean { return this.checkpointPending || this.mode === HistoryMode.Reviewing; }

	/** Requests the initial checkpoint. Execution waits for the host to keep its VRAM. */
	public start(options: HistoryOptions): void {
		this.archive = new CheckpointArchive(this.runtime, options);
		this.checkpoints = new Array<Checkpoint | null>(this.archive.capacity).fill(null);
		this.first = this.next = 0;
		this.intervalCycles = options.checkpointIntervalCycles;
		this.inputJournal.reset(options.inputCapacity);
		this.targetCycles = 0;
		this.targetTick = 0;
		this.endCycles = this.runtime.machine.scheduler.currentNowCycles();
		this.mode = HistoryMode.Recording;
		this.checkpointPending = true;
	}

	private resetFrameAdmission(): void {
		this.runtime.frameScheduler.reset();
		this.runtime.frameLoop.abandonFrameState();
	}

	public stop(): void {
		if (this.mode === HistoryMode.Disabled) return;
		if (this.mode === HistoryMode.Replaying || this.mode === HistoryMode.Reviewing) {
			this.onWillEndReview?.();
			this.resetFrameAdmission();
		}
		this.mode = HistoryMode.Disabled;
		this.checkpointPending = false;
		this.archive.dispose();
		this.archive = null;
		this.checkpoints.length = 0;
		this.first = this.next = 0;
		this.endCycles = 0;
		this.targetCycles = 0;
		this.inputJournal.reset(0);
	}

	public beginCapture(): VideoMemoryImage | null {
		if (this.archive.busy) return null;
		requirePublishedRuntimeState(this.runtime);
		this.first = this.next - this.archive.reserve(this.next % this.checkpoints.length, this.checkpointCount);
		return this.archive.video;
	}

	public captureCpu(): void {
		const slot = this.next % this.checkpoints.length;
		const previous = this.checkpoints[slot];
		const image = this.archive;
		const state = captureRuntimeCheckpointState(this.runtime, previous?.state.cpuState.completionValues,
			image.samples, image.cartridge);
		image.ram.set(this.runtime.machine.memory.ramData());
		const checkpoint = previous ?? { id: 0, cycles: 0, seekUntilCycles: 0, inputSequence: 0, state };
		checkpoint.state = state;
		this.checkpoints[slot] = checkpoint;
		checkpoint.id = this.nextCheckpointId++;
		checkpoint.cycles = this.runtime.machine.scheduler.currentNowCycles();
		checkpoint.seekUntilCycles = Infinity;
		checkpoint.inputSequence = this.inputJournal.endSequence;
		this.latestCheckpointInputSequence = checkpoint.inputSequence;
		this.nextCheckpointCycles = checkpoint.cycles + this.intervalCycles;
		this.checkpointPending = false;
	}

	public finishCapture(): void {
		this.archive.submit();
		++this.next;
		this.inputJournal.firstSequence = this.checkpoints[this.first % this.checkpoints.length]!.inputSequence;
	}

	public recordInputBoundary(high: boolean): void {
		const cycles = this.runtime.machine.scheduler.currentNowCycles();
		const journal = this.inputJournal;
		journal.recordLine(cycles, high);
		this.endCycles = cycles;
		while (this.checkpoints[this.first % this.checkpoints.length]!.inputSequence < journal.firstSequence) ++this.first;
		this.checkpointPending = cycles >= this.nextCheckpointCycles
			|| journal.endSequence - this.latestCheckpointInputSequence === journal.capacity;
	}

	/** Seek endpoints are retained PCRTC boundaries, selected by machine cycles.
	 * Return the matching video bank or renderer-resident slot. */
	public beginSeek(cycles: number): VideoMemoryImage | null {
		if (this.archive.busy) return null;
		requirePublishedRuntimeState(this.runtime);
		cycles = clamp(cycles, this.earliestCycles, this.endCycles);
		let number = this.next - 1;
		while (this.checkpoints[number % this.checkpoints.length]!.cycles > cycles) --number;
		const slot = number % this.checkpoints.length;
		const checkpoint = this.checkpoints[slot]!;
		const video = this.archive.restore(this.runtime, checkpoint.state, slot);
		const endSequence = this.inputJournal.endAt(cycles);
		this.targetCycles = endSequence === checkpoint.inputSequence ? checkpoint.cycles : this.inputJournal.cycleAt(endSequence - 1);
		this.targetTick = checkpoint.state.machineState.frameScheduler.lastTickSequence + endSequence - checkpoint.inputSequence;
		this.resetFrameAdmission();
		this.inputJournal.replaySequence = checkpoint.inputSequence;
		this.checkpointPending = false;
		this.mode = this.runtime.frameScheduler.lastTickSequence === this.targetTick ? HistoryMode.Reviewing : HistoryMode.Replaying;
		return video;
	}

	/** One bounded machine-cycle grant. The caller services backend work/yields to its event loop. */
	public advanceSeek(cycleGrant: number): HistorySeekResult {
		if (this.mode === HistoryMode.Reviewing) return HistorySeekResult.Complete;
		const runtime = this.runtime;
		const before = runtime.machine.scheduler.currentNowCycles();
		const budgetBefore = runtime.frameScheduler.remainingCycleBudget();
		runtime.frameScheduler.advanceLogicalTick(cycleGrant);
		if (runtime.frameScheduler.lastTickSequence === this.targetTick) {
			this.mode = HistoryMode.Reviewing;
			return HistorySeekResult.Complete;
		}
		if (runtime.machine.gxGpu.backendServicePending() || runtime.machine.gxGpu.backendServiceBlocksMachine()) return HistorySeekResult.BackendPending;
		// A grant can pay for an indivisible instruction already executed without advancing the clock.
		if (runtime.machine.scheduler.currentNowCycles() !== before
			|| (budgetBefore < 0 && runtime.frameScheduler.remainingCycleBudget() > budgetBefore)) return HistorySeekResult.Progressed;
		return HistorySeekResult.Stopped;
	}

	public cancelSeek(): void { this.mode = HistoryMode.Reviewing; }

	/** Continue the retained input stream from this machine, without a checkpoint restore. */
	public beginPlayback(): void {
		const checkpoint = this.checkpoints[this.first % this.checkpoints.length]!;
		this.targetCycles = this.endCycles;
		this.targetTick = checkpoint.state.machineState.frameScheduler.lastTickSequence
			+ this.inputJournal.endSequence - checkpoint.inputSequence;
		this.resetFrameAdmission();
		this.mode = this.runtime.frameScheduler.lastTickSequence === this.targetTick ? HistoryMode.Reviewing : HistoryMode.Replaying;
	}

	/** Consume the ordinary host-time budget, stopping before input beyond the recorded end. */
	public advancePlayback(hostDeltaMs: number): void {
		while (this.mode === HistoryMode.Replaying) {
			const completed = this.runtime.frameScheduler.runScheduledToNextLogicalTick(hostDeltaMs);
			hostDeltaMs = 0;
			if (this.runtime.frameScheduler.lastTickSequence === this.targetTick) this.mode = HistoryMode.Reviewing;
			if (!completed) break;
		}
	}

	/** The input recorded since the earliest checkpoint, for a host that keeps a recording beyond
	 * this run: stored records, STORED_RECORD_WORD_COUNT words each. */
	public get recordedInputCount(): number { return this.inputJournal.endSequence - this.checkpoints[this.first % this.checkpoints.length]!.inputSequence; }
	public storeRecordedInput(stored: Uint32Array): void {
		let sequence = this.checkpoints[this.first % this.checkpoints.length]!.inputSequence;
		for (let offset = 0; offset < stored.length; offset += STORED_RECORD_WORD_COUNT) {
			this.inputJournal.storeRecord(sequence++, stored, offset);
		}
	}

	/** The same records, into a history whose only checkpoint is the one they were recorded from. */
	public restoreRecordedInput(stored: Uint32Array): void {
		for (let offset = 0; offset < stored.length; offset += STORED_RECORD_WORD_COUNT) {
			this.endCycles = this.inputJournal.appendRecord(stored, offset);
		}
	}

	/** A branch needs a synchronized checkpoint; rejoining the recorded end keeps its capture schedule. */
	public resumeRecording(): void {
		const cycles = this.runtime.machine.scheduler.currentNowCycles();
		const rejoiningLatest = cycles === this.endCycles;
		this.onWillEndReview?.();
		this.onWillResumeRecording?.(!rejoiningLatest);
		while (this.next > this.first && this.checkpoints[(this.next - 1) % this.checkpoints.length]!.cycles > cycles) --this.next;
		if (!rejoiningLatest) for (let number = this.first; number < this.next; number++) {
			const checkpoint = this.checkpoints[number % this.checkpoints.length]!;
			checkpoint.seekUntilCycles = Math.min(checkpoint.seekUntilCycles, cycles);
		}
		this.inputJournal.branch();
		this.resetFrameAdmission();
		this.endCycles = cycles;
		this.mode = HistoryMode.Recording;
		this.checkpointPending = !rejoiningLatest || cycles >= this.nextCheckpointCycles
			|| this.inputJournal.endSequence - this.latestCheckpointInputSequence === this.inputJournal.capacity;
	}
}
