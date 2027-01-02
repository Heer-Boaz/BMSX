import {
	createInputControllerSnapshot, type InputControllerInputSource, type InputControllerSampleContext, type InputControllerSnapshot,
} from 'bmsx-machine/machine/devices/input/contracts';
import type { NetplaySession } from './session';

/** What the machine of a host with netplay latches. Outside a session that is the host's own
 * input. In a session it is the session's pads and nothing else: the pad of this player's own
 * place in the session is theirs there, so the controls a player sees as player 2's play player 2;
 * keyboard and pointer exist on one side only, so the machine sees none. */
export class NetplayInput implements InputControllerInputSource {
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
		session.latch(this.physical.pads[session.local], snapshot.pads);
	}

	public supervisorRequestLineHigh(): boolean {
		return this.session === null && this.live.supervisorRequestLineHigh();
	}

	public applyInputControllerVibrationEffect(pad: number, durationMs: number, intensity: number): void {
		const session = this.session;
		if (session === null) this.live.applyInputControllerVibrationEffect(pad, durationMs, intensity);
		else if (pad === session.local && !this.replaying) this.live.applyInputControllerVibrationEffect(pad, durationMs, intensity);
	}
}
