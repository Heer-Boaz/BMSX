/*
 * backend.cpp - Software rendering backend implementation
 */

#include "backend.h"
#include "render/shared/software_pixels.h"
#include "render/presentation_chain.h"
#include "render/host_overlay/software/renderer.h"
#include "render/video_presenter.h"
#include "render/post/crt/noise.h"
#include <algorithm>
#include <cmath>

namespace bmsx {

std::vector<u8> SoftwareBackend::readColorTexture(TextureHandle handle, i32 width, i32 height) {
	// PCRTC alpha selects circuits, not opacity on the host's screen.
	const auto* src = static_cast<SoftwareTexture*>(handle)->data.data();
	const size_t count = static_cast<size_t>(width) * height;
	std::vector<u8> pixels(count * 4u);
	for (size_t i = 0; i < count; ++i) {
		const u32 pixel = src[i];
		pixels[i * 4] = static_cast<u8>(pixel >> 16);
		pixels[i * 4 + 1] = static_cast<u8>(pixel >> 8);
		pixels[i * 4 + 2] = static_cast<u8>(pixel);
		pixels[i * 4 + 3] = 255;
	}
	return pixels;
}

/* ============================================================================
 * SoftwareBackend implementation
 * ============================================================================ */

SoftwareBackend::SoftwareBackend(size_t gxGpuVramByteCount)
	: m_gx_gpu_software(gxGpuVramByteCount) {}

ScanoutBuffering SoftwareBackend::initializePresentation(VideoPresenter& presenter) {
	if (presenter.crtActive() && presenter.applyNoise) CRTPipeline::noiseTextureBytes();
	return ScanoutBuffering::Single;
}

void SoftwareBackend::releasePresentation() {}

void SoftwareBackend::activateDefaultRenderTarget() {
	// The presentation buffer is the only host target.
}

void SoftwareBackend::renderHost2D(const Host2DPipelineState& state, const HostOverlayFrame& frame) {
	beginHostOverlaySoftware(*this, state);
	for (size_t i = 0; i < frame.commandCount; ++i)
		renderHost2DEntrySoftware(*this, frame.commandKinds[i], frame.commandRefs[i]);
	endHostOverlaySoftware(*this);
}

void SoftwareBackend::resizePresentationTarget(i32 width, i32 height) {
	m_presentation_target.m_pixels.resize(
		static_cast<size_t>(width) * static_cast<size_t>(height));
	m_presentation_target.m_width = width;
	m_presentation_target.m_height = height;
	hostOverlayClip.reset(width, height, width, height);
}

TextureHandle SoftwareBackend::createColorTexture(i32 width, i32 height, bool clear) {
	auto* tex = new SoftwareTexture;
	tex->width = width;
	tex->height = height;
	tex->data.resize(static_cast<size_t>(width) * height, clear ? 0xff000000u : 0u);
	return tex;
}

void SoftwareBackend::destroyTexture(TextureHandle handle) {
	delete static_cast<SoftwareTexture*>(handle);
}

void SoftwareBackend::beginFrame() {}
void SoftwareBackend::endFrame() {}

// ─────────────────────────────────────────────────────────────────────────────
// Software-specific drawing primitives
// ─────────────────────────────────────────────────────────────────────────────

void SoftwareBackend::setPixel(i32 x, i32 y, u32 color) {
	if (x < 0 || x >= width() || y < 0 || y >= height()) return;

	i32 pixelsPerRow = width();
	framebuffer()[y * pixelsPerRow + x] = color;
}

void SoftwareBackend::blendPixel(i32 x, i32 y, u32 color) {
	if (x < 0 || x >= width() || y < 0 || y >= height()) return;
	const SoftwareColorBytes bytes{
		static_cast<u8>((color >> 16u) & 0xffu),
		static_cast<u8>((color >> 8u) & 0xffu),
		static_cast<u8>(color & 0xffu),
		static_cast<u8>((color >> 24u) & 0xffu),
	};
	if (bytes.a == 0u) return;

	i32 pixelsPerRow = width();
	i32 idx = y * pixelsPerRow + x;

	if (bytes.a == 255u) {
		framebuffer()[idx] = color;
		return;
	}

	blendSoftwareArgb(framebuffer()[idx], bytes.r, bytes.g, bytes.b, bytes.a);
}

void SoftwareBackend::drawLine(i32 x0, i32 y0, i32 x1, i32 y1, u32 color) {
	// Bresenham's line algorithm
	i32 dx = std::abs(x1 - x0);
	i32 dy = std::abs(y1 - y0);
	i32 sx = x0 < x1 ? 1 : -1;
	i32 sy = y0 < y1 ? 1 : -1;
	i32 err = dx - dy;

	while (true) {
		blendPixel(x0, y0, color);

		if (x0 == x1 && y0 == y1) break;

		i32 e2 = 2 * err;
		if (e2 > -dy) {
			err -= dy;
			x0 += sx;
		}
		if (e2 < dx) {
			err += dx;
			y0 += sy;
		}
	}
}

void SoftwareBackend::fillRect(i32 x, i32 y, i32 w, i32 h, u32 color) {
	// Raster bounds are programmed at the host overlay pass boundary.
	i32 x0 = std::max(hostOverlayClip.left, x);
	i32 y0 = std::max(hostOverlayClip.top, y);
	i32 x1 = std::min(hostOverlayClip.right, x + w);
	i32 y1 = std::min(hostOverlayClip.bottom, y + h);

	if (x0 >= x1 || y0 >= y1) return;

	i32 pixelsPerRow = width();

	if (((color >> 24u) & 0xffu) == 255u) {
		for (i32 py = y0; py < y1; ++py) {
			u32* row = framebuffer() + py * pixelsPerRow;
			for (i32 px = x0; px < x1; ++px) {
				row[px] = color;
			}
		}
	} else {
		// Alpha blended fill
		for (i32 py = y0; py < y1; ++py) {
			for (i32 px = x0; px < x1; ++px) {
				blendPixel(px, py, color);
			}
		}
	}
}

void SoftwareBackend::drawRect(i32 x, i32 y, i32 w, i32 h, u32 color) {
	// Top and bottom edges
	drawLine(x, y, x + w - 1, y, color);
	drawLine(x, y + h - 1, x + w - 1, y + h - 1, color);
	// Left and right edges
	drawLine(x, y, x, y + h - 1, color);
	drawLine(x + w - 1, y, x + w - 1, y + h - 1, color);
}

void SoftwareBackend::presentTexture(TextureHandle texture) {
	const auto& source = *static_cast<SoftwareTexture*>(texture);
	const u32* const sourcePixels = source.data.data();
	blitOpaquePixels(sourcePixels, source.width, source.height, framebuffer(), width(),
		0, 0, width(), height(), 0, 0, width(), height());
}

} // namespace bmsx
