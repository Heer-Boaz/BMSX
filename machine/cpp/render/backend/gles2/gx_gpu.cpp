#include "render/backend/gles2/gx_gpu.h"
#include "render/gx_gpu_presentation.h"

#include "machine/devices/gx/gpu.h"
#include "machine/devices/gx/gpu_command_buffer.h"
#include "spec/gx/gp0.h"
#include "machine/devices/gx/gpu_pcrtc.h"
#include "render/backend/gx_gpu_render_rules.h"
#include "render/backend/gles2/backend.h"
#include "render/backend/gles2/texture_units.h"
#include "render/backend/gles2/gx_gpu_pixels.h"
#include "render/backend/gles2/gx_gpu_raster_program.h"
#include "render/backend/gles2/gx_gpu_draw_targets.h"
#include "render/backend/texture_params.h"
#include "render/backend/gles2/shaders/gx_gpu_shaders.h"
#include "render/backend/pass/library.h"

#include <algorithm>
#include <array>
#include <chrono>
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <span>
#include <stdexcept>
#include <vector>

namespace bmsx {
namespace {
constexpr i32 kGxGpuVramXAddressPeriod = static_cast<i32>(GX_GPU_VRAM_X_ADDRESS_PERIOD);
constexpr i32 kGxGpuVramYAddressPeriod = static_cast<i32>(GX_GPU_VRAM_Y_ADDRESS_PERIOD);
constexpr size_t kGxGpuScanoutVertexFloats = 2u;
constexpr size_t kGxGpuScanoutVertexCount = 3u;
constexpr size_t kGxGpuScanoutFloatCount = kGxGpuScanoutVertexCount * kGxGpuScanoutVertexFloats;
constexpr size_t kGxGpuCpuUploadBytesPerPixel = 2u;
constexpr i32 kGxGpuReadbackPackWidth = kGxGpuVramXAddressPeriod / 2;
constexpr char kGxGpuScanoutFieldShowShaderDefines[] =
	"#define GX_GPU_INTERLACED_FIELD_SHOW 1\n#define GX_GPU_SCANOUT_STORAGE_PATH 6\n";
constexpr char kGxGpuInterlacedFieldShaderDefine[] = "#define GX_GPU_INTERLACED_FIELD 1\n";
constexpr char kGxGpuFramebufferFetchArmShaderDefine[] = "#define GX_GPU_FRAMEBUFFER_FETCH_ARM 1\n";
constexpr char kGxGpuVramAliasShaderDefine[] = "#define GX_GPU_VRAM_ALIAS 1\n";
constexpr size_t kGxGpuScanoutCircuitUniformVectorCount = 4u;
// A scanout program is selected by linear sampling (bit 0) and doubled alpha (bit 1).
constexpr size_t kGxGpuScanoutLinearProgram = 1u;
constexpr size_t kGxGpuScanoutDoubleAlphaProgramBase = 2u;
constexpr size_t kGxGpuScanoutProgramCount = 4u;
constexpr GLuint kGxGpuScanoutPositionAttrib = 0u;
constexpr GLuint kGxGpuTransferPositionAttrib = 0u;
constexpr GLuint kGxGpuTransferSourceAttrib = 1u;
constexpr std::array<GLES2AttributeBinding, 1u> kGxGpuScanoutAttributeBindings{{
	{ kGxGpuScanoutPositionAttrib, "a_position" },
}};
constexpr std::array<GLES2AttributeBinding, 2u> kGxGpuTransferAttributeBindings{{
	{ kGxGpuTransferPositionAttrib, "a_position" },
	{ kGxGpuTransferSourceAttrib, "a_source" },
}};

constexpr GLsizei kGxGpuScanoutVertexStride = static_cast<GLsizei>(kGxGpuScanoutVertexFloats * sizeof(f32));

constexpr std::array<f32, kGxGpuScanoutFloatCount> kGxGpuScanoutVertices{
	-1.0f, -1.0f,
	3.0f, -1.0f,
	-1.0f, 3.0f,
};

struct GxCpuToVramUploadProfile {
	u64 hostCalls = 0u;
	u64 hostBytes = 0u;
};

// An admitted interval contains at most two pages of packed u16 payloads.
// Next-fit packing of whole commands needs at most three pages: four pages
// would require each adjacent pair to contain more than one page of pixels.
// Headers, odd-pixel padding and partial packets only reduce that bound;
// destination wrapping does not change the number of source pixels.
constexpr size_t kGxGpuCpuUploadPageCount = 3u;
static_assert(GX_GPU_COMMAND_WORD_CAPACITY * 2u <= GX_GPU_TRANSFER_MAX_PIXEL_COUNT * 2u);
struct GxGpuCpuUploadGeneration {
	struct Span {
		u32 pageIndex;
		u32 pixelOffset;
	};
	struct Page {
		u32 textureIndex;
		GxCpuToVramUploadProfile profile;
		u64 cpuNanoseconds;
	};
	std::array<Span, GX_GPU_COMMAND_CAPACITY> commands{};
	std::array<Page, kGxGpuCpuUploadPageCount> pages{};
};

struct GxGpuTransferProgram {
	GLuint id = 0;
	GLint sourceUniform = -1;
	GLint checkMaskBitUniform = -1;
	GLint setMaskBitUniform = -1;
	GLint targetOrigin = -1;
	GLint sourceScale = -1;
	i32 sourceTextureUnit = -1;
	u32 maskBitModeWord = 0u;
	bool maskBitModeValid = false;
};

struct GxGpuScanoutProgram {
	GLuint id = 0;
	GxGpuDrawTargets::ReadUniforms vram;
	GLint circuitUniform = -1;
	GLint interlaceUniform = -1;
	u32 circuitRevision = 0u;
	i8 circuit = -1;
	i8 circuitField = -1;
	u32 interlaceRevision = 0u;
	i8 interlaceField = -1;
};

} // namespace

struct OpenGLES2GxGpuState {
	GxGpuGeometry geometry{};
	GLuint solidBuffer = 0, texturedBuffer = 0, transferBuffer = 0;
	GxGpuDirtyRegions inputReads;
	GxGpuDrawTargets::Transfer transfer;
	// CPU upload preparation and synchronous VRAM readback never overlap.
	std::vector<u16> pixelTransferScratch;
	std::vector<u8> vramSnapshotScratch;
	OpenGLES2Backend* backend = nullptr;
	u32 generation = 0u;
	i32 vramTextureRows = 0;
	u32 vramTextureRowMask = 0u;
	GxGpuRasterProgram solidProgram{}, hardwareSolidProgram{};
	GxGpuRasterProgram texturedProgram{}, hardwareTexturedProgram{};
	std::array<std::array<GxGpuRasterProgram, 3>, 2> opaqueWordPrograms{};
	GxGpuTransferProgram transferProgram{};
	std::array<GxGpuScanoutProgram, kGxGpuScanoutProgramCount> scanoutPrograms{};
	std::array<GxGpuScanoutProgram, kGxGpuScanoutProgramCount> scanoutFieldPrograms{};
	GLuint scanoutFieldShowProgram = 0;
	GLuint readbackProgram = 0;
	GLES2Texture vramTexture{};
	GLES2Texture vramSampleTexture{};
	GxGpuDrawTargets drawTargets;
	std::array<GLES2Texture, kGxGpuCpuUploadPageCount> cpuUploadTextures{};
	GxGpuCpuUploadGeneration cpuUploadGeneration{};
	u32 cpuUploadTextureCount = 1u;
	u32 nextCpuUploadTexture = 0u;
	GLES2Texture readbackTexture{};
	GLES2Texture scanoutFieldsTexture{};
	GLuint vramFramebuffer = 0;
	std::vector<GLES2Texture> vramCheckpointTextures;
	GLuint vramCheckpointFramebuffer = 0;
	GLuint readbackFramebuffer = 0;
	GLuint scanoutFieldsFramebuffer = 0;
	GLuint scanoutVertexBuffer = 0;
	GLint scanoutFieldShowInterlaceUniform = -1;
	GLint readbackParamsUniform = -1;
	GxGpuDrawTargets::ReadUniforms readbackVram;
	std::array<std::array<GLint, 16u>, 2u> scanoutCircuitWords{};
	u32 scanoutCircuitWordRevision = 0u;
	i32 scanoutCircuitWordField = -1;
	bool scanoutCircuitWordsValid = false;
	u32 scanoutFixedStateRevision = 0u;
	bool scanoutFixedStateValid = false;
	GLfloat scanoutBackgroundRed = 0.0f;
	GLfloat scanoutBackgroundGreen = 0.0f;
	GLfloat scanoutBackgroundBlue = 0.0f;
	GLfloat scanoutBlendAlpha = 0.0f;
	u32 processedCommandCount = 0;
	u32 processedCommandSerial = 0;
	u64 vramSnapshotSerial = 0u;
	bool vramSnapshotValid = false;
	bool framebufferFetch = false;
	bool textureBarrier = false;
};

void OpenGLES2GxGpuStateDeleter::operator()(OpenGLES2GxGpuState* state) const noexcept {
	delete state;
}

namespace {

void initializeGxGpuTexture(OpenGLES2GxGpuState& gx, GLES2Texture& texture, i32 textureUnit, i32 width, i32 height, GLenum format, GLenum type) {
	glGenTextures(1, &texture.id);
	texture.generation = gx.generation;
	texture.width = width;
	texture.height = height;
	gx.backend->setActiveTextureUnit(textureUnit);
	gx.backend->bindTexture2D(&texture);
	glTexImage2D(GL_TEXTURE_2D, 0, format, width, height, 0, format, type, nullptr);
	applyGLES2TextureParams(RGBA8_LINEAR_TEXTURE_PARAMS);
}

} // namespace

void initGxGpu(OpenGLES2Backend& backend) {
	GLint viewportLimits[2];
	glGetIntegerv(GL_MAX_VIEWPORT_DIMS, viewportLimits);
	if (std::min(viewportLimits[0], viewportLimits[1]) < GxGpuDrawTargets::kViewportExtent) {
		throw std::runtime_error("GLES2 GX hardware drawing requires a viewport of at least 4096 x 4096");
	}
	backend.m_gx_gpu.reset(new OpenGLES2GxGpuState);
	OpenGLES2GxGpuState& gx = *backend.m_gx_gpu;
	gx.backend = &backend;
	gx.generation = backend.contextGeneration();
	gx.vramTextureRows = static_cast<i32>(backend.gxGpuVramTextureRows());
	gx.vramTextureRowMask = static_cast<u32>(gx.vramTextureRows) - 1u;
	gx.pixelTransferScratch.resize(static_cast<size_t>(kGxGpuVramXAddressPeriod) * gx.vramTextureRows);
	gx.vramSnapshotScratch.resize(gx.pixelTransferScratch.size() * sizeof(u16));
	gx.framebufferFetch = backend.armFramebufferFetchAvailable();
	gx.textureBarrier = !gx.framebufferFetch && backend.textureBarrierAvailable();
	const char* destinationDefine = gx.framebufferFetch ? kGxGpuFramebufferFetchArmShaderDefine
		: gx.textureBarrier ? "#define GX_GPU_TEXTURE_BARRIER 1\n" : "";
	const char* vramAliasShaderDefine = gx.vramTextureRows == kGxGpuVramYAddressPeriod ? "" : kGxGpuVramAliasShaderDefine;
	char vramShaderDefines[512]{};
	std::snprintf(
		vramShaderDefines,
		sizeof(vramShaderDefines),
		"#define GX_GPU_VRAM_X_ADDRESS_PERIOD %u\n"
		"#define GX_GPU_VRAM_Y_ADDRESS_PERIOD %u\n"
		"#define GX_GPU_VRAM_TEXTURE_ROWS %d\n%s%s",
		GX_GPU_VRAM_X_ADDRESS_PERIOD,
		GX_GPU_VRAM_Y_ADDRESS_PERIOD,
		gx.vramTextureRows,
		vramAliasShaderDefine,
		backend.gxGpuDrawTargetMode() != GxGpuDrawTargetMode::FullVram ? "#define GX_GPU_CACHED_TARGETS 1\n" : "");
	char rasterShaderDefines[640]{};
	std::snprintf(rasterShaderDefines, sizeof(rasterShaderDefines), "%s%s"
		"#define GX_GPU_RASTER_VIEWPORT_EXTENT %d\n",
		vramShaderDefines, destinationDefine,
		GxGpuDrawTargets::kViewportExtent);
	gx.solidProgram.initialize(backend, false, gx.textureBarrier, "gx_gpu_fill", rasterShaderDefines);
	gx.texturedProgram.initialize(backend, true, gx.textureBarrier, "gx_gpu_textured", rasterShaderDefines);
	for (size_t output = 0u; output < gx.opaqueWordPrograms.size(); ++output) {
		for (size_t mode = 0u; mode < gx.opaqueWordPrograms[output].size(); ++mode) {
			char defines[896]{}, label[48]{};
			std::snprintf(defines, sizeof(defines), "%s#define %s 1\n#define GX_GPU_TEXTURE_MODE %zu\n", rasterShaderDefines,
				output == 0u ? "GX_GPU_RAW_OPAQUE_TEXTURE" : "GX_GPU_ZERO_GAIN_OPAQUE_TEXTURE", mode);
			std::snprintf(label, sizeof(label), "gx_gpu_word_%zu_%zu", output, mode);
			gx.opaqueWordPrograms[output][mode].initialize(backend, true, gx.textureBarrier, label, defines);
		}
	}
	if (backend.gxGpuDrawTargetMode() == GxGpuDrawTargetMode::SmallRgb5Mali) {
		char hardwareDefines[896]{};
		std::snprintf(hardwareDefines, sizeof(hardwareDefines), "%s#define GX_GPU_HARDWARE_BLEND 1\n", rasterShaderDefines);
		gx.hardwareSolidProgram.initialize(backend, false, gx.textureBarrier, "gx_hw_fill", hardwareDefines);
		gx.hardwareTexturedProgram.initialize(backend, true, gx.textureBarrier, "gx_hw_textured", hardwareDefines);
	}

	gx.transferProgram.id = gx.backend->buildProgram(
		kGxGpuTransferVertexShader,
		kGxGpuTransferFragmentShader,
		"gx_gpu_transfer",
		vramShaderDefines,
		kGxGpuTransferAttributeBindings);
	const GLuint scanoutVertexShader = gx.backend->compileShader(
		GL_VERTEX_SHADER, kGxGpuScanoutVertexShader, "gx_gpu_scanout_shared", "vertex");
	try {
		for (size_t program = 0u; program < kGxGpuScanoutProgramCount; program += 1u) {
			char defines[640]{};
			const int baseLength = std::snprintf(defines, sizeof(defines), "%s", vramShaderDefines);
			size_t defineLength = static_cast<size_t>(baseLength);
			if ((program & kGxGpuScanoutLinearProgram) != 0u) {
				defineLength += static_cast<size_t>(std::snprintf(
					defines + defineLength,
					sizeof(defines) - defineLength,
					"#define GX_GPU_SCANOUT_LINEAR 1\n"));
			}
			if (program >= kGxGpuScanoutDoubleAlphaProgramBase) {
				std::snprintf(
					defines + defineLength,
					sizeof(defines) - defineLength,
					"#define GX_GPU_SCANOUT_DOUBLE_ALPHA 1\n");
			}
			char label[64]{};
			std::snprintf(label, sizeof(label), "gx_gpu_scanout_%zu", program);
			gx.scanoutPrograms[program].id = gx.backend->buildProgramWithVertexShader(
				scanoutVertexShader, kGxGpuScanoutFragmentShader, label, defines, kGxGpuScanoutAttributeBindings);
			char fieldDefines[704]{};
			std::snprintf(fieldDefines, sizeof(fieldDefines), "%s%s", kGxGpuInterlacedFieldShaderDefine, defines);
			std::snprintf(label, sizeof(label), "gx_gpu_scanout_field_%zu", program);
			gx.scanoutFieldPrograms[program].id = gx.backend->buildProgramWithVertexShader(
				scanoutVertexShader, kGxGpuScanoutFragmentShader, label, fieldDefines, kGxGpuScanoutAttributeBindings);
		}
		char scanoutFieldShowDefines[sizeof(vramShaderDefines) + sizeof(kGxGpuScanoutFieldShowShaderDefines) - 1u]{};
		std::snprintf(scanoutFieldShowDefines, sizeof(scanoutFieldShowDefines), "%s%s",
			vramShaderDefines, kGxGpuScanoutFieldShowShaderDefines);
		gx.scanoutFieldShowProgram = gx.backend->buildProgramWithVertexShader(
			scanoutVertexShader,
			kGxGpuScanoutFragmentShader,
			"gx_gpu_scanout_field_show",
			scanoutFieldShowDefines,
			kGxGpuScanoutAttributeBindings);
		gx.readbackProgram = gx.backend->buildProgramWithVertexShader(
			scanoutVertexShader,
			kGxGpuReadbackFragmentShader,
			"gx_gpu_readback",
			vramShaderDefines,
			kGxGpuScanoutAttributeBindings);
		glDeleteShader(scanoutVertexShader);
	} catch (...) {
		glDeleteShader(scanoutVertexShader);
		throw;
	}

	// A render target, texture source and upload page all carry the same
	// sixteen bits. Only GP0 transfers and machine snapshots use GX bit order.
	initializeGxGpuTexture(gx, gx.vramTexture, GLES2_TEXTURE_UNIT_GX_SCANOUT, kGxGpuVramXAddressPeriod, gx.vramTextureRows, GL_RGBA, GL_UNSIGNED_SHORT_5_5_5_1);
	initializeGxGpuTexture(gx, gx.vramSampleTexture, GLES2_TEXTURE_UNIT_GX_SAMPLE, kGxGpuVramXAddressPeriod, gx.vramTextureRows, GL_RGBA, GL_UNSIGNED_SHORT_5_5_5_1);
	gx.cpuUploadTextureCount = backend.gxGpuDrawTargetMode() == GxGpuDrawTargetMode::FullVram ? 1u : gx.cpuUploadTextures.size();
	for (u32 i = 0u; i < gx.cpuUploadTextureCount; ++i)
		initializeGxGpuTexture(gx, gx.cpuUploadTextures[i], GLES2_TEXTURE_UNIT_GX_TRANSFER,
			kGxGpuVramXAddressPeriod, static_cast<i32>(GX_GPU_TRANSFER_MAX_HEIGHT), GL_RGBA, GL_UNSIGNED_SHORT_5_5_5_1);
	initializeGxGpuTexture(gx, gx.readbackTexture, GLES2_TEXTURE_UNIT_GX_SCANOUT, kGxGpuReadbackPackWidth, gx.vramTextureRows, GL_RGBA, GL_UNSIGNED_BYTE);

	glGenFramebuffers(1, &gx.vramFramebuffer);
	gx.backend->drawState.bindFramebuffer(gx.vramFramebuffer);
	glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, gx.vramTexture.id, 0);
	gx.backend->drawState.viewport(0, 0, kGxGpuVramXAddressPeriod, gx.vramTextureRows);
	glClearColor(0.0f, 0.0f, 0.0f, 0.0f);
	glClear(GL_COLOR_BUFFER_BIT);
	glGenFramebuffers(1, &gx.readbackFramebuffer);
	gx.backend->drawState.bindFramebuffer(gx.readbackFramebuffer);
	glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, gx.readbackTexture.id, 0);
	gx.scanoutFieldsTexture.width = 0;
	gx.scanoutFieldsTexture.height = 0;
	glGenTextures(1, &gx.scanoutFieldsTexture.id);
	gx.scanoutFieldsTexture.generation = gx.generation;
	gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SCANOUT_FIELDS);
	gx.backend->bindTexture2D(&gx.scanoutFieldsTexture);
	applyGLES2TextureParams(RGBA8_LINEAR_TEXTURE_PARAMS);
	glGenFramebuffers(1, &gx.scanoutFieldsFramebuffer);
	gx.backend->drawState.bindFramebuffer(gx.scanoutFieldsFramebuffer);
	glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, gx.scanoutFieldsTexture.id, 0);

	glGenBuffers(1, &gx.transferBuffer);
	glGenBuffers(1, &gx.solidBuffer);
	glGenBuffers(1, &gx.texturedBuffer);

	glGenBuffers(1, &gx.scanoutVertexBuffer);
	gx.backend->drawState.bindBuffer(GL_ARRAY_BUFFER, gx.scanoutVertexBuffer);
	glBufferData(GL_ARRAY_BUFFER, static_cast<GLsizeiptr>(kGxGpuScanoutVertices.size() * sizeof(f32)), kGxGpuScanoutVertices.data(), GL_STATIC_DRAW);
	gx.drawTargets.initialize(backend, backend.gxGpuDrawTargetMode(), gx.vramTexture, gx.vramFramebuffer,
		gx.vramSampleTexture, gx.scanoutVertexBuffer);

	auto& transfer = gx.transferProgram;
	transfer.sourceUniform = glGetUniformLocation(transfer.id, "u_source");
	transfer.checkMaskBitUniform = glGetUniformLocation(transfer.id, "u_checkMaskBit");
	transfer.setMaskBitUniform = glGetUniformLocation(transfer.id, "u_setMaskBit");
	transfer.targetOrigin = glGetUniformLocation(transfer.id, "u_targetOrigin");
	transfer.sourceScale = glGetUniformLocation(transfer.id, "u_sourceScale");
	gx.backend->drawState.useProgram(transfer.id);
	glUniform1i(glGetUniformLocation(transfer.id, "u_vram"), GLES2_TEXTURE_UNIT_GX_SAMPLE);
	for (size_t path = 0u; path < kGxGpuScanoutProgramCount; path += 1u) {
		GxGpuScanoutProgram& scanoutProgram = gx.scanoutPrograms[path];
		GxGpuScanoutProgram& scanoutFieldProgram = gx.scanoutFieldPrograms[path];
		const std::array<GxGpuScanoutProgram*, 2u> programs{&scanoutProgram, &scanoutFieldProgram};
		for (GxGpuScanoutProgram* program : programs) {
			program->circuitUniform = glGetUniformLocation(program->id, "u_circuit[0]");
			gx.backend->drawState.useProgram(program->id);
			program->vram.initialize(program->id);
		}
		scanoutFieldProgram.interlaceUniform = glGetUniformLocation(scanoutFieldProgram.id, "u_interlace");
	}
	gx.scanoutFieldShowInterlaceUniform = glGetUniformLocation(gx.scanoutFieldShowProgram, "u_interlace");
	gx.readbackParamsUniform = glGetUniformLocation(gx.readbackProgram, "u_readback");
	gx.backend->drawState.useProgram(gx.scanoutFieldShowProgram);
	glUniform1i(glGetUniformLocation(gx.scanoutFieldShowProgram, "u_vram"), GLES2_TEXTURE_UNIT_GX_SCANOUT_FIELDS);
	gx.backend->drawState.useProgram(gx.readbackProgram);
	gx.readbackVram.initialize(gx.readbackProgram);
	gx.backend->drawState.bindFramebuffer(0);
}

