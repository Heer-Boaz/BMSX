import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const outputPath = resolve(
	process.cwd(),
	'machine/ts/render/backend/software/gx_gpu_scanout_specialized.generated.ts',
);

const operations = [
	{
		name: 'RawRgb',
		constant: 'GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGB',
		generic: `const source = READ_PIXEL;
			target[output] = (source & 0x00ffffff) | (target[output] & 0xff000000);`,
		linear: `const word = rawWordAtAddress(software, address);
			target[output] = (GX_GPU_SOFTWARE_RGB555_RGBA[word] & 0x00ffffff) | (target[output] & 0xff000000);`,
	},
	{
		name: 'RawRgba',
		constant: 'GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA',
		generic: 'target[output] = READ_PIXEL >>> 0;',
		linear: `const word = rawWordAtAddress(software, address);
			target[output] = GX_GPU_SOFTWARE_RGB555_RGBA[word];`,
	},
	{
		name: 'RawAlpha',
		constant: 'GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA',
		generic: `const source = READ_PIXEL;
			target[output] = (target[output] & 0x00ffffff) | (source & 0xff000000);`,
		linear: 'target[output] = (target[output] & 0x00ffffff) | ((rawWordAtAddress(software, address) & 0x8000) << 16);',
	},
	{
		name: 'BlendSourceRgb',
		constant: 'GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB',
		generic: `const source = READ_PIXEL;
			const doubledAlpha = source >>> 23 & 0x1fe;
			const blendAlpha = (doubledAlpha | -(doubledAlpha >>> 8)) & 0xff;
			const destination = target[output];
			target[output] = blendOutputRgba(destination, source, blendAlpha, destination & 0xff000000);`,
		linear: `const word = rawWordAtAddress(software, address);
			const sourceMask = -(word >>> 15);
			const destination = target[output];
			const rgb = (GX_GPU_SOFTWARE_RGB555_RGBA[word] & sourceMask & 0x00ffffff) | (destination & ~sourceMask & 0x00ffffff);
			target[output] = (rgb | (destination & 0xff000000)) >>> 0;`,
	},
	{
		name: 'BlendSourceRgba',
		constant: 'GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA',
		generic: `const source = READ_PIXEL;
			const doubledAlpha = source >>> 23 & 0x1fe;
			const blendAlpha = (doubledAlpha | -(doubledAlpha >>> 8)) & 0xff;
			target[output] = blendOutputRgba(target[output], source, blendAlpha, source & 0xff000000);`,
		linear: `const word = rawWordAtAddress(software, address);
			const sourceMask = -(word >>> 15);
			const destination = target[output];
			const rgb = (GX_GPU_SOFTWARE_RGB555_RGBA[word] & sourceMask & 0x00ffffff) | (destination & ~sourceMask & 0x00ffffff);
			target[output] = (rgb | ((word & 0x8000) << 16)) >>> 0;`,
	},
	{
		name: 'BlendConstantRgb',
		constant: 'GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB',
		generic: `const source = READ_PIXEL;
			const destination = target[output];
			target[output] = blendOutputRgba(destination, source, blendAlpha, destination & 0xff000000);`,
		linear: `const word = rawWordAtAddress(software, address);
			const destination = target[output];
			target[output] = blendOutputRgba(destination, GX_GPU_SOFTWARE_RGB555_RGBA[word], blendAlpha, destination & 0xff000000);`,
	},
	{
		name: 'BlendConstantRgba',
		constant: 'GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA',
		generic: `const source = READ_PIXEL;
			target[output] = blendOutputRgba(target[output], source, blendAlpha, source & 0xff000000);`,
		linear: `const word = rawWordAtAddress(software, address);
			target[output] = blendOutputRgba(
				target[output],
				GX_GPU_SOFTWARE_RGB555_RGBA[word],
				blendAlpha,
				(word & 0x8000) << 16,
			);`,
	},
];

function indent(text, tabs) {
	const prefix = '\t'.repeat(tabs);
	return text.split('\n').map(line => `${prefix}${line.replace(/^\t+/, '')}`).join('\n');
}

function genericFunction(operation) {
	const body = operation.generic.replaceAll('READ_PIXEL', 'circuitPixel(software, sourceX, sourceY)');
	const blendAlpha = operation.name.startsWith('BlendConstant')
		? '\tconst blendAlpha = scanout.blendAlpha;\n'
		: '';
	return `function writeGeneric${operation.name}Rows(
	software: GxGpuSoftwareState,
	state: GxGpuPipelineState,
	target: Uint32Array,
	scanout: GxGpuPcrtcScanout,
	circuit: GxGpuPcrtcCircuit,
): void {
	const left = circuit.displayX;
	const right = circuit.displayRight;
	const sourceXStart = circuit.framebufferX
		+ (circuit.sourcePhaseX * circuit.sourceDivisionMultiplierX >>> GX_GPU_PCRTC_SOURCE_DIVISION_SHIFT);
	const sourceRemainderStart = circuit.sourcePhaseX % circuit.magnificationX;
${blendAlpha}	let sourceYNumerator = circuit.fieldSourceNumeratorY;
	let outputY = circuit.fieldDisplayY;
	for (let line = 0; line < circuit.fieldDisplayLineCount; line += 1) {
		const sourceY = circuit.framebufferY
			+ (sourceYNumerator * circuit.fieldSourceDivisionMultiplierY >>> GX_GPU_PCRTC_SOURCE_DIVISION_SHIFT)
				* circuit.fieldSourceStride
			+ circuit.fieldSourcePhase;
		let sourceX = sourceXStart;
		let sourceRemainder = sourceRemainderStart;
		let output = outputY * state.width + left;
		for (let outputX = left; outputX < right; outputX += 1) {
${indent(body, 3)}
			sourceX += circuit.sourceAdvanceX;
			sourceRemainder += circuit.sourceRemainderStepX;
			if (sourceRemainder >= circuit.magnificationX) {
				sourceRemainder -= circuit.magnificationX;
				sourceX += 1;
			}
			output += 1;
		}
		outputY += scanout.outputRowStep;
		sourceYNumerator += circuit.fieldSourceNumeratorStepY;
	}
}`;
}

