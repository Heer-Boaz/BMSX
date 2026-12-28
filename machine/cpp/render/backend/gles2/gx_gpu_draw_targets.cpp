#include "render/backend/gles2/gx_gpu_draw_targets.h"
#include "render/backend/gles2/gx_gpu_geometry.h"
#include "render/backend/gles2/shaders/gx_gpu_shaders.h"
#include "render/backend/gles2/texture_units.h"
#include "render/backend/texture_params.h"
#include <cstdio>

namespace bmsx {

void GxGpuDrawTargets::initialize(OpenGLES2Backend& backend,
	GLES2Texture& base, GLuint baseFramebuffer) {
	m_backend = &backend; m_base = &base; m_baseFramebuffer = baseFramebuffer;
	m_baseBounds = {0, 0, base.width, base.height};
	m_copyProgram = backend.buildProgram(kGxGpuCacheCopyVertexShader, kGxGpuCacheCopyFragmentShader,
		"gx_vram_copy", nullptr, GLES2_FULLSCREEN_ATTRIBUTES);
	m_region = glGetUniformLocation(m_copyProgram, "u_region");
	backend.drawState.useProgram(m_copyProgram);
	glUniform1i(glGetUniformLocation(m_copyProgram, "u_source"), 0);
	for (auto& entry : m_entries) {
		glGenTextures(1, &entry.color.id);
		glGenFramebuffers(1, &entry.framebuffer);
		entry.color.generation = backend.contextGeneration();
		backend.setActiveTextureUnit(0);
		backend.bindTexture2D(&entry.color);
		applyGLES2TextureParams(RGBA8_LINEAR_TEXTURE_PARAMS);
		backend.drawState.bindFramebuffer(entry.framebuffer);
		glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, entry.color.id, 0);
	}
}

void GxGpuDrawTargets::allocate(Entry& entry, i32 width, i32 height) {
	entry.color.width = width;
	entry.color.height = height;
	m_backend->setActiveTextureUnit(0);
	m_backend->bindTexture2D(&entry.color);
	glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, width, height, 0, GL_RGBA, GL_UNSIGNED_SHORT_5_5_5_1, nullptr);
	++m_resizes;
}

void GxGpuDrawTargets::copy(GLES2Texture& source, GLuint framebuffer,
	i32 sourceX, i32 sourceY, i32 targetX, i32 targetY, i32 width, i32 height) {
	m_backend->drawState.bindFramebuffer(framebuffer);
	m_backend->setActiveTextureUnit(0); m_backend->bindTexture2D(&source);
	m_backend->drawState.viewport(targetX, targetY, width, height);
	m_backend->drawState.disable(GLES2Capability::ScissorTest);
	m_backend->drawState.disable(GLES2Capability::DepthTest);
	m_backend->drawState.disable(GLES2Capability::CullFace);
	m_backend->drawState.disable(GLES2Capability::Blend);
	m_backend->drawState.disable(GLES2Capability::Dither);
	m_backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	m_backend->drawState.useProgram(m_copyProgram);
	glUniform4f(m_region, static_cast<f32>(sourceX) / source.width, static_cast<f32>(sourceY) / source.height,
		static_cast<f32>(width) / source.width, static_cast<f32>(height) / source.height);
	m_backend->bindFullscreenTriangle();
	glDrawArrays(GL_TRIANGLES, 0, 3);
}

void GxGpuDrawTargets::materialize(Entry& entry, const GxGpuDirtyRegions* demand) {
	entry.dirty.consume(demand,
		[&](i32 left, i32 top, i32 right, i32 bottom) {
			copy(entry.color, m_baseFramebuffer,
				left - entry.bounds.left, top - entry.bounds.top, left, top,
				right - left, bottom - top);
			++m_resolves;
		});
}

static GxGpuVramCopyRect allocationRegion(const GxGpuVramCopyRect& bounds) {
	// Allocation granularity, not a guest-coordinate conversion. Physical
	// extents remain within the installed, 64-pixel-aligned storage domain.
	return {bounds.left & ~63, bounds.top & ~63,
		(bounds.right + 63) & ~63, (bounds.bottom + 63) & ~63};
}