void shutdownGxGpu(OpenGLES2Backend& backend) {
	backend.drawState.invalidate();
	OpenGLES2GxGpuState& gx = *backend.m_gx_gpu;
	if (gx.generation == backend.contextGeneration()) {
		const std::array<GLuint, 7> textures{
			gx.vramTexture.id,
			gx.vramSampleTexture.id,
			gx.cpuUploadTextures[0].id,
			gx.cpuUploadTextures[1].id,
			gx.cpuUploadTextures[2].id,
			gx.readbackTexture.id,
			gx.scanoutFieldsTexture.id,
		};
		glDeleteTextures(static_cast<GLsizei>(textures.size()), textures.data());

		for (const auto& texture : gx.vramCheckpointTextures) glDeleteTextures(1, &texture.id);

		const std::array<GLuint, 4> framebuffers{
			gx.vramFramebuffer,
			gx.vramCheckpointFramebuffer,
			gx.readbackFramebuffer,
			gx.scanoutFieldsFramebuffer,
		};
		glDeleteFramebuffers(static_cast<GLsizei>(framebuffers.size()), framebuffers.data());

		const std::array<GLuint, 4> buffers{
			gx.transferBuffer,
			gx.solidBuffer,
			gx.texturedBuffer,
			gx.scanoutVertexBuffer,
		};
		glDeleteBuffers(static_cast<GLsizei>(buffers.size()), buffers.data());

		gx.drawTargets.shutdown();
		for (const auto& output : gx.opaqueWordPrograms) {
			for (const auto& program : output) glDeleteProgram(program.id);
		}
		const std::array<GLuint, 7> programs{
			gx.solidProgram.id,
			gx.hardwareSolidProgram.id,
			gx.texturedProgram.id,
			gx.hardwareTexturedProgram.id,
			gx.transferProgram.id,
			gx.scanoutFieldShowProgram,
			gx.readbackProgram,
		};
		for (GLuint program : programs) {
			glDeleteProgram(program);
		}
		for (size_t path = 0u; path < kGxGpuScanoutProgramCount; path += 1u) {
			glDeleteProgram(gx.scanoutPrograms[path].id);
			glDeleteProgram(gx.scanoutFieldPrograms[path].id);
		}
	}

	backend.m_gx_gpu.reset();
	backend.invalidateTextureBindingCache();
}

