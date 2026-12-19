import { BLUA32_DIAGNOSTICS_IMAGE_ID } from '../../toolchain/ts/rompack/blua32_diagnostics';
import { formatByteSize, formatHexDumpRow } from '../../machine/ts/common/byte_hex_string';
import { BLUA32_IMAGE_ID } from '../../toolchain/ts/rompack/blua32_image';
import { ROM_MANIFEST_ENTRY_ID, type RomEntry } from '../../toolchain/ts/rompack/rom_inspection';
import { generateBrailleAsciiArt, generatePixelPerfectAsciiArt, renderBufferBar } from './asciiart';
import { disassembleBlua32Image, loadBlua32Image, type InspectedRom } from './shared';

const PER_PIXEL_RENDERING_THRESHOLD = 64;
const HEX_BYTES_PER_LINE = 16;
const HEX_PREVIEW_MAX_BYTES = 4096;

export type AssetPreviewSection = {
	titleLine: string;
	rgba: Uint8Array;
	width: number;
	height: number;
	zoom: number;
	pixelPerfect: boolean;
	outputWidth: number;
	outputHeight: number;
};

export type AssetModalView = {
	title: string;
	infoLines: string[];
	previewFixedLines: string[];
	previewSections: AssetPreviewSection[];
	preview: string;
	details: string;
	hex: string;
};

/** What a layer above BMSX shows for an entry it gave: its preview and its facts. */
export type RomEntryPreview = {
	details: string[];
	previewFixedLines: string[];
	previewSections: AssetPreviewSection[];
	preview: string;
};

export type RomEntryPreviewContext = {
	rombin: Uint8Array;
	modalWidth: number;
	modalHeight: number;
	previewZoom: number;
};

/** A layer that knows what the data symbols hold: its entries replace them, and it previews them. */
export type RomInspectorLayer = {
	entries: readonly RomEntry[];
	preview(entry: RomEntry, ctx: RomEntryPreviewContext): Promise<RomEntryPreview>;
};

function asciiHexDump(buf: Uint8Array, maxBytes = HEX_PREVIEW_MAX_BYTES): string {
	let result = '';
	const length = Math.min(buf.byteLength, maxBytes);
	for (let i = 0; i < length; i += HEX_BYTES_PER_LINE) {
		result += formatHexDumpRow(buf, i, length, HEX_BYTES_PER_LINE) + '\n';
	}
	if (buf.byteLength > maxBytes) {
		result += `... truncated: showing first ${maxBytes} bytes of ${buf.byteLength}\n`;
	}
	return result.trimEnd();
}

function renderHexDumpSectionPreview(title: string, start: number, end: number, buf: Uint8Array): string {
	return `${title}: [${start} - ${end}] (${formatByteSize(buf.byteLength)})\n${asciiHexDump(buf)}`;
}

function scaleImageNearest(data: Uint8Array, width: number, height: number, zoom: number): { data: Uint8Array; width: number; height: number } {
	if (zoom === 1) {
		return { data, width, height };
	}
	const scaledWidth = Math.max(1, Math.round(width * zoom));
	const scaledHeight = Math.max(1, Math.round(height * zoom));
	const scaledData = new Uint8Array(scaledWidth * scaledHeight * 4);
	for (let y = 0; y < scaledHeight; y += 1) {
		const sourceY = Math.min(height - 1, Math.floor(y / zoom));
		for (let x = 0; x < scaledWidth; x += 1) {
			const sourceX = Math.min(width - 1, Math.floor(x / zoom));
			const sourceIndex = (sourceY * width + sourceX) << 2;
			const targetIndex = (y * scaledWidth + x) << 2;
			scaledData[targetIndex] = data[sourceIndex];
			scaledData[targetIndex + 1] = data[sourceIndex + 1];
			scaledData[targetIndex + 2] = data[sourceIndex + 2];
			scaledData[targetIndex + 3] = data[sourceIndex + 3];
		}
	}
	return { data: scaledData, width: scaledWidth, height: scaledHeight };
}

function formatZoom(zoom: number): string {
	return Number.isInteger(zoom) ? zoom.toFixed(1) : zoom.toString();
}

export function previewFixedLine(width: number, height: number, zoom: number): string {
	return `Size: ${width}x${height} | Zoom: ${formatZoom(zoom)}x`;
}

