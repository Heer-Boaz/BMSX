#include "render/backend/gles2/gx_gpu_draw_targets.h"
#include "render/backend/gles2/gx_gpu_geometry.h"
#include "render/backend/gles2/shaders/gx_gpu_shaders.h"
#include "render/backend/gles2/texture_units.h"

namespace bmsx {
namespace {
constexpr GLuint kGxGpuTransferPositionAttrib = 0u;
constexpr GLuint kGxGpuTransferSourceAttrib = 1u;
constexpr std::array<GLES2AttributeBinding, 2u> kGxGpuTransferAttributeBindings{{
	{ kGxGpuTransferPositionAttrib, "a_position" },
	{ kGxGpuTransferSourceAttrib, "a_source" },
}};

} // namespace

void GxGpuDrawTargets::Transfer::initialize(OpenGLES2Backend& backend,
	const char* vramShaderDefines, std::span<u16> quadIndices) {
	program = backend.buildProgram(kGxGpuTransferVertexShader, kGxGpuTransferFragmentShader,
		"gx_gpu_transfer", vramShaderDefines, kGxGpuTransferAttributeBindings);
	backend.drawState.useProgram(program);
	glUniform1i(glGetUniformLocation(program, "u_source"), GLES2_TEXTURE_UNIT_GX_TRANSFER);
	setMaskBitUniform = glGetUniformLocation(program, "u_setMaskBit");
	sourceScale = glGetUniformLocation(program, "u_sourceScale");
	glGenBuffers(1, &vertexBuffer);
	glGenBuffers(1, &indexBuffer);
	// Transfer strips always expand the same way. Build their immutable
	// indices once, in the stream storage before its first draw.
	static_assert(kQuadCapacity <= GxGpuGeometry::kCapacity);
	for (u32 i = 0; i < kQuadCapacity; ++i)
		gxGpuWriteQuadIndices(quadIndices.data() + i * 6u, i * 4u);
	backend.drawState.bindBuffer(GL_ELEMENT_ARRAY_BUFFER, indexBuffer);
	glBufferData(GL_ELEMENT_ARRAY_BUFFER, kQuadCapacity * 6u * sizeof(u16), quadIndices.data(), GL_STATIC_DRAW);
}

// A nearest transfer connects distinct color attachments. Unlike GP0
// pages and VRAM, a resident surface need not have power-of-two dimensions.
void GxGpuDrawTargets::blit(GLES2Texture& source, u32 maskBitMode, i32 rowStep, i32 sourceY) {
	auto& transfer = m_transfer;
	m_backend->drawState.useProgram(transfer.program);
	if (source.width != transfer.sourceWidth || source.height != transfer.sourceHeight
			|| rowStep != transfer.rowStep || sourceY != transfer.sourceY) {
		// In a field extraction the first sample still lands at sourceY + 0.5.
		const f32 scaleY = 1.0f / source.height;
		glUniform3f(transfer.sourceScale, 1.0f / source.width, rowStep * scaleY, (sourceY + 0.5f * (1 - rowStep)) * scaleY);
		transfer.rowStep = rowStep;
		transfer.sourceY = sourceY;
		transfer.sourceWidth = source.width;
		transfer.sourceHeight = source.height;
	}
	const bool set = gxGpuMaskBitSetWhileDrawing(maskBitMode);
	if (transfer.setMaskBit != set) {
		glUniform1i(transfer.setMaskBitUniform, set);
		transfer.setMaskBit = set;
	}
	m_backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_TRANSFER);
	m_backend->bindTexture2D(&source);

