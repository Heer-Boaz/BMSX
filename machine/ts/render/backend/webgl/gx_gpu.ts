import { GxGpuDirtyRegions } from '../gx_gpu_dirty_regions';
import type { GxGpu } from '../../../machine/devices/gx/gpu';
import type { GxGpuDeviceOutput } from '../../../machine/devices/gx/device_output';
import {
	GX_GPU_CLUT_4BIT_WORDS,
	GX_GPU_CLUT_8BIT_WORDS,
} from 'bmsx-spec/gx/gp0';
import {
	GX_GPU_TRANSFER_MAX_HEIGHT,
	gxGpuTransferHeight,
	gxGpuTransferWidth,
	gxGpuDrawingAreaBottomExclusive,
	gxGpuDrawingAreaLeft,
	gxGpuDrawingAreaRightExclusive,
	gxGpuDrawingAreaTop,
	gxGpuSigned11,
} from 'bmsx-spec/gx/gp0';
import {
	GX_GPU_COMMAND_CAPACITY,
	GX_GPU_COMMAND_COPY_VRAM_TO_VRAM,
	GX_GPU_COMMAND_DRAW_LINE,
	GX_GPU_COMMAND_DRAW_POLYGON,
	GX_GPU_COMMAND_DRAW_POLYLINE,
	GX_GPU_COMMAND_DRAW_RECTANGLE,
	GX_GPU_COMMAND_FILL_RECTANGLE,
	GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM,
	GX_GPU_SKIPPED_LINE_NONE,
	type GxGpuCommandBufferView,
} from '../../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA,
	GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB,
	GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA,
	GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB,
	GX_GPU_PCRTC_SCANOUT_DRAW_NONE,
	GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA,
	GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA,
	GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGB,
	GX_GPU_PCRTC_SAMPLE_LINEAR_GX16,
	GX_GPU_PCRTC_SAMPLE_PATH_COUNT,
	GX_GPU_PCRTC_STORAGE_GX16,
	type GxGpuPcrtcCircuit,
	type GxGpuPcrtcScanout,
} from '../../../machine/devices/gx/gpu_pcrtc';
import {
	GX_GPU_TEXTURE_SOURCE_BATCH_OVERLAP,
	GX_GPU_TEXTURE_SOURCE_COMMAND_OVERLAP,
	GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK,
	GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS,
	GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES,
	GX_GPU_VERTEX_COORD_PERIOD,
	GxGpuRasterKind,
	gxGpuCommandRawTextureEnabled,
	gxGpuCommandRectangleHeight,
	gxGpuCommandRectangleWidth,
	gxGpuCommandSemiTransparencyEnabled,
	gxGpuCommandTextureEnabled,
	gxGpuDitheredPolygon,
	gxGpuDrawingOffsetY,
	gxGpuDrawModeDitherEnabled,
	gxGpuDrawModeTextureMode,
	gxGpuDrawModeTexturePageBaseX,
	gxGpuDrawModeTexturePageBaseY,
	gxGpuDrawModeTransparencyMode,
	gxGpuTexturedBatchDrawModeWord,
	gxGpuFillHeight,
	gxGpuFillWidth,
	gxGpuFillX,
	gxGpuMaskBitCheckBeforeDraw,
	gxGpuMaskBitSetWhileDrawing,
	gxGpuRectangleUvPlane,
	gxGpuSegmentExceedsPrimitiveSize,
	gxGpuTextureClutBaseX,
	gxGpuTextureClutBaseY,
	gxGpuTextureU,
	gxGpuTextureV,
	gxGpuTextureWindowAndX,
	gxGpuTextureWindowAndY,
	gxGpuTextureWindowOrX,
	gxGpuTextureWindowOrY,
	gxGpuTransferEmittedPixelCount,
	gxGpuTransferX,
	gxGpuTransferY,
	gxGpuTriangleExceedsPrimitiveSize,
	gxGpuTriangleRasterShift,
	gxGpuTriangleAttributePlane,
	gxGpuTriangleAttributeSignedStep,
	gxGpuVramLogicalAreaOverlapsBounds,
	gxGpuVertexY,
	gxGpuVramCopyChunkHeight,
	gxGpuVramCopyNeedsChunking,
	gxGpuVramWrappedHeight,
	gxGpuVramWrappedWidth,
} from '../gx_gpu_render_rules';
import {
	GX_GPU_VRAM_ADDRESS_WORD_COUNT,
	GX_GPU_VRAM_X_ADDRESS_PERIOD,
	GX_GPU_VRAM_Y_ADDRESS_PERIOD,
	GX_GPU_VRAM_Y_ADDRESS_EXTENSION_BIT,
	gxGpuVramYAddress,
	gxGpuVramYAddressMask,
} from 'bmsx-spec/gx/vram';
import type { RenderPassLibrary } from '../pass/library';
import type { RenderGraphPassContext, RenderPassStateRegistry } from '../backend';
import { RGBA8_LINEAR_TEXTURE_PARAMS } from '../texture_params';
import type { WebGLBackend } from './backend';
import { glSetTexture2DParams } from './gl_resources';
import solidVertexShader from './shaders/gx_gpu_fill.vert.glsl';
import solidFragmentShader from './shaders/gx_gpu_fill.frag.glsl';
import lineVertexShader from './shaders/gx_gpu_line.vert.glsl';
import lineFragmentShader from './shaders/gx_gpu_line.frag.glsl';
import texturedVertexShader from './shaders/gx_gpu_textured.vert.glsl';
import texturedFragmentShader from './shaders/gx_gpu_textured.frag.glsl';
import transferVertexShader from './shaders/gx_gpu_transfer.vert.glsl';
import transferFragmentShader from './shaders/gx_gpu_transfer.frag.glsl';
import scanoutVertexShader from './shaders/gx_gpu_scanout.vert.glsl';
import scanoutFragmentShader from './shaders/gx_gpu_scanout.frag.glsl';
import readbackFragmentShader from './shaders/gx_gpu_readback.frag.glsl';

const GX_GPU_SCANOUT_TEXTURE_UNIT = 0;
const GX_GPU_TEXTURE_SAMPLE_UNIT = 1;
const GX_GPU_TEXTURE_TRANSFER_UNIT = 2;
const GX_GPU_SCANOUT_FIELDS_TEXTURE_UNIT = 3;
const GX_GPU_POLYGON_VERTICES_PER_COMMAND = 6;
const GX_GPU_SOLID_VERTEX_FLOATS = 6;
const GX_GPU_SOLID_TRIANGLE_FLOATS = 3 * GX_GPU_SOLID_VERTEX_FLOATS;
const GX_GPU_SOLID_VERTICES_PER_COMMAND = 24;
const GX_GPU_SOLID_FLOAT_CAPACITY = GX_GPU_COMMAND_CAPACITY * GX_GPU_SOLID_VERTICES_PER_COMMAND * GX_GPU_SOLID_VERTEX_FLOATS;
const GX_GPU_FIXED_SOLID_VERTEX_FLOATS = 11;
const GX_GPU_FIXED_SOLID_TRIANGLE_FLOATS = 3 * GX_GPU_FIXED_SOLID_VERTEX_FLOATS;
const GX_GPU_LINE_VERTEX_FLOATS = 12;
const GX_GPU_LINE_VERTICES_PER_SEGMENT = 6;
const GX_GPU_LINE_SEGMENT_FLOATS = GX_GPU_LINE_VERTICES_PER_SEGMENT * GX_GPU_LINE_VERTEX_FLOATS;
const GX_GPU_LINE_SEGMENT_CAPACITY = 1024;
const GX_GPU_LINE_FLOAT_CAPACITY = GX_GPU_LINE_SEGMENT_CAPACITY * GX_GPU_LINE_SEGMENT_FLOATS;
const GX_GPU_TEXTURED_UV_COMPONENTS = 2;
const GX_GPU_COLOR_COMPONENTS = 3;
const GX_GPU_TEXTURE_SOURCE_FLOATS = 2;
const GX_GPU_TEXTURED_VERTEX_FLOATS = 13;
const GX_GPU_FIXED_TEXTURED_VERTEX_FLOATS = 19;
const GX_GPU_TEXTURED_TEXTURE_SOURCE_FLOAT_OFFSET = GX_GPU_TEXTURED_VERTEX_FLOATS - GX_GPU_TEXTURE_SOURCE_FLOATS;
const GX_GPU_FIXED_TEXTURED_TEXTURE_SOURCE_FLOAT_OFFSET = GX_GPU_FIXED_TEXTURED_VERTEX_FLOATS - GX_GPU_TEXTURE_SOURCE_FLOATS;
const GX_GPU_TEXTURED_FLOAT_CAPACITY = GX_GPU_COMMAND_CAPACITY * GX_GPU_POLYGON_VERTICES_PER_COMMAND * GX_GPU_FIXED_TEXTURED_VERTEX_FLOATS;
const GX_GPU_TEXTURE_PAGE_COORD_SIZE = 256;
const GX_GPU_TEXTURE_PAGE_4BIT_WIDTH_WORDS = 64;
const GX_GPU_TEXTURE_PAGE_8BIT_WIDTH_WORDS = 128;
const GX_GPU_TRANSFER_VERTEX_FLOATS = 4;
const GX_GPU_TRANSFER_VERTICES_PER_SEGMENT = 6;
const GX_GPU_TRANSFER_SEGMENTS_PER_ROW = 3;
const GX_GPU_TRANSFER_FLOAT_CAPACITY = GX_GPU_TRANSFER_MAX_HEIGHT * GX_GPU_TRANSFER_SEGMENTS_PER_ROW * GX_GPU_TRANSFER_VERTICES_PER_SEGMENT * GX_GPU_TRANSFER_VERTEX_FLOATS;
const GX_GPU_SCANOUT_VERTEX_FLOATS = 2;
const GX_GPU_SCANOUT_DOUBLE_ALPHA_PROGRAM_BASE = GX_GPU_PCRTC_SAMPLE_PATH_COUNT;
const GX_GPU_SCANOUT_PROGRAM_COUNT = GX_GPU_PCRTC_SAMPLE_PATH_COUNT * 2;
const GX_GPU_SCANOUT_CIRCUIT_UNIFORM_BINDING = 3;
const GX_GPU_SCANOUT_CIRCUIT_UNIFORM_WORD_COUNT = 20;
const GX_GPU_SCANOUT_CIRCUIT_UNIFORM_BYTES = GX_GPU_SCANOUT_CIRCUIT_UNIFORM_WORD_COUNT * 4;
const GX_GPU_SCANOUT_POSITION_ATTRIB = 0;
const GX_GPU_RAW_VRAM_BYTES_PER_PIXEL = 4;
const GX_GPU_CPU_UPLOAD_BYTES_PER_PIXEL = 2;
const GX_GPU_READBACK_PACK_WIDTH = 512;
const GX_GPU_FULL_DRAWING_AREA_TOP_LEFT_WORD = 0;
const GX_GPU_FULL_DRAWING_AREA_BOTTOM_RIGHT_WORD = (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1) | ((GX_GPU_VRAM_Y_ADDRESS_PERIOD - 1) << 10);
const GX_GPU_FIXED_COLOR_PLANE_SHADER_DEFINE = '#define GX_GPU_FIXED_COLOR_PLANE 1\n';
const GX_GPU_CPU_UPLOAD_SHADER_DEFINE = '#define GX_GPU_CPU_UPLOAD_SOURCE 1\n';
const GX_GPU_INTERLACED_FIELD_SHADER_DEFINE = '#define GX_GPU_INTERLACED_FIELD 1\n';
const GX_GPU_INTERLACED_WEAVE_SHADER_DEFINE = '#define GX_GPU_INTERLACED_WEAVE 1\n';

const gxGpuScanoutVertices = new Float32Array([-1, -1, 3, -1, -1, 3]);
type GxGpuVramCopyRect = {
	left: number;
	top: number;
	right: number;
	bottom: number;
};

type GxGpuRectangle = {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
	width: number;
	height: number;
};

type GxGpuLineBatchState = {
	topLeftWord: number;
	bottomRightWord: number;
	maskBitModeWord: number;
	ditherEnabled: boolean;
	skippedLineParity: number;
	blendEnabled: boolean;
	blendMode: number;
	readsVram: boolean;
	vramYAddressExtensionWord: number;
};

type GxGpuTransferProgram = {
	program: WebGLProgram;
	positionAttrib: number;
	sourceOffsetAttrib: number;
	sourceUniform: WebGLUniformLocation;
	vramUniform: WebGLUniformLocation;
	checkMaskBitUniform: WebGLUniformLocation;
	setMaskBitUniform: WebGLUniformLocation;
	destinationYBaseUniform: WebGLUniformLocation;
};

type GxGpuVramSource = Pick<GxGpuDeviceOutput, 'commandBuffer' | 'readbackPort' | 'vramSnapshotBytes' | 'vramSnapshotSerial'>;

export type WebGLGxGpuState = {
	solidVertices: Float32Array;
	solidPrimitiveBounds: Int16Array;
	solidPrimitiveCount: number;
	solidVertexWords: Uint32Array;
	lineVertices: Float32Array;
	texturedVertices: Float32Array;
	texturedVertexWords: Uint32Array;
	texturedVertexHalfWords: Uint16Array;
	texturedUvPlane: Uint32Array;
	colorPlane: Uint32Array;
	texturedTextureSource: Uint16Array;
	transferVertices: Float32Array;
	vramCopyRectScratch: GxGpuVramCopyRect;
	solidBatchRect: GxGpuVramCopyRect;
	solidCommandRect: GxGpuVramCopyRect;
	texturedCommandRect: GxGpuVramCopyRect;
	texturedDependencyBatchRect: GxGpuVramCopyRect;
	texturedBatchRect: GxGpuVramCopyRect;
	lineBatchRect: GxGpuVramCopyRect;
	lineCommandRect: GxGpuVramCopyRect;
	sampleDirtyRegions: GxGpuDirtyRegions;
	texturedSourceReads: GxGpuDirtyRegions;
	snapshotDirtyRect: GxGpuVramCopyRect;
	rectangleScratch: GxGpuRectangle;
	lineBatchState: GxGpuLineBatchState;
	backend: WebGLBackend;
	gl: WebGL2RenderingContext;
	solidProgram: WebGLProgram;
	fixedSolidProgram: WebGLProgram;
	lineProgram: WebGLProgram;
	texturedProgram: WebGLProgram;
	fixedTexturedProgram: WebGLProgram;
	transferProgram: GxGpuTransferProgram;
	cpuUploadProgram: GxGpuTransferProgram;
	cpuUploadUniform: WebGLUniformLocation;
	scanoutPrograms: WebGLProgram[];
	scanoutFieldPrograms: WebGLProgram[];
	scanoutWeaveProgram: WebGLProgram;
	readbackProgram: WebGLProgram;
	vramTexture: WebGLTexture;
	vramSampleTexture: WebGLTexture;
	vramTextureRows: number;
	vramSnapshotUpload: Uint8Array;
	rawVramReadback: Uint8Array;
	vramSnapshotScratch: Uint8Array;
	cpuUploadTexture: WebGLTexture;
	vramFramebuffer: WebGLFramebuffer;
	vramCheckpointTextures: WebGLTexture[];
	vramCheckpointFramebuffer: WebGLFramebuffer;
	readbackTexture: WebGLTexture;
	scanoutFieldsTexture: WebGLTexture;
	readbackFramebuffer: WebGLFramebuffer;
	scanoutFieldsFramebuffer: WebGLFramebuffer;
	solidVertexBuffer: WebGLBuffer;
	lineVertexBuffer: WebGLBuffer;
	texturedVertexBuffer: WebGLBuffer;
	transferVertexBuffer: WebGLBuffer;
	scanoutVertexBuffer: WebGLBuffer;
	solidPositionAttrib: number;
	solidColorAttrib: number;
	solidVramUniform: WebGLUniformLocation;
	solidBlendEnableUniform: WebGLUniformLocation;
	solidBlendModeUniform: WebGLUniformLocation;
	solidCheckMaskBitUniform: WebGLUniformLocation;
	solidSetMaskBitUniform: WebGLUniformLocation;
	solidDitherEnableUniform: WebGLUniformLocation;
	solidSkippedLineParityUniform: WebGLUniformLocation;
	solidRasterPhaseUniform: WebGLUniformLocation;
	solidDestinationYBaseUniform: WebGLUniformLocation;
	fixedSolidPositionAttrib: number;
	fixedSolidColorPlaneBaseAttrib: number;
	fixedSolidColorPlaneStepXAttrib: number;
	fixedSolidColorPlaneStepYAttrib: number;
	fixedSolidVramUniform: WebGLUniformLocation;
	fixedSolidBlendEnableUniform: WebGLUniformLocation;
	fixedSolidBlendModeUniform: WebGLUniformLocation;
	fixedSolidCheckMaskBitUniform: WebGLUniformLocation;
	fixedSolidSetMaskBitUniform: WebGLUniformLocation;
	fixedSolidDitherEnableUniform: WebGLUniformLocation;
	fixedSolidSkippedLineParityUniform: WebGLUniformLocation;
	fixedSolidRasterPhaseUniform: WebGLUniformLocation;
	fixedSolidDestinationYBaseUniform: WebGLUniformLocation;
	linePositionAttrib: number;
	lineStartAttrib: number;
	lineEndAttrib: number;
	lineColor0Attrib: number;
	lineColor1Attrib: number;
	lineVramUniform: WebGLUniformLocation;
	lineBlendEnableUniform: WebGLUniformLocation;
	lineBlendModeUniform: WebGLUniformLocation;
	lineCheckMaskBitUniform: WebGLUniformLocation;
	lineSetMaskBitUniform: WebGLUniformLocation;
	lineDitherEnableUniform: WebGLUniformLocation;
	lineSkippedLineParityUniform: WebGLUniformLocation;
	lineDestinationYBaseUniform: WebGLUniformLocation;
	texturedPositionAttrib: number;
	texturedColorAttrib: number;
	texturedUvPlaneBaseAttrib: number;
	texturedUvPlaneStepXAttrib: number;
	texturedUvPlaneStepYAttrib: number;
	texturedTextureSourceAttrib: number;
	texturedVramUniform: WebGLUniformLocation;
	texturedTextureWindowAndUniform: WebGLUniformLocation;
	texturedTextureWindowOrUniform: WebGLUniformLocation;
	texturedTextureModeUniform: WebGLUniformLocation;
	texturedRawTextureUniform: WebGLUniformLocation;
	texturedBlendEnableUniform: WebGLUniformLocation;
	texturedBlendModeUniform: WebGLUniformLocation;
	texturedCheckMaskBitUniform: WebGLUniformLocation;
	texturedSetMaskBitUniform: WebGLUniformLocation;
	texturedDitherEnableUniform: WebGLUniformLocation;
	texturedSkippedLineParityUniform: WebGLUniformLocation;
	texturedRasterPhaseUniform: WebGLUniformLocation;
	texturedDestinationYBaseUniform: WebGLUniformLocation;
	fixedTexturedPositionAttrib: number;
	fixedTexturedUvPlaneBaseAttrib: number;
	fixedTexturedUvPlaneStepXAttrib: number;
	fixedTexturedUvPlaneStepYAttrib: number;
	fixedTexturedColorPlaneBaseAttrib: number;
	fixedTexturedColorPlaneStepXAttrib: number;
	fixedTexturedColorPlaneStepYAttrib: number;
	fixedTexturedTextureSourceAttrib: number;
	fixedTexturedVramUniform: WebGLUniformLocation;
	fixedTexturedTextureWindowAndUniform: WebGLUniformLocation;
	fixedTexturedTextureWindowOrUniform: WebGLUniformLocation;
	fixedTexturedTextureModeUniform: WebGLUniformLocation;
	fixedTexturedRawTextureUniform: WebGLUniformLocation;
	fixedTexturedBlendEnableUniform: WebGLUniformLocation;
	fixedTexturedBlendModeUniform: WebGLUniformLocation;
	fixedTexturedCheckMaskBitUniform: WebGLUniformLocation;
	fixedTexturedSetMaskBitUniform: WebGLUniformLocation;
	fixedTexturedDitherEnableUniform: WebGLUniformLocation;
	fixedTexturedSkippedLineParityUniform: WebGLUniformLocation;
	fixedTexturedRasterPhaseUniform: WebGLUniformLocation;
	fixedTexturedDestinationYBaseUniform: WebGLUniformLocation;
	scanoutFieldInterlaceUniforms: WebGLUniformLocation[];
	scanoutWeaveInterlaceUniform: WebGLUniformLocation;
	readbackParamsUniform: WebGLUniformLocation;
	readbackVramYAddressExtensionUniform: WebGLUniformLocation;
	scanoutCircuitUniforms: readonly [Uint32Array, Uint32Array];
	scanoutCircuitUniformUpload: Uint32Array;
	scanoutCircuitUniformBuffer: WebGLBuffer;
	scanoutCircuitUniformSlotBytes: number;
	scanoutCircuitUniformRevision: number;
	scanoutCircuitUniformField: number;
	scanoutCircuitUniformValid: boolean;
	scanoutFixedStateRevision: number;
	scanoutFixedStateValid: boolean;
	scanoutBackgroundRed: number;
	scanoutBackgroundGreen: number;
	scanoutBackgroundBlue: number;
	scanoutBlendAlpha: number;
	scanoutFieldUniformRevisions: Uint32Array;
	scanoutFieldUniformFields: Int8Array;
	scanoutFieldsWidth: number;
	scanoutFieldsHeight: number;
	scanoutFieldsValid: boolean;
	scanoutFieldsVramReplacementSerial: bigint;
	processedCommandCount: number;
	processedCommandSerial: number;
	vramSnapshotSerial: bigint;
};

function initializeGxGpuTexture(backend: WebGLBackend, texture: WebGLTexture, textureUnit: number): void {
	const gl = backend.gl;
	backend.setActiveTexture(textureUnit);
	backend.bindTexture2D(texture);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, GX_GPU_VRAM_X_ADDRESS_PERIOD, backend.gxGpuVramTextureRows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
	glSetTexture2DParams(gl, RGBA8_LINEAR_TEXTURE_PARAMS);
}

