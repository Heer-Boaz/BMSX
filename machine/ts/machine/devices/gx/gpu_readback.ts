import { DmaEndpoint } from '../dma/endpoints';
import type { DmaController } from '../dma/controller';
import { gxGpuTransferHeight, gxGpuTransferWidth } from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddress, gxGpuVramYAddressMask } from 'bmsx-spec/gx/vram';

export const GX_GPU_READBACK_IDLE = 0;
export const GX_GPU_READBACK_PENDING = 1;
export const GX_GPU_READBACK_READY = 2;
// Only WebGPU can have a map in flight across scheduler calls.
export const GX_GPU_READBACK_SUBMITTED = 3;

export type GxGpuReadbackState = {
	phase: number;
	x: number;
	y: number;
	vramYAddressExtensionWord: number;
	width: number;
	height: number;
	column: number;
	row: number;
};

export class GxGpuReadbackContext {
	public phase = GX_GPU_READBACK_IDLE;
	public x = 0;
	public y = 0;
	public vramYAddressExtensionWord = 0;
	public width = 0;
	public height = 0;
	public column = 0;
	public row = 0;

	public clear(): void {
		this.phase = GX_GPU_READBACK_IDLE;
		this.x = 0;
		this.y = 0;
		this.vramYAddressExtensionWord = 0;
		this.width = 0;
		this.height = 0;
		this.column = 0;
		this.row = 0;
	}

	// A resumed transfer fetches its data from VRAM at the saved cursor.
	public captureState(): GxGpuReadbackState {
		return {
			phase: this.phase === GX_GPU_READBACK_IDLE ? GX_GPU_READBACK_IDLE : GX_GPU_READBACK_PENDING,
			x: this.x, y: this.y, vramYAddressExtensionWord: this.vramYAddressExtensionWord,
			width: this.width, height: this.height, column: this.column, row: this.row,
		};
	}

	public restoreState(state: GxGpuReadbackState): void {
		this.phase = state.phase;
		this.x = state.x;
		this.y = state.y;
		this.vramYAddressExtensionWord = state.vramYAddressExtensionWord;
		this.width = state.width;
		this.height = state.height;
		this.column = state.column;
		this.row = state.row;
	}
}

export type GxGpuReadbackPortView = {
	readonly state: Readonly<GxGpuReadbackState>;
	readonly readWidth: number;
	readonly token: number;
	submitReadback(): number;
	completeReadback(): void;
};

export class GxGpuReadbackPort {
	public state = new GxGpuReadbackContext();
	public token = 0;
	private dmaReadEnabled = false;

	public constructor(private readonly dmaController: DmaController) {}

	public get readWidth(): number {
		const state = this.state;
		// The last GPUREAD word also fetches the next column of an odd transfer.
		return state.width + (state.width & state.height & 1);
	}

	public submitReadback(): number {
		this.state.phase = GX_GPU_READBACK_SUBMITTED;
		this.token = (this.token + 1) >>> 0;
		return this.token;
	}

	public completeReadback(): void {
		this.state.phase = GX_GPU_READBACK_READY;
		this.updateDmaRequest();
	}

	// C0 stops the FIFO at the current rendering cursor. No later command can
	// enter the arena until the guest consumes the final pair or aborts.
	public activate(positionWord: number, sizeWord: number, vramYAddressExtensionWord: number): void {
		const state = this.state;
		state.x = positionWord & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
		state.y = gxGpuVramYAddress(positionWord >>> 16, vramYAddressExtensionWord);
		state.vramYAddressExtensionWord = vramYAddressExtensionWord;
		state.width = gxGpuTransferWidth(sizeWord);
		state.height = gxGpuTransferHeight(sizeWord);
		state.phase = GX_GPU_READBACK_PENDING;
	}

	public readWord(vram: Uint16Array): number {
		const state = this.state;
		const xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
		const yMask = gxGpuVramYAddressMask(state.vramYAddressExtensionWord)
			& (vram.length / GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
		let word = 0;
		for (let shift = 0; shift < 32; shift += 16) {
			const x = (state.x + state.column) & xMask;
			const row = ((state.y + state.row) & yMask) * GX_GPU_VRAM_X_ADDRESS_PERIOD;
			word |= vram[row + x] << shift;
			if (++state.column !== state.width) continue;
			state.column = 0;
			if (++state.row !== state.height) continue;
			// A partial pair still drives both halves, wrapping X on the same line.
			if (!shift) word |= vram[row + ((x + 1) & xMask)] << 16;
			this.reset();
			return word >>> 0;
		}
		if (this.dmaReadEnabled) this.updateDmaRequest();
		return word >>> 0;
	}

	public reset(): void {
		this.state.clear();
		this.updateDmaRequest();
	}

	public swapContext(context: GxGpuReadbackContext): GxGpuReadbackContext {
		const saved = this.state;
		if (saved.phase === GX_GPU_READBACK_READY) saved.phase = GX_GPU_READBACK_PENDING;
		this.state = context;
		this.updateDmaRequest();
		return saved;
	}

	public setDmaReadEnabled(enabled: boolean): void {
		this.dmaReadEnabled = enabled;
		this.updateDmaRequest();
	}

	private updateDmaRequest(): void {
		const state = this.state;
		const words = this.dmaReadEnabled && state.phase === GX_GPU_READBACK_READY
			? ((state.height - state.row) * state.width - state.column + 1) >>> 1 : 0;
		this.dmaController.setEndpointCapacity(DmaEndpoint.GpuRead, words);
	}
}
