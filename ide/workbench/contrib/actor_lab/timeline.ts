import { ValueTag } from '../../../../machine/ts/machine/cpu/value';
import { observedNumber, observedNil } from '../../../../toolchain/ts/firmware/observed_value';
import type { SuspendedGuestSession } from '../../../runtime/suspended_guest';
import type { ActorNode } from './runtime';

export class ActorTimelineReadback {
	public positionLabel = '';
	public durationLabel = '';
	public entryHashId = 0;
	public labelRevision = 0;
	private programHashId = 0;
	private position = 0;
	private duration: number | null = null;

	public get visible(): boolean { return this.entryHashId !== 0; }
	public clear(): void {
		this.entryHashId = 0; this.programHashId = 0;
	}

	/** Borrow fresh instances after each CPU slice. No guest tables survive in this state. */
	public refresh(node: ActorNode | undefined, guest: SuspendedGuestSession,
		readback: boolean): void {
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
			const duration = observedNil(durationValue) ? null : observedNumber(durationValue);
			if (duration === null) {
				// Parameterized frame builders acquire their duration when played.
				if (this.duration !== null || changed) this.labelRevision += 1;
				this.duration = duration; this.positionLabel = 'PLAY TO BUILD FRAMES'; this.durationLabel = '';
			} else {
				const position = observedNumber(guest.readStringMember(entry, 'position_ms'));
				if (changed || this.position !== position || this.duration === null) {
					this.position = position; this.positionLabel = `${position} MS`;
					this.labelRevision += 1;
				}
				if (changed || this.duration !== duration) {
					this.duration = duration; this.durationLabel = `${duration} MS`;
					this.labelRevision += 1;
				}
			}
		}
	}
}