function bootstrapGxGpuPass(backend: WebGLBackend): void {
	const gl = backend.gl;
	const solidVertices = new Float32Array(GX_GPU_SOLID_FLOAT_CAPACITY);
	const solidVertexWords = new Uint32Array(solidVertices.buffer);
	const lineVertices = new Float32Array(GX_GPU_LINE_FLOAT_CAPACITY);
	const texturedVertices = new Float32Array(GX_GPU_TEXTURED_FLOAT_CAPACITY);
	const texturedVertexWords = new Uint32Array(texturedVertices.buffer);
	const texturedVertexHalfWords = new Uint16Array(texturedVertices.buffer);
	const texturedUvPlane = new Uint32Array(GX_GPU_TEXTURED_UV_COMPONENTS * GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES);
	const colorPlane = new Uint32Array(GX_GPU_COLOR_COMPONENTS * GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES);
	const texturedTextureSource = new Uint16Array(4);
	const transferVertices = new Float32Array(GX_GPU_TRANSFER_FLOAT_CAPACITY);
	const vramCopyRectScratch: GxGpuVramCopyRect = { left: 0, top: 0, right: 0, bottom: 0 };
	const solidBatchRect: GxGpuVramCopyRect = { left: 0, top: 0, right: 0, bottom: 0 };
	const solidCommandRect: GxGpuVramCopyRect = { left: 0, top: 0, right: 0, bottom: 0 };
	const texturedCommandRect: GxGpuVramCopyRect = { left: 0, top: 0, right: 0, bottom: 0 };
	const texturedDependencyBatchRect: GxGpuVramCopyRect = { left: 0, top: 0, right: 0, bottom: 0 };
	const texturedBatchRect: GxGpuVramCopyRect = { left: 0, top: 0, right: 0, bottom: 0 };
	const lineBatchRect: GxGpuVramCopyRect = { left: 0, top: 0, right: 0, bottom: 0 };
	const lineCommandRect: GxGpuVramCopyRect = { left: 0, top: 0, right: 0, bottom: 0 };
	const sampleDirtyRegions = new GxGpuDirtyRegions();
	sampleDirtyRegions.mark(0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, backend.gxGpuVramTextureRows);
	const rectangleScratch: GxGpuRectangle = { x0: 0, y0: 0, x1: 0, y1: 0, width: 0, height: 0 };
	const lineBatchState: GxGpuLineBatchState = {
		topLeftWord: 0,
		bottomRightWord: 0,
		maskBitModeWord: 0,
		ditherEnabled: false,
		skippedLineParity: GX_GPU_SKIPPED_LINE_NONE,
		blendEnabled: false,
		blendMode: 0,
		readsVram: false,
		vramYAddressExtensionWord: 0,
	};
	const vramShaderDefines = `#define GX_GPU_VRAM_X_ADDRESS_PERIOD ${GX_GPU_VRAM_X_ADDRESS_PERIOD}\n#define GX_GPU_VRAM_Y_ADDRESS_PERIOD ${GX_GPU_VRAM_Y_ADDRESS_PERIOD}\n#define GX_GPU_VRAM_Y_ADDRESS_EXTENSION_BIT ${GX_GPU_VRAM_Y_ADDRESS_EXTENSION_BIT}\n#define GX_GPU_VRAM_ADDRESS_WORD_MASK ${GX_GPU_VRAM_ADDRESS_WORD_COUNT - 1}u\n#define GX_GPU_VRAM_TEXTURE_ROWS ${backend.gxGpuVramTextureRows}\n#define GX_GPU_VRAM_TEXTURE_ROW_MASK ${backend.gxGpuVramTextureRowMask}\n#define GX_GPU_VRAM_PHYSICAL_WORD_MASK ${backend.gxGpuVramPhysicalWordMask}u\n`;
	const solidProgram = backend.buildProgram(solidVertexShader, solidFragmentShader, 'gx_gpu_fill', vramShaderDefines);
	const fixedSolidProgram = backend.buildProgram(solidVertexShader, solidFragmentShader, 'gx_gpu_fixed_fill', vramShaderDefines + GX_GPU_FIXED_COLOR_PLANE_SHADER_DEFINE);
	const lineProgram = backend.buildProgram(lineVertexShader, lineFragmentShader, 'gx_gpu_line', vramShaderDefines);
	const texturedProgram = backend.buildProgram(texturedVertexShader, texturedFragmentShader, 'gx_gpu_textured', vramShaderDefines);
	const fixedTexturedProgram = backend.buildProgram(texturedVertexShader, texturedFragmentShader, 'gx_gpu_fixed_textured', vramShaderDefines + GX_GPU_FIXED_COLOR_PLANE_SHADER_DEFINE);
	const transferProgramHandle = backend.buildProgram(transferVertexShader, transferFragmentShader, 'gx_gpu_transfer', vramShaderDefines);
	const cpuUploadProgramHandle = backend.buildProgram(transferVertexShader, transferFragmentShader, 'gx_gpu_cpu_upload', vramShaderDefines + GX_GPU_CPU_UPLOAD_SHADER_DEFINE);
	const scanoutPrograms: WebGLProgram[] = [];
	const scanoutFieldPrograms: WebGLProgram[] = [];
	const scanoutVertex = backend.compileShader(
		gl.VERTEX_SHADER, scanoutVertexShader, 'gx_gpu_scanout_shared', 'vs',
	);
	let scanoutWeaveProgram!: WebGLProgram;
	let readbackProgram!: WebGLProgram;
	try {
		for (let program = 0; program < GX_GPU_SCANOUT_PROGRAM_COUNT; program += 1) {
			const storageProgram = program % GX_GPU_PCRTC_SAMPLE_PATH_COUNT;
			const linearGx16 = storageProgram === GX_GPU_PCRTC_SAMPLE_LINEAR_GX16;
			const storagePath = linearGx16
				? GX_GPU_PCRTC_STORAGE_GX16
				: storageProgram;
			let defines = vramShaderDefines + `#define GX_GPU_SCANOUT_STORAGE_PATH ${storagePath}\n`;
			if (linearGx16) defines += '#define GX_GPU_SCANOUT_LINEAR_GX16 1\n';
			if (program >= GX_GPU_SCANOUT_DOUBLE_ALPHA_PROGRAM_BASE) defines += '#define GX_GPU_SCANOUT_DOUBLE_ALPHA 1\n';
			scanoutPrograms.push(backend.buildProgramWithVertexShader(
				scanoutVertex, scanoutFragmentShader, `gx_gpu_scanout_${program}`, defines));
			scanoutFieldPrograms.push(backend.buildProgramWithVertexShader(
				scanoutVertex,
				scanoutFragmentShader,
				`gx_gpu_scanout_field_${program}`,
				GX_GPU_INTERLACED_FIELD_SHADER_DEFINE + defines,
			));
		}
		scanoutWeaveProgram = backend.buildProgramWithVertexShader(
			scanoutVertex,
			scanoutFragmentShader,
			'gx_gpu_scanout_weave',
			vramShaderDefines + GX_GPU_INTERLACED_WEAVE_SHADER_DEFINE + '#define GX_GPU_SCANOUT_STORAGE_PATH 6\n',
		);
		readbackProgram = backend.buildProgramWithVertexShader(
			scanoutVertex, readbackFragmentShader, 'gx_gpu_readback', vramShaderDefines,
		);
	} finally {
		gl.deleteShader(scanoutVertex);
	}
	const vramTexture = gl.createTexture() as WebGLTexture;
	initializeGxGpuTexture(backend, vramTexture, GX_GPU_SCANOUT_TEXTURE_UNIT);

	const vramSampleTexture = gl.createTexture() as WebGLTexture;
	initializeGxGpuTexture(backend, vramSampleTexture, GX_GPU_TEXTURE_SAMPLE_UNIT);

	const cpuUploadTexture = gl.createTexture() as WebGLTexture;
	backend.setActiveTexture(GX_GPU_TEXTURE_TRANSFER_UNIT);
	backend.bindTexture2D(cpuUploadTexture);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, GX_GPU_VRAM_X_ADDRESS_PERIOD, GX_GPU_TRANSFER_MAX_HEIGHT, 0, gl.RG, gl.UNSIGNED_BYTE, null);
	glSetTexture2DParams(gl, RGBA8_LINEAR_TEXTURE_PARAMS);
	const vramFramebuffer = gl.createFramebuffer() as WebGLFramebuffer;
	gl.bindFramebuffer(gl.FRAMEBUFFER, vramFramebuffer);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, vramTexture, 0);
	backend.setViewportRect(0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, backend.gxGpuVramTextureRows);
	gl.clearColor(0, 0, 0, 1);
	gl.clear(gl.COLOR_BUFFER_BIT);
	const readbackTexture = gl.createTexture() as WebGLTexture;
	backend.setActiveTexture(GX_GPU_SCANOUT_TEXTURE_UNIT);
	backend.bindTexture2D(readbackTexture);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, GX_GPU_READBACK_PACK_WIDTH, GX_GPU_TRANSFER_MAX_HEIGHT, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
	glSetTexture2DParams(gl, RGBA8_LINEAR_TEXTURE_PARAMS);
	const readbackFramebuffer = gl.createFramebuffer() as WebGLFramebuffer;
	gl.bindFramebuffer(gl.FRAMEBUFFER, readbackFramebuffer);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, readbackTexture, 0);
	const scanoutFieldsTexture = gl.createTexture() as WebGLTexture;
	backend.setActiveTexture(GX_GPU_SCANOUT_FIELDS_TEXTURE_UNIT);
	backend.bindTexture2D(scanoutFieldsTexture);
	glSetTexture2DParams(gl, RGBA8_LINEAR_TEXTURE_PARAMS);
	const scanoutFieldsFramebuffer = gl.createFramebuffer() as WebGLFramebuffer;
	gl.bindFramebuffer(gl.FRAMEBUFFER, scanoutFieldsFramebuffer);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scanoutFieldsTexture, 0);

	const solidVertexBuffer = gl.createBuffer() as WebGLBuffer;
	backend.bindArrayBuffer(solidVertexBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, solidVertices.byteLength, gl.DYNAMIC_DRAW);

	const lineVertexBuffer = gl.createBuffer() as WebGLBuffer;
	backend.bindArrayBuffer(lineVertexBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, lineVertices.byteLength, gl.DYNAMIC_DRAW);

	const texturedVertexBuffer = gl.createBuffer() as WebGLBuffer;
	backend.bindArrayBuffer(texturedVertexBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, texturedVertices.byteLength, gl.DYNAMIC_DRAW);

	const transferVertexBuffer = gl.createBuffer() as WebGLBuffer;
	backend.bindArrayBuffer(transferVertexBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, transferVertices.byteLength, gl.DYNAMIC_DRAW);

	const scanoutVertexBuffer = gl.createBuffer() as WebGLBuffer;
	backend.bindArrayBuffer(scanoutVertexBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, gxGpuScanoutVertices, gl.STATIC_DRAW);
	const scanoutFieldInterlaceUniforms = scanoutFieldPrograms.map(
		program => gl.getUniformLocation(program, 'u_interlace') as WebGLUniformLocation,
	);
	const scanoutFieldUniformFields = new Int8Array(GX_GPU_SCANOUT_PROGRAM_COUNT);
	scanoutFieldUniformFields.fill(-1);
	const uniformOffsetAlignment = gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number;
	const uniformPayloadRemainder = GX_GPU_SCANOUT_CIRCUIT_UNIFORM_BYTES % uniformOffsetAlignment;
	const scanoutCircuitUniformSlotBytes = uniformPayloadRemainder === 0
		? GX_GPU_SCANOUT_CIRCUIT_UNIFORM_BYTES
		: GX_GPU_SCANOUT_CIRCUIT_UNIFORM_BYTES + uniformOffsetAlignment - uniformPayloadRemainder;
	const uniformSlotWords = scanoutCircuitUniformSlotBytes >> 2;
	const scanoutCircuitUniformUpload = new Uint32Array(uniformSlotWords * 2);
	const scanoutCircuitUniforms: readonly [Uint32Array, Uint32Array] = [
		scanoutCircuitUniformUpload.subarray(0, GX_GPU_SCANOUT_CIRCUIT_UNIFORM_WORD_COUNT),
		scanoutCircuitUniformUpload.subarray(uniformSlotWords, uniformSlotWords + GX_GPU_SCANOUT_CIRCUIT_UNIFORM_WORD_COUNT),
	];
	const scanoutCircuitUniformBuffer = backend.createUniformBuffer(
		scanoutCircuitUniformUpload.byteLength,
		'dynamic',
	);
	const transferProgram: GxGpuTransferProgram = {
		program: transferProgramHandle,
		positionAttrib: gl.getAttribLocation(transferProgramHandle, 'a_position'),
		sourceOffsetAttrib: gl.getAttribLocation(transferProgramHandle, 'a_sourceOffset'),
		sourceUniform: gl.getUniformLocation(transferProgramHandle, 'u_source') as WebGLUniformLocation,
		vramUniform: gl.getUniformLocation(transferProgramHandle, 'u_vram') as WebGLUniformLocation,
		checkMaskBitUniform: gl.getUniformLocation(transferProgramHandle, 'u_checkMaskBit') as WebGLUniformLocation,
		setMaskBitUniform: gl.getUniformLocation(transferProgramHandle, 'u_setMaskBit') as WebGLUniformLocation,
		destinationYBaseUniform: gl.getUniformLocation(transferProgramHandle, 'u_destinationYBase') as WebGLUniformLocation,
	};
	const cpuUploadProgram: GxGpuTransferProgram = {
		program: cpuUploadProgramHandle,
		positionAttrib: gl.getAttribLocation(cpuUploadProgramHandle, 'a_position'),
		sourceOffsetAttrib: gl.getAttribLocation(cpuUploadProgramHandle, 'a_sourceOffset'),
		sourceUniform: gl.getUniformLocation(cpuUploadProgramHandle, 'u_source') as WebGLUniformLocation,
		vramUniform: gl.getUniformLocation(cpuUploadProgramHandle, 'u_vram') as WebGLUniformLocation,
		checkMaskBitUniform: gl.getUniformLocation(cpuUploadProgramHandle, 'u_checkMaskBit') as WebGLUniformLocation,
		setMaskBitUniform: gl.getUniformLocation(cpuUploadProgramHandle, 'u_setMaskBit') as WebGLUniformLocation,
		destinationYBaseUniform: gl.getUniformLocation(cpuUploadProgramHandle, 'u_destinationYBase') as WebGLUniformLocation,
	};
	const cpuUploadUniform = gl.getUniformLocation(cpuUploadProgramHandle, 'u_upload') as WebGLUniformLocation;
	for (let program = 0; program < GX_GPU_SCANOUT_PROGRAM_COUNT; program += 1) {
		backend.useProgram(scanoutPrograms[program]!);
		backend.setUniformBlockBinding('GxGpuScanoutCircuit', GX_GPU_SCANOUT_CIRCUIT_UNIFORM_BINDING);
		gl.uniform1i(gl.getUniformLocation(scanoutPrograms[program]!, 'u_vram'), GX_GPU_SCANOUT_TEXTURE_UNIT);
		backend.useProgram(scanoutFieldPrograms[program]!);
		backend.setUniformBlockBinding('GxGpuScanoutCircuit', GX_GPU_SCANOUT_CIRCUIT_UNIFORM_BINDING);
		gl.uniform1i(gl.getUniformLocation(scanoutFieldPrograms[program]!, 'u_vram'), GX_GPU_SCANOUT_TEXTURE_UNIT);
	}
	backend.useProgram(scanoutWeaveProgram);
	gl.uniform1i(gl.getUniformLocation(scanoutWeaveProgram, 'u_vram'), GX_GPU_SCANOUT_FIELDS_TEXTURE_UNIT);
	backend.useProgram(readbackProgram);
	gl.uniform1i(gl.getUniformLocation(readbackProgram, 'u_vram'), GX_GPU_SCANOUT_TEXTURE_UNIT);
	backend.gxGpuState = {
		solidVertices,
		solidPrimitiveBounds: new Int16Array((GX_GPU_COMMAND_CAPACITY * GX_GPU_SOLID_VERTICES_PER_COMMAND / 6) * 4),
		solidPrimitiveCount: 0,
		solidVertexWords,
		lineVertices,
		texturedVertices,
		texturedVertexWords,
		texturedVertexHalfWords,
		texturedUvPlane,
		colorPlane,
		texturedTextureSource,
		transferVertices,
		vramCopyRectScratch,
		solidBatchRect,
		solidCommandRect,
		texturedCommandRect,
		texturedDependencyBatchRect,
		texturedBatchRect,
		lineBatchRect,
		lineCommandRect,
		sampleDirtyRegions,
		texturedSourceReads: new GxGpuDirtyRegions(),
		snapshotDirtyRect: { left: 0, top: 0, right: 0, bottom: 0 },
		rectangleScratch,
		lineBatchState,
		backend,
		gl,
		solidProgram,
		fixedSolidProgram,
		lineProgram,
		texturedProgram,
		fixedTexturedProgram,
		transferProgram,
		cpuUploadProgram,
		cpuUploadUniform,
		scanoutPrograms,
		scanoutFieldPrograms,
		scanoutWeaveProgram,
		readbackProgram,
		vramTexture,
		vramSampleTexture,
		vramTextureRows: backend.gxGpuVramTextureRows,
		vramSnapshotUpload: new Uint8Array(GX_GPU_VRAM_X_ADDRESS_PERIOD * backend.gxGpuVramTextureRows * GX_GPU_RAW_VRAM_BYTES_PER_PIXEL),
		rawVramReadback: new Uint8Array(GX_GPU_VRAM_X_ADDRESS_PERIOD * backend.gxGpuVramTextureRows * GX_GPU_RAW_VRAM_BYTES_PER_PIXEL),
		vramSnapshotScratch: new Uint8Array(GX_GPU_VRAM_X_ADDRESS_PERIOD * backend.gxGpuVramTextureRows * 2),
		cpuUploadTexture,
		vramFramebuffer,
		vramCheckpointTextures: [],
		vramCheckpointFramebuffer: gl.createFramebuffer() as WebGLFramebuffer,
		readbackTexture,
		scanoutFieldsTexture,
		readbackFramebuffer,
		scanoutFieldsFramebuffer,
		solidVertexBuffer,
		lineVertexBuffer,
		texturedVertexBuffer,
		transferVertexBuffer,
		scanoutVertexBuffer,
		solidPositionAttrib: gl.getAttribLocation(solidProgram, 'a_position'),
		solidColorAttrib: gl.getAttribLocation(solidProgram, 'a_color'),
		solidVramUniform: gl.getUniformLocation(solidProgram, 'u_vram') as WebGLUniformLocation,
		solidBlendEnableUniform: gl.getUniformLocation(solidProgram, 'u_blendEnable') as WebGLUniformLocation,
		solidBlendModeUniform: gl.getUniformLocation(solidProgram, 'u_blendMode') as WebGLUniformLocation,
		solidCheckMaskBitUniform: gl.getUniformLocation(solidProgram, 'u_checkMaskBit') as WebGLUniformLocation,
		solidSetMaskBitUniform: gl.getUniformLocation(solidProgram, 'u_setMaskBit') as WebGLUniformLocation,
		solidDitherEnableUniform: gl.getUniformLocation(solidProgram, 'u_ditherEnable') as WebGLUniformLocation,
		solidSkippedLineParityUniform: gl.getUniformLocation(solidProgram, 'u_skippedLineParity') as WebGLUniformLocation,
		solidRasterPhaseUniform: gl.getUniformLocation(solidProgram, 'u_rasterPhase') as WebGLUniformLocation,
		solidDestinationYBaseUniform: gl.getUniformLocation(solidProgram, 'u_destinationYBase') as WebGLUniformLocation,
		fixedSolidPositionAttrib: gl.getAttribLocation(fixedSolidProgram, 'a_position'),
		fixedSolidColorPlaneBaseAttrib: gl.getAttribLocation(fixedSolidProgram, 'a_colorPlaneBase'),
		fixedSolidColorPlaneStepXAttrib: gl.getAttribLocation(fixedSolidProgram, 'a_colorPlaneStepX'),
		fixedSolidColorPlaneStepYAttrib: gl.getAttribLocation(fixedSolidProgram, 'a_colorPlaneStepY'),
		fixedSolidVramUniform: gl.getUniformLocation(fixedSolidProgram, 'u_vram') as WebGLUniformLocation,
		fixedSolidBlendEnableUniform: gl.getUniformLocation(fixedSolidProgram, 'u_blendEnable') as WebGLUniformLocation,
		fixedSolidBlendModeUniform: gl.getUniformLocation(fixedSolidProgram, 'u_blendMode') as WebGLUniformLocation,
		fixedSolidCheckMaskBitUniform: gl.getUniformLocation(fixedSolidProgram, 'u_checkMaskBit') as WebGLUniformLocation,
		fixedSolidSetMaskBitUniform: gl.getUniformLocation(fixedSolidProgram, 'u_setMaskBit') as WebGLUniformLocation,
		fixedSolidDitherEnableUniform: gl.getUniformLocation(fixedSolidProgram, 'u_ditherEnable') as WebGLUniformLocation,
		fixedSolidSkippedLineParityUniform: gl.getUniformLocation(fixedSolidProgram, 'u_skippedLineParity') as WebGLUniformLocation,
		fixedSolidRasterPhaseUniform: gl.getUniformLocation(fixedSolidProgram, 'u_rasterPhase') as WebGLUniformLocation,
		fixedSolidDestinationYBaseUniform: gl.getUniformLocation(fixedSolidProgram, 'u_destinationYBase') as WebGLUniformLocation,
		linePositionAttrib: gl.getAttribLocation(lineProgram, 'a_position'),
		lineStartAttrib: gl.getAttribLocation(lineProgram, 'a_lineStart'),
		lineEndAttrib: gl.getAttribLocation(lineProgram, 'a_lineEnd'),
		lineColor0Attrib: gl.getAttribLocation(lineProgram, 'a_color0'),
		lineColor1Attrib: gl.getAttribLocation(lineProgram, 'a_color1'),
		lineVramUniform: gl.getUniformLocation(lineProgram, 'u_vram') as WebGLUniformLocation,
		lineBlendEnableUniform: gl.getUniformLocation(lineProgram, 'u_blendEnable') as WebGLUniformLocation,
		lineBlendModeUniform: gl.getUniformLocation(lineProgram, 'u_blendMode') as WebGLUniformLocation,
		lineCheckMaskBitUniform: gl.getUniformLocation(lineProgram, 'u_checkMaskBit') as WebGLUniformLocation,
		lineSetMaskBitUniform: gl.getUniformLocation(lineProgram, 'u_setMaskBit') as WebGLUniformLocation,
		lineDitherEnableUniform: gl.getUniformLocation(lineProgram, 'u_ditherEnable') as WebGLUniformLocation,
		lineSkippedLineParityUniform: gl.getUniformLocation(lineProgram, 'u_skippedLineParity') as WebGLUniformLocation,
		lineDestinationYBaseUniform: gl.getUniformLocation(lineProgram, 'u_destinationYBase') as WebGLUniformLocation,
		texturedPositionAttrib: gl.getAttribLocation(texturedProgram, 'a_position'),
		texturedColorAttrib: gl.getAttribLocation(texturedProgram, 'a_color'),
		texturedUvPlaneBaseAttrib: gl.getAttribLocation(texturedProgram, 'a_uvPlaneBase'),
		texturedUvPlaneStepXAttrib: gl.getAttribLocation(texturedProgram, 'a_uvPlaneStepX'),
		texturedUvPlaneStepYAttrib: gl.getAttribLocation(texturedProgram, 'a_uvPlaneStepY'),
		texturedTextureSourceAttrib: gl.getAttribLocation(texturedProgram, 'a_textureSource'),
		texturedVramUniform: gl.getUniformLocation(texturedProgram, 'u_vram') as WebGLUniformLocation,
		texturedTextureWindowAndUniform: gl.getUniformLocation(texturedProgram, 'u_textureWindowAnd') as WebGLUniformLocation,
		texturedTextureWindowOrUniform: gl.getUniformLocation(texturedProgram, 'u_textureWindowOr') as WebGLUniformLocation,
		texturedTextureModeUniform: gl.getUniformLocation(texturedProgram, 'u_textureMode') as WebGLUniformLocation,
		texturedRawTextureUniform: gl.getUniformLocation(texturedProgram, 'u_rawTexture') as WebGLUniformLocation,
		texturedBlendEnableUniform: gl.getUniformLocation(texturedProgram, 'u_blendEnable') as WebGLUniformLocation,
		texturedBlendModeUniform: gl.getUniformLocation(texturedProgram, 'u_blendMode') as WebGLUniformLocation,
		texturedCheckMaskBitUniform: gl.getUniformLocation(texturedProgram, 'u_checkMaskBit') as WebGLUniformLocation,
		texturedSetMaskBitUniform: gl.getUniformLocation(texturedProgram, 'u_setMaskBit') as WebGLUniformLocation,
		texturedDitherEnableUniform: gl.getUniformLocation(texturedProgram, 'u_ditherEnable') as WebGLUniformLocation,
		texturedSkippedLineParityUniform: gl.getUniformLocation(texturedProgram, 'u_skippedLineParity') as WebGLUniformLocation,
		texturedRasterPhaseUniform: gl.getUniformLocation(texturedProgram, 'u_rasterPhase') as WebGLUniformLocation,
		texturedDestinationYBaseUniform: gl.getUniformLocation(texturedProgram, 'u_destinationYBase') as WebGLUniformLocation,
		fixedTexturedPositionAttrib: gl.getAttribLocation(fixedTexturedProgram, 'a_position'),
		fixedTexturedUvPlaneBaseAttrib: gl.getAttribLocation(fixedTexturedProgram, 'a_uvPlaneBase'),
		fixedTexturedUvPlaneStepXAttrib: gl.getAttribLocation(fixedTexturedProgram, 'a_uvPlaneStepX'),
		fixedTexturedUvPlaneStepYAttrib: gl.getAttribLocation(fixedTexturedProgram, 'a_uvPlaneStepY'),
		fixedTexturedColorPlaneBaseAttrib: gl.getAttribLocation(fixedTexturedProgram, 'a_colorPlaneBase'),
		fixedTexturedColorPlaneStepXAttrib: gl.getAttribLocation(fixedTexturedProgram, 'a_colorPlaneStepX'),
		fixedTexturedColorPlaneStepYAttrib: gl.getAttribLocation(fixedTexturedProgram, 'a_colorPlaneStepY'),
		fixedTexturedTextureSourceAttrib: gl.getAttribLocation(fixedTexturedProgram, 'a_textureSource'),
		fixedTexturedVramUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_vram') as WebGLUniformLocation,
		fixedTexturedTextureWindowAndUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_textureWindowAnd') as WebGLUniformLocation,
		fixedTexturedTextureWindowOrUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_textureWindowOr') as WebGLUniformLocation,
		fixedTexturedTextureModeUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_textureMode') as WebGLUniformLocation,
		fixedTexturedRawTextureUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_rawTexture') as WebGLUniformLocation,
		fixedTexturedBlendEnableUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_blendEnable') as WebGLUniformLocation,
		fixedTexturedBlendModeUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_blendMode') as WebGLUniformLocation,
		fixedTexturedCheckMaskBitUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_checkMaskBit') as WebGLUniformLocation,
		fixedTexturedSetMaskBitUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_setMaskBit') as WebGLUniformLocation,
		fixedTexturedDitherEnableUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_ditherEnable') as WebGLUniformLocation,
		fixedTexturedSkippedLineParityUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_skippedLineParity') as WebGLUniformLocation,
		fixedTexturedRasterPhaseUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_rasterPhase') as WebGLUniformLocation,
		fixedTexturedDestinationYBaseUniform: gl.getUniformLocation(fixedTexturedProgram, 'u_destinationYBase') as WebGLUniformLocation,
		scanoutFieldInterlaceUniforms,
		scanoutWeaveInterlaceUniform: gl.getUniformLocation(scanoutWeaveProgram, 'u_interlace') as WebGLUniformLocation,
		readbackParamsUniform: gl.getUniformLocation(readbackProgram, 'u_readback') as WebGLUniformLocation,
		readbackVramYAddressExtensionUniform: gl.getUniformLocation(readbackProgram, 'u_vramYAddressExtensionWord') as WebGLUniformLocation,
		scanoutCircuitUniforms,
		scanoutCircuitUniformUpload,
		scanoutCircuitUniformBuffer,
		scanoutCircuitUniformSlotBytes,
		scanoutCircuitUniformRevision: 0,
		scanoutCircuitUniformField: -1,
		scanoutCircuitUniformValid: false,
		scanoutFixedStateRevision: 0,
		scanoutFixedStateValid: false,
		scanoutBackgroundRed: 0,
		scanoutBackgroundGreen: 0,
		scanoutBackgroundBlue: 0,
		scanoutBlendAlpha: 0,
		scanoutFieldUniformRevisions: new Uint32Array(GX_GPU_SCANOUT_PROGRAM_COUNT),
		scanoutFieldUniformFields,
		scanoutFieldsWidth: 0,
		scanoutFieldsHeight: 0,
		scanoutFieldsValid: false,
		scanoutFieldsVramReplacementSerial: 0n,
		processedCommandCount: 0,
		processedCommandSerial: 0,
		vramSnapshotSerial: 0n,
	};
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