bool GxGpuDrawTargets::select(const GxGpuVramCopyRect& bounds, bool overwrite) {
	++m_selections;
	for (size_t i = 0; i < m_entries.size(); ++i) {
		auto& entry = m_entries[i];
		if (entry.valid && gxGpuPhysicalVramRectContains(entry.bounds, bounds)) {
			m_current = i; entry.used = ++m_clock;
			return overwrite && gxGpuPhysicalVramRectContains(bounds, entry.bounds);
		}
	}
	// A full overwrite can take ownership of exactly the cells it writes
	// (e.g. 320x240), without importing the rest of the 64-aligned storage.
	constexpr u32 cellMask = (1u << GxGpuVramCells::kShift) - 1u;
	overwrite = overwrite && !((bounds.left | bounds.top | bounds.right | bounds.bottom) & cellMask);
	const auto region = overwrite ? bounds : allocationRegion(bounds);
	invalidate(region, overwrite);
	m_current = !m_entries[0].valid ? 0 : (!m_entries[1].valid ? 1 : (m_entries[0].used <= m_entries[1].used ? 0 : 1));
	auto& entry = m_entries[m_current];
	if (entry.valid) materialize(entry);
	const i32 width = region.right - region.left, height = region.bottom - region.top;
	// Ownership follows the current rectangle; storage follows the largest
	// use of each axis in this slot. A smaller area needs no glTexImage2D
	// and publishes neither the unused columns nor the unused rows.
	if (entry.color.width < width || entry.color.height < height)
		allocate(entry, std::max((width + 63) & ~63, entry.color.width), std::max((height + 63) & ~63, entry.color.height));
	entry.bounds = region; entry.valid = true; entry.used = ++m_clock;
	if (!overwrite) copy(*m_base, entry.framebuffer, region.left, region.top, 0, 0, width, height);
	++m_revision;
	return overwrite;
}

void GxGpuDrawTargets::clear(u32 word) {
	auto& draw = m_backend->drawState;
	draw.bindFramebuffer(m_entries[m_current].framebuffer);
	draw.disable(GLES2Capability::ScissorTest);
	glClearColor(((word >> 3u) & 31u) / 31.0f, ((word >> 11u) & 31u) / 31.0f, ((word >> 19u) & 31u) / 31.0f, 0.0f);
	glClear(GL_COLOR_BUFFER_BIT);
}

void GxGpuDrawTargets::selectCopy(u32 x, u32 y, u32 width, u32 height, u32 yAddressWord) {
	// All destination pieces must be resident before latching a source.
	// Keep the larger gap out of the allocation if both axes wrap: two
	// physical owners suffice even for four separate corner rectangles.
	GxGpuVramCopyRect first, last, extent;
	visitGxGpuVramRects(x, y, width, height, yAddressWord, m_base->height, [&](const auto& rect) {
		if (!extent.right) first = rect;
		last = rect;
		includeGxGpuVramCopyRect(extent, rect);
	});
	const auto start = allocationRegion(first), end = allocationRegion(last);
	const i32 gapX = start.left - end.right, gapY = start.top - end.bottom;
	if (gapX <= 0 && gapY <= 0) {
		select(extent);
		return;
	}
	auto a = extent, b = extent;
	if (gapX * (extent.bottom - extent.top) > gapY * (extent.right - extent.left)) {
		a.left = first.left;
		b.right = last.right;
	} else {
		a.top = first.top;
		b.bottom = last.bottom;
	}
	// Even the padding in b's allocation could evict a 16-aligned
	// resident covering a. Replace it before either strip is written.
	const auto region = allocationRegion(b);
	for (const auto& entry : m_entries) {
		if (entry.valid && gxGpuPhysicalVramRectContains(entry.bounds, a)
			&& gxGpuPhysicalVramRectsOverlap(entry.bounds, region)) {
			std::swap(a, b);
			break;
		}
	}
	select(a);
	if (!gxGpuPhysicalVramRectContains(bounds(), b)) select(b);
}

void GxGpuDrawTargets::markDrawn(const GxGpuVramCopyRect& bounds) {
	includeGxGpuVramCopyRect(m_snapshotDirty, bounds);
	auto& entry = m_entries[m_current];
	entry.dirty.mark(GxGpuVramCells::rectangle(bounds.left, bounds.top, bounds.right, bounds.bottom, m_base->height - 1u));
}

bool GxGpuDrawTargets::hasDirtyTargets() const {
	for (const auto& entry : m_entries) if (!entry.dirty.empty()) return true;
	return false;
}

void GxGpuDrawTargets::synchronizeSource(GxGpuDirtyRegions& demand) {
	for (auto& entry : m_entries) if (entry.valid) materialize(entry, &demand);
	demand.clear();
}

void GxGpuDrawTargets::invalidate(const GxGpuVramCopyRect& bounds, bool overwrite) {
	for (auto& entry : m_entries) {
		if (!entry.valid || !gxGpuPhysicalVramRectsOverlap(entry.bounds, bounds)) continue;
		if (overwrite && gxGpuPhysicalVramRectContains(bounds, entry.bounds)) entry.dirty.clear();
		else materialize(entry);
		entry.valid = false;
		++m_revision;
	}
}

void GxGpuDrawTargets::resolveAll() {
	for (auto& entry : m_entries) if (entry.valid) materialize(entry);
}

void GxGpuDrawTargets::replace(bool fromSnapshot) {
	for (auto& entry : m_entries) { entry.valid = false; entry.dirty.clear(); }
	m_snapshotDirty = fromSnapshot ? GxGpuVramCopyRect{} : m_baseBounds;
	++m_revision;
}

