import type { FrameLoop } from '../../common/frame_loop';
import type { HostClock, MonoTime } from '../../common/clock';
import { GX_GPU_PCRTC_RESET_REFRESH_UFPS_SCALED } from 'bmsx-machine/machine/devices/gx/gpu_pcrtc';
import { HZ_SCALE } from 'bmsx-spec/bmsx/timing';
import type { VirtualHeadlessClock } from './clock';

export const HEADLESS_DEFAULT_FRAME_INTERVAL_MS =
	1000 * HZ_SCALE / GX_GPU_PCRTC_RESET_REFRESH_UFPS_SCALED;

export class RealtimeHeadlessFrameLoop implements FrameLoop {
	public constructor(
		private readonly clock: HostClock,
		private readonly stepMs: number,
	) { }

	public start(tick: (t: MonoTime) => void): { stop(): void } {
		let active = true;
		const handle = setInterval(() => {
			if (!active) {
				return;
			}
			tick(this.clock.now());
		}, this.stepMs);
		return {
			stop: () => {
				if (!active) {
					return;
				}
				active = false;
				clearInterval(handle);
			},
		};
	}
}

export class UnpacedHeadlessFrameLoop implements FrameLoop {
	public constructor(
		private readonly clock: VirtualHeadlessClock,
		private readonly stepMs: number,
	) { }

	public start(tick: (t: MonoTime) => void): { stop(): void } {
		let active = true;
		const pump = (): void => {
			if (!active) {
				return;
			}
			this.clock.advance(this.stepMs);
			if (!active) {
				return;
			}
			tick(this.clock.now());
			setImmediate(pump);
		};
		setImmediate(pump);
		return {
			stop: () => {
				active = false;
			},
		};
	}
}

/**
 * Shared by --stepped-control and headless Studio. requestFrame() queues one host
 * callback, not one guest tick. Repeated requests coalesce here; callers need no
 * queue flag. Request the next frame after the current one so I/O can run between them.
 */
export class SteppedHeadlessFrameLoop implements FrameLoop {
	private tick: ((t: MonoTime) => void) | undefined;
	private pending: NodeJS.Immediate | undefined;

	public constructor(private readonly nextTime: () => MonoTime) {}

	public start(tick: (t: MonoTime) => void): { stop(): void } {
		this.tick = tick;
		return { stop: () => {
			this.tick = undefined;
			if (this.pending !== undefined) clearImmediate(this.pending);
			this.pending = undefined;
		} };
	}

	public requestFrame(): void {
		if (this.tick === undefined || this.pending !== undefined) return;
		this.pending = setImmediate(this.advance);
	}

	private readonly advance = (): void => {
		this.pending = undefined;
		this.tick?.(this.nextTime());
	};
}