function writeSolidVertex(gx: WebGLGxGpuState, offset: number, x: number, y: number, r: number, g: number, b: number): number {
	gx.solidVertices[offset] = x;
	gx.solidVertices[offset + 1] = y;
	gx.solidVertices[offset + 2] = r;
	gx.solidVertices[offset + 3] = g;
	gx.solidVertices[offset + 4] = b;
	gx.solidVertices[offset + 5] = 1.0;
	return offset + GX_GPU_SOLID_VERTEX_FLOATS;
}

function writeSolidColorVertex(gx: WebGLGxGpuState, offset: number, x: number, y: number, colorWord: number): number {
	return writeSolidVertex(
		gx,
		offset,
		x,
		y,
		colorWord & 0xff,
		(colorWord >>> 8) & 0xff,
		(colorWord >>> 16) & 0xff,
	);
}

function appendSolidTriangle(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	x0: number,
	y0: number,
	color0: number,
	x1: number,
	y1: number,
	color1: number,
	x2: number,
	y2: number,
	color2: number,
): number {
	let offset = vertexFloatCount;
	offset = writeSolidColorVertex(gx, offset, x0, y0, color0);
	offset = writeSolidColorVertex(gx, offset, x1, y1, color1);
	offset = writeSolidColorVertex(gx, offset, x2, y2, color2);
	return offset;
}

function appendSolidPrimitiveTriangle(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	x0: number,
	y0: number,
	color0: number,
	x1: number,
	y1: number,
	color1: number,
	x2: number,
	y2: number,
	color2: number,
): number {
	if (gxGpuTriangleExceedsPrimitiveSize(x0, y0, x1, y1, x2, y2)) {
		return vertexFloatCount;
	}
	const xShift = gxGpuTriangleRasterShift(x0, x1, x2);
	const yShift = gxGpuTriangleRasterShift(y0, y1, y2);
	return appendSolidTriangle(gx, vertexFloatCount, x0 + xShift, y0 + yShift, color0, x1 + xShift, y1 + yShift, color1, x2 + xShift, y2 + yShift, color2);
}

function writeFixedSolidVertex(gx: WebGLGxGpuState, offset: number, x: number, y: number): number {
	gx.solidVertices[offset] = x;
	gx.solidVertices[offset + 1] = y;
	for (let component = 0; component < GX_GPU_COLOR_COMPONENTS; component += 1) {
		gx.solidVertexWords[offset + 2 + component] = gx.colorPlane[component];
		gx.solidVertexWords[offset + 5 + component] = gx.colorPlane[GX_GPU_COLOR_COMPONENTS + component];
		gx.solidVertexWords[offset + 8 + component] = gx.colorPlane[GX_GPU_COLOR_COMPONENTS * 2 + component];
	}
	return offset + GX_GPU_FIXED_SOLID_VERTEX_FLOATS;
}

function appendFixedSolidPrimitiveTriangle(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	x0: number,
	y0: number,
	color0: number,
	x1: number,
	y1: number,
	color1: number,
	x2: number,
	y2: number,
	color2: number,
): number {
	if (gxGpuTriangleExceedsPrimitiveSize(x0, y0, x1, y1, x2, y2)) {
		return vertexFloatCount;
	}
	const determinant = ((x1 - x0) * (y2 - y1)) - ((x2 - x1) * (y1 - y0));
	if (determinant === 0) {
		return vertexFloatCount;
	}
	const xShift = gxGpuTriangleRasterShift(x0, x1, x2);
	const yShift = gxGpuTriangleRasterShift(y0, y1, y2);
	x0 += xShift;
	y0 += yShift;
	x1 += xShift;
	y1 += yShift;
	x2 += xShift;
	y2 += yShift;
	gx.colorPlane[0] = color0 & 0xff;
	gx.colorPlane[1] = (color0 >>> 8) & 0xff;
	gx.colorPlane[2] = (color0 >>> 16) & 0xff;
	gx.colorPlane[3] = color1 & 0xff;
	gx.colorPlane[4] = (color1 >>> 8) & 0xff;
	gx.colorPlane[5] = (color1 >>> 16) & 0xff;
	gx.colorPlane[6] = color2 & 0xff;
	gx.colorPlane[7] = (color2 >>> 8) & 0xff;
	gx.colorPlane[8] = (color2 >>> 16) & 0xff;
	gxGpuTriangleAttributePlane(gx.colorPlane, 0, GX_GPU_COLOR_COMPONENTS, determinant, x0, y0, x1, y1, x2, y2);
	let offset = vertexFloatCount;
	offset = writeFixedSolidVertex(gx, offset, x0, y0);
	offset = writeFixedSolidVertex(gx, offset, x1, y1);
	offset = writeFixedSolidVertex(gx, offset, x2, y2);
	return offset;
}

function appendSolidQuad(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	x0: number,
	y0: number,
	color0: number,
	x1: number,
	y1: number,
	color1: number,
	x2: number,
	y2: number,
	color2: number,
	x3: number,
	y3: number,
	color3: number,
): number {
	let offset = vertexFloatCount;
	offset = appendSolidTriangle(gx, offset, x0, y0, color0, x1, y1, color1, x2, y2, color2);
	offset = appendSolidTriangle(gx, offset, x2, y2, color2, x1, y1, color1, x3, y3, color3);
	return offset;
}

function appendFillRectangle(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, vertexFloatCount: number): number {
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const colorWord = commandBuffer.words[wordStart];
	const xyWord = commandBuffer.words[wordStart + 1];
	const sizeWord = commandBuffer.words[wordStart + 2];
	const width = gxGpuFillWidth(sizeWord);
	const height = gxGpuFillHeight(sizeWord);
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	if (width === 0 || height === 0) {
		return vertexFloatCount;
	}
	let y = gxGpuTransferY(xyWord, vramYAddressExtensionWord);
	let remainingHeight = height;
	let offset = vertexFloatCount;
	while (remainingHeight !== 0) {
		const rowHeight = gxGpuVramWrappedHeight(y, remainingHeight, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask);
		let x = gxGpuFillX(xyWord);
		let remainingWidth = width;
		while (remainingWidth !== 0) {
			const runWidth = gxGpuVramWrappedWidth(x, remainingWidth);
			offset = appendSolidQuad(gx, offset, x, y, colorWord, x, y + rowHeight, colorWord, x + runWidth, y, colorWord, x + runWidth, y + rowHeight, colorWord);
			x = (x + runWidth) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
			remainingWidth -= runWidth;
		}
		y = gxGpuVramYAddress(y + rowHeight, vramYAddressExtensionWord);
		remainingHeight -= rowHeight;
	}
	return offset;
}

function appendSolidPolygon(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, vertexFloatCount: number): number {
	const opcode = commandBuffer.commandOpcode[commandIndex];
	if (gxGpuCommandTextureEnabled(opcode)) return vertexFloatCount;
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const words = commandBuffer.words;
	const draw = commandBuffer.commandDrawIndex[commandIndex];
	const positionStride = commandBuffer.drawPositionStride[draw];
	const colorStride = commandBuffer.drawColorStride[draw];
	const drawingOffsetWord = commandBuffer.commandDrawingOffsetWord[commandIndex];
	const dx = gxGpuSigned11(drawingOffsetWord);
	const dy = gxGpuDrawingOffsetY(drawingOffsetWord);
	const xy0 = words[wordStart + 1];
	const xy1 = words[wordStart + 1 + positionStride];
	const xy2 = words[wordStart + 1 + 2 * positionStride];
	const color0 = words[wordStart];
	const color1 = colorStride !== 0 ? words[wordStart + colorStride] : color0;
	const color2 = colorStride !== 0 ? words[wordStart + 2 * colorStride] : color0;
	let offset: number;
	if (colorStride !== 0) {
		offset = appendFixedSolidPrimitiveTriangle(gx, vertexFloatCount, dx + gxGpuSigned11(xy0), dy + gxGpuVertexY(xy0), color0, dx + gxGpuSigned11(xy1), dy + gxGpuVertexY(xy1), color1, dx + gxGpuSigned11(xy2), dy + gxGpuVertexY(xy2), color2);
	} else {
		offset = appendSolidPrimitiveTriangle(gx, vertexFloatCount, dx + gxGpuSigned11(xy0), dy + gxGpuVertexY(xy0), color0, dx + gxGpuSigned11(xy1), dy + gxGpuVertexY(xy1), color1, dx + gxGpuSigned11(xy2), dy + gxGpuVertexY(xy2), color2);
	}
	if (commandBuffer.drawVertexCount[draw] === 4) {
		const xy3 = words[wordStart + 1 + 3 * positionStride];
		const color3 = colorStride !== 0 ? words[wordStart + 3 * colorStride] : color0;
		if (colorStride !== 0) {
			offset = appendFixedSolidPrimitiveTriangle(gx, offset, dx + gxGpuSigned11(xy2), dy + gxGpuVertexY(xy2), color2, dx + gxGpuSigned11(xy1), dy + gxGpuVertexY(xy1), color1, dx + gxGpuSigned11(xy3), dy + gxGpuVertexY(xy3), color3);
		} else {
			offset = appendSolidPrimitiveTriangle(gx, offset, dx + gxGpuSigned11(xy2), dy + gxGpuVertexY(xy2), color2, dx + gxGpuSigned11(xy1), dy + gxGpuVertexY(xy1), color1, dx + gxGpuSigned11(xy3), dy + gxGpuVertexY(xy3), color3);
		}
	}
	return offset;
}

function readGxGpuRectangle(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, opcode: number): GxGpuRectangle {
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const xyWord = commandBuffer.words[wordStart + 1];
	const sizeWord = commandBuffer.words[wordStart + commandBuffer.drawSizeOffset[commandBuffer.commandDrawIndex[commandIndex]]];
	const width = gxGpuCommandRectangleWidth(opcode, sizeWord);
	const height = gxGpuCommandRectangleHeight(opcode, sizeWord);
	const drawingOffsetWord = commandBuffer.commandDrawingOffsetWord[commandIndex];
	const x0 = gxGpuSigned11(gxGpuSigned11(drawingOffsetWord) + gxGpuSigned11(xyWord));
	const y0 = gxGpuSigned11(gxGpuDrawingOffsetY(drawingOffsetWord) + gxGpuVertexY(xyWord));
	const rect = gx.rectangleScratch;
	rect.x0 = x0;
	rect.y0 = y0;
	rect.x1 = x0 + width;
	rect.y1 = y0 + height;
	rect.width = width;
	rect.height = height;
	return rect;
}

function appendSolidRectangle(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, vertexFloatCount: number): number {
	const opcode = commandBuffer.commandOpcode[commandIndex];
	if (gxGpuCommandTextureEnabled(opcode)) {
		return vertexFloatCount;
	}
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const colorWord = commandBuffer.words[wordStart];
	const rect = readGxGpuRectangle(gx, commandBuffer, commandIndex, opcode);
	if (rect.width === 0 || rect.height === 0) {
		return vertexFloatCount;
	}
	return appendSolidQuad(gx, vertexFloatCount, rect.x0, rect.y0, colorWord, rect.x0, rect.y1, colorWord, rect.x1, rect.y0, colorWord, rect.x1, rect.y1, colorWord);
}

function writeLineVertex(
	gx: WebGLGxGpuState,
	offset: number,
	x: number,
	y: number,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	color0: number,
	color1: number,
): number {
	gx.lineVertices[offset] = x;
	gx.lineVertices[offset + 1] = y;
	gx.lineVertices[offset + 2] = x0;
	gx.lineVertices[offset + 3] = y0;
	gx.lineVertices[offset + 4] = x1;
	gx.lineVertices[offset + 5] = y1;
	gx.lineVertices[offset + 6] = color0 & 0xff;
	gx.lineVertices[offset + 7] = (color0 >>> 8) & 0xff;
	gx.lineVertices[offset + 8] = (color0 >>> 16) & 0xff;
	gx.lineVertices[offset + 9] = color1 & 0xff;
	gx.lineVertices[offset + 10] = (color1 >>> 8) & 0xff;
	gx.lineVertices[offset + 11] = (color1 >>> 16) & 0xff;
	return offset + GX_GPU_LINE_VERTEX_FLOATS;
}

function appendLineSegment(gx: WebGLGxGpuState, vertexFloatCount: number, x0: number, y0: number, color0: number, x1: number, y1: number, color1: number): number {
	if (gxGpuSegmentExceedsPrimitiveSize(x0, y0, x1, y1)) {
		return vertexFloatCount;
	}
	const absDx = x0 < x1 ? x1 - x0 : x0 - x1;
	const absDy = y0 < y1 ? y1 - y0 : y0 - y1;
	if (x0 > x1) {
		const swapX = x0;
		const swapY = y0;
		const swapColor = color0;
		x0 = x1;
		y0 = y1;
		color0 = color1;
		x1 = swapX;
		y1 = swapY;
		color1 = swapColor;
	}
	const xShift = (x0 < x1 ? x0 : x1) < -(GX_GPU_VERTEX_COORD_PERIOD >> 1) ? GX_GPU_VERTEX_COORD_PERIOD : 0;
	const yShift = (y0 < y1 ? y0 : y1) < -(GX_GPU_VERTEX_COORD_PERIOD >> 1) ? GX_GPU_VERTEX_COORD_PERIOD : 0;
	x0 += xShift;
	y0 += yShift;
	x1 += xShift;
	y1 += yShift;
	let offset = vertexFloatCount;
	if (absDx >= absDy) {
		offset = writeLineVertex(gx, offset, x0, y0 - 1, x0, y0, x1, y1, color0, color1);
		offset = writeLineVertex(gx, offset, x0, y0 + 2, x0, y0, x1, y1, color0, color1);
		offset = writeLineVertex(gx, offset, x1 + 1, y1 - 1, x0, y0, x1, y1, color0, color1);
		offset = writeLineVertex(gx, offset, x0, y0 + 2, x0, y0, x1, y1, color0, color1);
		offset = writeLineVertex(gx, offset, x1 + 1, y1 - 1, x0, y0, x1, y1, color0, color1);
		offset = writeLineVertex(gx, offset, x1 + 1, y1 + 2, x0, y0, x1, y1, color0, color1);
		return offset;
	}
	if (y0 < y1) {
		offset = writeLineVertex(gx, offset, x0 - 1, y0, x0, y0, x1, y1, color0, color1);
		offset = writeLineVertex(gx, offset, x1 - 1, y1 + 1, x0, y0, x1, y1, color0, color1);
		offset = writeLineVertex(gx, offset, x0 + 2, y0, x0, y0, x1, y1, color0, color1);
		offset = writeLineVertex(gx, offset, x1 - 1, y1 + 1, x0, y0, x1, y1, color0, color1);
		offset = writeLineVertex(gx, offset, x0 + 2, y0, x0, y0, x1, y1, color0, color1);
		offset = writeLineVertex(gx, offset, x1 + 2, y1 + 1, x0, y0, x1, y1, color0, color1);
		return offset;
	}
	offset = writeLineVertex(gx, offset, x1 - 1, y1, x0, y0, x1, y1, color0, color1);
	offset = writeLineVertex(gx, offset, x0 - 1, y0 + 1, x0, y0, x1, y1, color0, color1);
	offset = writeLineVertex(gx, offset, x1 + 2, y1, x0, y0, x1, y1, color0, color1);
	offset = writeLineVertex(gx, offset, x0 - 1, y0 + 1, x0, y0, x1, y1, color0, color1);
	offset = writeLineVertex(gx, offset, x1 + 2, y1, x0, y0, x1, y1, color0, color1);
	offset = writeLineVertex(gx, offset, x0 + 2, y0 + 1, x0, y0, x1, y1, color0, color1);
	return offset;
}

function writeTexturedTextureSource(gx: WebGLGxGpuState, floatOffset: number): void {
	const halfWordOffset = floatOffset << 1;
	gx.texturedVertexHalfWords[halfWordOffset] = gx.texturedTextureSource[0];
	gx.texturedVertexHalfWords[halfWordOffset + 1] = gx.texturedTextureSource[1];
	gx.texturedVertexHalfWords[halfWordOffset + 2] = gx.texturedTextureSource[2];
	gx.texturedVertexHalfWords[halfWordOffset + 3] = gx.texturedTextureSource[3];
}

function writeTexturedVertex(gx: WebGLGxGpuState, offset: number, x: number, y: number, colorWord: number): number {
	gx.texturedVertices[offset] = x;
	gx.texturedVertices[offset + 1] = y;
	gx.texturedVertices[offset + 2] = colorWord & 0xff;
	gx.texturedVertices[offset + 3] = (colorWord >>> 8) & 0xff;
	gx.texturedVertices[offset + 4] = (colorWord >>> 16) & 0xff;
	writeTexturedTextureSource(gx, offset + GX_GPU_TEXTURED_TEXTURE_SOURCE_FLOAT_OFFSET);
	return offset + GX_GPU_TEXTURED_VERTEX_FLOATS;
}

function prepareTexturedUvPlane(
	gx: WebGLGxGpuState,
	determinant: number,
	x0: number,
	y0: number,
	u0: number,
	v0: number,
	x1: number,
	y1: number,
	u1: number,
	v1: number,
	x2: number,
	y2: number,
	u2: number,
	v2: number,
): void {
	gx.texturedUvPlane[0] = u0;
	gx.texturedUvPlane[1] = v0;
	gx.texturedUvPlane[2] = u1;
	gx.texturedUvPlane[3] = v1;
	gx.texturedUvPlane[4] = u2;
	gx.texturedUvPlane[5] = v2;
	gxGpuTriangleAttributePlane(gx.texturedUvPlane, 0, GX_GPU_TEXTURED_UV_COMPONENTS, determinant, x0, y0, x1, y1, x2, y2);
}

function appendTexturedTriangle(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	determinant: number,
	x0: number,
	y0: number,
	color0: number,
	u0: number,
	v0: number,
	x1: number,
	y1: number,
	color1: number,
	u1: number,
	v1: number,
	x2: number,
	y2: number,
	color2: number,
	u2: number,
	v2: number,
): number {
	prepareTexturedUvPlane(gx, determinant, x0, y0, u0, v0, x1, y1, u1, v1, x2, y2, u2, v2);
	let offset = vertexFloatCount;
	offset = writeTexturedVertex(gx, offset, x0, y0, color0);
	offset = writeTexturedVertex(gx, offset, x1, y1, color1);
	offset = writeTexturedVertex(gx, offset, x2, y2, color2);
	for (let vertexOffset = vertexFloatCount; vertexOffset < offset; vertexOffset += GX_GPU_TEXTURED_VERTEX_FLOATS) {
		gx.texturedVertexWords[vertexOffset + 5] = gx.texturedUvPlane[0];
		gx.texturedVertexWords[vertexOffset + 6] = gx.texturedUvPlane[1];
		gx.texturedVertexWords[vertexOffset + 7] = gx.texturedUvPlane[2];
		gx.texturedVertexWords[vertexOffset + 8] = gx.texturedUvPlane[3];
		gx.texturedVertexWords[vertexOffset + 9] = gx.texturedUvPlane[4];
		gx.texturedVertexWords[vertexOffset + 10] = gx.texturedUvPlane[5];
	}
	return offset;
}

function writeFixedTexturedVertex(gx: WebGLGxGpuState, offset: number, x: number, y: number): number {
	gx.texturedVertices[offset] = x;
	gx.texturedVertices[offset + 1] = y;
	for (let component = 0; component < GX_GPU_TEXTURED_UV_COMPONENTS; component += 1) {
		gx.texturedVertexWords[offset + 2 + component] = gx.texturedUvPlane[component];
		gx.texturedVertexWords[offset + 4 + component] = gx.texturedUvPlane[GX_GPU_TEXTURED_UV_COMPONENTS + component];
		gx.texturedVertexWords[offset + 6 + component] = gx.texturedUvPlane[GX_GPU_TEXTURED_UV_COMPONENTS * 2 + component];
	}
	for (let component = 0; component < GX_GPU_COLOR_COMPONENTS; component += 1) {
		gx.texturedVertexWords[offset + 8 + component] = gx.colorPlane[component];
		gx.texturedVertexWords[offset + 11 + component] = gx.colorPlane[GX_GPU_COLOR_COMPONENTS + component];
		gx.texturedVertexWords[offset + 14 + component] = gx.colorPlane[GX_GPU_COLOR_COMPONENTS * 2 + component];
	}
	writeTexturedTextureSource(gx, offset + GX_GPU_FIXED_TEXTURED_TEXTURE_SOURCE_FLOAT_OFFSET);
	return offset + GX_GPU_FIXED_TEXTURED_VERTEX_FLOATS;
}

function appendTexturedPrimitiveTriangle(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	fixedColor: boolean,
	x0: number,
	y0: number,
	color0: number,
	u0: number,
	v0: number,
	x1: number,
	y1: number,
	color1: number,
	u1: number,
	v1: number,
	x2: number,
	y2: number,
	color2: number,
	u2: number,
	v2: number,
): number {
	if (gxGpuTriangleExceedsPrimitiveSize(x0, y0, x1, y1, x2, y2)) {
		return vertexFloatCount;
	}
	const determinant = ((x1 - x0) * (y2 - y1)) - ((x2 - x1) * (y1 - y0));
	if (determinant === 0) {
		return vertexFloatCount;
	}
	const xShift = gxGpuTriangleRasterShift(x0, x1, x2);
	const yShift = gxGpuTriangleRasterShift(y0, y1, y2);
	x0 += xShift;
	y0 += yShift;
	x1 += xShift;
	y1 += yShift;
	x2 += xShift;
	y2 += yShift;
	if (fixedColor) {
		prepareTexturedUvPlane(gx, determinant, x0, y0, u0, v0, x1, y1, u1, v1, x2, y2, u2, v2);
		gx.colorPlane[0] = color0 & 0xff;
		gx.colorPlane[1] = (color0 >>> 8) & 0xff;
		gx.colorPlane[2] = (color0 >>> 16) & 0xff;
		gx.colorPlane[3] = color1 & 0xff;
		gx.colorPlane[4] = (color1 >>> 8) & 0xff;
		gx.colorPlane[5] = (color1 >>> 16) & 0xff;
		gx.colorPlane[6] = color2 & 0xff;
		gx.colorPlane[7] = (color2 >>> 8) & 0xff;
		gx.colorPlane[8] = (color2 >>> 16) & 0xff;
		gxGpuTriangleAttributePlane(gx.colorPlane, 0, GX_GPU_COLOR_COMPONENTS, determinant, x0, y0, x1, y1, x2, y2);
		let offset = vertexFloatCount;
		offset = writeFixedTexturedVertex(gx, offset, x0, y0);
		offset = writeFixedTexturedVertex(gx, offset, x1, y1);
		offset = writeFixedTexturedVertex(gx, offset, x2, y2);
		return offset;
	}
	return appendTexturedTriangle(gx, vertexFloatCount, determinant, x0, y0, color0, u0, v0, x1, y1, color1, u1, v1, x2, y2, color2, u2, v2);
}

