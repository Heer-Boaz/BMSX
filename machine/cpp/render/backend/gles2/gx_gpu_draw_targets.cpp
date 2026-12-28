#include "render/backend/gles2/gx_gpu_draw_targets.h"
#include "render/backend/gles2/shaders/gx_gpu_shaders.h"
#include "render/backend/gles2/texture_units.h"
#include "render/backend/texture_params.h"
#include <cstdio>

namespace bmsx {
namespace {

// Transfer rectangles wrap in X, through the guest Y gate and through the
// physical rows. Every participant must see exactly the same fragments.
template<class Visit>
void visitVramRects(u32 x, u32 y, u32 width, u32 height, u32 yAddressWord, u32 physicalRows, Visit visit) {
	const u32 rowMask = physicalRows - 1u;
	u32 row = y & gxGpuVramYAddressMask(yAddressWord) & rowMask;
	while (height != 0u) {
		const u32 rows = gxGpuVramWrappedHeight(row, height, yAddressWord, rowMask);
		u32 column = x & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u), remaining = width;
		while (remaining != 0u) {
			const u32 columns = gxGpuVramWrappedWidth(column, remaining);
			visit(GxGpuVramCopyRect{static_cast<i32>(column), static_cast<i32>(row),
				static_cast<i32>(column + columns), static_cast<i32>(row + rows)});
			column = 0;
			remaining -= columns;
		}
		row = 0;
		height -= rows;
	}
}

} // namespace

void GxGpuDrawTargets::initialize(OpenGLES2Backend& backend, GxGpuDrawTargetMode mode,
	GLES2Texture& base, GLuint baseFramebuffer, GLES2Texture& baseSample, GLuint vertices) {
	m_backend = &backend; m_mode = mode; m_base = &base; m_baseFramebuffer = baseFramebuffer; m_baseSample = &baseSample;
	m_baseBounds = {0, 0, base.width, base.height};
	m_sourceDirty.mark(0, 0, base.width, base.height);
	const GLES2AttributeBinding bindings[]{{0, "a_position"}};
	m_copyProgram = backend.buildProgram(kGxGpuCacheCopyVertexShader, kGxGpuCacheCopyFragmentShader,
		"gx_vram_copy", nullptr, bindings);
	m_region = glGetUniformLocation(m_copyProgram, "u_region");
	backend.drawState.useProgram(m_copyProgram);
	glUniform1i(glGetUniformLocation(m_copyProgram, "u_source"), 0);
	glGenFramebuffers(1, &m_baseSampleFramebuffer);
	backend.drawState.bindFramebuffer(m_baseSampleFramebuffer);
	glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, baseSample.id, 0);
	m_vertices = vertices;
	if (!enabled()) return;
	for (auto& entry : m_entries) {
		glGenTextures(1, &entry.color.id); glGenTextures(1, &entry.sample.id);
		glGenFramebuffers(1, &entry.framebuffer); glGenFramebuffers(1, &entry.sampleFramebuffer);
		allocate(entry, 1, 1);
	}
}

void GxGpuDrawTargets::allocate(Entry& entry, i32 width, i32 height) {
	m_backend->setRenderTarget(0, m_base->width, m_base->height);
	GLES2Texture* textures[]{&entry.color, &entry.sample};
	const GLuint framebuffers[]{entry.framebuffer, entry.sampleFramebuffer};
	for (size_t i = 0; i < 2; ++i) {
		auto& texture = *textures[i];
		texture.width = width; texture.height = height; texture.generation = m_backend->contextGeneration();
		m_backend->setActiveTextureUnit(0); m_backend->bindTexture2D(&texture);
		glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, width, height, 0, GL_RGBA,
			GL_UNSIGNED_SHORT_5_5_5_1, nullptr);
		applyGLES2TextureParams(RGBA8_LINEAR_TEXTURE_PARAMS);
		m_backend->setRenderTarget(framebuffers[i], width, height);
		glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, texture.id, 0);
	}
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
	m_backend->drawState.bindBuffer(GL_ARRAY_BUFFER, m_vertices); m_backend->drawState.enableVertexAttribArray(0);
	m_backend->drawState.vertexAttribPointer(0, 2, GL_FLOAT, GL_FALSE, 0, nullptr);
	glDrawArrays(GL_TRIANGLES, 0, 3);
}