export function buildPreviewSection(titleLine: string, rgba: Uint8Array, width: number, height: number, zoom: number): AssetPreviewSection {
	const section: AssetPreviewSection = {
		titleLine,
		rgba,
		width,
		height,
		zoom: 1,
		pixelPerfect: false,
		outputWidth: width,
		outputHeight: height,
	};
	setPreviewSectionZoom(section, zoom);
	return section;
}

function setPreviewSectionZoom(section: AssetPreviewSection, zoom: number): void {
	section.zoom = zoom;
	section.pixelPerfect = section.width <= PER_PIXEL_RENDERING_THRESHOLD && section.height <= PER_PIXEL_RENDERING_THRESHOLD;
	section.outputWidth = section.pixelPerfect
		? Math.max(1, Math.round(section.width * zoom))
		: Math.max(1, Math.floor(section.width * zoom / 2));
	section.outputHeight = section.pixelPerfect
		? Math.max(1, Math.round(section.height * zoom))
		: Math.max(1, Math.ceil(section.height * zoom / 4));
}

export function setAssetModalPreviewZoom(view: AssetModalView, zoom: number): void {
	for (let sectionIndex = 0; sectionIndex < view.previewSections.length; sectionIndex += 1) {
		setPreviewSectionZoom(view.previewSections[sectionIndex], zoom);
	}
	const image = view.previewSections[0];
	view.previewFixedLines[0] = previewFixedLine(image.width, image.height, zoom);
}

function cropRgba(data: Uint8Array, width: number, startX: number, startY: number, endX: number, endY: number): Uint8Array {
	const cropWidth = endX - startX;
	const cropHeight = endY - startY;
	const cropped = new Uint8Array(cropWidth * cropHeight * 4);
	for (let y = 0; y < cropHeight; y += 1) {
		const sourceRow = ((startY + y) * width + startX) << 2;
		const targetRow = (y * cropWidth) << 2;
		cropped.set(data.subarray(sourceRow, sourceRow + (cropWidth << 2)), targetRow);
	}
	return cropped;
}

function splitAsciiArtLines(text: string): string[] {
	// disable-next-line newline_normalization_pattern -- rominspector ASCII previews are rendered as LF-delimited logical rows.
	const lines = text.split('\n');
	if (lines.length > 0 && lines[lines.length - 1] === '') {
		lines.pop();
	}
	return lines;
}

export function renderPreviewSectionWindow(section: AssetPreviewSection, startCol: number, startRow: number, viewportWidth: number, viewportHeight: number): { lines: string[]; clipX: number } {
	if (viewportWidth <= 0 || viewportHeight <= 0 || startCol >= section.outputWidth || startRow >= section.outputHeight) {
		return { lines: [], clipX: 0 };
	}
	const visibleEndCol = Math.min(section.outputWidth, startCol + viewportWidth);
	const visibleEndRow = Math.min(section.outputHeight, startRow + viewportHeight);
	const horizontalScale = section.pixelPerfect ? section.zoom : section.zoom / 2;
	const verticalScale = section.pixelPerfect ? section.zoom : section.zoom / 4;
	const sourceStartX = Math.max(0, Math.floor(startCol / horizontalScale));
	const sourceEndX = Math.min(section.width, Math.ceil(visibleEndCol / horizontalScale));
	const sourceStartY = Math.max(0, Math.floor(startRow / verticalScale));
	const sourceEndY = Math.min(section.height, Math.ceil(visibleEndRow / verticalScale));
	const cropped = cropRgba(section.rgba, section.width, sourceStartX, sourceStartY, sourceEndX, sourceEndY);
	const cropWidth = Math.max(1, sourceEndX - sourceStartX);
	const cropHeight = Math.max(1, sourceEndY - sourceStartY);
	const outputStartCol = section.pixelPerfect
		? Math.floor(sourceStartX * section.zoom)
		: Math.floor(sourceStartX * section.zoom / 2);
	const outputStartRow = section.pixelPerfect
		? Math.floor(sourceStartY * section.zoom)
		: Math.floor(sourceStartY * section.zoom / 4);
	const clipX = Math.max(0, startCol - outputStartCol);
	const clipY = Math.max(0, startRow - outputStartRow);
	const limitRow = clipY + viewportHeight;
	if (section.pixelPerfect) {
		const scaled = scaleImageNearest(cropped, cropWidth, cropHeight, section.zoom);
		const lines = splitAsciiArtLines(generatePixelPerfectAsciiArt(scaled.data, scaled.width, scaled.height)).slice(clipY, limitRow);
		return {
			lines,
			clipX,
		};
	}
	const artWidth = Math.max(1, Math.ceil(cropWidth * section.zoom / 2) + 8);
	const lines = splitAsciiArtLines(generateBrailleAsciiArt(cropped, cropWidth, cropHeight, artWidth, { scaleLimit: section.zoom })).slice(clipY, limitRow);
	return {
		lines,
		clipX,
	};
}