function appendTexturedPolygon(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, vertexFloatCount: number): number {
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const words = commandBuffer.words;
	const draw = commandBuffer.commandDrawIndex[commandIndex];
	const positionStride = commandBuffer.drawPositionStride[draw];
	const colorStride = commandBuffer.drawColorStride[draw];
	const fixedColor = colorStride !== 0 && !gxGpuCommandRawTextureEnabled(opcode);
	const drawingOffsetWord = commandBuffer.commandDrawingOffsetWord[commandIndex];
	const dx = gxGpuSigned11(drawingOffsetWord);
	const dy = gxGpuDrawingOffsetY(drawingOffsetWord);
	const color0 = words[wordStart];
	const xy0 = words[wordStart + 1];
	const texture0 = words[wordStart + 2];
	const color1 = colorStride !== 0 ? words[wordStart + colorStride] : color0;
	const xy1 = words[wordStart + 1 + positionStride];
	const texture1 = words[wordStart + 2 + positionStride];
	const color2 = colorStride !== 0 ? words[wordStart + 2 * colorStride] : color0;
	const xy2 = words[wordStart + 1 + 2 * positionStride];
	const texture2 = words[wordStart + 2 + 2 * positionStride];
	let offset = appendTexturedPrimitiveTriangle(gx, vertexFloatCount, fixedColor,
		dx + gxGpuSigned11(xy0), dy + gxGpuVertexY(xy0), color0, gxGpuTextureU(texture0), gxGpuTextureV(texture0),
		dx + gxGpuSigned11(xy1), dy + gxGpuVertexY(xy1), color1, gxGpuTextureU(texture1), gxGpuTextureV(texture1),
		dx + gxGpuSigned11(xy2), dy + gxGpuVertexY(xy2), color2, gxGpuTextureU(texture2), gxGpuTextureV(texture2));
	if (commandBuffer.drawVertexCount[draw] === 4) {
		const color3 = colorStride !== 0 ? words[wordStart + 3 * colorStride] : color0;
		const xy3 = words[wordStart + 1 + 3 * positionStride];
		const texture3 = words[wordStart + 2 + 3 * positionStride];
		offset = appendTexturedPrimitiveTriangle(gx, offset, fixedColor,
			dx + gxGpuSigned11(xy2), dy + gxGpuVertexY(xy2), color2, gxGpuTextureU(texture2), gxGpuTextureV(texture2),
			dx + gxGpuSigned11(xy1), dy + gxGpuVertexY(xy1), color1, gxGpuTextureU(texture1), gxGpuTextureV(texture1),
			dx + gxGpuSigned11(xy3), dy + gxGpuVertexY(xy3), color3, gxGpuTextureU(texture3), gxGpuTextureV(texture3));
	}
	return offset;
}

function appendTexturedRectangle(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, vertexFloatCount: number): number {
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const colorWord = commandBuffer.words[wordStart];
	const textureWord = commandBuffer.words[wordStart + 2];
	const rect = readGxGpuRectangle(gx, commandBuffer, commandIndex, opcode);
	if (rect.width === 0 || rect.height === 0) {
		return vertexFloatCount;
	}
	const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	gxGpuRectangleUvPlane(gx.texturedUvPlane, rect.x0, rect.y0,
		gxGpuTextureU(textureWord), gxGpuTextureV(textureWord), drawModeWord);
	let offset = vertexFloatCount;
	offset = writeTexturedVertex(gx, offset, rect.x0, rect.y0, colorWord);
	offset = writeTexturedVertex(gx, offset, rect.x1, rect.y0, colorWord);
	offset = writeTexturedVertex(gx, offset, rect.x0, rect.y1, colorWord);
	offset = writeTexturedVertex(gx, offset, rect.x0, rect.y1, colorWord);
	offset = writeTexturedVertex(gx, offset, rect.x1, rect.y0, colorWord);
	offset = writeTexturedVertex(gx, offset, rect.x1, rect.y1, colorWord);
	for (let vertex = vertexFloatCount; vertex < offset; vertex += GX_GPU_TEXTURED_VERTEX_FLOATS)
		for (let component = 0; component < gx.texturedUvPlane.length; ++component)
			gx.texturedVertexWords[vertex + 5 + component] = gx.texturedUvPlane[component];
	return offset;
}


function writeTransferVertex(vertices: Float32Array, offset: number, vertexFloatStride: number, x: number, y: number, sourceOffsetX: number, sourceOffsetY: number): number {
	vertices[offset] = x;
	vertices[offset + 1] = y;
	vertices[offset + 2] = sourceOffsetX;
	vertices[offset + 3] = sourceOffsetY;
	return offset + vertexFloatStride;
}

function appendTransferTriangle(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	x2: number,
	y2: number,
	sourceOffsetX: number,
	sourceOffsetY: number,
): number {
	let offset = vertexFloatCount;
	offset = writeTransferVertex(gx.transferVertices, offset, GX_GPU_TRANSFER_VERTEX_FLOATS, x0, y0, sourceOffsetX, sourceOffsetY);
	offset = writeTransferVertex(gx.transferVertices, offset, GX_GPU_TRANSFER_VERTEX_FLOATS, x1, y1, sourceOffsetX, sourceOffsetY);
	offset = writeTransferVertex(gx.transferVertices, offset, GX_GPU_TRANSFER_VERTEX_FLOATS, x2, y2, sourceOffsetX, sourceOffsetY);
	return offset;
}

function appendTransferQuad(gx: WebGLGxGpuState, vertexFloatCount: number, x: number, y: number, width: number, height: number, u: number, v: number): number {
	const x1 = x + width;
	const y1 = y + height;
	const sourceOffsetX = u - x;
	const sourceOffsetY = v - y;
	let offset = vertexFloatCount;
	offset = appendTransferTriangle(gx, offset, x, y, x1, y, x, y1, sourceOffsetX, sourceOffsetY);
	offset = appendTransferTriangle(gx, offset, x, y1, x1, y, x1, y1, sourceOffsetX, sourceOffsetY);
	return offset;
}

function writeVramSnapshotUpload(gx: WebGLGxGpuState, snapshotBytes: Uint8Array): void {
	const upload = gx.vramSnapshotUpload;
	for (let logicalY = 0; logicalY < gx.vramTextureRows; logicalY += 1) {
		let uploadByteOffset = logicalY * GX_GPU_VRAM_X_ADDRESS_PERIOD * GX_GPU_RAW_VRAM_BYTES_PER_PIXEL;
		let snapshotByteOffset = logicalY * GX_GPU_VRAM_X_ADDRESS_PERIOD * 2;
		for (let column = 0; column < GX_GPU_VRAM_X_ADDRESS_PERIOD; column += 1) {
			upload[uploadByteOffset] = snapshotBytes[snapshotByteOffset];
			upload[uploadByteOffset + 1] = snapshotBytes[snapshotByteOffset + 1];
			upload[uploadByteOffset + 2] = 0;
			upload[uploadByteOffset + 3] = 0xff;
			uploadByteOffset += GX_GPU_RAW_VRAM_BYTES_PER_PIXEL;
			snapshotByteOffset += 2;
		}
	}
}

function uploadGxGpuVramSnapshot(gx: WebGLGxGpuState, snapshotBytes: Uint8Array): void {
	const backend = gx.backend;
	const gl = gx.gl;
	writeVramSnapshotUpload(gx, snapshotBytes);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	backend.setActiveTexture(GX_GPU_SCANOUT_TEXTURE_UNIT);
	backend.bindTexture2D(gx.vramTexture);
	gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, gx.vramTextureRows, gl.RGBA, gl.UNSIGNED_BYTE, gx.vramSnapshotUpload, 0);
	gx.sampleDirtyRegions.clear();
	gx.sampleDirtyRegions.mark(0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, gx.vramTextureRows);
	gx.vramSnapshotScratch.set(snapshotBytes);
	gx.snapshotDirtyRect.left = 0;
	gx.snapshotDirtyRect.top = 0;
	gx.snapshotDirtyRect.right = 0;
	gx.snapshotDirtyRect.bottom = 0;
}

function uploadCpuToVramPayload(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, payloadWordStart: number, pixelCount: number): void {
	const backend = gx.backend;
	const gl = gx.gl;
	const fullRows = pixelCount >>> 10;
	const lastRowWidth = pixelCount & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
	let sourceByteOffset = payloadWordStart * 4;
	backend.setActiveTexture(GX_GPU_TEXTURE_TRANSFER_UNIT);
	backend.bindTexture2D(gx.cpuUploadTexture);
	if (fullRows !== 0) {
		gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, fullRows, gl.RG, gl.UNSIGNED_BYTE, commandBuffer.wordBytes, sourceByteOffset);
		sourceByteOffset += fullRows * GX_GPU_VRAM_X_ADDRESS_PERIOD * GX_GPU_CPU_UPLOAD_BYTES_PER_PIXEL;
	}
	if (lastRowWidth !== 0) {
		gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, fullRows, lastRowWidth, 1, gl.RG, gl.UNSIGNED_BYTE, commandBuffer.wordBytes, sourceByteOffset);
	}
}

function appendCpuToVramRows(
	gx: WebGLGxGpuState,
	x: number,
	y: number,
	sourceRowStart: number,
	rowWidth: number,
	rowCount: number,
	transferVertexFloatCount: number,
	vramYAddressExtensionWord: number,
): number {
	let targetY = gxGpuVramYAddress(y + sourceRowStart, vramYAddressExtensionWord);
	let remainingRows = rowCount;
	while (remainingRows !== 0) {
			const runHeight = gxGpuVramWrappedHeight(targetY, remainingRows, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask);
		let targetRunX = x;
		let remainingWidth = rowWidth;
		while (remainingWidth !== 0) {
			const runWidth = gxGpuVramWrappedWidth(targetRunX, remainingWidth);
			transferVertexFloatCount = appendTransferQuad(gx, transferVertexFloatCount, targetRunX, targetY, runWidth, runHeight, targetRunX, targetY);
			remainingWidth -= runWidth;
			targetRunX = (targetRunX + runWidth) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
		}
		remainingRows -= runHeight;
		targetY = gxGpuVramYAddress(targetY + runHeight, vramYAddressExtensionWord);
	}
	return transferVertexFloatCount;
}

function uploadCpuToVram(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number): void {
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const xyWord = commandBuffer.words[wordStart + 1];
	const sizeWord = commandBuffer.words[wordStart + 2];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const x = gxGpuTransferX(xyWord);
	const y = gxGpuTransferY(xyWord, vramYAddressExtensionWord);
	const width = gxGpuTransferWidth(sizeWord);
	const height = gxGpuTransferHeight(sizeWord);
	const uploadedPixels = gxGpuTransferEmittedPixelCount(width, height, commandBuffer.commandWordCount[commandIndex]);
	const fullRows = (uploadedPixels - (uploadedPixels % width)) / width;
	const lastRowWidth = uploadedPixels % width;
	const uploadHeight = fullRows + (lastRowWidth !== 0 ? 1 : 0);
	const payloadWordStart = wordStart + 3;
	const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const readsVram = gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	let transferVertexFloatCount = 0;

	uploadCpuToVramPayload(gx, commandBuffer, payloadWordStart, uploadedPixels);
	if (fullRows !== 0) {
		transferVertexFloatCount = appendCpuToVramRows(gx, x, y, 0, width, fullRows, transferVertexFloatCount, vramYAddressExtensionWord);
	}
	if (lastRowWidth !== 0) {
		transferVertexFloatCount = appendCpuToVramRows(gx, x, y, fullRows, lastRowWidth, 1, transferVertexFloatCount, vramYAddressExtensionWord);
	}
	if (readsVram) {
		syncGxGpuSampleTextureLogicalArea(gx, x, y, width, uploadHeight, vramYAddressExtensionWord);
	}
	if (transferVertexFloatCount !== 0) {
		gx.backend.useProgram(gx.cpuUploadProgram.program);
		gx.gl.uniform4ui(gx.cpuUploadUniform, x, y, width, gxGpuVramYAddressMask(vramYAddressExtensionWord) + 1);
		renderTransferCommands(gx, transferVertexFloatCount, gx.cpuUploadTexture, GX_GPU_TEXTURE_TRANSFER_UNIT, maskBitModeWord, readsVram, gx.cpuUploadProgram);
	}
	if (gx.vramTextureRows === GX_GPU_VRAM_Y_ADDRESS_PERIOD) {
		if (fullRows !== 0) {
			markGxGpuSampleTextureDirtyLogicalArea(gx, x, y, width, fullRows, vramYAddressExtensionWord);
		}
		if (lastRowWidth !== 0) {
			markGxGpuSampleTextureDirtyLogicalArea(gx, x, y + fullRows, lastRowWidth, 1, vramYAddressExtensionWord);
		}
	}
}

function copyVramToVramArea(
	gx: WebGLGxGpuState,
	sourceX: number,
	sourceY: number,
	targetX: number,
	targetY: number,
	width: number,
	height: number,
	maskBitModeWord: number,
	vramYAddressExtensionWord: number,
): void {
	let transferVertexFloatCount = 0;
	let runSourceY = gxGpuVramYAddress(sourceY, vramYAddressExtensionWord);
	let runTargetY = gxGpuVramYAddress(targetY, vramYAddressExtensionWord);
	let remainingHeight = height;
	while (remainingHeight !== 0) {
		const sourceRunHeight = gxGpuVramWrappedHeight(runSourceY, remainingHeight, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask);
		const targetRunHeight = gxGpuVramWrappedHeight(runTargetY, remainingHeight, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask);
		const runHeight = sourceRunHeight < targetRunHeight ? sourceRunHeight : targetRunHeight;
		syncGxGpuSampleTextureLogicalArea(gx, sourceX, runSourceY, width, runHeight, vramYAddressExtensionWord);
		if (gxGpuMaskBitCheckBeforeDraw(maskBitModeWord)) syncGxGpuSampleTextureLogicalArea(gx, targetX, runTargetY, width, runHeight, vramYAddressExtensionWord);
		runSourceY = gxGpuVramYAddress(runSourceY + runHeight, vramYAddressExtensionWord);
		runTargetY = gxGpuVramYAddress(runTargetY + runHeight, vramYAddressExtensionWord);
		remainingHeight -= runHeight;
	}
	runSourceY = gxGpuVramYAddress(sourceY, vramYAddressExtensionWord);
	runTargetY = gxGpuVramYAddress(targetY, vramYAddressExtensionWord);
	remainingHeight = height;
	while (remainingHeight !== 0) {
		const sourceRunHeight = gxGpuVramWrappedHeight(runSourceY, remainingHeight, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask);
		const targetRunHeight = gxGpuVramWrappedHeight(runTargetY, remainingHeight, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask);
		const runHeight = sourceRunHeight < targetRunHeight ? sourceRunHeight : targetRunHeight;
		let runSourceX = sourceX;
		let runTargetX = targetX;
		let remainingWidth = width;
		while (remainingWidth !== 0) {
			const sourceRunWidth = gxGpuVramWrappedWidth(runSourceX, remainingWidth);
			const targetRunWidth = gxGpuVramWrappedWidth(runTargetX, remainingWidth);
			const runWidth = sourceRunWidth < targetRunWidth ? sourceRunWidth : targetRunWidth;
			transferVertexFloatCount = appendTransferQuad(gx, transferVertexFloatCount, runTargetX, runTargetY, runWidth, runHeight, runSourceX, runSourceY);
			runSourceX = (runSourceX + runWidth) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
			runTargetX = (runTargetX + runWidth) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
			remainingWidth -= runWidth;
		}
		runSourceY = gxGpuVramYAddress(runSourceY + runHeight, vramYAddressExtensionWord);
		runTargetY = gxGpuVramYAddress(runTargetY + runHeight, vramYAddressExtensionWord);
		remainingHeight -= runHeight;
	}
	if (transferVertexFloatCount !== 0) {
		gx.backend.useProgram(gx.transferProgram.program);
		renderTransferCommands(gx, transferVertexFloatCount, gx.vramSampleTexture, GX_GPU_TEXTURE_SAMPLE_UNIT, maskBitModeWord, true, gx.transferProgram);
	}
	if (gx.vramTextureRows === GX_GPU_VRAM_Y_ADDRESS_PERIOD) {
		markGxGpuSampleTextureDirtyLogicalArea(gx, targetX, targetY, width, height, vramYAddressExtensionWord);
	}
}

function copyVramToVram(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number): void {
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const sourceWord = commandBuffer.words[wordStart + 1];
	const targetWord = commandBuffer.words[wordStart + 2];
	const sizeWord = commandBuffer.words[wordStart + 3];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const sourceX = gxGpuTransferX(sourceWord);
	const sourceY = gxGpuTransferY(sourceWord, vramYAddressExtensionWord);
	const targetX = gxGpuTransferX(targetWord);
	const targetY = gxGpuTransferY(targetWord, vramYAddressExtensionWord);
	const width = gxGpuTransferWidth(sizeWord);
	const height = gxGpuTransferHeight(sizeWord);
	const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	if (gxGpuVramCopyNeedsChunking(
		sourceX,
		sourceY,
		targetX,
		targetY,
		width,
		height,
		vramYAddressExtensionWord,
		gx.backend.gxGpuVramTextureRowMask,
	)) {
		const chunkHeight = gxGpuVramCopyChunkHeight(
			sourceY,
			targetY,
			height,
			vramYAddressExtensionWord,
			gx.backend.gxGpuVramTextureRowMask,
		);
		for (let chunkTargetY = targetY; chunkTargetY < targetY + height; chunkTargetY += chunkHeight) {
			const chunkSourceY = sourceY + (chunkTargetY - targetY);
			const remainingHeight = targetY + height - chunkTargetY;
			const currentChunkHeight = chunkHeight < remainingHeight ? chunkHeight : remainingHeight;
			copyVramToVramArea(gx, sourceX, chunkSourceY, targetX, chunkTargetY, width, currentChunkHeight, maskBitModeWord, vramYAddressExtensionWord);
		}
		return;
	}
	copyVramToVramArea(gx, sourceX, sourceY, targetX, targetY, width, height, maskBitModeWord, vramYAddressExtensionWord);
}

function drawGxGpuPhysicalVramBands(
	gx: WebGLGxGpuState,
	left: number,
	top: number,
	right: number,
	bottom: number,
	firstVertex: number,
	vertexCount: number,
	syncSampleBetweenAliasBands: boolean,
	destinationYBaseUniform: WebGLUniformLocation,
	primitiveBounds?: Int16Array,
	primitiveOffset = 0,
): void {
	const backend = gx.backend;
	const gl = gx.gl;
	if (right <= left || bottom <= top) return;
	gl.enable(gl.SCISSOR_TEST);
	const width = right - left;
	if (gx.vramTextureRows === GX_GPU_VRAM_Y_ADDRESS_PERIOD) {
		gl.scissor(left, top, width, bottom - top);
		gl.drawArrays(gl.TRIANGLES, firstVertex, vertexCount);
		return;
	}
	let logicalYBase = top & ~backend.gxGpuVramTextureRowMask;
	while (logicalYBase < bottom) {
		const logicalTop = top > logicalYBase ? top : logicalYBase;
		const logicalBottomEdge = logicalYBase + gx.vramTextureRows;
		const logicalBottom = bottom < logicalBottomEdge ? bottom : logicalBottomEdge;
		const physicalTop = logicalTop - logicalYBase;
		const physicalBottom = logicalBottom - logicalYBase;
		if (syncSampleBetweenAliasBands) {
			syncGxGpuSampleTextureArea(gx, left, physicalTop, right, physicalBottom);
		}
		backend.setViewportRect(0, -logicalYBase, GX_GPU_VRAM_X_ADDRESS_PERIOD, GX_GPU_VRAM_Y_ADDRESS_PERIOD);
		gl.scissor(left, physicalTop, width, logicalBottom - logicalTop);
		gl.uniform1ui(destinationYBaseUniform, logicalYBase);
		gl.drawArrays(gl.TRIANGLES, firstVertex, vertexCount);
		if (primitiveBounds) {
			const primitiveLeft = primitiveBounds[primitiveOffset], primitiveRight = primitiveBounds[primitiveOffset + 2];
			const primitiveTop = Math.max(primitiveBounds[primitiveOffset + 1], logicalTop) - logicalYBase;
			const primitiveBottom = Math.min(primitiveBounds[primitiveOffset + 3], logicalBottom) - logicalYBase;
			markGxGpuSampleTextureDirtyArea(gx, primitiveLeft, primitiveTop, primitiveRight, primitiveBottom);
		} else markGxGpuSampleTextureDirtyArea(gx, left, physicalTop, right, physicalBottom);
		logicalYBase += gx.vramTextureRows;
	}
}

function drawGxGpuLogicalVramArea(
	gx: WebGLGxGpuState,
	rect: GxGpuVramCopyRect,
	firstVertex: number,
	vertexCount: number,
	syncSampleBetweenAliasBands: boolean,
	vramYAddressExtensionWord: number,
	destinationYBaseUniform: WebGLUniformLocation,
	primitiveBounds?: Int16Array,
	primitiveOffset = 0,
): void {
	if (rect.right <= rect.left || rect.bottom <= rect.top) return;
	drawGxGpuPhysicalVramBands(gx, rect.left, rect.top, rect.right, rect.bottom, firstVertex, vertexCount, syncSampleBetweenAliasBands, destinationYBaseUniform, primitiveBounds, primitiveOffset);
	if (gx.vramTextureRows === GX_GPU_VRAM_Y_ADDRESS_PERIOD) {
		if (primitiveBounds) {
			for (let offset = 0; offset < gx.solidPrimitiveCount * 4; offset += 4) {
				const primitiveLeft = primitiveBounds[offset], primitiveTop = primitiveBounds[offset + 1];
				markGxGpuSampleTextureDirtyLogicalArea(gx, primitiveLeft, primitiveTop,
					primitiveBounds[offset + 2] - primitiveLeft, primitiveBounds[offset + 3] - primitiveTop, vramYAddressExtensionWord);
			}
		} else markGxGpuSampleTextureDirtyLogicalArea(gx, rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top, vramYAddressExtensionWord);
	}
}

function resetGxGpuVramCopyRect(rect: GxGpuVramCopyRect): void {
	rect.left = GX_GPU_VRAM_X_ADDRESS_PERIOD;
	rect.top = GX_GPU_VRAM_Y_ADDRESS_PERIOD;
	rect.right = 0;
	rect.bottom = 0;
}

function includeGxGpuVramCopyVertex(rect: GxGpuVramCopyRect, x: number, y: number): void {
	if (x < rect.left) {
		rect.left = x;
	}
	if (y < rect.top) {
		rect.top = y;
	}
	const right = x + 1;
	const bottom = y + 1;
	if (right > rect.right) {
		rect.right = right;
	}
	if (bottom > rect.bottom) {
		rect.bottom = bottom;
	}
}

function includeGxGpuVramCopyRect(target: GxGpuVramCopyRect, source: GxGpuVramCopyRect): void {
	if (target.right <= target.left || target.bottom <= target.top) {
		target.left = source.left;
		target.top = source.top;
		target.right = source.right;
		target.bottom = source.bottom;
		return;
	}
	if (source.right <= source.left || source.bottom <= source.top) {
		return;
	}
	if (source.left < target.left) {
		target.left = source.left;
	}
	if (source.top < target.top) {
		target.top = source.top;
	}
	if (source.right > target.right) {
		target.right = source.right;
	}
	if (source.bottom > target.bottom) {
		target.bottom = source.bottom;
	}
}

function gxGpuVramCopyRectsOverlap(gx: WebGLGxGpuState, a: GxGpuVramCopyRect, b: GxGpuVramCopyRect, vramYAddressExtensionWord: number): boolean {
	if (a.right <= a.left || a.bottom <= a.top) {
		return false;
	}
	return gxGpuVramLogicalAreaOverlapsBounds(
		a.left,
		a.top,
		a.right - a.left,
		a.bottom - a.top,
		b.left,
		b.top,
		b.right,
		b.bottom,
		vramYAddressExtensionWord,
		gx.backend.gxGpuVramTextureRowMask,
	);
}

function markGxGpuSampleTextureDirtyArea(gx: WebGLGxGpuState, left: number, top: number, right: number, bottom: number): void {
	if (right <= left || bottom <= top) {
		return;
	}
	const snapshot = gx.snapshotDirtyRect;
	if (snapshot.right <= snapshot.left || snapshot.bottom <= snapshot.top) {
		snapshot.left = left;
		snapshot.top = top;
		snapshot.right = right;
		snapshot.bottom = bottom;
	} else {
		if (left < snapshot.left) snapshot.left = left;
		if (top < snapshot.top) snapshot.top = top;
		if (right > snapshot.right) snapshot.right = right;
		if (bottom > snapshot.bottom) snapshot.bottom = bottom;
	}
	gx.sampleDirtyRegions.mark(left, top, right, bottom);
}