namespace {

void uploadGxGpuVramSnapshot(OpenGLES2GxGpuState& gx, std::span<const u8> snapshotBytes) {
	gx.drawTargets.replace(true);
	gxGpuPackRgb5A1(gx.pixelTransferScratch.data(), snapshotBytes.data(), gx.pixelTransferScratch.size());
	gx.backend->setRenderTarget(0, kGxGpuVramXAddressPeriod, gx.vramTextureRows);
	gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SCANOUT);
	gx.backend->bindTexture2D(&gx.vramTexture);
	glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, kGxGpuVramXAddressPeriod, gx.vramTextureRows, GL_RGBA,
		GL_UNSIGNED_SHORT_5_5_5_1, gx.pixelTransferScratch.data());
	std::copy(snapshotBytes.begin(), snapshotBytes.end(), gx.vramSnapshotScratch.begin());
}

void readGxGpuVram(OpenGLES2GxGpuState& gx, const GxGpuReadbackRequest& request, u8* pixels, size_t stride) {
	// Two GX words per RGBA8 pixel. Keep rows independent: no large linear
	// indices or divisions in a mediump fragment shader, even for full VRAM.
	const u32 packedWidth = (request.width + 1u) >> 1u;
	const u32 yMask = gxGpuVramYAddressMask(request.vramYAddressExtensionWord) & gx.vramTextureRowMask;
	gx.backend->setRenderTarget(gx.readbackFramebuffer, static_cast<i32>(packedWidth), static_cast<i32>(request.height));
	gx.backend->drawState.disable(GLES2Capability::ScissorTest);
	gx.backend->drawState.disable(GLES2Capability::DepthTest);
	gx.backend->drawState.depthMask(GL_FALSE);
	gx.backend->drawState.disable(GLES2Capability::CullFace);
	gx.backend->drawState.disable(GLES2Capability::Blend);
	gx.backend->drawState.disable(GLES2Capability::Dither);
	gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	gx.backend->drawState.useProgram(gx.readbackProgram);
	glUniform4i(gx.readbackParamsUniform, static_cast<GLint>(request.x), static_cast<GLint>(request.y & yMask),
		kGxGpuVramXAddressPeriod, static_cast<GLint>(yMask + 1u));
	gx.drawTargets.publishReadUniforms(gx.readbackVram);
	gx.drawTargets.bindReadTextures();
	gx.backend->drawState.bindBuffer(GL_ARRAY_BUFFER, gx.scanoutVertexBuffer);
	gx.backend->drawState.enableVertexAttribArray(kGxGpuScanoutPositionAttrib);
	gx.backend->drawState.vertexAttribPointer(kGxGpuScanoutPositionAttrib, 2, GL_FLOAT, GL_FALSE, kGxGpuScanoutVertexStride, nullptr);
	glDrawArrays(GL_TRIANGLES, 0, static_cast<GLsizei>(kGxGpuScanoutVertexCount));
	const size_t rowBytes = static_cast<size_t>(request.width) * sizeof(u16);
	const bool direct = stride == rowBytes && (request.width & 1u) == 0u;
	glPixelStorei(GL_PACK_ALIGNMENT, 4);
	glReadPixels(0, 0, static_cast<GLsizei>(packedWidth), static_cast<GLsizei>(request.height),
		GL_RGBA, GL_UNSIGNED_BYTE, direct ? pixels : reinterpret_cast<u8*>(gx.pixelTransferScratch.data()));
	if (!direct) {
		for (u32 row = 0; row < request.height; ++row) {
			std::memcpy(pixels + row * stride, gx.pixelTransferScratch.data() + row * packedWidth * 2u, rowBytes);
		}
	}
}