	using Vertex = Transfer::Vertex;
	const GLsizeiptr vertexByteCount = static_cast<GLsizeiptr>(transfer.quadCount * 4u * sizeof(Vertex));
	auto& state = m_backend->drawState;
	state.bindBuffer(GL_ARRAY_BUFFER, transfer.vertexBuffer);
	state.bindBuffer(GL_ELEMENT_ARRAY_BUFFER, transfer.indexBuffer);
	glBufferData(GL_ARRAY_BUFFER, vertexByteCount, transfer.vertices.data(), GL_STREAM_DRAW);
	state.disable(GLES2Capability::DepthTest);
	state.depthMask(GL_FALSE);
	state.disable(GLES2Capability::CullFace);
	bindOpaque(maskBitMode);
	state.disable(GLES2Capability::ScissorTest);
	state.enableVertexAttribArray(kGxGpuTransferPositionAttrib);
	state.vertexAttribPointer(kGxGpuTransferPositionAttrib, 2, GL_UNSIGNED_SHORT, GL_FALSE,
		sizeof(Vertex), nullptr);
	state.enableVertexAttribArray(kGxGpuTransferSourceAttrib);
	state.vertexAttribPointer(kGxGpuTransferSourceAttrib, 2, GL_UNSIGNED_SHORT, GL_FALSE,
		sizeof(Vertex), reinterpret_cast<const void*>(offsetof(Vertex, u)));
	for (size_t i = 0; i < transfer.drawCount; ++i) {
		const auto& draw = transfer.draws[i];
		state.bindFramebuffer(draw.framebuffer);
		state.viewport(-draw.left, -draw.top, m_base->width, m_base->height);
		glDrawElements(GL_TRIANGLES, draw.quadCount * 6u, GL_UNSIGNED_SHORT,
			reinterpret_cast<const void*>(draw.firstQuad * 6u * sizeof(u16)));
	}
}

void GxGpuDrawTargets::Transfer::append(u32 x, u32 y, u32 width, u32 height, u32 u, u32 v) {
	const u16 x0 = static_cast<u16>(x), x1 = static_cast<u16>(x + width);
	const u16 y0 = static_cast<u16>(y), y1 = static_cast<u16>(y + height);
	const u16 u0 = static_cast<u16>(u), u1 = static_cast<u16>(u + width);
	const u16 v0 = static_cast<u16>(v), v1 = static_cast<u16>(v + height);
	auto* out = vertices.data() + quadCount++ * 4u;
	out[0] = {x0, y0, u0, v0};
	out[1] = {x1, y0, u1, v0};
	out[2] = {x0, y1, u0, v1};
	out[3] = {x1, y1, u1, v1};
}

// A cell can straddle resident edges. Only the portions outside all
// live regions belong to the base texture, both for uploads and history.
template<class Emit>
void GxGpuDrawTargets::visitBase(const GxGpuVramCopyRect& bounds, const Emit& emit, size_t index) const {
	while (index < m_entries.size()) {
		const auto& entry = m_entries[index++];
		if (!entry.valid || !gxGpuPhysicalVramRectsOverlap(bounds, entry.bounds)) continue;
		const auto cut = gxGpuPhysicalVramIntersection(bounds, entry.bounds);
		visitGxGpuVramMargins(bounds, cut, [&](const GxGpuVramCopyRect& margin) {
			visitBase(margin, emit, index);
		});
		return;
	}
	emit(bounds);
}

// One source view is latched for this transfer. Split its physical writes
// before emitting vertices, so each framebuffer receives a single draw and
// no pixel or quad is replayed through another owner's scissor.
template<u8 Kind, class Emit>
void GxGpuDrawTargets::prepareTransfer(u32 x, u32 y, u32 width,
	u32 rows, u32 tail, u32 yAddressWord, Emit emit) {
	auto& transfer = m_transfer;
	// Up to two horizontal and two vertical spans, plus a partial final row.
	std::array<GxGpuVramCopyRect, 6> pieces;
	size_t count = 0;
	const auto collect = [&](const GxGpuVramCopyRect& bounds) {
		includeGxGpuVramCopyRect(m_damage[kRegionCount], bounds);
		pieces[count++] = bounds;
	};
	visitGxGpuVramRects(x, y, width, rows, yAddressWord, m_base->height, collect);
	if (tail != 0u) visitGxGpuVramRects(x, y + rows, tail, 1u, yAddressWord, m_base->height, collect);

	const auto area = std::span{pieces}.first(count);
	if constexpr (Kind == GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) {
		if (m_displayOwner && m_displayOwner->valid) {
			for (const auto& bounds : area) {
				if (!gxGpuPhysicalVramRectsOverlap(m_displayOwner->bounds, bounds)) continue;
				detachDisplay(*m_displayOwner, false);
				break;
			}
		}
	}
	transfer.quadCount = 0;
	transfer.drawCount = 0;
	// A VRAM copy has already selected owners for all destination pieces.
	// Only an upload can write the base; a copy samples that attachment.
	if constexpr (Kind == GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) {
		for (const auto& bounds : area) visitBase(bounds, emit);
		if (transfer.quadCount != 0)
			transfer.draws[transfer.drawCount++] = {m_base->framebuffer, 0, 0, 0, transfer.quadCount};
	}
	for (auto& entry : m_entries) {
		if (!entry.valid) continue;
		const u32 first = transfer.quadCount;
		for (const auto& bounds : area) {
			if (!gxGpuPhysicalVramRectsOverlap(entry.bounds, bounds)) continue;
			const auto damage = gxGpuPhysicalVramIntersection(entry.bounds, bounds);
			entry.dirty.mark(GxGpuVramCells::rectangle(damage.left, damage.top, damage.right, damage.bottom, m_base->height - 1u));
			emit(damage);
		}
		if (transfer.quadCount != first) {
#if BMSX_PLATFORM_SNESMINI
			entry.readers.acquire();
#endif
			transfer.draws[transfer.drawCount++] = {entry.color.framebuffer, entry.bounds.left, entry.bounds.top,
				first, transfer.quadCount - first};
		}
	}
}

