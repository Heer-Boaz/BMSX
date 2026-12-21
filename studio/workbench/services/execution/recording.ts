import type { HostAudioOutput } from 'bmsx-hosts/common/audio_output';
import { generateUuid } from '../../../common/uuid';
import type { GameRecording } from './game_recording';

export interface RecordingHost {
	prepareCodecs(): Promise<void>;
	save(name: string, mp4: ArrayBuffer): Promise<string>;
}

/** One recording per workspace. Menu and tool contexts can hand control to each other. */
export class StudioRecording {
	public host: RecordingHost | undefined;
	public current: GameRecording | undefined;
	private transition: PromiseWithResolvers<void> | undefined;
	public get busy(): boolean { return this.transition !== undefined; }

	public constructor(private readonly audio: HostAudioOutput) {}

	public async run(action: 'start' | 'stop') {
		if (!this.host) throw new Error('Recording is unavailable in this host.');
		if (this.busy) throw new Error('A recording is starting or finishing.');
		this.transition = Promise.withResolvers<void>();
		try {
			if (action === 'start') {
				if (this.current) throw new Error('A recording is already in progress.');
				await this.host.prepareCodecs();
				const { GameRecording } = await import('./game_recording');
				this.current = await GameRecording.start(this.audio);
				return { recording: true } as const;
			}
			const clip = this.current;
			if (!clip) throw new Error('No recording in progress.');
			this.current = undefined;
			const bytes = await clip.finish();
			const file = await this.host.save(`game-${generateUuid()}.mp4`, bytes);
			return { recording: false, file, frames: clip.frames, seconds: clip.seconds } as const;
		} finally {
			this.transition.resolve();
			this.transition = undefined;
		}
	}

	public async dispose(): Promise<void> {
		await this.transition?.promise;
		await this.current?.cancel();
	}
}