void completeGxGpuReadback(OpenGLES2GxGpuState& gx, size_t commandLimit, GxGpuReadbackPort& readback) {
	if (!readback.claimReadback(commandLimit)) return;
	const u32 token = readback.token();
	const GxGpuReadbackRequest request{readback.x(), readback.y(), readback.width(), readback.height(), readback.vramYAddressExtensionWord()};
	readGxGpuVram(gx, request, readback.pixelBytes(), request.width * sizeof(u16));
	readback.completeReadback(token);
}

template <bool Profile>
void uploadCpuToVramPayload(OpenGLES2GxGpuState& gx,
		u32 pixelCount,
		GLES2Texture& texture,
		GxCpuToVramUploadProfile* profile) {
	const auto* source = gx.pixelTransferScratch.data();
	const u32 fullRows = pixelCount >> 10u;
	const u32 lastRowWidth = pixelCount & (static_cast<u32>(kGxGpuVramXAddressPeriod) - 1u);
	gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_TRANSFER);
	gx.backend->bindTexture2D(&texture);
	if (fullRows != 0u) {
		glTexSubImage2D(
			GL_TEXTURE_2D,
			0,
			0,
			0,
			kGxGpuVramXAddressPeriod,
			static_cast<GLsizei>(fullRows),
			GL_RGBA,
			GL_UNSIGNED_SHORT_5_5_5_1,
			source);
		if constexpr (Profile) {
			profile->hostCalls += 1u;
			profile->hostBytes += static_cast<u64>(fullRows)
				* static_cast<u64>(kGxGpuVramXAddressPeriod)
				* kGxGpuCpuUploadBytesPerPixel;
		}
		source += static_cast<size_t>(fullRows) * kGxGpuVramXAddressPeriod;
	}
	if (lastRowWidth != 0u) {
		glTexSubImage2D(
			GL_TEXTURE_2D,
			0,
			0,
			static_cast<GLint>(fullRows),
			static_cast<GLsizei>(lastRowWidth),
			1,
			GL_RGBA,
			GL_UNSIGNED_SHORT_5_5_5_1,
			source);
		if constexpr (Profile) {
			profile->hostCalls += 1u;
			profile->hostBytes += static_cast<u64>(lastRowWidth) * kGxGpuCpuUploadBytesPerPixel;
		}
	}
}

void renderTransferCommands(OpenGLES2GxGpuState& gx, GLES2Texture& sourceTexture,
	i32 sourceTextureUnit, u32 maskBitModeWord);

template <bool Profile>
u32 executeCpuToVramUpload(OpenGLES2GxGpuState& gx,
	const GxGpuCommandStorage& commandBuffer,
	u32 commandIndex,
	GxCpuToVramUploadProfile* profile,
	GLES2Texture* preparedTexture = nullptr,
	u32 sourcePixelOffset = 0u) {
	const u32 wordStart = commandBuffer.commandWordStart[commandIndex];
	const u32 xyWord = commandBuffer.words[wordStart + 1u];
	const u32 sizeWord = commandBuffer.words[wordStart + 2u];
	const u32 vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const u32 x = gxGpuTransferX(xyWord);
	const u32 y = gxGpuTransferY(xyWord, vramYAddressExtensionWord);
	const u32 width = gxGpuTransferWidth(sizeWord);
	const u32 height = gxGpuTransferHeight(sizeWord);
	const u32 uploadedPixels = gxGpuTransferEmittedPixelCount(width, height, commandBuffer.commandWordCount[commandIndex]);
	const u32 maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	if (preparedTexture == nullptr) {
		gxGpuPackRgb5A1(gx.pixelTransferScratch.data(), commandBuffer.words.data() + wordStart + 3u, uploadedPixels);
		if (!gxGpuMaskBitCheckBeforeDraw(maskBitModeWord)
			&& !gxGpuMaskBitSetWhileDrawing(maskBitModeWord)
			&& uploadedPixels == width * height
			&& x + width <= static_cast<u32>(kGxGpuVramXAddressPeriod)
			&& y + height <= (gxGpuVramYAddressMask(vramYAddressExtensionWord) & gx.vramTextureRowMask) + 1u) {
			gx.backend->setRenderTarget(0, kGxGpuVramXAddressPeriod, gx.vramTextureRows);
			gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SCANOUT);
			gx.backend->bindTexture2D(&gx.vramTexture);
			if (height > 1u && (width & 1u) != 0u) {
				glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
			}
			glTexSubImage2D(
				GL_TEXTURE_2D,
				0,
				static_cast<GLint>(x),
				static_cast<GLint>(y),
				static_cast<GLsizei>(width),
				static_cast<GLsizei>(height),
				GL_RGBA,
				GL_UNSIGNED_SHORT_5_5_5_1,
				gx.pixelTransferScratch.data());
			if constexpr (Profile) {
				profile->hostCalls += 1u;
				profile->hostBytes += static_cast<u64>(uploadedPixels) * kGxGpuCpuUploadBytesPerPixel;
			}
			gx.drawTargets.markWritten({static_cast<i32>(x), static_cast<i32>(y),
				static_cast<i32>(x + width), static_cast<i32>(y + height)});
			return uploadedPixels;
		}
		preparedTexture = &gx.cpuUploadTextures[0];
		uploadCpuToVramPayload<Profile>(gx, uploadedPixels, *preparedTexture, profile);
	}
	const u32 fullRows = uploadedPixels / width;
	const u32 lastRowWidth = uploadedPixels % width;
	if (gxGpuMaskBitCheckBeforeDraw(maskBitModeWord)) {
		gx.drawTargets.synchronizeSourceLogical(x, y, width, fullRows, vramYAddressExtensionWord);
		if (lastRowWidth != 0u)
			gx.drawTargets.synchronizeSourceLogical(x, y + fullRows, lastRowWidth, 1u, vramYAddressExtensionWord);
	}
	gx.drawTargets.prepareUpload(gx.transfer, sourcePixelOffset, x, y, width, fullRows,
		lastRowWidth, vramYAddressExtensionWord);
	if (gx.transfer.vertexCount != 0)
		renderTransferCommands(gx, *preparedTexture, GLES2_TEXTURE_UNIT_GX_TRANSFER, maskBitModeWord);
	return uploadedPixels;
}

// Publish every source page before executing any command in this interval.
// Only immutable payload preparation moves: transfer draws, mask tests,
// destination resolves and all dependent primitives still execute in GP0 order.
// The existing texture ring also rotates between intervals; this does not claim
// that an earlier interval has finished on a GLES2 GPU without fences.
template <bool Profile>
void prepareGxGpuCpuUploads(OpenGLES2GxGpuState& gx, const GxGpuCommandStorage& commands, size_t commandLimit) {
	u32 first = gx.processedCommandCount;
	while (first < commandLimit && commands.commandKind[first] != GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) ++first;
	if (first == commandLimit) return;
	std::chrono::steady_clock::time_point start;
	if constexpr (Profile) start = std::chrono::steady_clock::now();
	u32 pageIndex = 0u, totalPixels = 0u;
	auto& pages = gx.cpuUploadGeneration.pages;
	pages[pageIndex].textureIndex = gx.nextCpuUploadTexture;
	if constexpr (Profile) pages[pageIndex].profile = {};
	for (u32 index = first; index < commandLimit; ++index) {
		if (commands.commandKind[index] != GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) continue;
		const u32 wordStart = commands.commandWordStart[index];
		const u32 sizeWord = commands.words[wordStart + 2u];
		const u32 pixels = gxGpuTransferEmittedPixelCount(gxGpuTransferWidth(sizeWord), gxGpuTransferHeight(sizeWord),
			commands.commandWordCount[index]);
		if (pixels > GX_GPU_TRANSFER_MAX_PIXEL_COUNT - totalPixels) {
			auto& page = pages[pageIndex];
			uploadCpuToVramPayload<Profile>(gx, totalPixels,
				gx.cpuUploadTextures[page.textureIndex], &page.profile);
			if constexpr (Profile) {
				const auto now = std::chrono::steady_clock::now();
				page.cpuNanoseconds = static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(now - start).count());
				start = now;
			}
			const u32 nextTexture = page.textureIndex + 1u;
			++pageIndex;
			pages[pageIndex].textureIndex = nextTexture == gx.cpuUploadTextureCount ? 0u : nextTexture;
			if constexpr (Profile) pages[pageIndex].profile = {};
			totalPixels = 0u;
		}
		gx.cpuUploadGeneration.commands[index] = {pageIndex, totalPixels};
		gxGpuPackRgb5A1(gx.pixelTransferScratch.data() + totalPixels, commands.words.data() + wordStart + 3u, pixels);
		totalPixels += pixels;
	}
	auto& page = pages[pageIndex];
	uploadCpuToVramPayload<Profile>(gx, totalPixels,
		gx.cpuUploadTextures[page.textureIndex], &page.profile);
	if constexpr (Profile) page.cpuNanoseconds = static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
		std::chrono::steady_clock::now() - start).count());
	gx.nextCpuUploadTexture = page.textureIndex + 1u;
	if (gx.nextCpuUploadTexture == gx.cpuUploadTextureCount) gx.nextCpuUploadTexture = 0u;
}