function markGxGpuSampleTextureDirtyLogicalArea(gx: WebGLGxGpuState, x: number, y: number, width: number, height: number, vramYAddressExtensionWord: number): void {
	let rowY = gxGpuVramYAddress(y, vramYAddressExtensionWord);
	let remainingHeight = height;
	while (remainingHeight !== 0) {
		const runHeight = gxGpuVramWrappedHeight(rowY, remainingHeight, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask);
		const physicalY = rowY & gx.backend.gxGpuVramTextureRowMask;
		let columnX = x & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
		let remainingWidth = width;
		while (remainingWidth !== 0) {
			const runWidth = gxGpuVramWrappedWidth(columnX, remainingWidth);
			markGxGpuSampleTextureDirtyArea(gx, columnX, physicalY, columnX + runWidth, physicalY + runHeight);
			columnX = (columnX + runWidth) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
			remainingWidth -= runWidth;
		}
		rowY = gxGpuVramYAddress(rowY + runHeight, vramYAddressExtensionWord);
		remainingHeight -= runHeight;
	}
}

function copyGxGpuVramAreaToSampleTexture(gx: WebGLGxGpuState, left: number, top: number, right: number, bottom: number): void {
	const backend = gx.backend;
	const gl = gx.gl;
	if (right <= left || bottom <= top) {
		return;
	}
	gl.bindFramebuffer(gl.FRAMEBUFFER, gx.vramFramebuffer);
	backend.setViewportRect(0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, gx.vramTextureRows);
	backend.setActiveTexture(GX_GPU_TEXTURE_SAMPLE_UNIT);
	backend.bindTexture2D(gx.vramSampleTexture);
	gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, left, top, left, top, right - left, bottom - top);
}

function syncGxGpuSampleTextureArea(gx: WebGLGxGpuState, left: number, top: number, right: number, bottom: number): boolean {
	return gx.sampleDirtyRegions.consume(left, top, right, bottom, gx, copyGxGpuVramAreaToSampleTexture);
}

function syncGxGpuSampleTextureLogicalArea(gx: WebGLGxGpuState, x: number, y: number, width: number, height: number, vramYAddressExtensionWord: number): void {
	let rowY = gxGpuVramYAddress(y, vramYAddressExtensionWord);
	let remainingHeight = height;
	while (remainingHeight !== 0) {
		const runHeight = gxGpuVramWrappedHeight(rowY, remainingHeight, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask);
		const physicalY = rowY & gx.backend.gxGpuVramTextureRowMask;
		let columnX = x & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
		let remainingWidth = width;
		while (remainingWidth !== 0) {
			const runWidth = gxGpuVramWrappedWidth(columnX, remainingWidth);
			syncGxGpuSampleTextureArea(gx, columnX, physicalY, columnX + runWidth, physicalY + runHeight);
			columnX = (columnX + runWidth) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
			remainingWidth -= runWidth;
		}
		rowY = gxGpuVramYAddress(rowY + runHeight, vramYAddressExtensionWord);
		remainingHeight -= runHeight;
	}
}