function linearFunction(operation) {
	const blendAlpha = operation.name.startsWith('BlendConstant')
		? '\tconst blendAlpha = scanout.blendAlpha;\n'
		: '';
	return `function writeLinear${operation.name}Rows(
	software: GxGpuSoftwareState,
	state: GxGpuPipelineState,
	target: Uint32Array,
	scanout: GxGpuPcrtcScanout,
	circuit: GxGpuPcrtcCircuit,
): void {
	const left = circuit.displayX;
	const right = circuit.displayRight;
${blendAlpha}	let sourceY = circuit.linearFieldSourceY;
	let outputY = circuit.fieldDisplayY;
	for (let line = 0; line < circuit.fieldDisplayLineCount; line += 1) {
		let address = sourceY * GX_GPU_VRAM_X_ADDRESS_PERIOD
			+ circuit.framebufferX + left - circuit.displayX;
		let output = outputY * state.width + left;
		for (let outputX = left; outputX < right; outputX += 1) {
${indent(operation.linear, 3)}
			address += 1;
			output += 1;
		}
		outputY += scanout.outputRowStep;
		sourceY += circuit.linearFieldSourceRowStep;
	}
}`;
}

const imports = operations.map(operation => `\t${operation.constant},`).join('\n');
const linearFunctions = operations.map(linearFunction).join('\n\n');
const genericFunctions = operations.map(genericFunction).join('\n\n');
const linearCases = operations.map(operation => `\t\tcase ${operation.constant}:
			writeLinear${operation.name}Rows(software, state, target, scanout, circuit);
			return;`).join('\n');
const genericCases = operations.map(operation => `\t\tcase ${operation.constant}:
			writeGeneric${operation.name}Rows(software, state, target, scanout, circuit);
			return;`).join('\n');

const source = `// Generated by scripts/render/generate_gx_gpu_software_scanout_specializations.mjs. Do not edit.
// disable normalized_ast_duplicate_pattern repeated_statement_sequence_pattern repeated_expression_pattern -- generated operation specialization is guarded by the generator check.
import {
${imports}
	GX_GPU_PCRTC_SCANOUT_DRAW_NONE,
	GX_GPU_PCRTC_SOURCE_DIVISION_SHIFT,
	type GxGpuPcrtcCircuit,
	type GxGpuPcrtcScanout,
} from '../../../machine/devices/gx/gpu_pcrtc';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import type { GxGpuPipelineState } from '../../presentation_chain';
import type { GxGpuSoftwareState } from './gx_gpu_state';
import { GX_GPU_SOFTWARE_RGB555_RGBA } from './gx_gpu_scanout_palette';

function rawWordAtAddress(software: GxGpuSoftwareState, address: number): number {
	return software.vram[address & software.vramWordMask];
}

function blendOutputRgba(destination: number, source: number, blendAlpha: number, outputAlpha: number): number {
	const inverseAlpha = 255 - blendAlpha;
	const red = (((source & 0xff) * blendAlpha + (destination & 0xff) * inverseAlpha + 127) / 255) | 0;
	const green = (((source >>> 8 & 0xff) * blendAlpha + (destination >>> 8 & 0xff) * inverseAlpha + 127) / 255) | 0;
	const blue = (((source >>> 16 & 0xff) * blendAlpha + (destination >>> 16 & 0xff) * inverseAlpha + 127) / 255) | 0;
	return (red | (green << 8) | (blue << 16) | outputAlpha) >>> 0;
}

function circuitPixel(software: GxGpuSoftwareState, sourceX: number, sourceY: number): number {
	return GX_GPU_SOFTWARE_RGB555_RGBA[rawWordAtAddress(software, sourceY * GX_GPU_VRAM_X_ADDRESS_PERIOD + sourceX)];
}

${linearFunctions}

${genericFunctions}

export function writeLinearCircuitRows(
	software: GxGpuSoftwareState,
	state: GxGpuPipelineState,
	target: Uint32Array,
	scanout: GxGpuPcrtcScanout,
	circuit: GxGpuPcrtcCircuit,
	drawPath: number,
): void {
	switch (drawPath) {
		case GX_GPU_PCRTC_SCANOUT_DRAW_NONE:
			return;
${linearCases}
	}
}

export function writeGenericCircuitRows(
	software: GxGpuSoftwareState,
	state: GxGpuPipelineState,
	target: Uint32Array,
	scanout: GxGpuPcrtcScanout,
	circuit: GxGpuPcrtcCircuit,
	drawPath: number,
): void {
	switch (drawPath) {
		case GX_GPU_PCRTC_SCANOUT_DRAW_NONE:
			return;
${genericCases}
	}
}
`;

if (process.argv.includes('--check')) {
	const current = readFileSync(outputPath, 'utf8');
	if (current !== source) {
		console.error(`${outputPath} is stale`);
		process.exitCode = 1;
	}
} else {
	writeFileSync(outputPath, source);
}