void GxGpuDrawTargets::materialize(Entry& entry) {
	entry.dirty.consume(entry.bounds.left, entry.bounds.top, entry.bounds.right, entry.bounds.bottom,
		[&](i32 left, i32 top, i32 right, i32 bottom) {
			copy(entry.color, m_baseFramebuffer,
				left - entry.bounds.left, top - entry.bounds.top, left, top,
				right - left, bottom - top);
			++m_resolves;
		});
}

void GxGpuDrawTargets::select(const GxGpuVramCopyRect& bounds) {
	if (!enabled()) return;
	++m_selections;
	for (size_t i = 0; i < m_entries.size(); ++i) {
		auto& entry = m_entries[i];
		if (entry.valid && gxGpuPhysicalVramRectContains(entry.bounds, bounds)) {
			m_current = i; entry.used = ++m_clock; return;
		}
	}
	// Allocation granularity, not a guest-coordinate conversion. Physical
	// extents remain within the installed, 64-pixel-aligned storage domain.
	const GxGpuVramCopyRect region{bounds.left & ~63, bounds.top & ~63,
		(bounds.right + 63) & ~63, (bounds.bottom + 63) & ~63};
	invalidate(region);
	m_current = !m_entries[0].valid ? 0 : (!m_entries[1].valid ? 1 : (m_entries[0].used <= m_entries[1].used ? 0 : 1));
	auto& entry = m_entries[m_current];
	if (entry.valid) materialize(entry);
	const i32 width = region.right - region.left, height = region.bottom - region.top;
	if (entry.color.width != width || entry.color.height != height) allocate(entry, width, height);
	entry.bounds = region; entry.valid = true; entry.used = ++m_clock;
	entry.sampleDirty.clear();
	entry.sampleDirty.mark(region.left, region.top, region.right, region.bottom);
	copy(*m_base, entry.framebuffer, region.left, region.top, 0, 0, width, height);
	++m_revision;
}

void GxGpuDrawTargets::markWritten(const GxGpuVramCopyRect& bounds) {
	includeGxGpuVramCopyRect(m_snapshotDirty, bounds);
	m_sourceDirty.mark(bounds.left, bounds.top, bounds.right, bounds.bottom);
}

// Only a transfer crossing a cache edge needs a scissor on the base. Cut the
// two disjoint owners out of the transfer without resolving either one.
void GxGpuDrawTargets::drawOutsideCache(GxGpuVramCopyRect bounds, u32 owners, GLsizei vertexCount) {
	while (owners != 0u) {
		const auto& region = m_entries[std::countr_zero(owners)].bounds;
		owners &= owners - 1u;
		if (!gxGpuPhysicalVramRectsOverlap(bounds, region)) continue;
		const auto cut = gxGpuPhysicalVramIntersection(bounds, region);
		if (bounds.top < cut.top)
			drawOutsideCache({bounds.left, bounds.top, bounds.right, cut.top}, owners, vertexCount);
		if (bounds.bottom > cut.bottom)
			drawOutsideCache({bounds.left, cut.bottom, bounds.right, bounds.bottom}, owners, vertexCount);
		if (bounds.left < cut.left)
			drawOutsideCache({bounds.left, cut.top, cut.left, cut.bottom}, owners, vertexCount);
		if (bounds.right > cut.right)
			drawOutsideCache({cut.right, cut.top, bounds.right, cut.bottom}, owners, vertexCount);
		return;
	}
	m_backend->drawState.scissor(bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top);
	glDrawArrays(GL_TRIANGLES, 0, vertexCount);
}