void uploadCpuToVram(OpenGLES2GxGpuState& gx, const GxGpuCommandStorage& commandBuffer, u32 commandIndex) {
	GLES2Texture* preparedTexture = nullptr;
	u32 pixelOffset = 0u;
	GxGpuCpuUploadGeneration::Page* page = nullptr;
	if (gx.drawTargets.enabled()) {
		const auto& span = gx.cpuUploadGeneration.commands[commandIndex];
		page = &gx.cpuUploadGeneration.pages[span.pageIndex];
		preparedTexture = &gx.cpuUploadTextures[page->textureIndex];
		pixelOffset = span.pixelOffset;
	}
	auto* frame = gx.backend->gxUploadProfile();
	if (frame == nullptr) {
		executeCpuToVramUpload<false>(gx, commandBuffer, commandIndex, nullptr, preparedTexture, pixelOffset);
		return;
	}
	GxCpuToVramUploadProfile profile{};
	u64 preparationNanoseconds = 0u;
	if (page != nullptr && pixelOffset == 0u) {
		// Attribute preparation exactly once, to the page's first logical upload.
		profile = page->profile;
		preparationNanoseconds = page->cpuNanoseconds;
	}
	const auto start = std::chrono::steady_clock::now();
	const u32 uploadedPixels = executeCpuToVramUpload<true>(gx, commandBuffer, commandIndex, &profile,
		preparedTexture, pixelOffset);
	const u64 elapsedNanoseconds = preparationNanoseconds + static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
		std::chrono::steady_clock::now() - start).count());
	frame->recordCpuToVram(
		static_cast<u64>(uploadedPixels) * sizeof(u16),
		profile.hostCalls,
		profile.hostBytes,
		elapsedNanoseconds);
}

void copyVramToVramArea(OpenGLES2GxGpuState& gx,
	u32 sourceX,
	u32 sourceY,
	u32 targetX,
	u32 targetY,
	u32 width,
	u32 height,
	u32 maskBitModeWord,
	u32 vramYAddressExtensionWord) {
	gx.drawTargets.synchronizeSourceLogical(sourceX, sourceY, width, height, vramYAddressExtensionWord);
	if (gxGpuMaskBitCheckBeforeDraw(maskBitModeWord)) {
		gx.drawTargets.synchronizeSourceLogical(targetX, targetY, width, height, vramYAddressExtensionWord);
	}
	gx.drawTargets.prepareCopy(gx.transfer, sourceX, sourceY, targetX, targetY,
		width, height, vramYAddressExtensionWord);
	renderTransferCommands(gx, gx.vramSampleTexture, GLES2_TEXTURE_UNIT_GX_SAMPLE, maskBitModeWord);
}

void copyVramToVram(OpenGLES2GxGpuState& gx, const GxGpuCommandStorage& commandBuffer, u32 commandIndex) {
	const u32 wordStart = commandBuffer.commandWordStart[commandIndex];
	const u32 sourceWord = commandBuffer.words[wordStart + 1u];
	const u32 targetWord = commandBuffer.words[wordStart + 2u];
	const u32 sizeWord = commandBuffer.words[wordStart + 3u];
	const u32 vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const u32 sourceX = gxGpuTransferX(sourceWord);
	const u32 sourceY = gxGpuTransferY(sourceWord, vramYAddressExtensionWord);
	const u32 targetX = gxGpuTransferX(targetWord);
	const u32 targetY = gxGpuTransferY(targetWord, vramYAddressExtensionWord);
	const u32 width = gxGpuTransferWidth(sizeWord);
	const u32 height = gxGpuTransferHeight(sizeWord);
	const u32 maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	if (gxGpuVramCopyNeedsChunking(
		sourceX,
		sourceY,
		targetX,
		targetY,
		width,
		height,
		vramYAddressExtensionWord,
		gx.vramTextureRowMask
	)) {
		const u32 chunkHeight = gxGpuVramCopyChunkHeight(
			sourceY,
			targetY,
			height,
			vramYAddressExtensionWord,
			gx.vramTextureRowMask);
		for (u32 chunkTargetY = targetY; chunkTargetY < targetY + height; chunkTargetY += chunkHeight) {
			const u32 chunkSourceY = sourceY + (chunkTargetY - targetY);
			const u32 remainingHeight = targetY + height - chunkTargetY;
			const u32 currentChunkHeight = chunkHeight < remainingHeight ? chunkHeight : remainingHeight;
			copyVramToVramArea(gx, sourceX, chunkSourceY, targetX, chunkTargetY, width, currentChunkHeight, maskBitModeWord, vramYAddressExtensionWord);
		}
		return;
	}
	copyVramToVramArea(gx, sourceX, sourceY, targetX, targetY, width, height, maskBitModeWord, vramYAddressExtensionWord);
}

void writeTransferUniforms(GxGpuTransferProgram& program, i32 sourceTextureUnit, const GLES2Texture& source, u32 maskBitModeWord) {
	if (program.sourceTextureUnit != sourceTextureUnit) {
		glUniform1i(program.sourceUniform, sourceTextureUnit);
		glUniform2f(program.sourceScale, 1.0f / source.width, 1.0f / source.height);
		program.sourceTextureUnit = sourceTextureUnit;
	}
	if (!program.maskBitModeValid || program.maskBitModeWord != maskBitModeWord) {
		glUniform1i(program.checkMaskBitUniform, gxGpuMaskBitCheckBeforeDraw(maskBitModeWord) ? 1 : 0);
		glUniform1i(program.setMaskBitUniform, gxGpuMaskBitSetWhileDrawing(maskBitModeWord) ? 1 : 0);
		program.maskBitModeWord = maskBitModeWord;
		program.maskBitModeValid = true;
	}
}

void renderTransferCommands(OpenGLES2GxGpuState& gx, GLES2Texture& sourceTexture,
	i32 sourceTextureUnit, u32 maskBitModeWord) {
	using Vertex = GxGpuDrawTargets::Transfer::Vertex;
	const auto& transfer = gx.transfer;
	const GLsizeiptr vertexByteCount = static_cast<GLsizeiptr>(transfer.vertexCount * sizeof(Vertex));
	auto& state = gx.backend->drawState;
	state.bindBuffer(GL_ARRAY_BUFFER, gx.transferBuffer);
	glBufferData(GL_ARRAY_BUFFER, vertexByteCount, transfer.vertices.data(), GL_STREAM_DRAW);
	auto& program = gx.transferProgram;
	state.useProgram(program.id);
	state.disable(GLES2Capability::DepthTest);
	state.depthMask(GL_FALSE);
	state.disable(GLES2Capability::CullFace);
	state.disable(GLES2Capability::Blend);
	state.disable(GLES2Capability::ScissorTest);
	writeTransferUniforms(program, sourceTextureUnit, sourceTexture, maskBitModeWord);
	gx.backend->setActiveTextureUnit(sourceTextureUnit);
	gx.backend->bindTexture2D(&sourceTexture);
	if (sourceTextureUnit != GLES2_TEXTURE_UNIT_GX_SAMPLE) {
		gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SAMPLE);
		gx.backend->bindTexture2D(&gx.vramSampleTexture);
	}
	state.enableVertexAttribArray(kGxGpuTransferPositionAttrib);
	state.vertexAttribPointer(kGxGpuTransferPositionAttrib, 2, GL_UNSIGNED_SHORT, GL_FALSE,
		sizeof(Vertex), nullptr);
	state.enableVertexAttribArray(kGxGpuTransferSourceAttrib);
	state.vertexAttribPointer(kGxGpuTransferSourceAttrib, 2, GL_UNSIGNED_SHORT, GL_FALSE,
		sizeof(Vertex), reinterpret_cast<const void*>(offsetof(Vertex, u)));
	for (size_t i = 0; i < transfer.drawCount; ++i) {
		const auto& draw = transfer.draws[i];
		state.bindFramebuffer(draw.framebuffer);
		state.viewport(-draw.left, -draw.top, kGxGpuVramXAddressPeriod, gx.vramTextureRows);
		if (gx.drawTargets.enabled())
			glUniform2f(program.targetOrigin, static_cast<f32>(draw.left), static_cast<f32>(draw.top));
		glDrawArrays(GL_TRIANGLES, draw.first, draw.count);
	}
}

