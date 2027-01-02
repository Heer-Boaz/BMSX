import type { RgbaImage } from 'bmsx-common/rgba_image';
import { applyRuntimeSaveState, captureRuntimeSaveState, type RuntimeSaveState } from 'bmsx-machine/machine/runtime/save_state';
import { decodeRuntimeSaveState, encodeRuntimeSaveState } from 'bmsx-machine/machine/runtime/save_state/codec';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { HostBitmap } from 'bmsx-machine/render/host_overlay/bitmap';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { HostAudioOutput } from './audio_output';
import type { HostFrameSession } from './frame_session';
import { LogLevel, type LogOutput } from './log';
import type { RenderPresentationState } from './presentation_state';

/** Where a frontend keeps the saves of a game. */
export interface HostSaveStorage {
	readPicture(slot: number): Promise<RgbaImage | undefined>;
	readState(slot: number): Promise<Uint8Array>;
	write(slot: number, picture: RgbaImage, state: Uint8Array): Promise<void>;
}

/** Saves the whole machine in a slot, with a picture of the moment, and goes back to it. */
export class HostSaves {
	public static readonly SLOTS = 6;
	/** The slot of the shortcuts. */
	public static readonly QUICK = 0;
	public static readonly PICTURE_WIDTH = 64;
	public static readonly PICTURE_HEIGHT = 48;
	/** An empty slot has none. */
	public readonly pictures = new Array<HostBitmap | null>(HostSaves.SLOTS).fill(null);
	/** The moment that the last load left; null before any. */
	public undoPicture: HostBitmap | null = null;
	private undoState: Uint8Array | null = null;

	public constructor(
		private readonly storage: HostSaveStorage,
		private readonly runtime: Runtime,
		private readonly presenter: VideoPresenter,
		private readonly presentation: RenderPresentationState,
		private readonly session: HostFrameSession,
		private readonly audioOutput: HostAudioOutput,
		private readonly logOutput: LogOutput,
	) {
		for (let slot = 0; slot < HostSaves.SLOTS; slot += 1) {
			void storage.readPicture(slot).then(picture => { if (picture !== undefined) this.showPicture(slot, picture); }, this.onError);
		}
	}

	/** The way back from rewind to the present ends first. */
	public get ready(): boolean { return this.session.rewind.tasks.mutationReady && !this.session.rewind.active; }

	/** Resolves to whether it is saved. */
	public async save(slot: number): Promise<boolean> {
		let saved = false;
		await this.session.rewind.tasks.schedule(async () => {
			const { picture, state } = await this.capture();
			try {
				await this.storage.write(slot, picture, state);
				this.showPicture(slot, picture);
				saved = true;
			} catch (error) {
				this.onError(error);
			}
		}, this.onError);
		return saved;
	}

	/** Resolves to whether it is loaded. */
	public load(slot: number): Promise<boolean> { return this.goTo(() => this.storage.readState(slot)); }

	/** Back to the moment that the last load left, and from there this undoes itself. */
	public undoLoad(): Promise<boolean> {
		const { undoState } = this;
		return this.goTo(() => Promise.resolve(undoState!));
	}

	private async goTo(read: () => Promise<Uint8Array>): Promise<boolean> {
		let loaded = false;
		await this.session.rewind.tasks.schedule(async () => {
			const { runtime, presentation } = this;
			let state: RuntimeSaveState;
			try {
				state = decodeRuntimeSaveState(await read(),
					runtime.machine.memory.ramByteCount(), runtime.machine.gxGpu.readVramSnapshotBytes().byteLength);
			} catch (error) {
				this.onError(error);
				return;
			}
			const left = await this.capture();
			this.undoState = left.state;
			this.undoPicture = bitmapOf(this.undoPicture, left.picture);
			applyRuntimeSaveState(runtime, state);
			presentation.reset(this.presenter, runtime);
			presentation.requestRestoredPresentation();
			this.session.syncMachineOutput(runtime, this.audioOutput);
			this.audioOutput.restart(runtime.timing.ufpsScaled);
			this.session.onMachineReplaced?.();
			loaded = true;
		}, this.onError);
		return loaded;
	}

	/** The machine as it is now. */
	private async capture(): Promise<{ picture: RgbaImage; state: Uint8Array }> {
		const { runtime, presenter } = this;
		const picture = shrink(await presenter.captureGameFrame());
		await presenter.backend.captureGxGpuVramSnapshot(runtime.machine.gxGpu);
		return { picture, state: encodeRuntimeSaveState(captureRuntimeSaveState(runtime)) };
	}

	private showPicture(slot: number, picture: RgbaImage): void {
		this.pictures[slot] = bitmapOf(this.pictures[slot], picture);
	}

	private readonly onError = (error: unknown): void => {
		this.logOutput.log(LogLevel.Error, error instanceof Error ? error.message : String(error));
	};
}

/** The bitmap that showed the previous picture takes the new one. */
function bitmapOf(bitmap: HostBitmap | null, picture: RgbaImage): HostBitmap {
	if (bitmap === null) return new HostBitmap(picture);
	bitmap.update(picture.pixels, picture.width, picture.height);
	return bitmap;
}

/** Every pixel of the small picture is the average of those it covers. */
function shrink({ width, height, pixels }: RgbaImage): RgbaImage {
	const { PICTURE_WIDTH, PICTURE_HEIGHT } = HostSaves;
	const small = new Uint8Array(PICTURE_WIDTH * PICTURE_HEIGHT * 4);
	let at = 0;
	for (let y = 0; y < PICTURE_HEIGHT; y += 1) {
		const top = (y * height / PICTURE_HEIGHT) | 0, bottom = ((y + 1) * height / PICTURE_HEIGHT) | 0;
		for (let x = 0; x < PICTURE_WIDTH; x += 1) {
			const left = (x * width / PICTURE_WIDTH) | 0, right = ((x + 1) * width / PICTURE_WIDTH) | 0;
			let red = 0, green = 0, blue = 0;
			for (let row = top; row < bottom; row += 1) {
				for (let source = (row * width + left) * 4, end = (row * width + right) * 4; source < end; source += 4) {
					red += pixels[source]; green += pixels[source + 1]; blue += pixels[source + 2];
				}
			}
			const count = (bottom - top) * (right - left);
			small[at] = red / count; small[at + 1] = green / count; small[at + 2] = blue / count; small[at + 3] = 255;
			at += 4;
		}
	}
	return { width: PICTURE_WIDTH, height: PICTURE_HEIGHT, pixels: small };
}
