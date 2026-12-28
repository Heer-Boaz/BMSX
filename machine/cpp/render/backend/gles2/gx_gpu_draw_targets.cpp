#include "render/backend/gles2/gx_gpu_draw_targets.h"
#include "machine/devices/gx/gpu_pcrtc.h"
#include "render/backend/gles2/gx_gpu_geometry.h"
#include "render/backend/gles2/texture_units.h"
#include "render/backend/texture_params.h"
#include <cstdio>

namespace bmsx {

void GxGpuDrawTargets::initialize(OpenGLES2Backend& backend, GLES2Texture& base,
	const char* vramShaderDefines, std::span<u16> quadIndices) {
	m_backend = &backend;
	m_base = &base;
	m_transfer.initialize(backend, vramShaderDefines, quadIndices);
	m_baseBounds = {0, 0, base.width, base.height};
}

void GxGpuDrawTargets::allocate(GLES2Texture& color, i32 width, i32 height) {
	color.width = width;
	color.height = height;
	m_backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_UPLOAD);
	const bool create = !color.id;
	if (create) {
		glGenTextures(1, &color.id);
		color.generation = m_backend->contextGeneration();
	}
	m_backend->bindTexture2D(&color);
	if (create) applyGLES2TextureParams(RGBA8_LINEAR_TEXTURE_PARAMS);
	glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, width, height, 0, GL_RGBA, GL_UNSIGNED_SHORT_5_5_5_1, nullptr);
	m_backend->framebufferName(&color);
}

// Only the demanded dirty cells change owner. A single indexed draw
// transfers all runs from this source, including disjoint texture and CLUT reads.
void GxGpuDrawTargets::materialize(Entry& entry, const GxGpuDirtyRegions* demand) {
	auto& transfer = m_transfer;
	transfer.quadCount = 0;
	entry.dirty.consume(demand, [&](i32 left, i32 top, i32 right, i32 bottom) {
		// GP0(02) aligns X and width to cells, but two owners (or the
		// base) can share the same cell row. Publish only our scanlines.
		top = std::max(top, entry.bounds.top);
		bottom = std::min(bottom, entry.bounds.bottom);
		transfer.append(left, top, right - left, bottom - top, left - entry.bounds.left, top - entry.bounds.top);
	});
	if (!transfer.quadCount) return;
	transfer.drawCount = 1u;
	transfer.draws[0] = {m_base->framebuffer, 0, 0, 0, transfer.quadCount};
	blit(entry.color, 0);
	m_resolves += transfer.quadCount;
#if BMSX_PLATFORM_SNESMINI
	// On the Mali-400 reusing the attachment can overtake its sampling
	// draw. Fence the read but wait only when this surface is written.
	entry.readers.submitted();
#endif
}

static GxGpuVramCopyRect allocationRegion(const GxGpuVramCopyRect& bounds) {
	// Allocation granularity, not a guest-coordinate conversion. Physical
	// extents remain within the installed, 64-pixel-aligned storage domain.
	return {bounds.left & ~63, bounds.top & ~63,
		(bounds.right + 63) & ~63, (bounds.bottom + 63) & ~63};
}

GLES2Texture* GxGpuDrawTargets::selectDisplay(const GxGpuPcrtcScanout& scanout,
	i32 width, i32 height, bool quantize) {
	releaseDisplay();
	if (scanout.compositionPath != GX_GPU_PCRTC_COMPOSE_LINEAR_DIRECT_CIRCUIT1
			|| scanout.outputWidth != static_cast<u32>(width) || scanout.outputHeight != static_cast<u32>(height)) return nullptr;
	const auto& circuit = scanout.circuits[0];
	const i32 x = circuit.framebufferX & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u);
	const i32 y = (circuit.linearFieldSourceY + circuit.framebufferX / GX_GPU_VRAM_X_ADDRESS_PERIOD) & (m_base->height - 1);
	i32 stride = circuit.linearFieldSourceRowStep;
	const i32 rows = circuit.fieldDisplayLineCount;
	const GxGpuVramCopyRect rect{x, y, x + width, y + (rows - 1) * stride + 1};
	if (!gxGpuPhysicalVramRectContains(m_baseBounds, rect)) return nullptr;
	Entry* owner = nullptr;
	for (auto& entry : m_entries) {
		if (!entry.valid || !gxGpuPhysicalVramRectsOverlap(rect, entry.bounds)) continue;
		if (!gxGpuPhysicalVramRectContains(entry.bounds, rect)) return nullptr;
		owner = &entry;
		break;
	}
	if (owner || quantize) {
		const auto& bounds = owner ? owner->bounds : m_baseBounds;
		m_view = owner ? owner->color : *m_base;
		m_view.displayX = x - bounds.left;
		m_view.displayY = y - bounds.top;
		// The LUT stores a new image. Only a source used as history
		// itself needs to keep its backing until the next display commit.
		if (!quantize) m_displayOwner = owner;
#if BMSX_PLATFORM_SNESMINI
		if (owner) m_view.readers = &owner->readers;
#endif
	} else {
		// Base VRAM also services GP0 uploads and texture reads; it cannot
		// be pinned. Keep just the visible rows, still in native RGB5_A1.
#if BMSX_PLATFORM_SNESMINI
		m_frontReaders.acquire();
#endif
		if (width > m_front.width || rows > m_front.height)
			allocate(m_front, std::max(width, m_front.width), std::max(rows, m_front.height));
		loadBacking(m_front, *m_base, width, rows, x, y, stride);
		stride = 1;
		m_view = m_front;
#if BMSX_PLATFORM_SNESMINI
		m_view.readers = &m_frontReaders;
#endif
	}
	const f32 scaleX = 1.0f / m_view.width;
	m_view.sourceTransform.x = width * scaleX;
	m_view.sourceTransform.z = m_view.displayX * scaleX;
	if (scanout.interlaced) {
		// Interpolate in field rows. Fragment selection precedes the
		// stride and source offset so bob never reads a neighbouring row.
		m_view.displayStride = stride;
		m_view.field = scanout.field;
		m_view.sourceTransform.y = -0.5f * height;
		m_view.sourceTransform.w = 0.5f * (height - m_view.field);
	} else {
		const f32 scaleY = 1.0f / m_view.height;
		m_view.sourceTransform.y = -height * scaleY;
		m_view.sourceTransform.w = (m_view.displayY + height) * scaleY;
	}
	return &m_view;
}

