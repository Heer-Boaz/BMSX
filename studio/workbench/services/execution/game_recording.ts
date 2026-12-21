import { AudioSample, AudioSampleSource, BufferTarget, Mp4OutputFormat, Output, VideoSample, VideoSampleSource } from 'mediabunny';
import type { RgbaImage } from 'bmsx-common/rgba_image';
import type { HostAudioOutput } from 'bmsx-hosts/common/audio_output';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';

/** Observe the game, never schedule it. One presented image can span several video ticks. */
export class GameRecording {
	private readonly target = new BufferTarget();
	private readonly output = new Output({ format: new Mp4OutputFormat(), target: this.target });
	private readonly video = new VideoSampleSource({ codec: 'avc', bitrate: 4_000_000 });
	private readonly audio = new AudioSampleSource({ codec: 'opus', bitrate: 128_000, transform: { sampleRate: 48000 } });
	private readonly rate: number;
	private readonly pcm: Int16Array;
	private samples = 0;
	private duration = 0;
	private pending = Promise.resolve();
	private queued = 0;
	private deferred: VideoPresenter | undefined;
	private failure: Error | undefined;
	public frames = 0;
	public seconds = 0;

	public static async start(sound: HostAudioOutput) {
		const clip = new GameRecording(sound);
		await clip.output.start();
		sound.onSamples = clip.receiveSamples;
		return clip;
	}

	private constructor(private readonly sound: HostAudioOutput) {
		this.rate = sound.device.sink.sampleRate;
		this.pcm = new Int16Array(this.rate);
		this.output.addVideoTrack(this.video);
		this.output.addAudioTrack(this.audio);
	}

	private readonly receiveSamples = (stereo: Int16Array, frames: number): void => {
		const count = Math.min(frames * 2, this.pcm.length - this.samples);
		this.pcm.set(stereo.subarray(0, count), this.samples);
		this.samples += count;
	};

	public advance(ticks: number, frameDurationMs: number): void {
		this.duration += ticks * frameDurationMs / 1000;
	}

	public present(presenter: VideoPresenter): void {
		if (!this.duration || this.failure) return;
		if (presenter.gameFrameSequence === undefined) {
			this.deferred = undefined;
			this.duration = this.samples = 0;
			return;
		}
		// Coalesce presentations under encoder pressure rather than stall the game or queue unbounded readbacks.
		if (this.queued >= 4) { this.deferred = presenter; return; }
		this.enqueue(presenter);
	}

	private enqueue(presenter: VideoPresenter): void {
		this.deferred = undefined;
		const timestamp = this.seconds, duration = this.duration;
		const end = timestamp + duration;
		// Round absolute positions to keep fractional refresh rates in sync.
		const count = (Math.round(end * this.rate) - Math.round(timestamp * this.rate)) * 2;
		if (count > this.pcm.length) {
			this.failure = new Error('Recording encoder fell more than half a second behind.');
			return;
		}
		// Keep the encoder's PCM independent of the next speaker callback.
		const data = new Int16Array(count);
		const used = Math.min(count, this.samples);
		data.set(this.pcm.subarray(0, used));
		this.pcm.copyWithin(0, used, this.samples);
		this.samples -= used;
		// Frame steps and browsers awaiting an audio gesture have no active speaker.
		if (used < count && this.sound.device.playing !== this.sound) {
			this.sound.pull(data.subarray(used), (count - used) / 2);
		}
		this.seconds = end;
		this.duration = 0;
		this.frames++;
		this.queued++;
		const image = presenter.captureGameFrame();
		this.pending = Promise.all([this.pending, image]).then(([, pixels]) => this.encode(pixels, data, timestamp, duration))
			.catch(error => { this.failure = error; }).finally(() => { this.queued--; });
	}

	private async encode(image: RgbaImage, data: Int16Array<ArrayBuffer>, timestamp: number, duration: number): Promise<void> {
		const frame = new VideoSample(image.pixels, { format: 'RGBA', codedWidth: image.width, codedHeight: image.height, timestamp, duration });
		const audio = new AudioSample({ data, format: 's16', sampleRate: this.rate, numberOfChannels: 2, timestamp });
		try {
			await Promise.all([this.video.add(frame), this.audio.add(audio)]);
		} finally {
			frame.close(); audio.close();
		}
	}

	public async cancel(): Promise<void> {
		this.sound.onSamples = undefined;
		await this.pending;
		await this.output.cancel();
	}

	public async finish(): Promise<ArrayBuffer> {
		this.sound.onSamples = undefined;
		if (this.deferred) this.enqueue(this.deferred);
		await this.pending;
		if (this.failure || !this.frames) {
			await this.output.cancel();
			throw this.failure ?? new Error('No game frames recorded.');
		}
		await this.output.finalize();
		return this.target.buffer!;
	}
}