void GxGpuDrawTargets::drawTransfer(u32 x, u32 y, u32 width, u32 height, u32 yAddressWord,
	GLint targetOrigin, GLsizei vertexCount) {
	u32 owners = 0u;
	bool base = false;
	visitVramRects(x, y, width, height, yAddressWord, m_base->height, [&](const GxGpuVramCopyRect& bounds) {
		markWritten(bounds);
		if (enabled()) {
			for (size_t i = 0; i < m_entries.size(); ++i) {
				auto& entry = m_entries[i];
				if (!entry.valid || !gxGpuPhysicalVramRectsOverlap(entry.bounds, bounds)) continue;
				owners |= 1u << i;
				const auto damage = gxGpuPhysicalVramIntersection(entry.bounds, bounds);
				entry.dirty.mark(damage.left, damage.top, damage.right, damage.bottom);
				entry.sampleDirty.mark(damage.left, damage.top, damage.right, damage.bottom);
				if (gxGpuPhysicalVramRectContains(entry.bounds, bounds)) return;
			}
		}
		base = true;
	});

	auto& state = m_backend->drawState;
	if (base) {
		state.bindFramebuffer(m_baseFramebuffer);
		state.viewport(0, 0, m_base->width, m_base->height);
		if (enabled()) glUniform2f(targetOrigin, 0.0f, 0.0f);
		if (owners == 0u) {
			glDrawArrays(GL_TRIANGLES, 0, vertexCount);
			return;
		}
		state.enable(GLES2Capability::ScissorTest);
		visitVramRects(x, y, width, height, yAddressWord, m_base->height,
			[&](const GxGpuVramCopyRect& bounds) { drawOutsideCache(bounds, owners, vertexCount); });
		state.disable(GLES2Capability::ScissorTest);
	}
	// A cached framebuffer clips the same immutable vertices to its own
	// extent. The offset only changes placement, not source or mask addresses.
	while (owners != 0u) {
		const auto& entry = m_entries[std::countr_zero(owners)];
		owners &= owners - 1u;
		state.bindFramebuffer(entry.framebuffer);
		state.viewport(-entry.bounds.left, -entry.bounds.top, m_base->width, m_base->height);
		glUniform2f(targetOrigin, static_cast<f32>(entry.bounds.left), static_cast<f32>(entry.bounds.top));
		glDrawArrays(GL_TRIANGLES, 0, vertexCount);
	}
}

void GxGpuDrawTargets::markDrawn(const GxGpuVramCopyRect& bounds) {
	markWritten(bounds);
	if (!enabled()) return;
	auto& entry = m_entries[m_current];
	entry.dirty.mark(bounds.left, bounds.top, bounds.right, bounds.bottom);
	entry.sampleDirty.mark(bounds.left, bounds.top, bounds.right, bounds.bottom);
}

void GxGpuDrawTargets::synchronizeSource(const GxGpuVramCopyRect& bounds) {
	// Copy changed cells straight from the owning region. Cache edges align
	// to whole cells, so the remaining runs all belong to the base texture.
	if (enabled()) {
		for (auto& entry : m_entries) {
			const auto& region = entry.bounds;
			if (!entry.valid || !gxGpuPhysicalVramRectsOverlap(region, bounds)) continue;
			const auto demand = gxGpuPhysicalVramIntersection(region, bounds);
			m_sourceDirty.consume(demand.left, demand.top, demand.right, demand.bottom,
				[&](i32 x, i32 y, i32 endX, i32 endY) {
					copy(entry.color, m_baseSampleFramebuffer, x - region.left, y - region.top, x, y, endX - x, endY - y);
				});
			if (gxGpuPhysicalVramRectContains(region, bounds)) return;
		}
	}
	m_sourceDirty.consume(bounds.left, bounds.top, bounds.right, bounds.bottom,
		[&](i32 x, i32 y, i32 endX, i32 endY) {
			copy(*m_base, m_baseSampleFramebuffer, x, y, x, y, endX - x, endY - y);
		});
}

void GxGpuDrawTargets::synchronizeSourceLogical(u32 x, u32 y, u32 width, u32 height, u32 yAddressWord) {
	visitVramRects(x, y, width, height, yAddressWord, m_base->height,
		[&](const GxGpuVramCopyRect& region) { synchronizeSource(region); });
}

void GxGpuDrawTargets::synchronizeDestination(const GxGpuVramCopyRect& bounds) {
	auto& entry = m_entries[m_current];
	entry.sampleDirty.consume(bounds.left, bounds.top, bounds.right, bounds.bottom,
		[&](i32 left, i32 top, i32 right, i32 bottom) {
			const i32 x = left - entry.bounds.left, y = top - entry.bounds.top;
			copy(entry.color, entry.sampleFramebuffer,
				x, y, x, y, right - left, bottom - top);
			++m_sampleCopies;
		});
}

void GxGpuDrawTargets::invalidate(const GxGpuVramCopyRect& bounds) {
	for (auto& entry : m_entries) {
		if (!entry.valid || !gxGpuPhysicalVramRectsOverlap(entry.bounds, bounds)) continue;
		materialize(entry);
		entry.valid = false;
		++m_revision;
	}
}

void GxGpuDrawTargets::resolveAll() {
	for (auto& entry : m_entries) if (entry.valid) materialize(entry);
}

void GxGpuDrawTargets::replace(bool fromSnapshot) {
	for (auto& entry : m_entries) { entry.valid = false; entry.dirty.clear(); }
	m_sourceDirty.mark(0, 0, m_base->width, m_base->height);
	m_snapshotDirty = fromSnapshot ? GxGpuVramCopyRect{} : m_baseBounds;
	++m_revision;
}