void GxGpuDrawTargets::loadBacking(GLES2Texture& target, GLES2Texture& source, i32 width, i32 rows,
	i32 x, i32 y, i32 rowStep) {
	auto& transfer = m_transfer;
	transfer.quadCount = 0;
	transfer.append(0, 0, width, rows, x, 0);
	transfer.drawCount = 1u;
	transfer.draws[0] = {target.framebuffer, 0, 0, 0, 1};
	m_backend->drawState.disable(GLES2Capability::Dither);
	m_backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	blit(source, 0, rowStep, y);
}

void GxGpuDrawTargets::detachDisplay(Entry& entry, bool overwrite) {
	const auto& bounds = entry.bounds;
	replaceBacking(entry, bounds.right - bounds.left, bounds.bottom - bounds.top);
	// A clear initializes the replacement before we restore any margins.
	// Other draws need the previous words, not just the visible crop.
	if (!overwrite) {
		loadBacking(entry.color, m_front, bounds.right - bounds.left, bounds.bottom - bounds.top, 0, 0, 1);
#if BMSX_PLATFORM_SNESMINI
		m_frontReaders.submitted();
#endif
	}
}

void GxGpuDrawTargets::replaceBacking(Entry& entry, i32 width, i32 height) {
	if (&entry == m_displayOwner) {
		m_displayOwner = nullptr;
		std::swap(entry.color, m_front);
#if BMSX_PLATFORM_SNESMINI
		std::swap(entry.readers.sync, m_frontReaders.sync);
		m_view.readers = &m_frontReaders;
#endif
	}
#if BMSX_PLATFORM_SNESMINI
	// Acquire the actual image before replacing it. On Utgard a fence on
	// an older attachment does not cover the current transfer to VRAM.
	entry.readers.acquire();
#endif
	// Storage follows the largest use of each axis in this backing.
	// A smaller area publishes neither unused columns nor unused rows.
	if (entry.color.width < width || entry.color.height < height) {
		allocate(entry.color, std::max((width + 63) & ~63, entry.color.width), std::max((height + 63) & ~63, entry.color.height));
		++m_resizes;
	}
	++m_revision;
}

bool GxGpuDrawTargets::select(const GxGpuVramCopyRect& bounds, u32 clearWord, GxGpuGeometry* geometry, u32 index) {
	++m_selections;
	const bool overwrite = clearWord != 0u;
	for (size_t i = 0; i < m_entries.size(); ++i) {
		auto& entry = m_entries[i];
		if (entry.valid && gxGpuPhysicalVramRectContains(entry.bounds, bounds)) {
			const bool full = overwrite && gxGpuPhysicalVramRectContains(bounds, entry.bounds);
			const bool pinned = m_displayOwner == &entry;
			if (pinned) detachDisplay(entry, overwrite);
#if BMSX_PLATFORM_SNESMINI
			if (!pinned) entry.readers.acquire();
#endif
			m_current = i; entry.used = ++m_clock;
			if (!overwrite || (!full && !pinned)) return false;
			clear(clearWord);
			if (!full) restoreDisplayMargins(entry, bounds);
			return true;
		}
	}
	// A proven clear owns exactly the written rectangle. The padding
	// of its backing is neither imported nor part of the VRAM mapping.
	auto region = bounds;
	if (geometry && !geometry->batches[index].clearWord) {
		region = geometry->projectDrawRegion(index, bounds, m_base->height);
		// Keep the extent already in use when a later run grows the same
		// target. Neither growth nor rounding can take a neighbour's words.
		for (const auto& entry : m_entries)
			if (entry.valid && gxGpuPhysicalVramRectsOverlap(bounds, entry.bounds))
				includeGxGpuVramCopyRect(region, entry.bounds);
		for (const auto& entry : m_entries) {
			const auto& b = entry.bounds;
			if (!entry.valid || !gxGpuPhysicalVramRectsOverlap(region, b)) continue;
			if (bounds.right <= b.left) region.right = b.left;
			else if (bounds.left >= b.right) region.left = b.right;
			else if (bounds.bottom <= b.top) region.bottom = b.top;
			else if (bounds.top >= b.bottom) region.top = b.bottom;
		}
	} else if (!overwrite) region = allocationRegion(bounds);
	invalidate(region, overwrite);
	m_current = !m_entries[0].valid ? 0 : (!m_entries[1].valid ? 1 : (m_entries[0].used <= m_entries[1].used ? 0 : 1));
	auto& entry = m_entries[m_current];
	if (entry.valid) materialize(entry);
	const i32 width = region.right - region.left, height = region.bottom - region.top;
	replaceBacking(entry, width, height);
	entry.bounds = region; entry.valid = true; entry.used = ++m_clock;
	if (overwrite) clear(clearWord);
	else loadBacking(entry.color, *m_base, width, height, region.left, region.top, 1);
	return overwrite;
}