void drawPrimitiveBatch(OpenGLES2GxGpuState& gx, const GxGpuPrimitiveBatch& batch) {
	const auto& state = batch.state;
	const bool textured = state.material != GxGpuMaterial::Solid;
	auto& program = !textured ? (state.hardwareBlend ? gx.hardwareSolidProgram : gx.solidProgram)
		: state.material == GxGpuMaterial::Textured ? (state.hardwareBlend ? gx.hardwareTexturedProgram : gx.texturedProgram)
		: gx.opaqueWordPrograms[state.material == GxGpuMaterial::ZeroGain][state.textureMode];
	const bool barrier = gx.textureBarrier && !state.hardwareBlend && (state.blend || gxGpuMaskBitCheckBeforeDraw(state.maskBitMode));
	const auto& rect = batch.bounds;
	const auto bounds = std::span{gx.geometry.bounds}.subspan(batch.firstPrimitive, batch.primitiveCount);
	const i32 firstBand = rect.top & ~gx.vramTextureRowMask;
	auto& draw = gx.backend->drawState;
	for (i32 band = firstBand; band < rect.bottom; band += gx.vramTextureRows) {
		const GxGpuVramCopyRect physical{rect.left, std::max(rect.top, band) - band,
			rect.right, std::min(rect.bottom, band + gx.vramTextureRows) - band};
		gx.drawTargets.select(physical);
		gx.drawTargets.bind(band);
		draw.disable(GLES2Capability::DepthTest);
		draw.depthMask(GL_FALSE);
		draw.disable(GLES2Capability::CullFace);
		draw.disable(GLES2Capability::Blend);
		const auto& target = gx.drawTargets.bounds();
		program.bind(*gx.backend, state, target, textured ? gx.texturedBuffer : gx.solidBuffer);
		if (textured || (!gx.framebufferFetch && !gx.textureBarrier)) {
			gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SAMPLE);
			gx.backend->bindTexture2D(&gx.vramSampleTexture);
		}
		if (gx.textureBarrier) {
			gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_DESTINATION);
			gx.backend->bindTexture2D(barrier ? &gx.drawTargets.color() : &gx.vramSampleTexture);
		}
		draw.enable(GLES2Capability::ScissorTest);
		if (gx.vramTextureRows != kGxGpuVramYAddressPeriod) glUniform1i(program.logicalYBase, band);
		draw.scissor(physical.left - target.left, physical.top - target.top,
			physical.right - physical.left, physical.bottom - physical.top);
		if (barrier) gx.backend->textureBarrier();
		if (state.hardwareBlend) {
			if (textured) {
				glUniform1i(program.blendClass, 0);
				glDrawArrays(GL_TRIANGLES, batch.firstVertex, batch.vertexCount);
				glUniform1i(program.blendClass, 1);
			}
			gx.drawTargets.bindHardwareBlend(state.blendMode);
		}
		glDrawArrays(GL_TRIANGLES, batch.firstVertex, batch.vertexCount);
		for (const auto& primitive : bounds) {
			const GxGpuVramCopyRect damage{primitive.left, std::max(primitive.top, band) - band,
				primitive.right, std::min(primitive.bottom, band + gx.vramTextureRows) - band};
			if (damage.top < damage.bottom) gx.drawTargets.markDrawn(damage);
		}
	}
}

// A dependency ends at the next read-after-write or transfer, not at a
// material switch. Publish all independent sampler demands together before
// binding the first target; do not interrupt a tile pass for each sprite.
u32 synchronizePrimitiveInputs(OpenGLES2GxGpuState& gx, u32 first) {
	const auto& geometry = gx.geometry;
	bool reads = false;
	u32 next = first;
	do {
		const auto& batch = geometry.batches[next++];
		const auto& state = batch.state;
		const bool destination = !gx.framebufferFetch && !gx.textureBarrier && !state.hardwareBlend
			&& (state.blend || gxGpuMaskBitCheckBeforeDraw(state.maskBitMode));
		if (destination) {
			reads = true;
			for (const auto& bounds : std::span{geometry.bounds}.subspan(batch.firstPrimitive, batch.primitiveCount))
				gx.inputReads.markLogical(bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top,
					state.yAddressWord, gx.vramTextureRowMask);
		}
		if (state.material != GxGpuMaterial::Solid) {
			reads = true;
			for (const auto& read : std::span{geometry.reads}.subspan(batch.firstPrimitive, batch.primitiveCount)) {
				gx.inputReads.markLogical(read.x, read.y, read.width, read.height, state.yAddressWord, gx.vramTextureRowMask);
				if (read.clutWidth) gx.inputReads.markLogical(read.clutX, read.clutY, read.clutWidth, 1u,
					state.yAddressWord, gx.vramTextureRowMask);
			}
		}
	} while (next < geometry.batchCount && geometry.batches[next].state.material != GxGpuMaterial::Transfer &&
		!geometry.batches[next].readBarrier);
	if (reads) gx.inputReads.consume(0, 0, kGxGpuVramXAddressPeriod, gx.vramTextureRows,
		[&](i32 left, i32 top, i32 right, i32 bottom) { gx.drawTargets.synchronizeSource({left, top, right, bottom}); });
	return next;
}

void executeNewGxGpuCommands(OpenGLES2GxGpuState& gx, const GxGpuCommandStorage& commandBuffer, size_t commandLimit) {
	if (gx.drawTargets.enabled()) {
		if (gx.backend->profilesGxUploads()) prepareGxGpuCpuUploads<true>(gx, commandBuffer, commandLimit);
		else prepareGxGpuCpuUploads<false>(gx, commandBuffer, commandLimit);
	}
	auto& geometry = gx.geometry;
	geometry.commandIndex = gx.processedCommandCount;
	geometry.segment = 1u;
	while (geometry.commandIndex < commandLimit) {
		geometry.build(commandBuffer, commandLimit, gx.vramTextureRowMask, gx.drawTargets.hardwareBlending());
		if (geometry.solidCount) {
			gx.backend->drawState.bindBuffer(GL_ARRAY_BUFFER, gx.solidBuffer);
			glBufferData(GL_ARRAY_BUFFER, sizeof(GxGpuSolidVertex) * geometry.solidCount, geometry.solid.data(), GL_STREAM_DRAW);
		}
		if (geometry.texturedCount) {
			gx.backend->drawState.bindBuffer(GL_ARRAY_BUFFER, gx.texturedBuffer);
			glBufferData(GL_ARRAY_BUFFER, sizeof(GxGpuTexturedVertex) * geometry.texturedCount, geometry.textured.data(), GL_STREAM_DRAW);
		}
		for (u32 i = 0u; i < geometry.batchCount;) {
			const auto& batch = geometry.batches[i];
			if (batch.state.material == GxGpuMaterial::Transfer) {
				const u32 index = batch.transferIndex;
				if (commandBuffer.commandKind[index] == GX_GPU_COMMAND_COPY_VRAM_TO_VRAM)
					copyVramToVram(gx, commandBuffer, index);
				else
					uploadCpuToVram(gx, commandBuffer, index);
				++i;
			} else {
				const u32 end = synchronizePrimitiveInputs(gx, i);
				while (i < end) drawPrimitiveBatch(gx, geometry.batches[i++]);
			}
		}
	}
	gx.processedCommandCount = commandLimit;
}

void writeGxGpuScanoutCircuitUniforms(
	std::array<GLint, 16u>& words,
	const GxGpuPcrtcScanout& scanout,
	const GxGpuPcrtcCircuit& circuit) {
	words[0u] = static_cast<GLint>(circuit.framebufferX);
	words[1u] = static_cast<GLint>(circuit.framebufferY);
	words[2u] = static_cast<GLint>(circuit.displayX);
	words[3u] = static_cast<GLint>(circuit.displayY);
	words[4u] = static_cast<GLint>(circuit.fieldSourceDivisionMultiplierY);
	words[5u] = static_cast<GLint>(circuit.sourcePhaseX);
	words[6u] = static_cast<GLint>(circuit.fieldSourcePhase);
	words[7u] = static_cast<GLint>(circuit.sourceStepX);
	words[8u] = static_cast<GLint>(circuit.fieldSourceStride);
	words[9u] = static_cast<GLint>(circuit.sourceDivisionMultiplierX);
	words[10u] = static_cast<GLint>(scanout.outputHeight);
	words[11u] = static_cast<GLint>(circuit.fieldDisplayY);
	words[12u] = static_cast<GLint>(circuit.linearFieldSourceY);
	words[13u] = static_cast<GLint>(circuit.linearFieldSourceRowStep);
	const u32 linearBase = circuit.linearFieldSourceY * GX_GPU_VRAM_X_ADDRESS_PERIOD + circuit.framebufferX;
	words[14u] = static_cast<GLint>(linearBase & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u));
	words[15u] = static_cast<GLint>((linearBase >> 10u) & ((GX_GPU_VRAM_ADDRESS_WORD_COUNT - 1u) >> 10u));
}

void prepareGxGpuScanoutState(OpenGLES2GxGpuState& gx, const GxGpuPcrtcScanout& scanout) {
	const i32 field = scanout.interlaced ? static_cast<i32>(scanout.field) : -1;
	if (!gx.scanoutCircuitWordsValid
		|| gx.scanoutCircuitWordRevision != scanout.revision
		|| gx.scanoutCircuitWordField != field) {
		writeGxGpuScanoutCircuitUniforms(gx.scanoutCircuitWords[0u], scanout, scanout.circuits[0u]);
		writeGxGpuScanoutCircuitUniforms(gx.scanoutCircuitWords[1u], scanout, scanout.circuits[1u]);
		gx.scanoutCircuitWordRevision = scanout.revision;
		gx.scanoutCircuitWordField = field;
		gx.scanoutCircuitWordsValid = true;
	}
	if (!gx.scanoutFixedStateValid || gx.scanoutFixedStateRevision != scanout.revision) {
		gx.scanoutBackgroundRed = static_cast<GLfloat>(scanout.backgroundColor & 0xffu) / 255.0f;
		gx.scanoutBackgroundGreen = static_cast<GLfloat>((scanout.backgroundColor >> 8u) & 0xffu) / 255.0f;
		gx.scanoutBackgroundBlue = static_cast<GLfloat>((scanout.backgroundColor >> 16u) & 0xffu) / 255.0f;
		gx.scanoutBlendAlpha = static_cast<GLfloat>(scanout.blendAlpha) / 255.0f;
		gx.scanoutFixedStateRevision = scanout.revision;
		gx.scanoutFixedStateValid = true;
	}
}