void GxGpuDrawTargets::ReadUniforms::initialize(GLuint program) {
	rects[0] = glGetUniformLocation(program, "u_cachedRect0");
	rects[1] = glGetUniformLocation(program, "u_cachedRect1");
	glUniform1i(glGetUniformLocation(program, "u_vram"), GLES2_TEXTURE_UNIT_GX_SCANOUT);
	glUniform1i(glGetUniformLocation(program, "u_cachedVram0"), GLES2_TEXTURE_UNIT_GX_TRANSFER);
	glUniform1i(glGetUniformLocation(program, "u_cachedVram1"), GLES2_TEXTURE_UNIT_GX_DESTINATION);
}

void GxGpuDrawTargets::publishReadUniforms(ReadUniforms& uniforms) const {
	if (!enabled() || uniforms.revision == m_revision) return;
	for (size_t i = 0; i < m_entries.size(); ++i) {
		const auto& entry = m_entries[i];
		const auto& rect = entry.bounds;
		glUniform4i(uniforms.rects[i], rect.left, rect.top,
			entry.valid ? rect.right - rect.left : 0,
			entry.valid ? rect.bottom - rect.top : 0);
	}
	uniforms.revision = m_revision;
}

void GxGpuDrawTargets::bindReadTextures() {
	m_backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SCANOUT);
	m_backend->bindTexture2D(m_base);
	if (enabled()) {
		m_backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_TRANSFER);
		m_backend->bindTexture2D(&m_entries[0].color);
		m_backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_DESTINATION);
		m_backend->bindTexture2D(&m_entries[1].color);
	}
}

const GxGpuVramCopyRect& GxGpuDrawTargets::bounds() const { return enabled() ? m_entries[m_current].bounds : m_baseBounds; }
GLES2Texture& GxGpuDrawTargets::destinationSample() { return enabled() ? m_entries[m_current].sample : *m_baseSample; }
GLES2Texture& GxGpuDrawTargets::color() { return enabled() ? m_entries[m_current].color : *m_base; }
void GxGpuDrawTargets::bind(i32 logicalYBase) {
	const auto& target = bounds();
	m_backend->drawState.bindFramebuffer(enabled() ? m_entries[m_current].framebuffer : m_baseFramebuffer);
	m_backend->drawState.viewport(kViewportMin - target.left, kViewportMin - target.top - logicalYBase,
		kViewportExtent, kViewportExtent);
}

void GxGpuDrawTargets::bindHardwareBlend(u32 mode) {
	m_backend->drawState.enable(GLES2Capability::Blend);
	m_backend->drawState.blendEquationSeparate(mode == 2u ? GL_FUNC_REVERSE_SUBTRACT : GL_FUNC_ADD, GL_FUNC_ADD);
	if (mode == 0u) {
		// Validated Mali-400 RGB5_A1 quantization profile. Quarter-foreground
		// truncation is performed on the source in the fragment datapath.
		constexpr GLfloat half = 0.5f - 1.0f / 256.0f;
		m_backend->drawState.blendColor(half, half, half, half);
		m_backend->drawState.blendFuncSeparate(GL_CONSTANT_COLOR, GL_CONSTANT_COLOR, GL_ONE, GL_ZERO);
	} else m_backend->drawState.blendFuncSeparate(GL_ONE, GL_ONE, GL_ONE, GL_ZERO);
}

void GxGpuDrawTargets::shutdown() {
	glDeleteProgram(m_copyProgram);
	glDeleteFramebuffers(1, &m_baseSampleFramebuffer);
	if (!enabled()) return;
	m_backend->drawState.invalidate();
	m_backend->invalidateTextureBindingCache();
	if (m_backend->profilesGxUploads()) std::fprintf(stderr,
		"[gx-cache] format=rgb5 hardware_blending=%d selections=%llu resizes=%llu resolves=%llu sample_copies=%llu\n",
		hardwareBlending() ? 1 : 0,
		static_cast<unsigned long long>(m_selections), static_cast<unsigned long long>(m_resizes),
		static_cast<unsigned long long>(m_resolves), static_cast<unsigned long long>(m_sampleCopies));
	for (auto& entry : m_entries) {
		glDeleteTextures(1, &entry.color.id); glDeleteTextures(1, &entry.sample.id);
		glDeleteFramebuffers(1, &entry.framebuffer); glDeleteFramebuffers(1, &entry.sampleFramebuffer);
	}
}

} // namespace bmsx
