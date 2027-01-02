import {
	createInputControllerSnapshot, INPUT_CONTROLLER_PAD_COUNT, type InputControllerInputSource, type InputControllerSampleContext, type InputControllerSnapshot,
} from 'bmsx-machine/machine/devices/input/contracts';
import { PadOwner, type HostSeating } from '../input/manager';
import type { NetplaySession } from './session';

/** What the machine of a host with netplay latches, and which of its pads this host plays.
 * Outside a session that is the host's own input, player for player. In a session it is the
 * session's pads and nothing else: this host fills the pads that are its own there, and the
 * others are the other host's; keyboard and pointer exist on one side only, so the machine
 * sees none. */
export class NetplayInput implements InputControllerInputSource, HostSeating {
	public session: NetplaySession | null = null;
	private readonly physical = createInputControllerSnapshot();
	private replaying = false;

	public constructor(private readonly live: InputControllerInputSource) {}

	public sampleInputControllerSnapshot(snapshot: InputControllerSnapshot, context: InputControllerSampleContext): void {
		const session = this.session;
		if (session === null) {
			this.live.sampleInputControllerSnapshot(snapshot, context);
			return;
		}
		this.replaying = session.frame !== session.head;
		if (!this.replaying) this.live.sampleInputControllerSnapshot(this.physical, context);
		snapshot.keyWords.fill(0);
		snapshot.pointerButtons = 0;
		snapshot.pointerXQ16 = 0;
		snapshot.pointerYQ16 = 0;
		snapshot.pointerWheelQ16 = 0;
		snapshot.rumbleSupportMask = 0;
		session.latch(this.physical.pads, snapshot.pads);
	}

	/** This host's players sit, first to last, at the pads that are its own in the session; the
	 * players it has beyond those sit at the pads of the other host, where they play nothing. */
	public seatOfPad(pad: number): number {
		if (this.session === null) return pad;
		const mine = this.session.mine, own = mine >> pad & 1;
		let seat = 0;
		for (let other = 0; other < INPUT_CONTROLLER_PAD_COUNT; other += 1) {
			const same = (mine >> other & 1) === own;
			if (same ? other < pad : own === 0) seat += 1;
		}
		return seat;
	}

	public ownerOfPad(pad: number): PadOwner {
		return this.session === null || (this.session.mine >> pad & 1) !== 0 ? PadOwner.Here : PadOwner.Elsewhere;
	}

	public supervisorRequestLineHigh(): boolean {
		return this.session === null && this.live.supervisorRequestLineHigh();
	}

	public applyInputControllerVibrationEffect(pad: number, durationMs: number, intensity: number): void {
		const session = this.session;
		if (session === null) this.live.applyInputControllerVibrationEffect(pad, durationMs, intensity);
		else if ((session.mine >> pad & 1) !== 0 && !this.replaying) this.live.applyInputControllerVibrationEffect(pad, durationMs, intensity);
	}
}
