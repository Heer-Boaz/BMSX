import {
	GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB, GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA,
	type GxGpuPcrtcCircuit, type GxGpuPcrtcScanout,
} from '../../machine/devices/gx/gpu_pcrtc';

// Four uvec4 slots per PCRTC circuit, shared by GLSL and WGSL.
export const GX_GPU_SCANOUT_CIRCUIT_BYTES = 16 * 4;

export function writeGxGpuScanoutCircuit(words: Uint32Array, scanout: GxGpuPcrtcScanout, circuit: GxGpuPcrtcCircuit, path: number): void {
	words[0] = circuit.framebufferX;
	words[1] = circuit.framebufferY;
	words[2] = circuit.displayX;
	words[3] = circuit.displayY;
	words[4] = circuit.fieldSourceDivisionMultiplierY;
	words[5] = circuit.sourcePhaseX;
	words[6] = circuit.fieldSourcePhase;
	words[7] = circuit.sourceStepX;
	words[8] = circuit.fieldSourceStride;
	words[9] = circuit.sourceDivisionMultiplierX;
	words[10] = scanout.outputHeight;
	words[11] = circuit.fieldDisplayY;
	words[12] = circuit.linearFieldSourceY;
	words[13] = circuit.linearFieldSourceRowStep;
	words[14] = +(path !== GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB && path !== GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA);
	words[15] = scanout.field;
}

// Top-left origin in the final display. Bob directly into the output:
// field 1 also owns output row zero when its first line is present.
export class GxGpuScanoutRect {
	left = 0;
	top = 0;
	width = 0;
	height = 0;

	set(scanout: GxGpuPcrtcScanout, circuit: GxGpuPcrtcCircuit): void {
		this.left = circuit.displayX;
		this.width = circuit.displayWidth;
		if (scanout.interlaced) {
			const start = circuit.fieldDisplayLineStart;
			this.top = start === 0 ? 0 : scanout.field + start * 2;
			const end = Math.min(scanout.outputHeight, scanout.field + (start + circuit.fieldDisplayLineCount) * 2);
			this.height = end - this.top;
		} else {
			this.top = circuit.displayY;
			this.height = circuit.displayHeight;
		}
	}
}