// Retired primitive bounds hold the dirty runs for this slot. Route them
// by owner before rasterization: one nearest blit per contributing texture.
bool GxGpuDrawTargets::captureCheckpoint(size_t slot, std::span<GxGpuVramCopyRect> regions) {
	auto& transfer = m_transfer;
	publishDamage();
	if (slot >= m_checkpoints.size()) m_checkpoints.resize(slot + 1u);
	auto& checkpoint = m_checkpoints[slot];
	auto& target = checkpoint.color;
	if (!target.id) {
		allocate(target, m_base->width, m_base->height);
		checkpoint.damage.mark(GxGpuVramCells::rectangle(0, 0, target.width, target.height, target.height - 1u));
	}
	// Alternating dirty columns give the most runs per row. Each edge of
	// an owner can then split at most one run per refined cell interval.
	constexpr size_t cells = GxGpuVramCells::kCount;
	constexpr size_t runs = cells * cells / 2u;
	static_assert(runs <= GxGpuGeometry::kCapacity);
	static_assert(runs + 4u * kRegionCount * (cells + 2u * kRegionCount) <= Transfer::kQuadCapacity);
	size_t count = 0;
	checkpoint.damage.consume(nullptr, [&](i32 left, i32 top, i32 right, i32 bottom) {
		regions[count++] = {left, top, right, bottom};
	});
	if (!count) return false;
	regions = regions.first(count);
	auto& state = m_backend->drawState;
	state.disable(GLES2Capability::Dither);
	state.disable(GLES2Capability::StencilTest);
	state.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);

	transfer.quadCount = 0;
	transfer.drawCount = 1u;
	const auto store = [&](GLES2Texture& source) {
		if (!transfer.quadCount) return;
		transfer.draws[0] = {target.framebuffer, 0, 0, 0, transfer.quadCount};
		blit(source, 0);
		transfer.quadCount = 0;
	};
	for (const auto& region : regions) {
		visitBase(region, [&](const GxGpuVramCopyRect& b) {
			transfer.append(b.left, b.top, b.right - b.left, b.bottom - b.top, b.left, b.top);
		});
	}
	store(*m_base);
	for (auto& entry : m_entries) {
		if (!entry.valid) continue;
		for (const auto& region : regions) {
			if (!gxGpuPhysicalVramRectsOverlap(region, entry.bounds)) continue;
			const auto b = gxGpuPhysicalVramIntersection(region, entry.bounds);
			transfer.append(b.left, b.top, b.right - b.left, b.bottom - b.top,
				b.left - entry.bounds.left, b.top - entry.bounds.top);
		}
		store(entry.color);
	}
	return true;
}

void GxGpuDrawTargets::restoreCheckpoint(size_t slot) {
	auto& transfer = m_transfer;
	replace(false);
	auto& checkpoint = m_checkpoints[slot];
	checkpoint.damage.clear();
	transfer.quadCount = 0;
	transfer.append(0, 0, m_base->width, m_base->height, 0, 0);
	transfer.drawCount = 1u;
	transfer.draws[0] = {m_base->framebuffer, 0, 0, 0, 1};
	auto& state = m_backend->drawState;
	state.disable(GLES2Capability::Dither);
	state.disable(GLES2Capability::StencilTest);
	state.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	blit(checkpoint.color, 0);
}

