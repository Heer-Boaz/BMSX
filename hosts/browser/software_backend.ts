import { HeadlessGPUBackend } from '../../machine/ts/render/headless/backend';

/** Software framebuffer presented through the canvas 2D backing store. */
export class CanvasSoftwareBackend extends HeadlessGPUBackend {
	private image: ImageData | null = null;
	private readonly presentationContext: CanvasRenderingContext2D;

	constructor(private readonly canvas: HTMLCanvasElement, gxGpuVramBytes: number) {
		super(canvas.width, canvas.height, gxGpuVramBytes);
		const context = canvas.getContext('2d', { alpha: true });
		if (!context) {
			throw new Error('Unable to create a software presentation context.');
		}
		this.presentationContext = context;
		this.resizePresentationTarget(canvas.width, canvas.height);
	}

	override resizePresentationTarget(width: number, height: number): void {
		super.resizePresentationTarget(width, height);
		if (this.canvas.width !== width) this.canvas.width = width;
		if (this.canvas.height !== height) this.canvas.height = height;
		const pixels = this.borrowPresentedPixels();
		const presented = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength);
		this.image = width === 0 || height === 0 ? null : new ImageData(presented, width, height);
	}

	override endFrame(): void {
		super.endFrame();
		if (this.image) this.presentationContext.putImageData(this.image, 0, 0);
	}
}