void publishGxGpuScanoutCircuitUniforms(OpenGLES2GxGpuState& gx,
	const GxGpuPcrtcScanout& scanout,
	u32 circuitIndex,
	GxGpuScanoutProgram& program,
	bool fieldProgram) {
	if (program.circuit != static_cast<i8>(circuitIndex)
		|| program.circuitRevision != scanout.revision
		|| (fieldProgram && program.circuitField != static_cast<i8>(scanout.field))) {
		glUniform4iv(
			program.circuitUniform,
			static_cast<GLsizei>(kGxGpuScanoutCircuitUniformVectorCount),
			gx.scanoutCircuitWords[circuitIndex].data());
		program.circuitRevision = scanout.revision;
		program.circuit = static_cast<i8>(circuitIndex);
		program.circuitField = static_cast<i8>(scanout.field);
	}
	if (fieldProgram
		&& (program.interlaceRevision != scanout.revision
			|| program.interlaceField != static_cast<i8>(scanout.field))) {
		glUniform4i(
			program.interlaceUniform,
			static_cast<GLint>(scanout.fieldHeight),
			static_cast<GLint>(scanout.outputHeight),
			static_cast<GLint>(scanout.field),
			static_cast<GLint>(scanout.fieldOffset));
		program.interlaceRevision = scanout.revision;
		program.interlaceField = static_cast<i8>(scanout.field);
	}
}

void drawGxGpuScanoutPass(OpenGLES2GxGpuState& gx,
	const GxGpuPcrtcScanout& scanout,
	u32 circuitIndex,
	u32 drawPath,
	bool fieldProgram,
	GLuint& boundProgram) {
	const GxGpuPcrtcCircuit& circuit = scanout.circuits[circuitIndex];
	size_t programIndex = circuit.linearSampling ? kGxGpuScanoutLinearProgram : 0u;
	if (drawPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB) {
		programIndex += kGxGpuScanoutDoubleAlphaProgramBase;
	}
	GxGpuScanoutProgram& program = fieldProgram
		? gx.scanoutFieldPrograms[programIndex]
		: gx.scanoutPrograms[programIndex];
	if (boundProgram != program.id) {
		gx.backend->drawState.useProgram(program.id);
		boundProgram = program.id;
	}
	publishGxGpuScanoutCircuitUniforms(gx, scanout, circuitIndex, program, fieldProgram);
	gx.drawTargets.publishReadUniforms(program.vram);
	if (drawPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGB) {
		gx.backend->drawState.disable(GLES2Capability::Blend);
		gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_FALSE);
	} else if (drawPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA) {
		gx.backend->drawState.disable(GLES2Capability::Blend);
		gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	} else if (drawPath == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA) {
		gx.backend->drawState.disable(GLES2Capability::Blend);
		gx.backend->drawState.colorMask(GL_FALSE, GL_FALSE, GL_FALSE, GL_TRUE);
	} else if (drawPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB) {
		gx.backend->drawState.enable(GLES2Capability::Blend);
		gx.backend->drawState.blendFuncSeparate(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA, GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
		gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_FALSE);
	} else if (drawPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB) {
		gx.backend->drawState.enable(GLES2Capability::Blend);
		gx.backend->drawState.blendColor(0.0f, 0.0f, 0.0f, gx.scanoutBlendAlpha);
		gx.backend->drawState.blendFuncSeparate(GL_CONSTANT_ALPHA, GL_ONE_MINUS_CONSTANT_ALPHA, GL_CONSTANT_ALPHA, GL_ONE_MINUS_CONSTANT_ALPHA);
		gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_FALSE);
	} else if (drawPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA) {
		gx.backend->drawState.enable(GLES2Capability::Blend);
		gx.backend->drawState.blendColor(0.0f, 0.0f, 0.0f, gx.scanoutBlendAlpha);
		gx.backend->drawState.blendFuncSeparate(GL_CONSTANT_ALPHA, GL_ONE_MINUS_CONSTANT_ALPHA, GL_ONE, GL_ZERO);
		gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	}
	glDrawArrays(GL_TRIANGLES, 0, static_cast<GLsizei>(kGxGpuScanoutVertexCount));
}

void drawGxGpuScanoutCircuit(OpenGLES2GxGpuState& gx,
	const GxGpuPcrtcScanout& scanout,
	u32 circuitIndex,
	u32 drawPath,
	bool fieldProgram,
	GLuint& boundProgram) {
	if (drawPath == GX_GPU_PCRTC_SCANOUT_DRAW_NONE) return;
	const GxGpuPcrtcCircuit& circuit = scanout.circuits[circuitIndex];
	if (fieldProgram) {
		gx.backend->drawState.scissor(
			static_cast<GLint>(circuit.displayX),
			static_cast<GLint>(scanout.fieldOffset)
				+ static_cast<GLint>(scanout.fieldHeight)
				- static_cast<GLint>(circuit.fieldDisplayLineStart)
				- static_cast<GLint>(circuit.fieldDisplayLineCount),
			static_cast<GLsizei>(circuit.displayWidth),
			static_cast<GLsizei>(circuit.fieldDisplayLineCount));
	} else {
		gx.backend->drawState.scissor(
			static_cast<GLint>(circuit.displayX),
			static_cast<GLint>(scanout.outputHeight - circuit.displayBottom),
			static_cast<GLsizei>(circuit.displayWidth),
			static_cast<GLsizei>(circuit.displayHeight));
	}
	if (drawPath == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA) {
		drawGxGpuScanoutPass(gx, scanout, circuitIndex, GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB, fieldProgram, boundProgram);
		drawGxGpuScanoutPass(gx, scanout, circuitIndex, GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA, fieldProgram, boundProgram);
		return;
	}
	drawGxGpuScanoutPass(gx, scanout, circuitIndex, drawPath, fieldProgram, boundProgram);
}

void prepareGxGpuScanoutDraw(OpenGLES2GxGpuState& gx) {
	gx.backend->drawState.disable(GLES2Capability::ScissorTest);
	gx.backend->drawState.disable(GLES2Capability::DepthTest);
	gx.backend->drawState.depthMask(GL_FALSE);
	gx.backend->drawState.disable(GLES2Capability::CullFace);
	gx.backend->drawState.disable(GLES2Capability::Blend);
	if (gx.drawTargets.hardwareBlending()) gx.backend->drawState.blendEquationSeparate(GL_FUNC_ADD, GL_FUNC_ADD);
	gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	gx.drawTargets.bindReadTextures();
	gx.backend->drawState.bindBuffer(GL_ARRAY_BUFFER, gx.scanoutVertexBuffer);
	gx.backend->drawState.enableVertexAttribArray(kGxGpuScanoutPositionAttrib);
	gx.backend->drawState.vertexAttribPointer(kGxGpuScanoutPositionAttrib, 2, GL_FLOAT, GL_FALSE, kGxGpuScanoutVertexStride, nullptr);
}

void scanoutProgressiveGxGpuVram(OpenGLES2GxGpuState& gx,
	GLuint frameFbo,
	const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout,
	GLuint& boundProgram
) {
	gx.backend->setRenderTarget(frameFbo, state.width, state.height);
	prepareGxGpuScanoutDraw(gx);
	if (scanout.backgroundRequired != 0u) {
		glClearColor(gx.scanoutBackgroundRed, gx.scanoutBackgroundGreen, gx.scanoutBackgroundBlue, 0.0f);
		glClear(GL_COLOR_BUFFER_BIT);
	}
	gx.backend->drawState.enable(GLES2Capability::ScissorTest);
	drawGxGpuScanoutCircuit(gx, scanout, 1u, scanout.circuit2OutputPath, false, boundProgram);
	drawGxGpuScanoutCircuit(gx, scanout, 0u, scanout.circuit1OutputPath, false, boundProgram);
	gx.backend->drawState.disable(GLES2Capability::ScissorTest);
	gx.backend->drawState.disable(GLES2Capability::Blend);
	gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
}

void scanoutInterlacedGxGpuVram(OpenGLES2GxGpuState& gx,
	GLuint frameFbo,
	const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout,
	GLuint& boundProgram
) {
	const i32 width = state.width;
	const i32 height = state.height;
	const i32 fieldHeight = static_cast<i32>(scanout.fieldHeight);
	const i32 fieldOffset = static_cast<i32>(scanout.fieldOffset);
	if (gx.scanoutFieldsTexture.width != width || gx.scanoutFieldsTexture.height != height) {
		gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SCANOUT_FIELDS);
		gx.backend->bindTexture2D(&gx.scanoutFieldsTexture);
		glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, width, height, 0, GL_RGBA, GL_UNSIGNED_BYTE, nullptr);
		gx.scanoutFieldsTexture.width = width;
		gx.scanoutFieldsTexture.height = height;
	}

	gx.backend->setRenderTarget(gx.scanoutFieldsFramebuffer, width, height);
	gx.backend->drawState.viewport(0, fieldOffset, width, fieldHeight);
	prepareGxGpuScanoutDraw(gx);
	gx.backend->drawState.enable(GLES2Capability::ScissorTest);
	if (scanout.backgroundRequired != 0u) {
		glClearColor(gx.scanoutBackgroundRed, gx.scanoutBackgroundGreen, gx.scanoutBackgroundBlue, 0.0f);
		gx.backend->drawState.scissor(0, fieldOffset, width, fieldHeight);
		glClear(GL_COLOR_BUFFER_BIT);
	}
	drawGxGpuScanoutCircuit(gx, scanout, 1u, scanout.circuit2OutputPath, true, boundProgram);
	drawGxGpuScanoutCircuit(gx, scanout, 0u, scanout.circuit1OutputPath, true, boundProgram);

	// Every row of the field is shown twice: on its own output row and on the one under it.
	gx.backend->setRenderTarget(frameFbo, width, height);
	gx.backend->drawState.disable(GLES2Capability::ScissorTest);
	gx.backend->drawState.disable(GLES2Capability::Blend);
	gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	gx.backend->drawState.useProgram(gx.scanoutFieldShowProgram);
	glUniform4i(
		gx.scanoutFieldShowInterlaceUniform,
		fieldOffset + fieldHeight - 1,
		height,
		width,
		static_cast<GLint>(scanout.field));
	gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SCANOUT_FIELDS);
	gx.backend->bindTexture2D(&gx.scanoutFieldsTexture);
	glDrawArrays(GL_TRIANGLES, 0, static_cast<GLsizei>(kGxGpuScanoutVertexCount));
}