void GxGpuDrawTargets::upload(GLES2Texture& source, u32 sourceOffset, u32 x, u32 y,
	u32 width, u32 rows, u32 tail, u32 yAddressWord, u32 maskBitMode) {
	auto& transfer = m_transfer;
	constexpr u32 xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u;
	const u32 yMask = gxGpuVramYAddressMask(yAddressWord) & (m_base->height - 1u);
	prepareTransfer<GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM>(x, y, width, rows, tail, yAddressWord, [&](const GxGpuVramCopyRect& rect) {
		const u32 start = sourceOffset + ((rect.top - y) & yMask) * width + ((rect.left - x) & xMask);
		const u32 height = rect.bottom - rect.top;
		// A full-pitch payload has the same source span on every row.
		const u32 runHeight = width == GX_GPU_VRAM_X_ADDRESS_PERIOD ? height : 1u;
		for (u32 row = 0; row < height; row += runHeight) {
			u32 pixel = start + row * width;
			u32 targetX = rect.left, remaining = rect.right - rect.left;
			while (remaining != 0u) {
				const u32 sourceX = pixel & xMask;
				const u32 columns = gxGpuVramWrappedWidth(sourceX, remaining);
				transfer.append(targetX, rect.top + row, columns, runHeight, sourceX,
					pixel / GX_GPU_VRAM_X_ADDRESS_PERIOD);
				remaining -= columns;
				pixel += columns;
				targetX += columns;
			}
		}
	});
	if (transfer.quadCount) blit(source, maskBitMode);
}

void GxGpuDrawTargets::copy(GxGpuDirtyRegions& demand, u32 sourceX, u32 sourceY, u32 x, u32 y,
	u32 width, u32 height, u32 yAddressWord, u32 feedbackX, u32 maskBitMode) {
	auto& transfer = m_transfer;
	constexpr u32 xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u;
	const u32 yMask = gxGpuVramYAddressMask(yAddressWord) & (m_base->height - 1u);
	// Piece p can point at p earlier pieces and at itself. Project once
	// for all rows, before any destination seam or owner splits the row.
	constexpr u32 pieces = GX_GPU_VRAM_X_ADDRESS_PERIOD / GX_GPU_VRAM_COPY_LATCH_WIDTH;
	constexpr u32 maxStrips = pieces * (pieces + 1u) / 2u;
	// Four destination rectangles, two owners, four possible source wraps.
	static_assert(maxStrips * 4u * kRegionCount * 4u <= Transfer::kQuadCapacity);
	struct Strip { u16 first, end, source; };
	std::array<Strip, maxStrips> strips;
	u32 count = 0u;
	const bool dirty = hasDirtyTargets();
	visitGxGpuVramCopyStrips(width, feedbackX, [&](u32 dst, u32 src, u32 columns) {
		const u32 u = (sourceX + src) & xMask;
		strips[count++] = {static_cast<u16>(dst), static_cast<u16>(dst + columns), static_cast<u16>(u)};
		if (dirty) visitGxGpuVramRects(u, sourceY, columns, height, yAddressWord, m_base->height,
			[&](const auto& rect) {
				demand.mark(GxGpuVramCells::rectangle(rect.left, rect.top, rect.right, rect.bottom, m_base->height - 1u));
			});
	});
	if (dirty) synchronizeSource(demand);
	prepareTransfer<GX_GPU_COMMAND_COPY_VRAM_TO_VRAM>(x, y, width, height, 0u, yAddressWord,
		[&](const GxGpuVramCopyRect& rect) {
			const u32 first = (rect.left - x) & xMask, end = first + rect.right - rect.left;
			const u32 v = (sourceY + rect.top - y) & yMask;
			for (const auto& strip : std::span{strips}.first(count)) {
				if (strip.first >= end) break;
				if (strip.end <= first) continue;
				const u32 start = std::max<u32>(first, strip.first);
				const u32 u = (strip.source + start - strip.first) & xMask;
				const u32 columns = std::min<u32>(end, strip.end) - start;
				visitGxGpuVramRects(u, v, columns, rect.bottom - rect.top, yAddressWord, m_base->height,
					[&](const GxGpuVramCopyRect& source) {
						transfer.append(rect.left + start - first + ((source.left - u) & xMask),
							rect.top + ((source.top - v) & yMask), source.right - source.left,
							source.bottom - source.top, source.left, source.top);
					});
			}
		});
	blit(*m_base, maskBitMode);
}

} // namespace bmsx
