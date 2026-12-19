import { ValueTag } from '../../../../machine/ts/spec/blua32/value';
import { numberToHost, isNil } from '../../../../machine/ts/machine/cpu/values/value';
import { formatFloat } from '../../../../machine/ts/common/number_format';
import type { SuspendedGuestSession } from '../../../runtime/suspended_guest';
import { WorkbenchSlider } from '../../ui/slider';
import type { ActorNode } from './runtime';

/** Latest requested seek, not a playback clock or a queue of mouse samples. */
export class ActorTimelineTransport {
	public readonly slider = new WorkbenchSlider();
	public positionLabel = '';
	public durationLabel = '';
	public entryHashId = 0;
	public labelRevision = 0;
	private programHashId = 0;
	private position = 0;
	private duration: number | null = null;
	private pending: number | undefined;
	private inFlight = false;
	private generation = 0;

	public get visible(): boolean { return this.entryHashId !== 0; }
	public cancelPending(): void { this.pending = undefined; }
	public clear(): void {
		this.generation += 1;
		this.entryHashId = 0; this.programHashId = 0;
		this.pending = undefined; this.inFlight = false; this.slider.enabled = false;
	}
	public request(time: number): void { this.pending = time; }

	/** Borrow fresh instances after each CPU slice. No guest tables survive in this state. */
	public refresh(node: ActorNode | undefined, running: boolean, guest: SuspendedGuestSession,
		readback: boolean, canInteract: boolean): void {
		if (node === undefined || node.kind !== 'timeline') {
			if (this.visible) this.clear();
			return;
		}
		if (readback || this.entryHashId !== node.hashId) {
			const entry = node.value!;
			const program = guest.readStringMember(entry, 'program');
			const programHashId = guest.identityScalar(program, ValueTag.Table);
			const changed = this.entryHashId !== node.hashId || this.programHashId !== programHashId;
			if (changed) {
				this.clear();
				this.entryHashId = node.hashId; this.programHashId = programHashId;
				this.labelRevision += 1;
			}
			const durationValue = guest.readStringMember(program, 'duration_ms');
			const duration = isNil(durationValue) ? null : numberToHost(durationValue);
			if (duration === null) {
				// Parameterized frame builders acquire their duration when played.
				if (this.duration !== null || changed) this.labelRevision += 1;
				this.slider.enabled = false; this.duration = duration; this.positionLabel = 'PLAY TO BUILD FRAMES'; this.durationLabel = '';
			} else {
				const position = numberToHost(guest.readStringMember(entry, 'position_ms'));
				if (changed || this.position !== position || this.duration === null) {
					this.position = position; this.positionLabel = `${formatFloat(position)} MS`;
					this.labelRevision += 1;
				}
				if (changed || this.duration !== duration) {
					this.duration = duration; this.durationLabel = `${formatFloat(duration)} MS`;
					this.labelRevision += 1;
					this.slider.setRange(0, duration, 1);
				}
			}
		}
		this.slider.enabled = this.duration !== null && !running && (canInteract || this.inFlight);
		if (running || this.duration === null) this.cancelPending();
		if (this.pending === undefined && !this.inFlight) this.slider.value = this.position;
	}

	/** Admit only after target refresh and control/layout cancellation for this frame. */
	public executePending(node: ActorNode | undefined, canExecute: boolean,
		execute: (node: ActorNode, time: number, programHashId: number, current: () => boolean, finished: (completed: boolean) => void) => void): void {
		if (this.pending === undefined || this.inFlight || !canExecute) return;
		const time = this.pending, generation = this.generation;
		this.pending = undefined; this.inFlight = true;
		execute(node!, time, this.programHashId, () => this.generation === generation, completed => {
			if (this.generation !== generation) return;
			this.inFlight = false;
			if (!completed) this.cancelPending();
		});
	}
}