function setGxGpuVertexBoundsRect(
	rasterKind: GxGpuRasterKind,
	rect: GxGpuVramCopyRect,
	vertices: Float32Array,
	vertexFloatStart: number,
	vertexFloatEnd: number,
	vertexFloatStride: number,
	topLeftWord: number,
	bottomRightWord: number,
	vramYAddressExtensionWord: number,
): void {
	resetGxGpuVramCopyRect(rect);
	for (let offset = vertexFloatStart; offset < vertexFloatEnd; offset += vertexFloatStride) {
		includeGxGpuVramCopyVertex(rect, vertices[offset], vertices[offset + 1]);
	}
	if (rasterKind === GxGpuRasterKind.Rectangle) {
		rect.right -= 1;
		rect.bottom -= 1;
	}
	const drawingLeft = gxGpuDrawingAreaLeft(topLeftWord, bottomRightWord);
	const drawingTop = gxGpuDrawingAreaTop(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const drawingRight = gxGpuDrawingAreaRightExclusive(topLeftWord, bottomRightWord);
	const drawingBottom = gxGpuDrawingAreaBottomExclusive(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const left = rect.left > drawingLeft ? rect.left : drawingLeft;
	const top = rect.top > drawingTop ? rect.top : drawingTop;
	const right = rect.right < drawingRight ? rect.right : drawingRight;
	const bottom = rect.bottom < drawingBottom ? rect.bottom : drawingBottom;
	rect.left = left;
	rect.top = top;
	rect.right = right > left ? right : left;
	rect.bottom = bottom > top ? bottom : top;
}

function appendSolidPrimitiveBounds(gx: WebGLGxGpuState, rasterKind: GxGpuRasterKind,
	start: number, end: number, stride: number, topLeftWord: number, bottomRightWord: number,
	vramYAddressExtensionWord: number): void {
	const primitiveFloatCount = stride * (rasterKind === GxGpuRasterKind.Polygon ? 3 : 6);
	const rect = gx.vramCopyRectScratch;
	for (let first = start; first < end; first += primitiveFloatCount) {
		if (end - start === primitiveFloatCount) {
			rect.left = gx.solidCommandRect.left;
			rect.top = gx.solidCommandRect.top;
			rect.right = gx.solidCommandRect.right;
			rect.bottom = gx.solidCommandRect.bottom;
		} else {
			setGxGpuVertexBoundsRect(rasterKind, rect, gx.solidVertices, first, first + primitiveFloatCount,
				stride, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
		}
		const offset = gx.solidPrimitiveCount++ * 4;
		gx.solidPrimitiveBounds[offset] = rect.left;
		gx.solidPrimitiveBounds[offset + 1] = rect.top;
		gx.solidPrimitiveBounds[offset + 2] = rect.right;
		gx.solidPrimitiveBounds[offset + 3] = rect.bottom;
	}
}

function syncGxGpuTexturedSourceTexture(
	gx: WebGLGxGpuState,
	commandBuffer: GxGpuCommandBufferView,
	commandIndex: number,
	vertexFloatStart: number,
	vertexFloatEnd: number,
	commandRect: GxGpuVramCopyRect,
	batchRect: GxGpuVramCopyRect,
	fixedColor: boolean,
	batchSourceReads: boolean,
): number {
	if (commandRect.right <= commandRect.left || commandRect.bottom <= commandRect.top) return 0;
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const textureWord = commandBuffer.words[wordStart + 2];
	const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const textureMode = gxGpuDrawModeTextureMode(drawModeWord);
	const pageX = gxGpuDrawModeTexturePageBaseX(drawModeWord);
	const pageY = gxGpuDrawModeTexturePageBaseY(drawModeWord, vramYAddressExtensionWord);
	const rect = gx.vramCopyRectScratch;
	const vertexFloatStride = fixedColor ? GX_GPU_FIXED_TEXTURED_VERTEX_FLOATS : GX_GPU_TEXTURED_VERTEX_FLOATS;
	resetGxGpuVramCopyRect(rect);
	const planeOffset = fixedColor ? 2 : 5;
	const rectangle = commandBuffer.commandKind[commandIndex] === GX_GPU_COMMAND_DRAW_RECTANGLE;
	// Keep each triangle's UV interval unwrapped until its extent is known.
	// Wrapped endpoints alone omit texels on either side of a 255->0 crossing.
	for (let triangle = vertexFloatStart; triangle < vertexFloatEnd; triangle += vertexFloatStride * 3) {
		const originX = rectangle ? Math.max(commandRect.left, Math.min(gx.texturedVertices[triangle], commandRect.right - 1)) : gx.texturedVertices[triangle];
		const originY = rectangle ? Math.max(commandRect.top, Math.min(gx.texturedVertices[triangle + 1], commandRect.bottom - 1)) : gx.texturedVertices[triangle + 1];
		const ux = gxGpuTriangleAttributeSignedStep(gx.texturedVertexWords[triangle + planeOffset + 2]);
		const vx = gxGpuTriangleAttributeSignedStep(gx.texturedVertexWords[triangle + planeOffset + 3]);
		const uy = gxGpuTriangleAttributeSignedStep(gx.texturedVertexWords[triangle + planeOffset + 4]);
		const vy = gxGpuTriangleAttributeSignedStep(gx.texturedVertexWords[triangle + planeOffset + 5]);
		const u0 = (gx.texturedVertexWords[triangle + planeOffset] + ux * originX + uy * originY) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		const v0 = (gx.texturedVertexWords[triangle + planeOffset + 1] + vx * originX + vy * originY) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		for (let vertex = 0; vertex < 3; ++vertex) {
			const offset = triangle + vertex * vertexFloatStride;
			const x = rectangle ? Math.max(commandRect.left, Math.min(gx.texturedVertices[offset], commandRect.right - 1)) : gx.texturedVertices[offset];
			const y = rectangle ? Math.max(commandRect.top, Math.min(gx.texturedVertices[offset + 1], commandRect.bottom - 1)) : gx.texturedVertices[offset + 1];
			const u = (u0 + ux * (x - originX) + uy * (y - originY)) >> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
			const v = (v0 + vx * (x - originX) + vy * (y - originY)) >> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
			includeGxGpuVramCopyVertex(rect, u, v);
		}
	}
	const completeTexturePage = commandBuffer.commandTextureWindowWord[commandIndex] !== 0
		|| rect.left < 0
		|| rect.top < 0
		|| rect.right > GX_GPU_TEXTURE_PAGE_COORD_SIZE
		|| rect.bottom > GX_GPU_TEXTURE_PAGE_COORD_SIZE;
	let sourceX: number;
	let sourceY: number;
	let sourceWidth: number;
	let sourceHeight: number;
	if (textureMode === 0) {
		if (completeTexturePage) {
			sourceX = pageX;
			sourceY = pageY;
			sourceWidth = GX_GPU_TEXTURE_PAGE_4BIT_WIDTH_WORDS;
			sourceHeight = GX_GPU_TEXTURE_PAGE_COORD_SIZE;
		} else {
			const wordLeft = rect.left >>> 2;
			const wordRight = (rect.right + 3) >>> 2;
			sourceX = pageX + wordLeft;
			sourceY = pageY + rect.top;
			sourceWidth = wordRight - wordLeft;
			sourceHeight = rect.bottom - rect.top;
		}
	} else if (textureMode === 1) {
		if (completeTexturePage) {
			sourceX = pageX;
			sourceY = pageY;
			sourceWidth = GX_GPU_TEXTURE_PAGE_8BIT_WIDTH_WORDS;
			sourceHeight = GX_GPU_TEXTURE_PAGE_COORD_SIZE;
		} else {
			const wordLeft = rect.left >>> 1;
			const wordRight = (rect.right + 1) >>> 1;
			sourceX = pageX + wordLeft;
			sourceY = pageY + rect.top;
			sourceWidth = wordRight - wordLeft;
			sourceHeight = rect.bottom - rect.top;
		}
	} else if (completeTexturePage) {
		sourceX = pageX;
		sourceY = pageY;
		sourceWidth = GX_GPU_TEXTURE_PAGE_COORD_SIZE;
		sourceHeight = GX_GPU_TEXTURE_PAGE_COORD_SIZE;
	} else {
		sourceX = pageX + rect.left;
		sourceY = pageY + rect.top;
		sourceWidth = rect.right - rect.left;
		sourceHeight = rect.bottom - rect.top;
	}
	let overlaps = 0;
	if (gxGpuVramLogicalAreaOverlapsBounds(sourceX, sourceY, sourceWidth, sourceHeight, commandRect.left, commandRect.top, commandRect.right, commandRect.bottom, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask)) overlaps |= GX_GPU_TEXTURE_SOURCE_COMMAND_OVERLAP;
	if (gxGpuVramLogicalAreaOverlapsBounds(sourceX, sourceY, sourceWidth, sourceHeight, batchRect.left, batchRect.top, batchRect.right, batchRect.bottom, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask)) overlaps |= GX_GPU_TEXTURE_SOURCE_BATCH_OVERLAP;
	let clutX = 0, clutY = 0, clutWidth = 0;
	if (textureMode < 2) {
		clutX = gxGpuTextureClutBaseX(textureWord);
		clutY = gxGpuTextureClutBaseY(textureWord, vramYAddressExtensionWord);
		clutWidth = textureMode === 0 ? GX_GPU_CLUT_4BIT_WORDS : GX_GPU_CLUT_8BIT_WORDS;
		if (gxGpuVramLogicalAreaOverlapsBounds(clutX, clutY, clutWidth, 1, commandRect.left, commandRect.top, commandRect.right, commandRect.bottom, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask)) overlaps |= GX_GPU_TEXTURE_SOURCE_COMMAND_OVERLAP;
		if (gxGpuVramLogicalAreaOverlapsBounds(clutX, clutY, clutWidth, 1, batchRect.left, batchRect.top, batchRect.right, batchRect.bottom, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask)) overlaps |= GX_GPU_TEXTURE_SOURCE_BATCH_OVERLAP;
	}
	if (batchSourceReads) {
		// A dependency flushes its preceding batch before admission; a self-read
		// keeps the immediate, per-primitive path.
		if (overlaps === 0) {
			gx.texturedSourceReads.markLogical(sourceX, sourceY, sourceWidth, sourceHeight, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask);
			if (textureMode < 2) gx.texturedSourceReads.markLogical(clutX, clutY, clutWidth, 1, vramYAddressExtensionWord, gx.backend.gxGpuVramTextureRowMask);
		}
	} else {
		syncGxGpuSampleTextureLogicalArea(gx, sourceX, sourceY, sourceWidth, sourceHeight, vramYAddressExtensionWord);
		if (textureMode < 2) syncGxGpuSampleTextureLogicalArea(gx, clutX, clutY, clutWidth, 1, vramYAddressExtensionWord);
	}
	return overlaps;
}

function writePrimitiveUniforms(
	gx: WebGLGxGpuState,
	vramUniform: WebGLUniformLocation,
	blendEnableUniform: WebGLUniformLocation,
	blendModeUniform: WebGLUniformLocation,
	checkMaskBitUniform: WebGLUniformLocation,
	setMaskBitUniform: WebGLUniformLocation,
	ditherEnableUniform: WebGLUniformLocation,
	skippedLineParityUniform: WebGLUniformLocation,
	blendEnabled: boolean,
	blendMode: number,
	maskBitModeWord: number,
	ditherEnabled: boolean,
	skippedLineParity: number,
): void {
	const gl = gx.gl;
	gl.uniform1i(vramUniform, GX_GPU_TEXTURE_SAMPLE_UNIT);
	gl.uniform1ui(blendEnableUniform, blendEnabled ? 1 : 0);
	gl.uniform1ui(blendModeUniform, blendMode);
	gl.uniform1ui(checkMaskBitUniform, gxGpuMaskBitCheckBeforeDraw(maskBitModeWord) ? 1 : 0);
	gl.uniform1ui(setMaskBitUniform, gxGpuMaskBitSetWhileDrawing(maskBitModeWord) ? 1 : 0);
	gl.uniform1ui(ditherEnableUniform, ditherEnabled ? 1 : 0);
	gl.uniform1ui(skippedLineParityUniform, skippedLineParity);
}

function writeTexturedUniforms(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, fixedColor: boolean): void {
	const gl = gx.gl;
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	const textureWindowWord = commandBuffer.commandTextureWindowWord[commandIndex];
	const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	gl.uniform1i(fixedColor ? gx.fixedTexturedVramUniform : gx.texturedVramUniform, GX_GPU_TEXTURE_SAMPLE_UNIT);
	gl.uniform2ui(fixedColor ? gx.fixedTexturedTextureWindowAndUniform : gx.texturedTextureWindowAndUniform, gxGpuTextureWindowAndX(textureWindowWord), gxGpuTextureWindowAndY(textureWindowWord));
	gl.uniform2ui(fixedColor ? gx.fixedTexturedTextureWindowOrUniform : gx.texturedTextureWindowOrUniform, gxGpuTextureWindowOrX(textureWindowWord), gxGpuTextureWindowOrY(textureWindowWord));
	gl.uniform1ui(fixedColor ? gx.fixedTexturedTextureModeUniform : gx.texturedTextureModeUniform, gxGpuDrawModeTextureMode(drawModeWord));
	gl.uniform1ui(fixedColor ? gx.fixedTexturedRawTextureUniform : gx.texturedRawTextureUniform, gxGpuCommandRawTextureEnabled(opcode) ? 1 : 0);
	gl.uniform1ui(fixedColor ? gx.fixedTexturedBlendEnableUniform : gx.texturedBlendEnableUniform, gxGpuCommandSemiTransparencyEnabled(opcode) ? 1 : 0);
	gl.uniform1ui(fixedColor ? gx.fixedTexturedBlendModeUniform : gx.texturedBlendModeUniform, gxGpuDrawModeTransparencyMode(drawModeWord));
	gl.uniform1ui(fixedColor ? gx.fixedTexturedCheckMaskBitUniform : gx.texturedCheckMaskBitUniform, gxGpuMaskBitCheckBeforeDraw(maskBitModeWord) ? 1 : 0);
	gl.uniform1ui(fixedColor ? gx.fixedTexturedSetMaskBitUniform : gx.texturedSetMaskBitUniform, gxGpuMaskBitSetWhileDrawing(maskBitModeWord) ? 1 : 0);
	gl.uniform1ui(fixedColor ? gx.fixedTexturedDitherEnableUniform : gx.texturedDitherEnableUniform, commandBuffer.commandKind[commandIndex] === GX_GPU_COMMAND_DRAW_POLYGON && gxGpuDitheredPolygon(drawModeWord, opcode) ? 1 : 0);
	gl.uniform1ui(fixedColor ? gx.fixedTexturedSkippedLineParityUniform : gx.texturedSkippedLineParityUniform, commandBuffer.commandSkippedLineParity[commandIndex]);
	gl.uniform1f(
		fixedColor ? gx.fixedTexturedRasterPhaseUniform : gx.texturedRasterPhaseUniform,
		commandBuffer.commandKind[commandIndex] === GX_GPU_COMMAND_DRAW_POLYGON ? 0.5 : 0,
	);
}

function writeTransferUniforms(gx: WebGLGxGpuState, program: GxGpuTransferProgram, sourceTextureUnit: number, maskBitModeWord: number): void {
	const gl = gx.gl;
	gl.uniform1i(program.sourceUniform, sourceTextureUnit);
	gl.uniform1i(program.vramUniform, GX_GPU_TEXTURE_SAMPLE_UNIT);
	gl.uniform1ui(program.checkMaskBitUniform, gxGpuMaskBitCheckBeforeDraw(maskBitModeWord) ? 1 : 0);
	gl.uniform1ui(program.setMaskBitUniform, gxGpuMaskBitSetWhileDrawing(maskBitModeWord) ? 1 : 0);
}

function flushSolidCommands(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	fixedColor: boolean,
	vramYAddressExtensionWord: number,
	blendEnabled: boolean,
	blendMode: number,
	maskBitModeWord: number,
	ditherEnabled: boolean,
	skippedLineParity: number,
	readsVram: boolean,
	rasterKind: GxGpuRasterKind,
	batchRect: GxGpuVramCopyRect,
): number {
	const backend = gx.backend;
	const gl = gx.gl;
	if (vertexFloatCount !== 0) {
		if (readsVram) {
			syncGxGpuSampleTextureLogicalArea(gx, batchRect.left, batchRect.top, batchRect.right - batchRect.left, batchRect.bottom - batchRect.top, vramYAddressExtensionWord);
		}
		const vertices = gx.solidVertices;
		const vertexFloatStride = fixedColor ? GX_GPU_FIXED_SOLID_VERTEX_FLOATS : GX_GPU_SOLID_VERTEX_FLOATS;
		backend.bindArrayBuffer(gx.solidVertexBuffer);
		gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices, 0, vertexFloatCount);
		renderNewSolidCommands(gx, fixedColor, 0, vertexFloatCount / vertexFloatStride, batchRect, vramYAddressExtensionWord, blendEnabled, blendMode, maskBitModeWord, ditherEnabled, skippedLineParity, rasterKind, gx.solidPrimitiveBounds);
	}
	return 0;
}

function finishSolidBatch(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	fixedColor: boolean,
	vramYAddressExtensionWord: number,
	blendEnabled: boolean,
	blendMode: number,
	maskBitModeWord: number,
	ditherEnabled: boolean,
	skippedLineParity: number,
	readsVram: boolean,
	rasterKind: GxGpuRasterKind,
): number {
	flushSolidCommands(gx, vertexFloatCount, fixedColor, vramYAddressExtensionWord, blendEnabled, blendMode, maskBitModeWord, ditherEnabled, skippedLineParity, readsVram, rasterKind, gx.solidBatchRect);
	gx.solidPrimitiveCount = 0;
	resetGxGpuVramCopyRect(gx.solidBatchRect);
	return 0;
}

function appendSolidCommandVertices(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, vertexFloatCount: number): number {
	switch (commandBuffer.commandKind[commandIndex]) {
		case GX_GPU_COMMAND_DRAW_POLYGON:
			return appendSolidPolygon(gx, commandBuffer, commandIndex, vertexFloatCount);
		case GX_GPU_COMMAND_DRAW_RECTANGLE:
			return appendSolidRectangle(gx, commandBuffer, commandIndex, vertexFloatCount);
		default:
			return appendFillRectangle(gx, commandBuffer, commandIndex, vertexFloatCount);
	}
}

function beginGxGpuVramRenderTarget(gx: WebGLGxGpuState): void {
	const backend = gx.backend;
	const gl = gx.gl;
	gl.bindFramebuffer(gl.FRAMEBUFFER, gx.vramFramebuffer);
	backend.setViewportRect(0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, GX_GPU_VRAM_Y_ADDRESS_PERIOD);
	backend.setDepthTestEnabled(false);
	backend.setDepthMask(false);
	backend.setCullEnabled(false);
	backend.setBlendEnabled(false);
}

function renderNewLineCommands(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	drawBounds: GxGpuVramCopyRect,
	vramYAddressExtensionWord: number,
	blendEnabled: boolean,
	blendMode: number,
	maskBitModeWord: number,
	ditherEnabled: boolean,
	skippedLineParity: number,
): void {
	const backend = gx.backend;
	const gl = gx.gl;
	backend.bindArrayBuffer(gx.lineVertexBuffer);
	gl.bufferSubData(gl.ARRAY_BUFFER, 0, gx.lineVertices, 0, vertexFloatCount);
	beginGxGpuVramRenderTarget(gx);
	backend.useProgram(gx.lineProgram);
	writePrimitiveUniforms(
		gx,
		gx.lineVramUniform,
		gx.lineBlendEnableUniform,
		gx.lineBlendModeUniform,
		gx.lineCheckMaskBitUniform,
		gx.lineSetMaskBitUniform,
		gx.lineDitherEnableUniform,
		gx.lineSkippedLineParityUniform,
		blendEnabled,
		blendMode,
		maskBitModeWord,
		ditherEnabled,
		skippedLineParity,
	);
	backend.setActiveTexture(GX_GPU_TEXTURE_SAMPLE_UNIT);
	backend.bindTexture2D(gx.vramSampleTexture);
	backend.bindVertexArray(null);
	backend.bindArrayBuffer(gx.lineVertexBuffer);
	const lineVertexStrideBytes = GX_GPU_LINE_VERTEX_FLOATS * 4;
	gl.enableVertexAttribArray(gx.linePositionAttrib);
	gl.vertexAttribPointer(gx.linePositionAttrib, 2, gl.FLOAT, false, lineVertexStrideBytes, 0);
	gl.enableVertexAttribArray(gx.lineStartAttrib);
	gl.vertexAttribPointer(gx.lineStartAttrib, 2, gl.FLOAT, false, lineVertexStrideBytes, 2 * 4);
	gl.enableVertexAttribArray(gx.lineEndAttrib);
	gl.vertexAttribPointer(gx.lineEndAttrib, 2, gl.FLOAT, false, lineVertexStrideBytes, 4 * 4);
	gl.enableVertexAttribArray(gx.lineColor0Attrib);
	gl.vertexAttribPointer(gx.lineColor0Attrib, 3, gl.FLOAT, false, lineVertexStrideBytes, 6 * 4);
	gl.enableVertexAttribArray(gx.lineColor1Attrib);
	gl.vertexAttribPointer(gx.lineColor1Attrib, 3, gl.FLOAT, false, lineVertexStrideBytes, 9 * 4);
	const vertexCount = vertexFloatCount / GX_GPU_LINE_VERTEX_FLOATS;
	const readsVram = blendEnabled || gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	if (gx.vramTextureRows === GX_GPU_VRAM_Y_ADDRESS_PERIOD) {
		drawGxGpuLogicalVramArea(
			gx,
			drawBounds,
			0,
			vertexCount,
			readsVram,
			vramYAddressExtensionWord,
			gx.lineDestinationYBaseUniform,
		);
	} else {
		for (let firstVertex = 0;
			firstVertex < vertexCount;
			firstVertex += GX_GPU_LINE_VERTICES_PER_SEGMENT) {
			drawGxGpuLogicalVramArea(
				gx,
				drawBounds,
				firstVertex,
				GX_GPU_LINE_VERTICES_PER_SEGMENT,
				readsVram,
				vramYAddressExtensionWord,
				gx.lineDestinationYBaseUniform,
			);
		}
	}
	gl.disable(gl.SCISSOR_TEST);
}

function flushLineCommands(gx: WebGLGxGpuState, vertexFloatCount: number): number {
	if (vertexFloatCount !== 0) {
		if (gx.lineBatchState.readsVram) {
			syncGxGpuSampleTextureLogicalArea(
				gx,
				gx.lineBatchRect.left,
				gx.lineBatchRect.top,
				gx.lineBatchRect.right - gx.lineBatchRect.left,
				gx.lineBatchRect.bottom - gx.lineBatchRect.top,
				gx.lineBatchState.vramYAddressExtensionWord,
			);
		}
		renderNewLineCommands(gx, vertexFloatCount, gx.lineBatchRect, gx.lineBatchState.vramYAddressExtensionWord, gx.lineBatchState.blendEnabled, gx.lineBatchState.blendMode, gx.lineBatchState.maskBitModeWord, gx.lineBatchState.ditherEnabled, gx.lineBatchState.skippedLineParity);
	}
	resetGxGpuVramCopyRect(gx.lineBatchRect);
	return 0;
}

function appendBatchedLineSegment(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	x0: number,
	y0: number,
	color0: number,
	x1: number,
	y1: number,
	color1: number,
): number {
	let offset = vertexFloatCount;
	if (offset + GX_GPU_LINE_SEGMENT_FLOATS > GX_GPU_LINE_FLOAT_CAPACITY) {
		offset = flushLineCommands(gx, offset);
	}
	const commandVertexStart = offset;
	offset = appendLineSegment(gx, offset, x0, y0, color0, x1, y1, color1);
	if (offset !== commandVertexStart) {
		setGxGpuVertexBoundsRect(
			GxGpuRasterKind.Line,
			gx.lineCommandRect,
			gx.lineVertices,
			commandVertexStart,
			offset,
			GX_GPU_LINE_VERTEX_FLOATS,
			gx.lineBatchState.topLeftWord,
			gx.lineBatchState.bottomRightWord,
			gx.lineBatchState.vramYAddressExtensionWord,
		);
		if (gx.lineBatchState.readsVram && commandVertexStart !== 0 && gxGpuVramCopyRectsOverlap(gx, gx.lineBatchRect, gx.lineCommandRect, gx.lineBatchState.vramYAddressExtensionWord)) {
			offset = flushLineCommands(gx, commandVertexStart);
			offset = appendLineSegment(gx, offset, x0, y0, color0, x1, y1, color1);
			setGxGpuVertexBoundsRect(
				GxGpuRasterKind.Line,
				gx.lineCommandRect,
				gx.lineVertices,
				0,
				offset,
				GX_GPU_LINE_VERTEX_FLOATS,
				gx.lineBatchState.topLeftWord,
				gx.lineBatchState.bottomRightWord,
				gx.lineBatchState.vramYAddressExtensionWord,
			);
		}
		includeGxGpuVramCopyRect(gx.lineBatchRect, gx.lineCommandRect);
	}
	return offset;
}

function appendLineCommandVertices(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, vertexFloatCount: number): number {
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const words = commandBuffer.words;
	const draw = commandBuffer.commandDrawIndex[commandIndex];
	const positionStride = commandBuffer.drawPositionStride[draw];
	const colorStride = commandBuffer.drawColorStride[draw];
	const drawingOffsetWord = commandBuffer.commandDrawingOffsetWord[commandIndex];
	const dy = gxGpuDrawingOffsetY(drawingOffsetWord);
	const dx = gxGpuSigned11(drawingOffsetWord);
	let xy0 = words[wordStart + 1];
	let color0 = words[wordStart];
	for (let vertex = 1; vertex < commandBuffer.drawVertexCount[draw]; ++vertex) {
		const xy1 = words[wordStart + 1 + vertex * positionStride];
		const color1 = colorStride !== 0 ? words[wordStart + vertex * colorStride] : color0;
		vertexFloatCount = appendBatchedLineSegment(gx, vertexFloatCount,
			dx + gxGpuSigned11(xy0), dy + gxGpuVertexY(xy0), color0,
			dx + gxGpuSigned11(xy1), dy + gxGpuVertexY(xy1), color1);
		xy0 = xy1;
		color0 = color1;
	}
	return vertexFloatCount;
}

function executeNewGxGpuCommands(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandLimit: number): void {
	let commandIndex = gx.processedCommandCount;
	const commandKindWords = commandBuffer.commandKind;
	const commandDrawingAreaTopLeftWords = commandBuffer.commandDrawingAreaTopLeftWord;
	const commandDrawingAreaBottomRightWords = commandBuffer.commandDrawingAreaBottomRightWord;
	const commandSkippedLineParities = commandBuffer.commandSkippedLineParity;
	let vertexFloatCount = 0;
	let solidBatchTopLeftWord = GX_GPU_FULL_DRAWING_AREA_TOP_LEFT_WORD;
	let solidBatchBottomRightWord = GX_GPU_FULL_DRAWING_AREA_BOTTOM_RIGHT_WORD;
	let solidBatchVramYAddressExtensionWord = 0;
	let solidBatchMaskBitModeWord = 0;
	let solidBatchDitherEnabled = false;
	let solidBatchSkippedLineParity = GX_GPU_SKIPPED_LINE_NONE;
	let solidBatchBlendEnabled = false;
	let solidBatchBlendMode = 0;
	let solidBatchReadsVram = false;
	let solidBatchFixedColor = false;
	let solidBatchRasterKind = GxGpuRasterKind.Rectangle;
	let texturedVertexFloatCount = 0;
	let texturedBatchCommandIndex = 0;
	let lineVertexFloatCount = 0;
	resetGxGpuVramCopyRect(gx.solidBatchRect);
	resetGxGpuVramCopyRect(gx.texturedBatchRect);
	resetGxGpuVramCopyRect(gx.lineBatchRect);
	gx.texturedSourceReads.clear();
	for (; commandIndex < commandLimit; commandIndex += 1) {
		if (gx.vramTextureRows !== GX_GPU_VRAM_Y_ADDRESS_PERIOD) {
			vertexFloatCount = finishSolidBatch(gx, vertexFloatCount, solidBatchFixedColor, solidBatchVramYAddressExtensionWord, solidBatchBlendEnabled, solidBatchBlendMode, solidBatchMaskBitModeWord, solidBatchDitherEnabled, solidBatchSkippedLineParity, solidBatchReadsVram, solidBatchRasterKind);
			if (texturedVertexFloatCount !== 0) texturedVertexFloatCount = flushTexturedCommands(gx, commandBuffer, texturedVertexFloatCount, texturedBatchCommandIndex);
			if (lineVertexFloatCount !== 0) lineVertexFloatCount = flushLineCommands(gx, lineVertexFloatCount);
		}
		const commandKind = commandKindWords[commandIndex];
		const commandDrawsTexture = (commandKind === GX_GPU_COMMAND_DRAW_POLYGON || commandKind === GX_GPU_COMMAND_DRAW_RECTANGLE)
			&& gxGpuCommandTextureEnabled(commandBuffer.commandOpcode[commandIndex]);
		if (texturedVertexFloatCount !== 0 && !commandDrawsTexture) {
			texturedVertexFloatCount = flushTexturedCommands(gx, commandBuffer, texturedVertexFloatCount, texturedBatchCommandIndex);
		}
		if (lineVertexFloatCount !== 0 && commandKind !== GX_GPU_COMMAND_DRAW_LINE && commandKind !== GX_GPU_COMMAND_DRAW_POLYLINE) {
			lineVertexFloatCount = flushLineCommands(gx, lineVertexFloatCount);
		}
		switch (commandKind) {
			case GX_GPU_COMMAND_DRAW_POLYGON:
			case GX_GPU_COMMAND_DRAW_RECTANGLE: {
				const opcode = commandBuffer.commandOpcode[commandIndex];
				const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
				const topLeftWord = commandDrawingAreaTopLeftWords[commandIndex];
				const bottomRightWord = commandDrawingAreaBottomRightWords[commandIndex];
				const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
				const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
				const drawsTexture = commandDrawsTexture;
				const ditherEnabled = commandKindWords[commandIndex] === GX_GPU_COMMAND_DRAW_POLYGON && gxGpuDitheredPolygon(drawModeWord, opcode);
				const skippedLineParity = commandSkippedLineParities[commandIndex];
				const blendEnabled = gxGpuCommandSemiTransparencyEnabled(opcode);
				const blendMode = blendEnabled ? gxGpuDrawModeTransparencyMode(drawModeWord) : 0;
				const readsVram = blendEnabled || gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
				const fixedColor = commandKind === GX_GPU_COMMAND_DRAW_POLYGON && commandBuffer.drawColorStride[commandBuffer.commandDrawIndex[commandIndex]] !== 0;
				const rasterKind = commandKind === GX_GPU_COMMAND_DRAW_POLYGON
					? GxGpuRasterKind.Polygon
					: GxGpuRasterKind.Rectangle;
				const splitReadVramQuad = readsVram
					&& commandKindWords[commandIndex] === GX_GPU_COMMAND_DRAW_POLYGON
					&& commandBuffer.drawVertexCount[commandBuffer.commandDrawIndex[commandIndex]] === 4;
				const batchMaskChange = maskBitModeWord !== solidBatchMaskBitModeWord;
				const batchStateChanged = topLeftWord !== solidBatchTopLeftWord
					|| bottomRightWord !== solidBatchBottomRightWord
					|| vramYAddressExtensionWord !== solidBatchVramYAddressExtensionWord
					|| batchMaskChange
					|| solidBatchDitherEnabled !== ditherEnabled
					|| solidBatchSkippedLineParity !== skippedLineParity
					|| solidBatchBlendEnabled !== blendEnabled
					|| solidBatchBlendMode !== blendMode
					|| solidBatchReadsVram !== readsVram
					|| solidBatchFixedColor !== fixedColor
					|| solidBatchRasterKind !== rasterKind;
				if (vertexFloatCount !== 0 && (batchStateChanged || drawsTexture || splitReadVramQuad)) {
					vertexFloatCount = finishSolidBatch(gx, vertexFloatCount, solidBatchFixedColor, solidBatchVramYAddressExtensionWord, solidBatchBlendEnabled, solidBatchBlendMode, solidBatchMaskBitModeWord, solidBatchDitherEnabled, solidBatchSkippedLineParity, solidBatchReadsVram, solidBatchRasterKind);
				}
				solidBatchTopLeftWord = topLeftWord;
				solidBatchBottomRightWord = bottomRightWord;
				solidBatchVramYAddressExtensionWord = vramYAddressExtensionWord;
				solidBatchMaskBitModeWord = maskBitModeWord;
				solidBatchDitherEnabled = ditherEnabled;
				solidBatchSkippedLineParity = skippedLineParity;
				solidBatchBlendEnabled = blendEnabled;
				solidBatchBlendMode = blendMode;
				solidBatchReadsVram = readsVram;
				solidBatchFixedColor = fixedColor;
				solidBatchRasterKind = rasterKind;
				if (drawsTexture) {
					const texturedFixedColor = fixedColor && !gxGpuCommandRawTextureEnabled(opcode);
					if (texturedVertexFloatCount !== 0) {
						const batchDrawModeWord = commandBuffer.commandDrawModeWord[texturedBatchCommandIndex];
						const batchOpcode = commandBuffer.commandOpcode[texturedBatchCommandIndex];
						const batchBlendEnabled = gxGpuCommandSemiTransparencyEnabled(batchOpcode);
						const batchDitherEnabled = commandKindWords[texturedBatchCommandIndex] === GX_GPU_COMMAND_DRAW_POLYGON && gxGpuDitheredPolygon(batchDrawModeWord, batchOpcode);
						const batchFixedColor = commandKindWords[texturedBatchCommandIndex] === GX_GPU_COMMAND_DRAW_POLYGON
							&& commandBuffer.drawColorStride[commandBuffer.commandDrawIndex[texturedBatchCommandIndex]] !== 0
							&& !gxGpuCommandRawTextureEnabled(batchOpcode);
						const batchStateChanged = topLeftWord !== commandDrawingAreaTopLeftWords[texturedBatchCommandIndex]
							|| bottomRightWord !== commandDrawingAreaBottomRightWords[texturedBatchCommandIndex]
							|| vramYAddressExtensionWord !== commandBuffer.commandVramYAddressExtensionWord[texturedBatchCommandIndex]
							|| commandKind !== commandKindWords[texturedBatchCommandIndex]
							|| gxGpuTexturedBatchDrawModeWord(drawModeWord, blendEnabled) !== gxGpuTexturedBatchDrawModeWord(batchDrawModeWord, batchBlendEnabled)
							|| commandBuffer.commandTextureWindowWord[commandIndex] !== commandBuffer.commandTextureWindowWord[texturedBatchCommandIndex]
							|| maskBitModeWord !== commandBuffer.commandMaskBitModeWord[texturedBatchCommandIndex]
							|| skippedLineParity !== commandSkippedLineParities[texturedBatchCommandIndex]
							|| gxGpuCommandRawTextureEnabled(opcode) !== gxGpuCommandRawTextureEnabled(batchOpcode)
							|| texturedFixedColor !== batchFixedColor
							|| blendEnabled !== batchBlendEnabled
							|| ditherEnabled !== batchDitherEnabled;
						if (batchStateChanged) texturedVertexFloatCount = flushTexturedCommands(gx, commandBuffer, texturedVertexFloatCount, texturedBatchCommandIndex);
					}
					if (texturedVertexFloatCount === 0) texturedBatchCommandIndex = commandIndex;
					const texturedVertices = gx.texturedVertices;
					const texturedVertexFloatStride = texturedFixedColor ? GX_GPU_FIXED_TEXTURED_VERTEX_FLOATS : GX_GPU_TEXTURED_VERTEX_FLOATS;
					let texturedCommandVertexStart = texturedVertexFloatCount;
					texturedVertexFloatCount = appendTexturedCommandVertices(gx, commandBuffer, commandIndex, texturedVertexFloatCount);
					if (texturedVertexFloatCount !== texturedCommandVertexStart) {
						setGxGpuVertexBoundsRect(rasterKind, gx.texturedCommandRect, texturedVertices, texturedCommandVertexStart, texturedVertexFloatCount, texturedVertexFloatStride, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
						let sourceOverlaps = syncGxGpuTexturedSourceTexture(gx, commandBuffer, commandIndex, texturedCommandVertexStart, texturedVertexFloatCount, gx.texturedCommandRect, gx.texturedBatchRect, texturedFixedColor, true);
						if ((sourceOverlaps & GX_GPU_TEXTURE_SOURCE_BATCH_OVERLAP) !== 0) {
							texturedVertexFloatCount = flushTexturedCommands(gx, commandBuffer, texturedCommandVertexStart, texturedBatchCommandIndex);
							texturedBatchCommandIndex = commandIndex;
							texturedCommandVertexStart = 0;
							texturedVertexFloatCount = appendTexturedCommandVertices(gx, commandBuffer, commandIndex, 0);
							setGxGpuVertexBoundsRect(rasterKind, gx.texturedCommandRect, texturedVertices, 0, texturedVertexFloatCount, texturedVertexFloatStride, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
							sourceOverlaps = syncGxGpuTexturedSourceTexture(gx, commandBuffer, commandIndex, 0, texturedVertexFloatCount, gx.texturedCommandRect, gx.texturedBatchRect, texturedFixedColor, true);
						}
						if ((sourceOverlaps & GX_GPU_TEXTURE_SOURCE_COMMAND_OVERLAP) !== 0) {
							if (texturedCommandVertexStart !== 0) texturedVertexFloatCount = flushTexturedCommands(gx, commandBuffer, texturedCommandVertexStart, texturedBatchCommandIndex);
							texturedVertexFloatCount = 0;
							resetGxGpuVramCopyRect(gx.texturedBatchRect);
							renderTexturedCommand(gx, commandBuffer, commandIndex, topLeftWord, bottomRightWord);
						} else {
							includeGxGpuVramCopyRect(gx.texturedBatchRect, gx.texturedCommandRect);
						}
					}
				} else {
					const solidVertices = gx.solidVertices;
					const solidVertexFloatStride = fixedColor ? GX_GPU_FIXED_SOLID_VERTEX_FLOATS : GX_GPU_SOLID_VERTEX_FLOATS;
					const solidTriangleFloatCount = fixedColor ? GX_GPU_FIXED_SOLID_TRIANGLE_FLOATS : GX_GPU_SOLID_TRIANGLE_FLOATS;
					let commandVertexStart = vertexFloatCount;
					vertexFloatCount = appendSolidCommandVertices(gx, commandBuffer, commandIndex, vertexFloatCount);
					if (vertexFloatCount !== commandVertexStart) {
						setGxGpuVertexBoundsRect(rasterKind, gx.solidCommandRect, solidVertices, commandVertexStart, vertexFloatCount, solidVertexFloatStride, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
						if (splitReadVramQuad && vertexFloatCount === solidTriangleFloatCount * 2) {
							renderReadVramSolidQuad(gx, fixedColor, topLeftWord, bottomRightWord, vramYAddressExtensionWord, blendEnabled, blendMode, maskBitModeWord, ditherEnabled, skippedLineParity);
							vertexFloatCount = 0;
						} else {
							if (readsVram && commandVertexStart !== 0 && gxGpuVramCopyRectsOverlap(gx, gx.solidBatchRect, gx.solidCommandRect, vramYAddressExtensionWord)) {
								vertexFloatCount = finishSolidBatch(gx, commandVertexStart, solidBatchFixedColor, solidBatchVramYAddressExtensionWord, solidBatchBlendEnabled, solidBatchBlendMode, solidBatchMaskBitModeWord, solidBatchDitherEnabled, solidBatchSkippedLineParity, solidBatchReadsVram, solidBatchRasterKind);
								commandVertexStart = 0;
								vertexFloatCount = appendSolidCommandVertices(gx, commandBuffer, commandIndex, vertexFloatCount);
								setGxGpuVertexBoundsRect(rasterKind, gx.solidCommandRect, solidVertices, 0, vertexFloatCount, solidVertexFloatStride, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
							}
							includeGxGpuVramCopyRect(gx.solidBatchRect, gx.solidCommandRect);
							appendSolidPrimitiveBounds(gx, rasterKind, commandVertexStart, vertexFloatCount, solidVertexFloatStride, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
						}
					}
				}
				break;
			}
			case GX_GPU_COMMAND_FILL_RECTANGLE: {
				const topLeftWord = GX_GPU_FULL_DRAWING_AREA_TOP_LEFT_WORD;
				const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
				const bottomRightWord = GX_GPU_FULL_DRAWING_AREA_BOTTOM_RIGHT_WORD;
				const skippedLineParity = commandSkippedLineParities[commandIndex];
				const batchMaskChange = gxGpuMaskBitSetWhileDrawing(solidBatchMaskBitModeWord);
				if (vertexFloatCount !== 0 && (solidBatchTopLeftWord !== topLeftWord || solidBatchBottomRightWord !== bottomRightWord || solidBatchVramYAddressExtensionWord !== vramYAddressExtensionWord || batchMaskChange || solidBatchDitherEnabled || solidBatchSkippedLineParity !== skippedLineParity || solidBatchBlendEnabled || solidBatchReadsVram || solidBatchFixedColor || solidBatchRasterKind !== GxGpuRasterKind.Rectangle)) {
					vertexFloatCount = finishSolidBatch(gx, vertexFloatCount, solidBatchFixedColor, solidBatchVramYAddressExtensionWord, solidBatchBlendEnabled, solidBatchBlendMode, solidBatchMaskBitModeWord, solidBatchDitherEnabled, solidBatchSkippedLineParity, solidBatchReadsVram, solidBatchRasterKind);
				}
				solidBatchTopLeftWord = topLeftWord;
				solidBatchBottomRightWord = bottomRightWord;
				solidBatchVramYAddressExtensionWord = vramYAddressExtensionWord;
				solidBatchMaskBitModeWord = 0;
				solidBatchDitherEnabled = false;
				solidBatchSkippedLineParity = skippedLineParity;
				solidBatchBlendEnabled = false;
				solidBatchBlendMode = 0;
				solidBatchReadsVram = false;
				solidBatchFixedColor = false;
				solidBatchRasterKind = GxGpuRasterKind.Rectangle;
				const commandVertexStart = vertexFloatCount;
				vertexFloatCount = appendFillRectangle(gx, commandBuffer, commandIndex, vertexFloatCount);
				if (vertexFloatCount !== commandVertexStart) {
					setGxGpuVertexBoundsRect(GxGpuRasterKind.Rectangle, gx.solidCommandRect, gx.solidVertices, commandVertexStart, vertexFloatCount, GX_GPU_SOLID_VERTEX_FLOATS, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
					includeGxGpuVramCopyRect(gx.solidBatchRect, gx.solidCommandRect);
					appendSolidPrimitiveBounds(gx, GxGpuRasterKind.Rectangle, commandVertexStart, vertexFloatCount, GX_GPU_SOLID_VERTEX_FLOATS, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
				}
				break;
			}
			case GX_GPU_COMMAND_DRAW_LINE:
			case GX_GPU_COMMAND_DRAW_POLYLINE: {
				vertexFloatCount = finishSolidBatch(gx, vertexFloatCount, solidBatchFixedColor, solidBatchVramYAddressExtensionWord, solidBatchBlendEnabled, solidBatchBlendMode, solidBatchMaskBitModeWord, solidBatchDitherEnabled, solidBatchSkippedLineParity, solidBatchReadsVram, solidBatchRasterKind);
				const opcode = commandBuffer.commandOpcode[commandIndex];
				const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
				const topLeftWord = commandDrawingAreaTopLeftWords[commandIndex];
				const bottomRightWord = commandDrawingAreaBottomRightWords[commandIndex];
				const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
				const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
				const blendEnabled = gxGpuCommandSemiTransparencyEnabled(opcode);
				const blendMode = blendEnabled ? gxGpuDrawModeTransparencyMode(drawModeWord) : 0;
				const ditherEnabled = gxGpuDrawModeDitherEnabled(drawModeWord);
				const skippedLineParity = commandSkippedLineParities[commandIndex];
				const readsVram = blendEnabled || gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
				if (lineVertexFloatCount !== 0 && (topLeftWord !== gx.lineBatchState.topLeftWord
					|| bottomRightWord !== gx.lineBatchState.bottomRightWord
					|| vramYAddressExtensionWord !== gx.lineBatchState.vramYAddressExtensionWord
					|| maskBitModeWord !== gx.lineBatchState.maskBitModeWord
					|| ditherEnabled !== gx.lineBatchState.ditherEnabled
					|| skippedLineParity !== gx.lineBatchState.skippedLineParity
					|| blendEnabled !== gx.lineBatchState.blendEnabled
					|| blendMode !== gx.lineBatchState.blendMode
					|| readsVram !== gx.lineBatchState.readsVram)) {
					lineVertexFloatCount = flushLineCommands(gx, lineVertexFloatCount);
				}
				gx.lineBatchState.topLeftWord = topLeftWord;
				gx.lineBatchState.bottomRightWord = bottomRightWord;
				gx.lineBatchState.vramYAddressExtensionWord = vramYAddressExtensionWord;
				gx.lineBatchState.maskBitModeWord = maskBitModeWord;
				gx.lineBatchState.ditherEnabled = ditherEnabled;
				gx.lineBatchState.skippedLineParity = skippedLineParity;
				gx.lineBatchState.blendEnabled = blendEnabled;
				gx.lineBatchState.blendMode = blendMode;
				gx.lineBatchState.readsVram = readsVram;
				lineVertexFloatCount = appendLineCommandVertices(gx, commandBuffer, commandIndex, lineVertexFloatCount);
				break;
			}
			case GX_GPU_COMMAND_COPY_VRAM_TO_VRAM:
				vertexFloatCount = finishSolidBatch(gx, vertexFloatCount, solidBatchFixedColor, solidBatchVramYAddressExtensionWord, solidBatchBlendEnabled, solidBatchBlendMode, solidBatchMaskBitModeWord, solidBatchDitherEnabled, solidBatchSkippedLineParity, solidBatchReadsVram, solidBatchRasterKind);
				copyVramToVram(gx, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM:
				vertexFloatCount = finishSolidBatch(gx, vertexFloatCount, solidBatchFixedColor, solidBatchVramYAddressExtensionWord, solidBatchBlendEnabled, solidBatchBlendMode, solidBatchMaskBitModeWord, solidBatchDitherEnabled, solidBatchSkippedLineParity, solidBatchReadsVram, solidBatchRasterKind);
				uploadCpuToVram(gx, commandBuffer, commandIndex);
				break;
		}
	}
	if (gx.processedCommandCount < commandLimit) {
		gx.processedCommandCount = commandLimit;
	}
	finishSolidBatch(gx, vertexFloatCount, solidBatchFixedColor, solidBatchVramYAddressExtensionWord, solidBatchBlendEnabled, solidBatchBlendMode, solidBatchMaskBitModeWord, solidBatchDitherEnabled, solidBatchSkippedLineParity, solidBatchReadsVram, solidBatchRasterKind);
	flushTexturedCommands(gx, commandBuffer, texturedVertexFloatCount, texturedBatchCommandIndex);
	flushLineCommands(gx, lineVertexFloatCount);
}

function renderNewSolidCommands(
	gx: WebGLGxGpuState,
	fixedColor: boolean,
	firstVertex: number,
	vertexCount: number,
	drawBounds: GxGpuVramCopyRect,
	vramYAddressExtensionWord: number,
	blendEnabled: boolean,
	blendMode: number,
	maskBitModeWord: number,
	ditherEnabled: boolean,
	skippedLineParity: number,
	rasterKind: GxGpuRasterKind,
	primitiveBounds?: Int16Array,
): void {
	const backend = gx.backend;
	const gl = gx.gl;
	beginGxGpuVramRenderTarget(gx);
	backend.useProgram(fixedColor ? gx.fixedSolidProgram : gx.solidProgram);
	gl.uniform1f(fixedColor ? gx.fixedSolidRasterPhaseUniform : gx.solidRasterPhaseUniform, rasterKind === GxGpuRasterKind.Polygon ? 0.5 : 0);
	writePrimitiveUniforms(
		gx,
		fixedColor ? gx.fixedSolidVramUniform : gx.solidVramUniform,
		fixedColor ? gx.fixedSolidBlendEnableUniform : gx.solidBlendEnableUniform,
		fixedColor ? gx.fixedSolidBlendModeUniform : gx.solidBlendModeUniform,
		fixedColor ? gx.fixedSolidCheckMaskBitUniform : gx.solidCheckMaskBitUniform,
		fixedColor ? gx.fixedSolidSetMaskBitUniform : gx.solidSetMaskBitUniform,
		fixedColor ? gx.fixedSolidDitherEnableUniform : gx.solidDitherEnableUniform,
		fixedColor ? gx.fixedSolidSkippedLineParityUniform : gx.solidSkippedLineParityUniform,
		blendEnabled,
		blendMode,
		maskBitModeWord,
		ditherEnabled,
		skippedLineParity,
	);
	backend.setActiveTexture(GX_GPU_TEXTURE_SAMPLE_UNIT);
	backend.bindTexture2D(gx.vramSampleTexture);
	backend.bindVertexArray(null);
	backend.bindArrayBuffer(gx.solidVertexBuffer);
	if (fixedColor) {
		const vertexStrideBytes = GX_GPU_FIXED_SOLID_VERTEX_FLOATS * 4;
		gl.enableVertexAttribArray(gx.fixedSolidPositionAttrib);
		gl.vertexAttribPointer(gx.fixedSolidPositionAttrib, 2, gl.FLOAT, false, vertexStrideBytes, 0);
		gl.enableVertexAttribArray(gx.fixedSolidColorPlaneBaseAttrib);
		gl.vertexAttribIPointer(gx.fixedSolidColorPlaneBaseAttrib, 3, gl.UNSIGNED_INT, vertexStrideBytes, 2 * 4);
		gl.enableVertexAttribArray(gx.fixedSolidColorPlaneStepXAttrib);
		gl.vertexAttribIPointer(gx.fixedSolidColorPlaneStepXAttrib, 3, gl.UNSIGNED_INT, vertexStrideBytes, 5 * 4);
		gl.enableVertexAttribArray(gx.fixedSolidColorPlaneStepYAttrib);
		gl.vertexAttribIPointer(gx.fixedSolidColorPlaneStepYAttrib, 3, gl.UNSIGNED_INT, vertexStrideBytes, 8 * 4);
	} else {
		const vertexStrideBytes = GX_GPU_SOLID_VERTEX_FLOATS * 4;
		gl.enableVertexAttribArray(gx.solidPositionAttrib);
		gl.vertexAttribPointer(gx.solidPositionAttrib, 2, gl.FLOAT, false, vertexStrideBytes, 0);
		gl.enableVertexAttribArray(gx.solidColorAttrib);
		gl.vertexAttribPointer(gx.solidColorAttrib, 4, gl.FLOAT, false, vertexStrideBytes, 2 * 4);
	}
	const destinationYBaseUniform = fixedColor
		? gx.fixedSolidDestinationYBaseUniform
		: gx.solidDestinationYBaseUniform;
	const readsVram = blendEnabled || gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	if (gx.vramTextureRows === GX_GPU_VRAM_Y_ADDRESS_PERIOD) {
		drawGxGpuLogicalVramArea(
			gx,
			drawBounds,
			firstVertex,
			vertexCount,
			readsVram,
			vramYAddressExtensionWord,
			destinationYBaseUniform,
			primitiveBounds,
		);
	} else {
		const primitiveVertexCount = rasterKind === GxGpuRasterKind.Polygon ? 3 : 6;
		const vertexEnd = firstVertex + vertexCount;
		for (let primitiveFirstVertex = firstVertex;
			primitiveFirstVertex < vertexEnd;
			primitiveFirstVertex += primitiveVertexCount) {
			drawGxGpuLogicalVramArea(
				gx,
				drawBounds,
				primitiveFirstVertex,
				primitiveVertexCount,
				readsVram,
				vramYAddressExtensionWord,
				destinationYBaseUniform,
				primitiveBounds,
				((primitiveFirstVertex - firstVertex) / primitiveVertexCount) * 4,
			);
		}
	}
	gl.disable(gl.SCISSOR_TEST);
}

function renderReadVramSolidQuad(gx: WebGLGxGpuState, fixedColor: boolean, topLeftWord: number, bottomRightWord: number, vramYAddressExtensionWord: number, blendEnabled: boolean, blendMode: number, maskBitModeWord: number, ditherEnabled: boolean, skippedLineParity: number): void {
	const backend = gx.backend;
	const gl = gx.gl;
	const vertices = gx.solidVertices;
	const vertexFloatStride = fixedColor ? GX_GPU_FIXED_SOLID_VERTEX_FLOATS : GX_GPU_SOLID_VERTEX_FLOATS;
	const triangleFloatCount = fixedColor ? GX_GPU_FIXED_SOLID_TRIANGLE_FLOATS : GX_GPU_SOLID_TRIANGLE_FLOATS;
	backend.bindArrayBuffer(gx.solidVertexBuffer);
	gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices, 0, triangleFloatCount * 2);
	setGxGpuVertexBoundsRect(GxGpuRasterKind.Polygon, gx.solidCommandRect, vertices, 0, triangleFloatCount, vertexFloatStride, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	syncGxGpuSampleTextureLogicalArea(gx, gx.solidCommandRect.left, gx.solidCommandRect.top, gx.solidCommandRect.right - gx.solidCommandRect.left, gx.solidCommandRect.bottom - gx.solidCommandRect.top, vramYAddressExtensionWord);
	renderNewSolidCommands(gx, fixedColor, 0, 3, gx.solidCommandRect, vramYAddressExtensionWord, blendEnabled, blendMode, maskBitModeWord, ditherEnabled, skippedLineParity, GxGpuRasterKind.Polygon);
	setGxGpuVertexBoundsRect(GxGpuRasterKind.Polygon, gx.solidCommandRect, vertices, triangleFloatCount, triangleFloatCount * 2, vertexFloatStride, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	syncGxGpuSampleTextureLogicalArea(gx, gx.solidCommandRect.left, gx.solidCommandRect.top, gx.solidCommandRect.right - gx.solidCommandRect.left, gx.solidCommandRect.bottom - gx.solidCommandRect.top, vramYAddressExtensionWord);
	renderNewSolidCommands(gx, fixedColor, 3, 3, gx.solidCommandRect, vramYAddressExtensionWord, blendEnabled, blendMode, maskBitModeWord, ditherEnabled, skippedLineParity, GxGpuRasterKind.Polygon);
}

function renderTransferCommands(
	gx: WebGLGxGpuState,
	vertexFloatCount: number,
	sourceTexture: WebGLTexture,
	sourceTextureUnit: number,
	maskBitModeWord: number,
	syncSampleBetweenAliasBands: boolean,
	program: GxGpuTransferProgram,
): void {
	const backend = gx.backend;
	const gl = gx.gl;
	backend.bindArrayBuffer(gx.transferVertexBuffer);
	gl.bufferSubData(gl.ARRAY_BUFFER, 0, gx.transferVertices, 0, vertexFloatCount);
	beginGxGpuVramRenderTarget(gx);
	gl.disable(gl.SCISSOR_TEST);
	writeTransferUniforms(gx, program, sourceTextureUnit, maskBitModeWord);
	backend.setActiveTexture(sourceTextureUnit);
	backend.bindTexture2D(sourceTexture);
	backend.setActiveTexture(GX_GPU_TEXTURE_SAMPLE_UNIT);
	backend.bindTexture2D(gx.vramSampleTexture);
	backend.bindVertexArray(null);
	backend.bindArrayBuffer(gx.transferVertexBuffer);
	gl.enableVertexAttribArray(program.positionAttrib);
	gl.vertexAttribPointer(program.positionAttrib, 2, gl.FLOAT, false, GX_GPU_TRANSFER_VERTEX_FLOATS * 4, 0);
	gl.enableVertexAttribArray(program.sourceOffsetAttrib);
	gl.vertexAttribPointer(program.sourceOffsetAttrib, 2, gl.FLOAT, false, GX_GPU_TRANSFER_VERTEX_FLOATS * 4, 2 * 4);
	if (gx.vramTextureRows === GX_GPU_VRAM_Y_ADDRESS_PERIOD) {
		drawGxGpuPhysicalVramBands(
			gx,
			0,
			0,
			GX_GPU_VRAM_X_ADDRESS_PERIOD,
			GX_GPU_VRAM_Y_ADDRESS_PERIOD,
			0,
			vertexFloatCount / GX_GPU_TRANSFER_VERTEX_FLOATS,
			syncSampleBetweenAliasBands,
			program.destinationYBaseUniform,
		);
	} else {
		const transferSegmentFloats = GX_GPU_TRANSFER_VERTICES_PER_SEGMENT * GX_GPU_TRANSFER_VERTEX_FLOATS;
		for (let vertexFloatStart = 0;
			vertexFloatStart < vertexFloatCount;
			vertexFloatStart += transferSegmentFloats) {
			drawGxGpuPhysicalVramBands(
				gx,
				gx.transferVertices[vertexFloatStart],
				gx.transferVertices[vertexFloatStart + 1],
				gx.transferVertices[vertexFloatStart + GX_GPU_TRANSFER_VERTEX_FLOATS],
				gx.transferVertices[vertexFloatStart + GX_GPU_TRANSFER_VERTEX_FLOATS * 2 + 1],
				vertexFloatStart / GX_GPU_TRANSFER_VERTEX_FLOATS,
				GX_GPU_TRANSFER_VERTICES_PER_SEGMENT,
				syncSampleBetweenAliasBands,
				program.destinationYBaseUniform,
			);
		}
	}
	gl.disable(gl.SCISSOR_TEST);
}

function appendTexturedCommandVertices(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, vertexFloatCount: number): number {
	const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	const textureWord = commandBuffer.words[commandBuffer.commandWordStart[commandIndex] + 2];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	gx.texturedTextureSource[0] = gxGpuDrawModeTexturePageBaseX(drawModeWord);
	gx.texturedTextureSource[1] = gxGpuDrawModeTexturePageBaseY(drawModeWord, vramYAddressExtensionWord);
	gx.texturedTextureSource[2] = gxGpuTextureClutBaseX(textureWord);
	gx.texturedTextureSource[3] = gxGpuTextureClutBaseY(textureWord, vramYAddressExtensionWord);
	return commandBuffer.commandKind[commandIndex] === GX_GPU_COMMAND_DRAW_POLYGON
		? appendTexturedPolygon(gx, commandBuffer, commandIndex, vertexFloatCount)
		: appendTexturedRectangle(gx, commandBuffer, commandIndex, vertexFloatCount);
}

function renderTexturedVertices(
	gx: WebGLGxGpuState,
	commandBuffer: GxGpuCommandBufferView,
	commandIndex: number,
	vertexFloatCount: number,
	topLeftWord: number,
	bottomRightWord: number,
	splitTriangles: boolean,
	syncSourceBetweenTriangles: boolean,
	syncSampleBetweenAliasBands: boolean,
): void {
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const backend = gx.backend;
	const gl = gx.gl;
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const readsVram = gxGpuCommandSemiTransparencyEnabled(opcode) || gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	const fixedColor = commandBuffer.commandKind[commandIndex] === GX_GPU_COMMAND_DRAW_POLYGON
		&& commandBuffer.drawColorStride[commandBuffer.commandDrawIndex[commandIndex]] !== 0
		&& !gxGpuCommandRawTextureEnabled(opcode);
	const vertices = gx.texturedVertices;
	const vertexFloatStride = fixedColor ? GX_GPU_FIXED_TEXTURED_VERTEX_FLOATS : GX_GPU_TEXTURED_VERTEX_FLOATS;
	const vertexBuffer = gx.texturedVertexBuffer;
	backend.bindArrayBuffer(vertexBuffer);
	gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices, 0, vertexFloatCount);
	beginGxGpuVramRenderTarget(gx);
	backend.useProgram(fixedColor ? gx.fixedTexturedProgram : gx.texturedProgram);
	writeTexturedUniforms(gx, commandBuffer, commandIndex, fixedColor);
	backend.setActiveTexture(GX_GPU_TEXTURE_SAMPLE_UNIT);
	backend.bindTexture2D(gx.vramSampleTexture);
	backend.bindVertexArray(null);
	backend.bindArrayBuffer(vertexBuffer);
	const vertexStrideBytes = vertexFloatStride * 4;
	if (fixedColor) {
		gl.enableVertexAttribArray(gx.fixedTexturedPositionAttrib);
		gl.vertexAttribPointer(gx.fixedTexturedPositionAttrib, 2, gl.FLOAT, false, vertexStrideBytes, 0);
		gl.enableVertexAttribArray(gx.fixedTexturedUvPlaneBaseAttrib);
		gl.vertexAttribIPointer(gx.fixedTexturedUvPlaneBaseAttrib, 2, gl.UNSIGNED_INT, vertexStrideBytes, 2 * 4);
		gl.enableVertexAttribArray(gx.fixedTexturedUvPlaneStepXAttrib);
		gl.vertexAttribIPointer(gx.fixedTexturedUvPlaneStepXAttrib, 2, gl.UNSIGNED_INT, vertexStrideBytes, 4 * 4);
		gl.enableVertexAttribArray(gx.fixedTexturedUvPlaneStepYAttrib);
		gl.vertexAttribIPointer(gx.fixedTexturedUvPlaneStepYAttrib, 2, gl.UNSIGNED_INT, vertexStrideBytes, 6 * 4);
		gl.enableVertexAttribArray(gx.fixedTexturedColorPlaneBaseAttrib);
		gl.vertexAttribIPointer(gx.fixedTexturedColorPlaneBaseAttrib, 3, gl.UNSIGNED_INT, vertexStrideBytes, 8 * 4);
		gl.enableVertexAttribArray(gx.fixedTexturedColorPlaneStepXAttrib);
		gl.vertexAttribIPointer(gx.fixedTexturedColorPlaneStepXAttrib, 3, gl.UNSIGNED_INT, vertexStrideBytes, 11 * 4);
		gl.enableVertexAttribArray(gx.fixedTexturedColorPlaneStepYAttrib);
		gl.vertexAttribIPointer(gx.fixedTexturedColorPlaneStepYAttrib, 3, gl.UNSIGNED_INT, vertexStrideBytes, 14 * 4);
		gl.enableVertexAttribArray(gx.fixedTexturedTextureSourceAttrib);
		gl.vertexAttribIPointer(gx.fixedTexturedTextureSourceAttrib, 4, gl.UNSIGNED_SHORT, vertexStrideBytes, GX_GPU_FIXED_TEXTURED_TEXTURE_SOURCE_FLOAT_OFFSET * 4);
	} else {
		gl.enableVertexAttribArray(gx.texturedPositionAttrib);
		gl.vertexAttribPointer(gx.texturedPositionAttrib, 2, gl.FLOAT, false, vertexStrideBytes, 0);
		gl.enableVertexAttribArray(gx.texturedColorAttrib);
		gl.vertexAttribPointer(gx.texturedColorAttrib, 3, gl.FLOAT, false, vertexStrideBytes, 2 * 4);
		gl.enableVertexAttribArray(gx.texturedUvPlaneBaseAttrib);
		gl.vertexAttribIPointer(gx.texturedUvPlaneBaseAttrib, 2, gl.UNSIGNED_INT, vertexStrideBytes, 5 * 4);
		gl.enableVertexAttribArray(gx.texturedUvPlaneStepXAttrib);
		gl.vertexAttribIPointer(gx.texturedUvPlaneStepXAttrib, 2, gl.UNSIGNED_INT, vertexStrideBytes, 7 * 4);
		gl.enableVertexAttribArray(gx.texturedUvPlaneStepYAttrib);
		gl.vertexAttribIPointer(gx.texturedUvPlaneStepYAttrib, 2, gl.UNSIGNED_INT, vertexStrideBytes, 9 * 4);
		gl.enableVertexAttribArray(gx.texturedTextureSourceAttrib);
		gl.vertexAttribIPointer(gx.texturedTextureSourceAttrib, 4, gl.UNSIGNED_SHORT, vertexStrideBytes, GX_GPU_TEXTURED_TEXTURE_SOURCE_FLOAT_OFFSET * 4);
	}
	if (!splitTriangles) {
		const destinationYBaseUniform = fixedColor
			? gx.fixedTexturedDestinationYBaseUniform
			: gx.texturedDestinationYBaseUniform;
		const vertexCount = vertexFloatCount / vertexFloatStride;
		if (gx.vramTextureRows === GX_GPU_VRAM_Y_ADDRESS_PERIOD) {
			drawGxGpuLogicalVramArea(
				gx,
				gx.texturedCommandRect,
				0,
				vertexCount,
				syncSampleBetweenAliasBands,
				vramYAddressExtensionWord,
				destinationYBaseUniform,
			);
		} else {
			const primitiveVertexCount = commandBuffer.commandKind[commandIndex] === GX_GPU_COMMAND_DRAW_POLYGON ? 3 : GX_GPU_POLYGON_VERTICES_PER_COMMAND;
			for (let firstVertex = 0;
				firstVertex < vertexCount;
				firstVertex += primitiveVertexCount) {
				drawGxGpuLogicalVramArea(
					gx,
					gx.texturedCommandRect,
					firstVertex,
					primitiveVertexCount,
					syncSampleBetweenAliasBands,
					vramYAddressExtensionWord,
					destinationYBaseUniform,
				);
			}
		}
	} else {
		const triangleFloatCount = 3 * vertexFloatStride;
		if (!syncSourceBetweenTriangles
			&& !readsVram
			&& gx.vramTextureRows === GX_GPU_VRAM_Y_ADDRESS_PERIOD) {
			drawGxGpuLogicalVramArea(
				gx,
				gx.texturedCommandRect,
				0,
				vertexFloatCount / vertexFloatStride,
				syncSampleBetweenAliasBands,
				vramYAddressExtensionWord,
				fixedColor ? gx.fixedTexturedDestinationYBaseUniform : gx.texturedDestinationYBaseUniform,
			);
		} else {
			let dependencyBatchFloatStart = 0;
			resetGxGpuVramCopyRect(gx.texturedDependencyBatchRect);
			for (let vertexFloatStart = 0; vertexFloatStart < vertexFloatCount; vertexFloatStart += triangleFloatCount) {
				const vertexFloatEnd = vertexFloatStart + triangleFloatCount;
				setGxGpuVertexBoundsRect(commandBuffer.commandKind[commandIndex] === GX_GPU_COMMAND_DRAW_POLYGON ? GxGpuRasterKind.Polygon : GxGpuRasterKind.Rectangle, gx.vramCopyRectScratch, vertices, vertexFloatStart, vertexFloatEnd, vertexFloatStride, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
				if (vertexFloatStart !== dependencyBatchFloatStart
					&& (gx.vramTextureRows !== GX_GPU_VRAM_Y_ADDRESS_PERIOD
						|| syncSourceBetweenTriangles
						|| gxGpuVramCopyRectsOverlap(gx, gx.texturedDependencyBatchRect, gx.vramCopyRectScratch, vramYAddressExtensionWord))) {
					if (dependencyBatchFloatStart !== 0) {
						if (syncSourceBetweenTriangles) syncGxGpuTexturedSourceTexture(gx, commandBuffer, commandIndex, 0, vertexFloatCount, gx.texturedCommandRect, gx.texturedBatchRect, fixedColor, false);
						if (readsVram) syncGxGpuSampleTextureLogicalArea(
							gx,
							gx.texturedDependencyBatchRect.left,
							gx.texturedDependencyBatchRect.top,
							gx.texturedDependencyBatchRect.right - gx.texturedDependencyBatchRect.left,
							gx.texturedDependencyBatchRect.bottom - gx.texturedDependencyBatchRect.top,
							vramYAddressExtensionWord,
						);
					}
					drawGxGpuLogicalVramArea(
						gx,
						gx.texturedDependencyBatchRect,
						dependencyBatchFloatStart / vertexFloatStride,
						(vertexFloatStart - dependencyBatchFloatStart) / vertexFloatStride,
						syncSampleBetweenAliasBands,
						vramYAddressExtensionWord,
						fixedColor ? gx.fixedTexturedDestinationYBaseUniform : gx.texturedDestinationYBaseUniform,
					);
					dependencyBatchFloatStart = vertexFloatStart;
					resetGxGpuVramCopyRect(gx.texturedDependencyBatchRect);
				}
				includeGxGpuVramCopyRect(gx.texturedDependencyBatchRect, gx.vramCopyRectScratch);
			}
			if (dependencyBatchFloatStart !== 0) {
				if (syncSourceBetweenTriangles) syncGxGpuTexturedSourceTexture(gx, commandBuffer, commandIndex, 0, vertexFloatCount, gx.texturedCommandRect, gx.texturedBatchRect, fixedColor, false);
				if (readsVram) syncGxGpuSampleTextureLogicalArea(
					gx,
					gx.texturedDependencyBatchRect.left,
					gx.texturedDependencyBatchRect.top,
					gx.texturedDependencyBatchRect.right - gx.texturedDependencyBatchRect.left,
					gx.texturedDependencyBatchRect.bottom - gx.texturedDependencyBatchRect.top,
					vramYAddressExtensionWord,
				);
			}
			drawGxGpuLogicalVramArea(
				gx,
				gx.texturedDependencyBatchRect,
				dependencyBatchFloatStart / vertexFloatStride,
				(vertexFloatCount - dependencyBatchFloatStart) / vertexFloatStride,
				syncSampleBetweenAliasBands,
				vramYAddressExtensionWord,
				fixedColor ? gx.fixedTexturedDestinationYBaseUniform : gx.texturedDestinationYBaseUniform,
			);
		}
	}
	gl.disable(gl.SCISSOR_TEST);
}

function renderTexturedCommand(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, topLeftWord: number, bottomRightWord: number): void {
	const vertexFloatCount = appendTexturedCommandVertices(gx, commandBuffer, commandIndex, 0);
	if (vertexFloatCount === 0) return;
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const fixedColor = commandBuffer.commandKind[commandIndex] === GX_GPU_COMMAND_DRAW_POLYGON
		&& commandBuffer.drawColorStride[commandBuffer.commandDrawIndex[commandIndex]] !== 0
		&& !gxGpuCommandRawTextureEnabled(opcode);
	const vertices = gx.texturedVertices;
	const vertexFloatStride = fixedColor ? GX_GPU_FIXED_TEXTURED_VERTEX_FLOATS : GX_GPU_TEXTURED_VERTEX_FLOATS;
	setGxGpuVertexBoundsRect(commandBuffer.commandKind[commandIndex] === GX_GPU_COMMAND_DRAW_POLYGON ? GxGpuRasterKind.Polygon : GxGpuRasterKind.Rectangle, gx.texturedCommandRect, vertices, 0, vertexFloatCount, vertexFloatStride, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const sourceOverlaps = syncGxGpuTexturedSourceTexture(gx, commandBuffer, commandIndex, 0, vertexFloatCount, gx.texturedCommandRect, gx.texturedBatchRect, fixedColor, false);
	const sourceOverlapsDestination = (sourceOverlaps & GX_GPU_TEXTURE_SOURCE_COMMAND_OVERLAP) !== 0;
	const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const readsVram = gxGpuCommandSemiTransparencyEnabled(opcode) || gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	if (readsVram) {
		syncGxGpuSampleTextureLogicalArea(gx, gx.texturedCommandRect.left, gx.texturedCommandRect.top, gx.texturedCommandRect.right - gx.texturedCommandRect.left, gx.texturedCommandRect.bottom - gx.texturedCommandRect.top, vramYAddressExtensionWord);
	}
	// A primitive spans at most 512 rows, so its physical alias bands are
	// disjoint. Refreshing a shared dirty cell between bands would publish its
	// first-band texture writes before the primitive has finished sampling.
	renderTexturedVertices(
		gx,
		commandBuffer,
		commandIndex,
		vertexFloatCount,
		topLeftWord,
		bottomRightWord,
		commandBuffer.commandKind[commandIndex] === GX_GPU_COMMAND_DRAW_POLYGON,
		sourceOverlapsDestination,
		false,
	);
}

function flushTexturedCommands(gx: WebGLGxGpuState, commandBuffer: GxGpuCommandBufferView, vertexFloatCount: number, batchCommandIndex: number): number {
	if (vertexFloatCount !== 0) {
		// All admitted reads are independent of writes in this batch.
		gx.texturedSourceReads.consume(0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, gx.vramTextureRows, gx, syncGxGpuSampleTextureArea);
		const topLeftWord = commandBuffer.commandDrawingAreaTopLeftWord[batchCommandIndex];
		const bottomRightWord = commandBuffer.commandDrawingAreaBottomRightWord[batchCommandIndex];
		const opcode = commandBuffer.commandOpcode[batchCommandIndex];
		const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[batchCommandIndex];
		const fixedColor = commandBuffer.commandKind[batchCommandIndex] === GX_GPU_COMMAND_DRAW_POLYGON
			&& commandBuffer.drawColorStride[commandBuffer.commandDrawIndex[batchCommandIndex]] !== 0
			&& !gxGpuCommandRawTextureEnabled(opcode);
		const vertices = gx.texturedVertices;
		const vertexFloatStride = fixedColor ? GX_GPU_FIXED_TEXTURED_VERTEX_FLOATS : GX_GPU_TEXTURED_VERTEX_FLOATS;
		setGxGpuVertexBoundsRect(commandBuffer.commandKind[batchCommandIndex] === GX_GPU_COMMAND_DRAW_POLYGON ? GxGpuRasterKind.Polygon : GxGpuRasterKind.Rectangle, gx.texturedCommandRect, vertices, 0, vertexFloatCount, vertexFloatStride, topLeftWord, bottomRightWord, vramYAddressExtensionWord);
		const maskBitModeWord = commandBuffer.commandMaskBitModeWord[batchCommandIndex];
		const readsVram = gxGpuCommandSemiTransparencyEnabled(opcode) || gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
		if (readsVram) syncGxGpuSampleTextureLogicalArea(gx, gx.texturedCommandRect.left, gx.texturedCommandRect.top, gx.texturedCommandRect.right - gx.texturedCommandRect.left, gx.texturedCommandRect.bottom - gx.texturedCommandRect.top, vramYAddressExtensionWord);
		renderTexturedVertices(gx, commandBuffer, batchCommandIndex, vertexFloatCount, topLeftWord, bottomRightWord, readsVram, false, readsVram);
	}
	resetGxGpuVramCopyRect(gx.texturedBatchRect);
	return 0;
}

function writeGxGpuScanoutCircuitUniforms(
	words: Uint32Array,
	scanout: GxGpuPcrtcScanout,
	circuit: GxGpuPcrtcCircuit,
): void {
	words[0] = circuit.framebufferBaseWord;
	words[1] = circuit.framebufferWidth;
	words[2] = circuit.framebufferPagesPerRow;
	words[3] = circuit.framebufferX;
	words[4] = circuit.framebufferY;
	words[5] = circuit.displayX;
	words[6] = circuit.displayY;
	words[7] = circuit.fieldSourceDivisionMultiplierY;
	words[8] = circuit.sourcePhaseX;
	words[9] = circuit.fieldSourcePhase;
	words[10] = circuit.sourceStepX;
	words[11] = circuit.fieldSourceStride;
	words[12] = circuit.sourceDivisionMultiplierX;
	words[13] = scanout.outputHeight;
	words[14] = circuit.fieldDisplayY;
	words[15] = circuit.linearFieldSourceY;
	words[16] = circuit.linearFieldSourceRowStep;
}

function prepareGxGpuScanoutCircuitUniforms(gx: WebGLGxGpuState, scanout: GxGpuPcrtcScanout): void {
	if (!gx.scanoutFixedStateValid || gx.scanoutFixedStateRevision !== scanout.revision) {
		gx.scanoutBackgroundRed = (scanout.backgroundColor & 0xff) / 255;
		gx.scanoutBackgroundGreen = (scanout.backgroundColor >>> 8 & 0xff) / 255;
		gx.scanoutBackgroundBlue = (scanout.backgroundColor >>> 16 & 0xff) / 255;
		gx.scanoutBlendAlpha = scanout.blendAlpha / 255;
		gx.scanoutFixedStateRevision = scanout.revision;
		gx.scanoutFixedStateValid = true;
	}
	const field = scanout.interlaced ? scanout.field : -1;
	if (gx.scanoutCircuitUniformValid
		&& gx.scanoutCircuitUniformRevision === scanout.revision
		&& gx.scanoutCircuitUniformField === field) return;
	writeGxGpuScanoutCircuitUniforms(gx.scanoutCircuitUniforms[0], scanout, scanout.circuits[0]);
	writeGxGpuScanoutCircuitUniforms(gx.scanoutCircuitUniforms[1], scanout, scanout.circuits[1]);
	gx.backend.updateUniformBuffer(gx.scanoutCircuitUniformBuffer, gx.scanoutCircuitUniformUpload);
	gx.scanoutCircuitUniformRevision = scanout.revision;
	gx.scanoutCircuitUniformField = field;
	gx.scanoutCircuitUniformValid = true;
}

function drawGxGpuScanoutPass(
	gx: WebGLGxGpuState,
	scanout: GxGpuPcrtcScanout,
	circuitIndex: number,
	drawPath: number,
	fieldProgram: boolean,
): void {
	if (drawPath === GX_GPU_PCRTC_SCANOUT_DRAW_NONE) return;
	const backend = gx.backend;
	const gl = gx.gl;
	const circuit = scanout.circuits[circuitIndex]!;
	let programIndex = circuit.samplePath;
	if (drawPath === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB) {
		programIndex += GX_GPU_SCANOUT_DOUBLE_ALPHA_PROGRAM_BASE;
	}
	const programs = fieldProgram ? gx.scanoutFieldPrograms : gx.scanoutPrograms;
	backend.useProgram(programs[programIndex]!);
	if (fieldProgram
		&& (gx.scanoutFieldUniformFields[programIndex] !== scanout.field
			|| gx.scanoutFieldUniformRevisions[programIndex] !== scanout.revision)) {
		gl.uniform4ui(
			gx.scanoutFieldInterlaceUniforms[programIndex]!,
			scanout.fieldHeight,
			scanout.outputHeight,
			scanout.field,
			scanout.fieldOffset,
		);
		gx.scanoutFieldUniformFields[programIndex] = scanout.field;
		gx.scanoutFieldUniformRevisions[programIndex] = scanout.revision;
	}
	if (drawPath === GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGB) {
		backend.setBlendEnabled(false);
		gl.colorMask(true, true, true, false);
	} else if (drawPath === GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA) {
		backend.setBlendEnabled(false);
		gl.colorMask(true, true, true, true);
	} else if (drawPath === GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA) {
		backend.setBlendEnabled(false);
		gl.colorMask(false, false, false, true);
	} else if (drawPath === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB) {
		backend.setBlendEnabled(true);
		backend.setBlendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
		gl.colorMask(true, true, true, false);
	} else if (drawPath === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB) {
		backend.setBlendEnabled(true);
		backend.setBlendColor(0, 0, 0, gx.scanoutBlendAlpha);
		backend.setBlendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
		gl.colorMask(true, true, true, false);
	} else if (drawPath === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA) {
		backend.setBlendEnabled(true);
		backend.setBlendColor(0, 0, 0, gx.scanoutBlendAlpha);
		backend.setBlendFuncSeparate(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA, gl.ONE, gl.ZERO);
		gl.colorMask(true, true, true, true);
	}
	gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function drawGxGpuScanoutCircuit(
	gx: WebGLGxGpuState,
	scanout: GxGpuPcrtcScanout,
	circuitIndex: number,
	drawPath: number,
	fieldProgram: boolean,
): void {
	if (drawPath === GX_GPU_PCRTC_SCANOUT_DRAW_NONE) return;
	const gl = gx.gl;
	const circuit = scanout.circuits[circuitIndex]!;
	gx.backend.bindUniformBufferRange(
		GX_GPU_SCANOUT_CIRCUIT_UNIFORM_BINDING,
		gx.scanoutCircuitUniformBuffer,
		circuitIndex * gx.scanoutCircuitUniformSlotBytes,
		gx.scanoutCircuitUniformSlotBytes,
	);
	if (fieldProgram) {
		gl.scissor(
			circuit.displayX,
			scanout.fieldOffset + scanout.fieldHeight
				- circuit.fieldDisplayLineStart - circuit.fieldDisplayLineCount,
			circuit.displayWidth,
			circuit.fieldDisplayLineCount,
		);
	} else {
		gl.scissor(
			circuit.displayX,
			scanout.outputHeight - circuit.displayBottom,
			circuit.displayWidth,
			circuit.displayHeight,
		);
	}
	if (drawPath === GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA) {
		drawGxGpuScanoutPass(
			gx,
			scanout, circuitIndex, GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB, fieldProgram,
		);
		drawGxGpuScanoutPass(
			gx,
			scanout, circuitIndex, GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA, fieldProgram,
		);
		return;
	}
	drawGxGpuScanoutPass(gx, scanout, circuitIndex, drawPath, fieldProgram);
}

function prepareGxGpuScanoutDraw(gx: WebGLGxGpuState): void {
	const backend = gx.backend;
	const gl = gx.gl;
	gl.disable(gl.SCISSOR_TEST);
	backend.setDepthTestEnabled(false);
	backend.setDepthMask(false);
	backend.setCullEnabled(false);
	backend.setBlendEnabled(false);
	gl.colorMask(true, true, true, true);
	backend.setActiveTexture(GX_GPU_SCANOUT_TEXTURE_UNIT);
	backend.bindTexture2D(gx.vramTexture);
	backend.bindVertexArray(null);
	backend.bindArrayBuffer(gx.scanoutVertexBuffer);
	gl.enableVertexAttribArray(GX_GPU_SCANOUT_POSITION_ATTRIB);
	gl.vertexAttribPointer(
		GX_GPU_SCANOUT_POSITION_ATTRIB, 2, gl.FLOAT, false, GX_GPU_SCANOUT_VERTEX_FLOATS * 4, 0,
	);
}

function scanoutProgressiveGxGpuVram(
	gx: WebGLGxGpuState,
	fbo: WebGLFramebuffer,
	state: RenderPassStateRegistry['gx_gpu'],
	scanout: GxGpuPcrtcScanout,
): void {
	const backend = gx.backend;
	const gl = gx.gl;
	gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
	backend.setViewportRect(0, 0, state.width, state.height);
	prepareGxGpuScanoutDraw(gx);
	if (scanout.backgroundRequired !== 0) {
		gl.clearColor(
			gx.scanoutBackgroundRed,
			gx.scanoutBackgroundGreen,
			gx.scanoutBackgroundBlue,
			0,
		);
		gl.clear(gl.COLOR_BUFFER_BIT);
	}
	gl.enable(gl.SCISSOR_TEST);
	drawGxGpuScanoutCircuit(gx, scanout, 1, scanout.circuit2OutputPath, false);
	drawGxGpuScanoutCircuit(gx, scanout, 0, scanout.circuit1OutputPath, false);
	gl.disable(gl.SCISSOR_TEST);
	backend.setBlendEnabled(false);
	gl.colorMask(true, true, true, true);
}

function scanoutInterlacedGxGpuVram(
	gx: WebGLGxGpuState,
	fbo: WebGLFramebuffer,
	state: RenderPassStateRegistry['gx_gpu'],
	scanout: GxGpuPcrtcScanout,
	vramReplacementSerial: bigint,
): void {
	const backend = gx.backend;
	const gl = gx.gl;
	const width = state.width;
	const height = state.height;
	const fieldHeight = scanout.fieldHeight;
	const fieldOffset = scanout.fieldOffset;
	const sizeChanged = gx.scanoutFieldsWidth !== width || gx.scanoutFieldsHeight !== height;
	const invalid = !gx.scanoutFieldsValid
		|| sizeChanged
		|| gx.scanoutFieldsVramReplacementSerial !== vramReplacementSerial;
	if (sizeChanged) {
		backend.setActiveTexture(GX_GPU_SCANOUT_FIELDS_TEXTURE_UNIT);
		backend.bindTexture2D(gx.scanoutFieldsTexture);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
	}

	gl.bindFramebuffer(gl.FRAMEBUFFER, gx.scanoutFieldsFramebuffer);
	backend.setViewportRect(0, fieldOffset, width, fieldHeight);
	prepareGxGpuScanoutDraw(gx);
	if (invalid || scanout.backgroundRequired !== 0) {
		gl.clearColor(
			gx.scanoutBackgroundRed,
			gx.scanoutBackgroundGreen,
			gx.scanoutBackgroundBlue,
			0,
		);
	}
	if (invalid) {
		gl.clear(gl.COLOR_BUFFER_BIT);
	}
	if (scanout.backgroundRequired !== 0 && !invalid) {
		gl.enable(gl.SCISSOR_TEST);
		gl.scissor(0, fieldOffset, width, fieldHeight);
		gl.clear(gl.COLOR_BUFFER_BIT);
	} else {
		gl.enable(gl.SCISSOR_TEST);
	}
	drawGxGpuScanoutCircuit(gx, scanout, 1, scanout.circuit2OutputPath, true);
	drawGxGpuScanoutCircuit(gx, scanout, 0, scanout.circuit1OutputPath, true);
	gx.scanoutFieldsWidth = width;
	gx.scanoutFieldsHeight = height;
	gx.scanoutFieldsValid = true;
	gx.scanoutFieldsVramReplacementSerial = vramReplacementSerial;

	gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
	backend.setViewportRect(0, 0, width, height);
	gl.disable(gl.SCISSOR_TEST);
	backend.setBlendEnabled(false);
	gl.colorMask(true, true, true, true);
	backend.useProgram(gx.scanoutWeaveProgram);
	if (sizeChanged) {
		gl.uniform4ui(
			gx.scanoutWeaveInterlaceUniform,
			scanout.evenFieldHeight,
			height,
			width,
			scanout.oddFieldHeight,
		);
	}
	backend.setActiveTexture(GX_GPU_SCANOUT_FIELDS_TEXTURE_UNIT);
	backend.bindTexture2D(gx.scanoutFieldsTexture);
	gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function scanoutGxGpuVram(
	gx: WebGLGxGpuState,
	fbo: WebGLFramebuffer,
	state: RenderPassStateRegistry['gx_gpu'],
	output: GxGpuDeviceOutput,
): void {
	const scanout = output.pcrtcScanout;
	prepareGxGpuScanoutCircuitUniforms(gx, scanout);
	if (scanout.interlaced) {
		scanoutInterlacedGxGpuVram(gx, fbo, state, scanout, output.vramReplacementSerial);
		return;
	}
	gx.scanoutFieldsValid = false;
	scanoutProgressiveGxGpuVram(gx, fbo, state, scanout);
}

export function executeGxGpuVramCommands(gx: WebGLGxGpuState, source: GxGpuVramSource, commandLimit: number): void {
	const commandBuffer = source.commandBuffer;
	const commandSerial = commandBuffer.serial;
	if (gx.vramSnapshotSerial !== source.vramSnapshotSerial) {
		uploadGxGpuVramSnapshot(gx, source.vramSnapshotBytes);
		gx.processedCommandCount = 0;
		gx.processedCommandSerial = commandSerial;
		gx.vramSnapshotSerial = source.vramSnapshotSerial;
	} else if (gx.processedCommandSerial !== commandSerial) {
		gx.processedCommandCount = 0;
		gx.processedCommandSerial = commandSerial;
	}
	executeNewGxGpuCommands(gx, commandBuffer, commandLimit);
	completeGxGpuReadback(gx, commandLimit, source.readbackPort);
}

function completeGxGpuReadback(gx: WebGLGxGpuState, commandLimit: number, readback: GxGpuVramSource['readbackPort']): void {
	if (!readback.claimReadback(commandLimit)) {
		return;
	}
	const readbackToken = readback.token;
	const pixelCount = readback.width * readback.height;
	const wordCount = (pixelCount + 1) >> 1;
	const packedWidth = wordCount < GX_GPU_READBACK_PACK_WIDTH ? wordCount : GX_GPU_READBACK_PACK_WIDTH;
	const packedHeight = ((wordCount - 1) / packedWidth | 0) + 1;
	const gl = gx.gl;
	gl.bindFramebuffer(gl.FRAMEBUFFER, gx.readbackFramebuffer);
	gx.backend.setViewportRect(0, 0, packedWidth, packedHeight);
	gl.disable(gl.SCISSOR_TEST);
	gx.backend.setDepthTestEnabled(false);
	gx.backend.setDepthMask(false);
	gx.backend.setCullEnabled(false);
	gx.backend.setBlendEnabled(false);
	gl.colorMask(true, true, true, true);
	gx.backend.useProgram(gx.readbackProgram);
	gl.uniform4ui(gx.readbackParamsUniform, readback.x, readback.y, readback.width, packedWidth);
	gl.uniform1ui(gx.readbackVramYAddressExtensionUniform, readback.vramYAddressExtensionWord);
	gx.backend.setActiveTexture(GX_GPU_SCANOUT_TEXTURE_UNIT);
	gx.backend.bindTexture2D(gx.vramTexture);
	gx.backend.bindVertexArray(null);
	gx.backend.bindArrayBuffer(gx.scanoutVertexBuffer);
	gl.enableVertexAttribArray(GX_GPU_SCANOUT_POSITION_ATTRIB);
	gl.vertexAttribPointer(GX_GPU_SCANOUT_POSITION_ATTRIB, 2, gl.FLOAT, false, GX_GPU_SCANOUT_VERTEX_FLOATS * 4, 0);
	gl.drawArrays(gl.TRIANGLES, 0, 3);
	gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
	gl.readPixels(0, 0, packedWidth, packedHeight, gl.RGBA, gl.UNSIGNED_BYTE, readback.pixelBytes);
	readback.completeReadback(readbackToken);
}

export function captureRenderedVramSnapshot(gx: WebGLGxGpuState, gxGpu: GxGpu, output: GxGpuVramSource): void {
	executeGxGpuVramCommands(gx, output, output.commandBuffer.commandCount);
	const dirty = gx.snapshotDirtyRect;
	if (dirty.right > dirty.left && dirty.bottom > dirty.top) {
		const gl = gx.gl;
		gl.bindFramebuffer(gl.FRAMEBUFFER, gx.vramFramebuffer);
		gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
		gl.readPixels(dirty.left, dirty.top, dirty.right - dirty.left, dirty.bottom - dirty.top,
			gl.RGBA, gl.UNSIGNED_BYTE, gx.rawVramReadback);
		let readbackByteOffset = 0;
		for (let row = dirty.top; row < dirty.bottom; row += 1) {
			let snapshotByteOffset = (row * GX_GPU_VRAM_X_ADDRESS_PERIOD + dirty.left) * 2;
			for (let column = dirty.left; column < dirty.right; column += 1) {
				gx.vramSnapshotScratch[snapshotByteOffset] = gx.rawVramReadback[readbackByteOffset];
				gx.vramSnapshotScratch[snapshotByteOffset + 1] = gx.rawVramReadback[readbackByteOffset + 1];
				snapshotByteOffset += 2;
				readbackByteOffset += GX_GPU_RAW_VRAM_BYTES_PER_PIXEL;
			}
		}
		dirty.left = dirty.top = dirty.right = dirty.bottom = 0;
	}
	gx.vramSnapshotSerial = gxGpu.commitRenderedVramSnapshotBytes(gx.vramSnapshotScratch, gx.processedCommandCount);
}

/** A history slot keeps rendered VRAM in a texture of its own. */
export function captureGxGpuVramCheckpoint(gx: WebGLGxGpuState, gxGpu: GxGpu, output: GxGpuVramSource, slot: number): void {
	const backend = gx.backend;
	const gl = gx.gl;
	const commandCount = output.commandBuffer.commandCount;
	executeGxGpuVramCommands(gx, output, commandCount);
	if (commandCount !== 0) gxGpu.retireExecutedCommands();
	let texture = gx.vramCheckpointTextures[slot];
	if (texture === undefined) {
		texture = gl.createTexture() as WebGLTexture;
		initializeGxGpuTexture(backend, texture, GX_GPU_SCANOUT_TEXTURE_UNIT);
		gx.vramCheckpointTextures[slot] = texture;
	}
	gl.bindFramebuffer(gl.FRAMEBUFFER, gx.vramFramebuffer);
	backend.setActiveTexture(GX_GPU_SCANOUT_TEXTURE_UNIT);
	backend.bindTexture2D(texture);
	gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, gx.vramTextureRows);
}

export function restoreGxGpuVramCheckpoint(gx: WebGLGxGpuState, slot: number): void {
	const backend = gx.backend;
	const gl = gx.gl;
	gl.bindFramebuffer(gl.FRAMEBUFFER, gx.vramCheckpointFramebuffer);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gx.vramCheckpointTextures[slot], 0);
	backend.setActiveTexture(GX_GPU_SCANOUT_TEXTURE_UNIT);
	backend.bindTexture2D(gx.vramTexture);
	gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, gx.vramTextureRows);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
	gx.sampleDirtyRegions.clear();
	gx.sampleDirtyRegions.mark(0, 0, GX_GPU_VRAM_X_ADDRESS_PERIOD, gx.vramTextureRows);
	// The snapshot scratch no longer describes any of this VRAM.
	gx.snapshotDirtyRect.left = 0;
	gx.snapshotDirtyRect.top = 0;
	gx.snapshotDirtyRect.right = GX_GPU_VRAM_X_ADDRESS_PERIOD;
	gx.snapshotDirtyRect.bottom = gx.vramTextureRows;
	gx.scanoutFieldsValid = false;
}

export function releaseGxGpuVramCheckpoints(gx: WebGLGxGpuState): void {
	for (const texture of gx.vramCheckpointTextures) gx.gl.deleteTexture(texture);
	gx.vramCheckpointTextures.length = 0;
}

function renderGxGpuPass(
	gx: WebGLGxGpuState,
	fbo: WebGLFramebuffer,
	state: RenderPassStateRegistry['gx_gpu'],
	output: GxGpuDeviceOutput,
): void {
	executeGxGpuVramCommands(gx, output, output.commandBuffer.presentCommandCount);
	scanoutGxGpuVram(gx, fbo, state, output);
}

function writeGxGpuState(ctx: RenderGraphPassContext, state: RenderPassStateRegistry['gx_gpu']): void {
	state.width = ctx.presenter.offscreenCanvasSize.x;
	state.height = ctx.presenter.offscreenCanvasSize.y;
}

export function registerGxGpuPass(registry: RenderPassLibrary): void {
	const gx: RenderPassStateRegistry['gx_gpu'] = {
		width: 0,
		height: 0,
	};
	registry.register({
		id: 'gx_gpu',
		name: 'GXGPU',
		initialState: gx,
		graph: {
			writes: ['frame_color'],
			writeState: writeGxGpuState,
		},
		bootstrap: (backend) => {
			bootstrapGxGpuPass(backend as WebGLBackend);
		},
		exec: (backend: WebGLBackend, fbo, state: RenderPassStateRegistry['gx_gpu'], _pipelineHandle, output) => {
			renderGxGpuPass(backend.gxGpuState, fbo as WebGLFramebuffer, state, output);
		},
	});
}