void scanoutGxGpuVram(OpenGLES2GxGpuState& gx,
	GLuint frameFbo,
	const GxGpuPipelineState& state,
	const GxGpuPresentation& output
) {
	const GxGpuPcrtcScanout& scanout = output.pcrtcScanout;
	prepareGxGpuScanoutState(gx, scanout);
	GLuint boundProgram = 0u;
	if (scanout.interlaced) {
		scanoutInterlacedGxGpuVram(gx, frameFbo, state, scanout, boundProgram);
		return;
	}
	scanoutProgressiveGxGpuVram(gx, frameFbo, state, scanout, boundProgram);
}

void replaceGxGpuVramSnapshot(OpenGLES2GxGpuState& gx, std::span<const u8> bytes, u64 serial) {
	if (!gx.vramSnapshotValid || gx.vramSnapshotSerial != serial) {
		uploadGxGpuVramSnapshot(gx, bytes);
		gx.processedCommandCount = 0u;
		gx.vramSnapshotSerial = serial;
		gx.vramSnapshotValid = true;
	}
}

void executeGxGpuCommandPrefix(OpenGLES2GxGpuState& gx, const GxGpuCommandStorage& commands, size_t commandLimit) {
	// Drains/readbacks can run before beginFrame, after the frontend used the
	// context. These are GX invariants, independent of the selected primitive.
	gx.backend->drawState.disable(GLES2Capability::Dither);
	gx.backend->drawState.disable(GLES2Capability::StencilTest);
	gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	if (gx.processedCommandSerial != commands.serial) {
		gx.processedCommandCount = 0u;
		gx.processedCommandSerial = commands.serial;
	}
	executeNewGxGpuCommands(gx, commands, commandLimit);
}

void executeGxGpuVramCommands(OpenGLES2GxGpuState& gx, const GxGpuCommandStorage& commandBuffer, GxGpuReadbackPort& readback, std::span<const u8> snapshotBytes, u64 snapshotSerial, size_t commandLimit) {
	replaceGxGpuVramSnapshot(gx, snapshotBytes, snapshotSerial);
	executeGxGpuCommandPrefix(gx, commandBuffer, commandLimit);
	completeGxGpuReadback(gx, commandLimit, readback);
}

} // namespace

void executeGxGpuPass(
	GPUBackend* backend,
	VideoPresenter*,
	void* fbo,
	RenderPassStateStorage& stateStorage,
	void*,
	const GxGpuPresentation& output
) {
	auto& gles = *static_cast<OpenGLES2Backend*>(backend);
	OpenGLES2GxGpuState& gx = *gles.m_gx_gpu;
	scanoutGxGpuVram(gx, gles.framebufferName(fbo), stateStorage.gxGpu, output);
}

void OpenGLES2Backend::executeGxGpuPresentation(const GxGpuDeviceOutput& output) {
	invalidateContextState();
	executeGxGpuVramCommands(*m_gx_gpu, output.commandBuffer, output.readbackPort,
		output.vramSnapshotBytes, output.vramSnapshotSerial, output.commandBuffer.presentCommandCount);
}

void OpenGLES2Backend::executeGxGpuCommands(const GxGpuCommandStorage& commands) {
	executeGxGpuCommandPrefix(*m_gx_gpu, commands, commands.commandCount);
}

void OpenGLES2Backend::replaceGxGpuVramSnapshot(std::span<const u8> bytes, u64 serial) {
	bmsx::replaceGxGpuVramSnapshot(*m_gx_gpu, bytes, serial);
}

void OpenGLES2Backend::readGxGpuVram(const GxGpuReadbackRequest& request, u8* pixels) {
	bmsx::readGxGpuVram(*m_gx_gpu, request, pixels, request.width * sizeof(u16));
}

void OpenGLES2Backend::executeGxGpuReadback(GxGpu& gxGpu) {
	OpenGLES2GxGpuState& gx = *m_gx_gpu;
	const GxGpuDeviceOutput& output = gxGpu.readDeviceOutput();
	executeGxGpuVramCommands(gx, output.commandBuffer, output.readbackPort, output.vramSnapshotBytes, output.vramSnapshotSerial, output.readbackPort.fenceCommandCount());
}

void OpenGLES2Backend::executeGxGpuCommandDrain(GxGpu& gxGpu) {
	OpenGLES2GxGpuState& gx = *m_gx_gpu;
	const GxGpuDeviceOutput& output = gxGpu.readDeviceOutput();
	executeGxGpuVramCommands(gx, output.commandBuffer, output.readbackPort, output.vramSnapshotBytes, output.vramSnapshotSerial, output.commandBuffer.commandCount);
	gxGpu.retireExecutedCommands();
}

void OpenGLES2Backend::finishGxGpuReadbacks() {
	// GPUREAD completes synchronously on this backend.
}

void OpenGLES2Backend::captureGxGpuVramSnapshot(GxGpu& gxGpu) {
	OpenGLES2GxGpuState& gx = *m_gx_gpu;
	const GxGpuDeviceOutput& output = gxGpu.readVramCaptureOutput();
	executeGxGpuVramCommands(gx, output.commandBuffer, output.readbackPort, output.vramSnapshotBytes, output.vramSnapshotSerial, output.commandBuffer.commandCount);
	const auto dirty = gx.drawTargets.takeSnapshotDamage();
	if (dirty.right > dirty.left && dirty.bottom > dirty.top) {
		const GxGpuReadbackRequest request{static_cast<u32>(dirty.left), static_cast<u32>(dirty.top),
			static_cast<u32>(dirty.right - dirty.left), static_cast<u32>(dirty.bottom - dirty.top), 1u};
		bmsx::readGxGpuVram(gx, request,
			gx.vramSnapshotScratch.data() + dirty.top * GX_GPU_VRAM_ADDRESS_ROW_BYTE_COUNT + dirty.left * sizeof(u16),
			GX_GPU_VRAM_ADDRESS_ROW_BYTE_COUNT);
	}
	gx.vramSnapshotSerial = gxGpu.commitRenderedVramSnapshotBytes(
		gx.vramSnapshotScratch,
		gx.processedCommandCount);
	gx.vramSnapshotValid = true;
}

// A history slot keeps rendered VRAM in a texture of its own.
void OpenGLES2Backend::captureGxGpuVramCheckpoint(GxGpu& gxGpu, size_t slot) {
	OpenGLES2GxGpuState& gx = *m_gx_gpu;
	const GxGpuDeviceOutput& output = gxGpu.readVramCaptureOutput();
	const size_t commandCount = output.commandBuffer.commandCount;
	executeGxGpuVramCommands(gx, output.commandBuffer, output.readbackPort, output.vramSnapshotBytes, output.vramSnapshotSerial, commandCount);
	if (commandCount != 0u) gxGpu.retireExecutedCommands();
	gx.drawTargets.resolveAll();
	if (gx.vramCheckpointTextures.size() <= slot) gx.vramCheckpointTextures.resize(slot + 1u);
	GLES2Texture& texture = gx.vramCheckpointTextures[slot];
	if (texture.id == 0u) {
		initializeGxGpuTexture(gx, texture, GLES2_TEXTURE_UNIT_GX_SCANOUT, kGxGpuVramXAddressPeriod, gx.vramTextureRows, GL_RGBA, GL_UNSIGNED_SHORT_5_5_5_1);
	}
	setRenderTarget(gx.vramFramebuffer, kGxGpuVramXAddressPeriod, gx.vramTextureRows);
	setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SCANOUT);
	bindTexture2D(&texture);
	glCopyTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, 0, 0, kGxGpuVramXAddressPeriod, gx.vramTextureRows);
}

void OpenGLES2Backend::restoreGxGpuVramCheckpoint(size_t slot) {
	OpenGLES2GxGpuState& gx = *m_gx_gpu;
	gx.drawTargets.replace(false);
	if (gx.vramCheckpointFramebuffer == 0u) glGenFramebuffers(1, &gx.vramCheckpointFramebuffer);
	setRenderTarget(gx.vramCheckpointFramebuffer, kGxGpuVramXAddressPeriod, gx.vramTextureRows);
	glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, gx.vramCheckpointTextures[slot].id, 0);
	setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SCANOUT);
	bindTexture2D(&gx.vramTexture);
	glCopyTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, 0, 0, kGxGpuVramXAddressPeriod, gx.vramTextureRows);
}

void OpenGLES2Backend::releaseGxGpuVramCheckpoints() {
	OpenGLES2GxGpuState& gx = *m_gx_gpu;
	for (const auto& texture : gx.vramCheckpointTextures) glDeleteTextures(1, &texture.id);
	gx.vramCheckpointTextures.clear();
	invalidateTextureBindingCache();
}

void registerGxGpuPass(RenderPassLibrary& registry) {
	RenderPassDef desc;
	desc.id = "gx_gpu";
	desc.name = "GXGPU";
	setGxGpuGraph(desc);
	desc.bootstrap = bootstrapBackendRenderPass<OpenGLES2Backend, initGxGpu>;
	desc.teardown = teardownBackendRenderPass<OpenGLES2Backend, shutdownGxGpu>;
	desc.exec = executeGxGpuPass;
	registry.registerPass(desc);
}

} // namespace bmsx
