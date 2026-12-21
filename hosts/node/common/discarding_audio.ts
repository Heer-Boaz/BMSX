import { type AudioOutputPuller, type HostAudioSink } from '../../common/audio_output';

export class DiscardingAudioSink implements HostAudioSink {
	public readonly sampleRate = 48000;
	private puller: AudioOutputPuller | null = null;
	private output = new Int16Array(0);
	private outputFrameCount = 0;
	public active = false;

	public setRuntimeAudioPuller(puller: AudioOutputPuller | null): void {
		this.puller = puller;
	}

	public pumpRuntimeAudio(): void {
		const puller = this.puller;
		if (!this.active || !puller) {
			return;
		}
		while (true) {
			const produced = puller(this.output, this.outputFrameCount);
			if (produced !== this.outputFrameCount) {
				return;
			}
		}
	}

	public resume(): void {
		this.active = true;
	}

	public suspend(): void {
		this.active = false;
	}

	public setEmulationFrameTimeSec(seconds: number): void {
		const outputFrameCount = (seconds * this.sampleRate + 1) | 0;
		if (this.outputFrameCount === outputFrameCount) {
			return;
		}
		this.outputFrameCount = outputFrameCount;
		this.output = new Int16Array(outputFrameCount * 2);
	}
}
