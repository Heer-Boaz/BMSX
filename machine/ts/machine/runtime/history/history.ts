import { clamp } from 'bmsx-common/clamp';
import type { InputControllerInputSource } from '../../devices/input/contracts';
import type { Runtime } from '../runtime';
import { applyRuntimeCheckpointState, captureRuntimeCheckpointState, requirePublishedRuntimeState, RuntimeRestoreOrigin, type RuntimeCheckpointState } from '../save_state';
import { InputJournal, STORED_RECORD_WORD_COUNT } from './input_journal';
import { HistoryInputSource } from './input_source';

export const enum HistoryMode { Disabled, Recording, Replaying, Reviewing }
export const enum HistorySeekResult { Progressed, BackendPending, Complete, Stopped }

export type HistoryOptions = {
	checkpointCapacity: number;
	inputCapacity: number;
	checkpointIntervalCycles: number;
};

type Checkpoint = {
	id: number;
	cycles: number;
	/** Exclusive end of the original continuation after a live branch. */
	seekUntilCycles: number;
	inputSequence: number;
	state: RuntimeCheckpointState;
	ram: Uint8Array;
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
	private firstCheckpoint = 0;
	private count = 0;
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

	public get checkpointCount(): number { return this.count; }
	public checkpointCycles(index: number): number { return this.checkpoints[(this.firstCheckpoint + index) % this.checkpoints.length]!.cycles; }
	public get earliestCycles(): number { return this.count === 0 ? 0 : this.checkpoints[this.firstCheckpoint]!.cycles; }
	public get latestCycles(): number { return this.endCycles; }
	/** Provenance for host observations, not a save-state or guest identity. */
	public get recordingCheckpoint(): number {
		return this.mode === HistoryMode.Recording && this.count !== 0
			? this.checkpoints[(this.firstCheckpoint + this.count - 1) % this.checkpoints.length]!.id : -1;
	}
	/** The originating checkpoint and its continuation must still be retained. */
	public canSeekFrom(checkpoint: number, cycles: number): boolean {
		if (cycles < this.earliestCycles || cycles > this.endCycles) return false;
		let first = 0, end = this.count;
		while (first < end) {
			const middle = first + Math.trunc((end - first) / 2);
			const candidate = this.checkpoints[(this.firstCheckpoint + middle) % this.checkpoints.length]!;
			if (candidate.id < checkpoint) first = middle + 1;
			else if (candidate.id > checkpoint) end = middle;
			else return cycles >= candidate.cycles && cycles < candidate.seekUntilCycles;
		}
		return false;
	}
	public get executionPaused(): boolean { return this.checkpointPending || this.mode === HistoryMode.Reviewing; }
	/** The slot the next checkpoint occupies. The host keeps that slot's VRAM. */
	public get captureSlot(): number { return (this.firstCheckpoint + this.count) % this.checkpoints.length; }

	/** Requests the initial checkpoint. Execution waits for the host to keep its VRAM. */
	public start(options: HistoryOptions): void {
		this.checkpoints = new Array<Checkpoint | null>(options.checkpointCapacity).fill(null);
		this.firstCheckpoint = 0;
		this.count = 0;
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
		this.checkpoints.length = 0;
		this.count = 0;
		this.firstCheckpoint = 0;
		this.endCycles = 0;
		this.targetCycles = 0;
		this.inputJournal.reset(0);
	}

	/** A slot's storage holds the machine as it is now. */
	private fillSlot(index: number): void {
		const previous = this.checkpoints[index];
		// Only the evicted/inactive slot owns storage that may be overwritten.
		const state = captureRuntimeCheckpointState(this.runtime, previous?.state);
		const liveRam = this.runtime.machine.memory.ramData();
		const ram = previous?.ram ?? new Uint8Array(liveRam.length);
		ram.set(liveRam);
		this.checkpoints[index] = { id: 0, cycles: 0, seekUntilCycles: 0, inputSequence: 0, state, ram };
	}

	/** The host has kept this slot's VRAM and held the machine suspended throughout. */
	public captureCheckpoint(): void {
		const cycles = this.runtime.machine.scheduler.currentNowCycles();
		const index = this.captureSlot;
		// The first checkpoint goes into every slot, so that no later one waits for fresh memory.
		if (this.count === 0) {
			for (let other = 0; other < this.checkpoints.length; other += 1) this.fillSlot(other);
		} else {
			this.fillSlot(index);
		}
		const checkpoint = this.checkpoints[index]!;
		checkpoint.id = this.nextCheckpointId++;
		checkpoint.cycles = cycles;
		checkpoint.seekUntilCycles = Infinity;
		checkpoint.inputSequence = this.inputJournal.endSequence;
		if (this.count === this.checkpoints.length) {
			this.firstCheckpoint = (this.firstCheckpoint + 1) % this.checkpoints.length;
		} else {
			this.count += 1;
		}
		this.latestCheckpointInputSequence = checkpoint.inputSequence;
		this.nextCheckpointCycles = cycles + this.intervalCycles;
		this.inputJournal.firstSequence = this.checkpoints[this.firstCheckpoint]!.inputSequence;
		this.checkpointPending = false;
	}

	public recordInputBoundary(high: boolean): void {
		const cycles = this.runtime.machine.scheduler.currentNowCycles();
		const journal = this.inputJournal;
		journal.recordLine(cycles, high);
		this.endCycles = cycles;
		// Retention eviction, not a missing-input recovery path. The newest
		// checkpoint cannot expire: pressure suspends execution before that point.
		// Recycle expired snapshot storage at capture, not inside the ICU poll.
		while (this.checkpoints[this.firstCheckpoint]!.inputSequence < journal.firstSequence) {
			this.firstCheckpoint = (this.firstCheckpoint + 1) % this.checkpoints.length;
			this.count -= 1;
		}
		this.checkpointPending = cycles >= this.nextCheckpointCycles
			|| journal.endSequence - this.latestCheckpointInputSequence === journal.capacity;
	}

	/** Seek endpoints are retained PCRTC boundaries, selected by machine cycles.
	 * Returns the restored checkpoint's slot: the host restores that slot's VRAM. */
	public beginSeek(cycles: number): number {
		requirePublishedRuntimeState(this.runtime);
		cycles = clamp(cycles, this.earliestCycles, this.endCycles);
		let slot = this.firstCheckpoint;
		for (let index = 1; index < this.count; index += 1) {
			const candidate = (this.firstCheckpoint + index) % this.checkpoints.length;
			if (this.checkpoints[candidate]!.cycles > cycles) break;
			slot = candidate;
		}
		const checkpoint = this.checkpoints[slot]!;
		const endSequence = this.inputJournal.endAt(cycles);
		this.targetCycles = endSequence === checkpoint.inputSequence ? checkpoint.cycles : this.inputJournal.cycleAt(endSequence - 1);
		this.targetTick = checkpoint.state.machineState.frameScheduler.lastTickSequence + endSequence - checkpoint.inputSequence;
		this.runtime.machine.memory.ramData().set(checkpoint.ram);
		applyRuntimeCheckpointState(this.runtime, checkpoint.state, RuntimeRestoreOrigin.HistorySeek);
		this.resetFrameAdmission();
		this.inputJournal.replaySequence = checkpoint.inputSequence;
		this.checkpointPending = false;
		this.mode = this.runtime.frameScheduler.lastTickSequence === this.targetTick ? HistoryMode.Reviewing : HistoryMode.Replaying;
		return slot;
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
		const checkpoint = this.checkpoints[this.firstCheckpoint]!;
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
	public get recordedInputCount(): number { return this.inputJournal.endSequence - this.checkpoints[this.firstCheckpoint]!.inputSequence; }
	public storeRecordedInput(stored: Uint32Array): void {
		let sequence = this.checkpoints[this.firstCheckpoint]!.inputSequence;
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
		while (this.count > 0) {
			const index = (this.firstCheckpoint + this.count - 1) % this.checkpoints.length;
			if (this.checkpoints[index]!.cycles <= cycles) break;
			// Discard the future logically; retain slot storage for the new branch.
			this.count -= 1;
		}
		if (!rejoiningLatest) for (let index = 0; index < this.count; index++) {
			const checkpoint = this.checkpoints[(this.firstCheckpoint + index) % this.checkpoints.length]!;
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