void GxGpuDrawTargets::clear(u32 word) {
	auto& draw = m_backend->drawState;
	draw.bindFramebuffer(m_entries[m_current].color.framebuffer);
	draw.disable(GLES2Capability::ScissorTest);
	glClearColor(((word >> 3u) & 31u) / 31.0f, ((word >> 11u) & 31u) / 31.0f, ((word >> 19u) & 31u) / 31.0f, 0.0f);
	glClear(GL_COLOR_BUFFER_BIT);
}

// Keep the owner's extent when a smaller clear starts the next frame.
// One indexed draw imports only the words outside the proven fill.
void GxGpuDrawTargets::restoreDisplayMargins(const Entry& entry, const GxGpuVramCopyRect& cut) {
	auto& transfer = m_transfer;
	transfer.quadCount = 0;
	visitGxGpuVramMargins(entry.bounds, cut, [&](const GxGpuVramCopyRect& rect) {
		const i32 x = rect.left - entry.bounds.left, y = rect.top - entry.bounds.top;
		transfer.append(x, y, rect.right - rect.left, rect.bottom - rect.top, x, y);
	});
	transfer.drawCount = 1u;
	transfer.draws[0] = {entry.color.framebuffer, 0, 0, 0, transfer.quadCount};
	blit(m_front, 0);
#if BMSX_PLATFORM_SNESMINI
	m_frontReaders.submitted();
#endif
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
	// Even the padding in b's allocation could evict a smaller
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
	includeGxGpuVramCopyRect(m_damage[m_current], bounds);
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

void GxGpuDrawTargets::publishDamage() {
	for (const auto& bounds : m_damage) {
		if (!bounds.right) continue;
		includeGxGpuVramCopyRect(m_snapshotDirty, bounds);
		const auto cells = GxGpuVramCells::rectangle(bounds.left, bounds.top, bounds.right, bounds.bottom, m_base->height - 1u);
		for (auto& checkpoint : m_checkpoints) checkpoint.damage.mark(cells);
	}
	m_damage = {};
}

GxGpuVramCopyRect GxGpuDrawTargets::takeSnapshotDamage() {
	publishDamage();
	return std::exchange(m_snapshotDirty, {});
}

void GxGpuDrawTargets::replace(bool fromSnapshot) {
	for (auto& entry : m_entries) { entry.valid = false; entry.dirty.clear(); }
	m_damage = {};
	const auto all = GxGpuVramCells::rectangle(0, 0, m_base->width, m_base->height, m_base->height - 1u);
	for (auto& checkpoint : m_checkpoints) checkpoint.damage.mark(all);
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
	m_backend->drawState.bindFramebuffer(m_entries[m_current].color.framebuffer);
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
	releaseCheckpoints();
	glDeleteProgram(m_transfer.program);
	glDeleteBuffers(1, &m_transfer.vertexBuffer);
	glDeleteBuffers(1, &m_transfer.indexBuffer);
	glDeleteTextures(1, &m_front.id);
	glDeleteFramebuffers(1, &m_front.framebuffer);
	if (m_backend->profilesGxUploads()) std::fprintf(stderr,
		"[gx-cache] selections=%llu resizes=%llu resolves=%llu\n",
		static_cast<unsigned long long>(m_selections), static_cast<unsigned long long>(m_resizes),
		static_cast<unsigned long long>(m_resolves));
	for (auto& entry : m_entries) {
		glDeleteTextures(1, &entry.color.id);
		glDeleteFramebuffers(1, &entry.color.framebuffer);
	}
}

void GxGpuDrawTargets::releaseCheckpoints() {
	for (const auto& checkpoint : m_checkpoints) {
		glDeleteFramebuffers(1, &checkpoint.color.framebuffer);
		glDeleteTextures(1, &checkpoint.color.id);
	}
	m_checkpoints.clear();
	m_backend->invalidateContextState();
}

} // namespace bmsx
