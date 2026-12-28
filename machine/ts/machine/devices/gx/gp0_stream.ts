import { gxGpuTransferWidth, gxGpuTransferHeight } from 'bmsx-spec/gx/gp0';
import { GX_GPU_COMMAND_DRAW_POLYLINE, GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM, type Gp0Command } from './gpu_packet';

export const GX_GPU_GP0_INGRESS_COMMAND = 0;
export const GX_GPU_GP0_INGRESS_FIXED = 1;
export const GX_GPU_GP0_INGRESS_IMAGE_HEADER = 2;
export const GX_GPU_GP0_INGRESS_IMAGE_PAYLOAD = 3;
export const GX_GPU_GP0_INGRESS_POLYLINE_HEADER = 4;
export const GX_GPU_GP0_INGRESS_POLYLINE_PAYLOAD = 5;

export class Gp0StreamCursor {
	public phase = GX_GPU_GP0_INGRESS_COMMAND;
	public wordsRemaining = 0;
	public polylineWordsPerVertex = 0;
	public polylinePayloadPhase = 0;

	public begin(command: Readonly<Gp0Command>): void {
		this.wordsRemaining = command.wordCount - 1;
		if (this.wordsRemaining === 0) return;
		if (command.kind === GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) {
			this.phase = GX_GPU_GP0_INGRESS_IMAGE_HEADER;
		} else if (command.kind === GX_GPU_COMMAND_DRAW_POLYLINE) {
			this.phase = GX_GPU_GP0_INGRESS_POLYLINE_HEADER;
			this.polylineWordsPerVertex = command.positionStride;
			this.polylinePayloadPhase = 0;
		} else {
			this.phase = GX_GPU_GP0_INGRESS_FIXED;
		}
	}

	public consumePayloadWords(count: number): void {
		this.wordsRemaining -= count;
		if (this.wordsRemaining === 0) this.phase = GX_GPU_GP0_INGRESS_COMMAND;
	}

	public advancePayload(word: number): void {
		switch (this.phase) {
		case GX_GPU_GP0_INGRESS_FIXED:
		case GX_GPU_GP0_INGRESS_IMAGE_PAYLOAD:
			this.consumePayloadWords(1);
			break;
		case GX_GPU_GP0_INGRESS_IMAGE_HEADER:
			if (--this.wordsRemaining === 0) {
				this.phase = GX_GPU_GP0_INGRESS_IMAGE_PAYLOAD;
				this.wordsRemaining = ((gxGpuTransferWidth(word) * gxGpuTransferHeight(word)) + 1) >>> 1;
			}
			break;
		case GX_GPU_GP0_INGRESS_POLYLINE_HEADER:
			if (--this.wordsRemaining === 0) this.phase = GX_GPU_GP0_INGRESS_POLYLINE_PAYLOAD;
			break;
		case GX_GPU_GP0_INGRESS_POLYLINE_PAYLOAD:
			if (this.polylinePayloadPhase === 0 && (word & 0xf000f000) === 0x50005000) {
				this.phase = GX_GPU_GP0_INGRESS_COMMAND;
				this.polylineWordsPerVertex = 0;
				this.polylinePayloadPhase = 0;
			} else if (++this.polylinePayloadPhase === this.polylineWordsPerVertex) {
				this.polylinePayloadPhase = 0;
			}
			break;
		}
	}
}