void GxGpuDrawTargets::ReadUniforms::initialize(GLuint program) {
	rects[0] = glGetUniformLocation(program, "u_cachedRect0");
	rects[1] = glGetUniformLocation(program, "u_cachedRect1");
	sizes = glGetUniformLocation(program, "u_cachedSize");
	glUniform1i(glGetUniformLocation(program, "u_vram"), GLES2_TEXTURE_UNIT_GX_SCANOUT);
	glUniform1i(glGetUniformLocation(program, "u_cachedVram0"), GLES2_TEXTURE_UNIT_GX_TRANSFER);
	glUniform1i(glGetUniformLocation(program, "u_cachedVram1"), GLES2_TEXTURE_UNIT_GX_DESTINATION);
}

void GxGpuDrawTargets::publishReadUniforms(ReadUniforms& uniforms) const {
	if (uniforms.revision == m_revision) return;
	for (size_t i = 0; i < m_entries.size(); ++i) {
		const auto& entry = m_entries[i];
		const auto& rect = entry.bounds;
		glUniform4i(uniforms.rects[i], rect.left, rect.top, entry.valid ? rect.right : 0, entry.valid ? rect.bottom : 0);
	}
	glUniform4i(uniforms.sizes, m_entries[0].color.width, m_entries[0].color.height,
		m_entries[1].color.width, m_entries[1].color.height);
	uniforms.revision = m_revision;
}

void GxGpuDrawTargets::bindReadTextures() {
	m_backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SCANOUT);
	m_backend->bindTexture2D(m_base);
	// Unallocated regions have empty read rectangles; their texture units
	// still need complete textures on GLES2.
	m_backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_TRANSFER);
	m_backend->bindTexture2D(m_entries[0].valid ? &m_entries[0].color : m_base);
	m_backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_DESTINATION);
	m_backend->bindTexture2D(m_entries[1].valid ? &m_entries[1].color : m_base);
}

const GxGpuVramCopyRect& GxGpuDrawTargets::bounds() const { return m_entries[m_current].bounds; }
GLES2Texture& GxGpuDrawTargets::color() { return m_entries[m_current].color; }
void GxGpuDrawTargets::bind(i32 logicalYBase) {
	const auto& target = bounds();
	m_backend->drawState.bindFramebuffer(m_entries[m_current].framebuffer);
	m_backend->drawState.viewport(kViewportMin - target.left, kViewportMin - target.top - logicalYBase,
		kViewportExtent, kViewportExtent);
}

void GxGpuDrawTargets::bindOpaque(u32 maskBitMode) {
	auto& draw = m_backend->drawState;
	if (!gxGpuMaskBitCheckBeforeDraw(maskBitMode)) {
		draw.disable(GLES2Capability::Blend);
		return;
	}
	// DST_ALPHA is exactly 0 or 1. Select the old word when it is protected,
	// including the alpha bit itself. Transfers use the same path as draws.
	draw.enable(GLES2Capability::Blend);
	draw.blendEquationSeparate(GL_FUNC_ADD, GL_FUNC_ADD);
	draw.blendFuncSeparate(GL_ONE_MINUS_DST_ALPHA, GL_DST_ALPHA, GL_ONE_MINUS_DST_ALPHA, GL_DST_ALPHA);
}

void GxGpuDrawTargets::bindHardwareBlend(const GxGpuBatchState& state) {
	auto& draw = m_backend->drawState;
	draw.enable(GLES2Capability::Blend);
	draw.blendEquationSeparate(state.blendMode == 2u ? GL_FUNC_REVERSE_SUBTRACT : GL_FUNC_ADD, GL_FUNC_ADD);
	if (state.blendMode == 0u) {
		// Mali-400 rounds RGB5 after blending. Bias exact half-way sums down.
		constexpr GLfloat half = 0.5f - 1.0f / 256.0f;
		draw.blendColor(half, half, half, half);
		draw.blendFuncSeparate(GL_CONSTANT_COLOR, GL_CONSTANT_COLOR, GL_ONE, GL_ZERO);
	} else if (gxGpuMaskBitCheckBeforeDraw(state.maskBitMode)) {
		// +FG, -FG or +(FG>>2): a masked destination suppresses the source.
		draw.blendFuncSeparate(GL_ONE_MINUS_DST_ALPHA, GL_ONE, GL_ONE_MINUS_DST_ALPHA, GL_DST_ALPHA);
	} else {
		const bool mixed = state.renderMode == GxGpuRenderMode::Hardware && state.material == GxGpuMaterial::Textured;
		draw.blendFuncSeparate(GL_ONE, mixed ? GL_SRC_ALPHA : GL_ONE, GL_ONE, GL_ZERO);
	}
}

void GxGpuDrawTargets::shutdown() {
	glDeleteProgram(m_copyProgram);
	m_backend->drawState.invalidate();
	m_backend->invalidateTextureBindingCache();
	if (m_backend->profilesGxUploads()) std::fprintf(stderr,
		"[gx-cache] selections=%llu resizes=%llu resolves=%llu\n",
		static_cast<unsigned long long>(m_selections), static_cast<unsigned long long>(m_resizes),
		static_cast<unsigned long long>(m_resolves));
	for (auto& entry : m_entries) {
		glDeleteTextures(1, &entry.color.id);
		glDeleteFramebuffers(1, &entry.framebuffer);
	}
}

} // namespace bmsx
