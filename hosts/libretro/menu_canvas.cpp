#include "menu_canvas.h"
#include "marked_button.h"
#include "render/host_overlay/atlas.h"
#include <array>
#include <cmath>

namespace bmsx {
namespace {
constexpr u32 kShadowColor = 0xff06082au, kWhiteColor = 0xffffffffu;
constexpr u32 kLitEdgeColor = 0x6bffffffu, kDarkEdgeColor = 0x80000014u;
constexpr u32 kWindowEdgeColor = 0xff9db4ffu, kBarEdgeColor = 0xff5b74dcu;
constexpr std::array<u32, 2> kRingColors{0xffffd873u, 0xfffff0b8u};
constexpr u32 kRingShadowColor = 0xff8a3a10u;
constexpr f64 kRingPeriodMs = 1600;
constexpr char kFill[] = "menu_fill", kTile[] = "menu_tile";
constexpr i32 kTileImageHeight = 32, kStripWidth = 32;
constexpr u32 kWindowAlpha = 0xe2u;
constexpr std::array<f64, 3> kWindowRight{0.72, 0.62, 0.8};
}

void HostMenuCanvas::begin(i32 width, i32 height, BFont& font, f64 timeMs) {
	m_width = width;
	m_height = height;
	m_imageCount = m_labelCount = 0;
	m_hits.clear();
	m_commandKinds.clear();
	m_commandRefs.clear();
	m_font = &font;
	this->timeMs = timeMs;
}

void HostMenuCanvas::hit(i32 column, i32 left, i32 top, i32 width, i32 height) {
	m_hits.push_back({target(row, column), left, top, left + width, top + height});
}

i32 HostMenuCanvas::targetAt(i32 x, i32 y) const {
	for (size_t at = m_hits.size(); at > 0; --at) {
		const Hit& hit = m_hits[at - 1];
		if (x >= hit.left && x < hit.right && y >= hit.top && y < hit.bottom) return hit.target;
	}
	return -1;
}

void HostMenuCanvas::fill(i32 left, i32 top, i32 width, i32 height, u32 color) {
	image(kFill, left, top, static_cast<f32>(width), static_cast<f32>(height), color);
}

void HostMenuCanvas::icon(const char* imgid, i32 left, i32 top, u32 color) {
	if (color != MenuColor::Dark) image(imgid, left + 1, top + 1, 1, 1, kShadowColor);
	image(imgid, left, top, 1, 1, color);
}

void HostMenuCanvas::iconIn(const char* imgid, i32 left, i32 top, i32 width, i32 height, u32 color) {
	const HostSystemAtlasImage& image = hostSystemAtlasImage(imgid);
	icon(imgid, left + ((width - image.width) >> 1), top + ((height - image.height) >> 1), color);
}

void HostMenuCanvas::text(const std::string& text, i32 left, i32 top, u32 color) {
	if (color != MenuColor::Dark) label(text, left + 1, top + 1, kShadowColor);
	label(text, left, top, color);
}

void HostMenuCanvas::textIn(const std::string& text, i32 left, i32 top, i32 width, u32 color) {
	this->text(text, left + ((width - textWidth(text)) >> 1), top, color);
}

void HostMenuCanvas::textRight(const std::string& text, i32 right, i32 top, u32 color) {
	this->text(text, right - textWidth(text), top, color);
}

void HostMenuCanvas::tile(i32 left, i32 top, i32 width, i32 height, u32 color) {
	image(kTile, left, top, static_cast<f32>(width), static_cast<f32>(height) / kTileImageHeight, color);
	fill(left, top, width, 1, kLitEdgeColor);
	fill(left, top + 1, 1, height - 1, kLitEdgeColor);
	fill(left + 1, top + height - 1, width - 1, 1, kDarkEdgeColor);
	fill(left + width - 1, top + 1, 1, height - 2, kDarkEdgeColor);
}

void HostMenuCanvas::ring(i32 left, i32 top, i32 width, i32 height) {
	const u32 color = kRingColors[std::fmod(timeMs, kRingPeriodMs) < kRingPeriodMs / 2 ? 1 : 0];
	fill(left - 2, top - 2, width + 4, 1, color);
	fill(left - 2, top - 1, 1, height + 3, color);
	fill(left - 1, top - 1, width + 2, 1, MenuColor::Gold);
	fill(left - 1, top, 1, height + 1, MenuColor::Gold);
	fill(left, top + height, width + 1, 1, MenuColor::GoldEdge);
	fill(left + width, top, 1, height, MenuColor::GoldEdge);
	fill(left - 1, top + height + 1, width + 3, 1, kRingShadowColor);
	fill(left + width + 1, top - 1, 1, height + 2, kRingShadowColor);
}

void HostMenuCanvas::window(i32 top) {
	for (i32 left = 0; left < m_width; left += kStripWidth) {
		const f64 at = static_cast<f64>(left) / m_width;
		u32 color = kWindowAlpha;
		for (const f64 end : kWindowRight) color = color << 8u | static_cast<u32>(std::lround(255 * (1 + (end - 1) * at)));
		image("menu_window", left, top, 1, 1, color);
	}
	fill(0, top, m_width, 1, kWindowEdgeColor);
}

void HostMenuCanvas::bar(i32 top) {
	for (i32 left = 0; left < m_width; left += kStripWidth) image("menu_bar", left, top, 1, 1, kWhiteColor);
	fill(0, top, m_width, 1, kBarEdgeColor);
}

void HostMenuCanvas::image(const char* imgid, i32 left, i32 top, f32 scaleX, f32 scaleY, u32 color) {
	if (m_imageCount == m_images.size()) m_images.emplace_back().layer = Layer2D::IDE;
	HostImageRenderSubmission& image = m_images[m_imageCount++];
	image.imgid = imgid;
	image.pos.x = static_cast<f32>(left); image.pos.y = static_cast<f32>(top);
	image.scale = {scaleX, scaleY};
	image.colorize = color;
	m_commandKinds.push_back(Host2DKind::Img);
	m_commandRefs.push_back({.img = &image});
}

void HostMenuCanvas::label(const std::string& text, i32 left, i32 top, u32 color) {
	if (m_labelCount == m_labels.size()) configureLabel(m_labels.emplace_back(), 0, color);
	GlyphRenderSubmission& label = m_labels[m_labelCount++];
	setLabelText(label, text);
	label.font = m_font;
	label.x = static_cast<f32>(left); label.y = static_cast<f32>(top);
	label.color = color;
	m_commandKinds.push_back(Host2DKind::Glyphs);
	m_commandRefs.push_back({.glyphs = &label});
}

} // namespace bmsx