function codePreview(entry: RomEntry, rom: InspectedRom): RomEntryPreview {
	if (entry.id === BLUA32_DIAGNOSTICS_IMAGE_ID) return { details: [], previewFixedLines: [], previewSections: [], preview: '[BLua32 source map]' };
	const { image, symbols, sourceTextByPath, missingSourcePaths } = loadBlua32Image(rom);
	const details = [
		`BLua32 image address: ${image.address.toString(16).toUpperCase()}h`,
		`BLua32 functions: ${image.functions.length}`,
		`BLua32 strings: ${image.strings.size}`,
		`BLua32 text bytes: ${image.header.textByteCount}`,
	];
	if (missingSourcePaths.length > 0) details.push(`Source comments: unavailable (${missingSourcePaths.length} missing Lua paths)`);
	details.push('', `Disassembly:\n${disassembleBlua32Image(image, symbols, sourceTextByPath)}`);
	return { details, previewFixedLines: [], previewSections: [], preview: '[BLua32 image: open Details tab for disassembly]' };
}

function builtinPreview(entry: RomEntry, rom: InspectedRom): RomEntryPreview | null {
	if (entry.id === ROM_MANIFEST_ENTRY_ID) {
		return { details: [], previewFixedLines: [], previewSections: [], preview: JSON.stringify({ project_root_path: rom.index.projectRootPath, manifest: rom.manifest }, null, 2) };
	}
	if (entry.id === BLUA32_IMAGE_ID || entry.id === BLUA32_DIAGNOSTICS_IMAGE_ID) return codePreview(entry, rom);
	return null;
}

const NO_PREVIEW: RomEntryPreview = { details: [], previewFixedLines: [], previewSections: [], preview: '[No preview available]' };

export async function buildEntryView(entry: RomEntry, rom: InspectedRom, layer: RomInspectorLayer | null, ctx: RomEntryPreviewContext): Promise<AssetModalView> {
	const modalWidth = Math.max(20, ctx.modalWidth);
	const builtin = builtinPreview(entry, rom);
	const preview = builtin !== null ? builtin : layer === null ? NO_PREVIEW : await layer.preview(entry, { ...ctx, modalWidth, modalHeight: Math.max(8, ctx.modalHeight) });
	const infoLines: string[] = [];
	let hex = '';
	for (const range of entry.ranges) {
		const size = range.end - range.start;
		if (size === 0) continue;
		// disable-next-line newline_normalization_pattern -- buffer bar renderer returns LF-delimited terminal rows.
		const bar = renderBufferBar([{ start: range.start, end: range.end, colorTag: '{light-red-fg}', label: range.kind }], ctx.rombin.byteLength, Math.max(16, modalWidth - 2), undefined, { forceVisibleTinyRegions: true }).split('\n');
		infoLines.push(`${range.kind}: ${bar[0]}`);
		if (bar[1]) infoLines.push(bar[1]);
		infoLines.push(`${range.kind}: ${range.start} - ${range.end} (${formatByteSize(size)})`);
		hex += `${hex ? '\n\n' : ''}${renderHexDumpSectionPreview(range.kind, range.start, range.end, ctx.rombin.subarray(range.start, range.end))}`;
	}
	return {
		title: `ID: ${entry.id} | Type: ${entry.type}`,
		infoLines,
		previewFixedLines: preview.previewFixedLines,
		previewSections: preview.previewSections,
		preview: preview.preview,
		details: preview.details.join('\n') || '[No details]',
		hex: hex || '[No hex data available]',
	};
}
