import {
	GX_GPU_PCRTC_COMPOSE_LINEAR,
	GX_GPU_PCRTC_COMPOSE_LINEAR_DIRECT_CIRCUIT1,
	type GxGpuPcrtcScanout,
} from '../../../machine/devices/gx/gpu_pcrtc';
import type { GxGpuPipelineState } from '../../presentation_chain';
import {
	writeGenericCircuitRows,
	writeLinearCircuitRows,
} from './gx_gpu_scanout_specialized.generated';
import type { GxGpuSoftwareState } from './gx_gpu_state';

function fillBackgroundRows(
	state: GxGpuPipelineState,
	target: Uint32Array,
	scanout: GxGpuPcrtcScanout,
	firstRow: number,
	rowStep: number,
): void {
	const background = scanout.backgroundColor;
	for (let outputY = firstRow; outputY < state.height; outputY += rowStep) {
		const rowStart = outputY * state.width;
		target.fill(background, rowStart, rowStart + state.width);
	}
}

function writeOutputRows(
	software: GxGpuSoftwareState,
	state: GxGpuPipelineState,
	target: Uint32Array,
	scanout: GxGpuPcrtcScanout,
	firstRow: number,
	rowStep: number,
): void {
	if (scanout.compositionPath === GX_GPU_PCRTC_COMPOSE_LINEAR_DIRECT_CIRCUIT1) {
		writeLinearCircuitRows(software, state, target, scanout, scanout.circuits[0], scanout.circuit1OutputPath);
		return;
	}
	if (scanout.backgroundRequired) fillBackgroundRows(state, target, scanout, firstRow, rowStep);
	const writeCircuitRows = scanout.compositionPath === GX_GPU_PCRTC_COMPOSE_LINEAR
		? writeLinearCircuitRows
		: writeGenericCircuitRows;
	writeCircuitRows(software, state, target, scanout, scanout.circuits[1], scanout.circuit2OutputPath);
	writeCircuitRows(software, state, target, scanout, scanout.circuits[0], scanout.circuit1OutputPath);
}

// A field has every second row of the picture. Each of its rows is shown twice:
// on its own row and on the one under it. The top row of field 1 has no row above it.
function showFieldRowsTwice(state: GxGpuPipelineState, target: Uint32Array, field: number): void {
	const width = state.width;
	if (field === 1) target.copyWithin(0, width, width * 2);
	for (let outputY = field; outputY < state.height - 1; outputY += 2) {
		const rowStart = outputY * width;
		target.copyWithin(rowStart + width, rowStart, rowStart + width);
	}
}

export function scanoutGxGpuSoftwareVram(
	software: GxGpuSoftwareState,
	state: GxGpuPipelineState,
	scanout: GxGpuPcrtcScanout,
	target: Uint32Array,
): void {
	if (scanout.interlaced) {
		writeOutputRows(software, state, target, scanout, scanout.field, 2);
		showFieldRowsTwice(state, target, scanout.field);
		return;
	}
	writeOutputRows(software, state, target, scanout, 0, 1);
}
