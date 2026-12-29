#include "video_output.h"

#include "audio_output.h"
#include "machine/devices/gx/gpu_display.h"
#include "machine/devices/gx/gpu_pcrtc.h"
#include "spec/bmsx/model.h"
#include <algorithm>

namespace bmsx {

static constexpr f32 DISPLAY_ASPECT = static_cast<f32>(GX_GPU_DISPLAY_ASPECT_WIDTH) / GX_GPU_DISPLAY_ASPECT_HEIGHT;

LibretroVideoOutput::LibretroVideoOutput()
	: VideoOutput(gxGpuDisplayModeScreenWidth(GX_GPU_RESET_DISPLAY_MODE_WORD),
		gxGpuVerticalVisibleLines(GX_GPU_RESET_VERTICAL_DISPLAY_RANGE_WORD, GX_GPU_RESET_DISPLAY_MODE_WORD)) {
	resetAvInfo(0);
}

void LibretroVideoOutput::resetAvInfo(i32 picture) {
	m_picture = picture;
	// Standard libretro promises only the core's picture. Our own frontends
	// also report the space outside it, which needn't be cut off by overscan.
	m_displayAspect = DISPLAY_ASPECT;
	m_avInfo = {};
	m_avInfo.geometry.max_width = 1920u;
	m_avInfo.geometry.max_height = 1080u;
	m_avInfo.timing.sample_rate = DEFAULT_LIBRETRO_AUDIO_SAMPLE_RATE;
	setFrameRate(GX_GPU_PCRTC_RESET_REFRESH_UFPS_SCALED);
}

void LibretroVideoOutput::setFrameRate(i64 ufpsScaled) {
	m_avInfo.timing.fps = static_cast<double>(ufpsScaled) / static_cast<double>(HZ_SCALE);
}

void LibretroVideoOutput::getSystemAvInfo(retro_system_av_info& info) {
	info = m_avInfo;
	m_frontendAvInfo = m_avInfo;
	m_frontendAvInfoValid = true;
}

void LibretroVideoOutput::setDisplayAspect(f32 aspect) {
	m_displayAspect = aspect;
	if (m_picture != 0) setDisplaySize(m_raster.width, m_raster.height, m_viewportWidth, m_viewportHeight);
}

void LibretroVideoOutput::setPicture(i32 index) {
	if (m_picture == index) return;
	m_picture = index;
	setDisplaySize(m_raster.width, m_raster.height, m_viewportWidth, m_viewportHeight);
}

void LibretroVideoOutput::selectPicture(i32 index) {
	setOption(PICTURE_OPTION, PICTURE_MODES[index].option.value);
	setPicture(index);
}

void LibretroVideoOutput::setOption(const char* key, const char* value) {
	retro_variable variable{key, value};
	m_environment(RETRO_ENVIRONMENT_SET_VARIABLE, &variable);
}

void LibretroVideoOutput::stageDisplaySize(i32 width, i32 height, i32 viewportWidth, i32 viewportHeight) {
	m_viewportWidth = viewportWidth;
	m_viewportHeight = viewportHeight;
	// Zoom the fitted picture, clipping only where it crosses the screen.
	// Pick whole scanout pixels before applying CRT scale, so switching CRT
	// doesn't move the picture, pointer or overlay by half a game pixel.
	const f32 fraction = PICTURE_MODES[m_picture].visibleFraction;
	const f32 visibleX = std::min(1.0f, fraction * std::max(1.0f, m_displayAspect / DISPLAY_ASPECT));
	const f32 visibleY = std::min(1.0f, fraction * std::max(1.0f, DISPLAY_ASPECT / m_displayAspect));
	const i32 x = static_cast<i32>((1.0f - visibleX) * viewportWidth * 0.5f + 0.5f);
	const i32 y = static_cast<i32>((1.0f - visibleY) * viewportHeight * 0.5f + 0.5f);
	write_rect_bounds(visibleViewportBounds, static_cast<f32>(x), static_cast<f32>(y),
		static_cast<f32>(viewportWidth - x), static_cast<f32>(viewportHeight - y));
	m_raster = {width, height, x * width / viewportWidth, y * height / viewportHeight};
	auto& geometry = m_avInfo.geometry;
	geometry.base_width = static_cast<unsigned>(width - 2 * m_raster.insetX);
	geometry.base_height = static_cast<unsigned>(height - 2 * m_raster.insetY);
	geometry.aspect_ratio = DISPLAY_ASPECT * (visibleX / visibleY);
	if (geometry.base_width > geometry.max_width) {
		geometry.max_width = geometry.base_width;
	}
	if (geometry.base_height > geometry.max_height) {
		geometry.max_height = geometry.base_height;
	}
}

i32 LibretroVideoOutput::presentationScale(bool crt, [[maybe_unused]] i32 width, [[maybe_unused]] i32 height) const {
#if BMSX_PLATFORM_SNESMINI
	// Two contiguous scanout pages share the Mini's display heap. Keep
	// doubled targets within the same 640x512 envelope as native scanout.
	if (width > 320 || height > 256) return 1;
#endif
	return crt ? 2 : 1;
}

void LibretroVideoOutput::stageScanoutSize(i32 width, i32 height, bool crt) {
	const i32 scale = presentationScale(crt, width, height);
	stageDisplaySize(width * scale, height * scale, width, height);
}

void LibretroVideoOutput::setDisplaySize(i32 width, i32 height, i32 viewportWidth, i32 viewportHeight) {
	stageDisplaySize(width, height, viewportWidth, viewportHeight);
	if (pendingAvInfoNotification() == LibretroAvInfoNotification::Geometry) publishPendingAvInfo();
}

LibretroAvInfoNotification LibretroVideoOutput::pendingAvInfoNotification() const {
	if (!m_frontendAvInfoValid
			|| m_avInfo.geometry.max_width != m_frontendAvInfo.geometry.max_width
			|| m_avInfo.geometry.max_height != m_frontendAvInfo.geometry.max_height
			|| m_avInfo.timing.fps != m_frontendAvInfo.timing.fps
			|| m_avInfo.timing.sample_rate != m_frontendAvInfo.timing.sample_rate) {
		return LibretroAvInfoNotification::System;
	}
	if (m_avInfo.geometry.base_width != m_frontendAvInfo.geometry.base_width
			|| m_avInfo.geometry.base_height != m_frontendAvInfo.geometry.base_height
			|| m_avInfo.geometry.aspect_ratio != m_frontendAvInfo.geometry.aspect_ratio) {
		return LibretroAvInfoNotification::Geometry;
	}
	return LibretroAvInfoNotification::None;
}

LibretroAvInfoNotification LibretroVideoOutput::publishPendingAvInfo() {
	const LibretroAvInfoNotification notification = pendingAvInfoNotification();
	switch (notification) {
		case LibretroAvInfoNotification::None:
			return notification;
		case LibretroAvInfoNotification::Geometry:
			m_environment(RETRO_ENVIRONMENT_SET_GEOMETRY, &m_avInfo.geometry);
			break;
		case LibretroAvInfoNotification::System:
			m_environment(RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO, &m_avInfo);
			break;
	}
	m_frontendAvInfo = m_avInfo;
	m_frontendAvInfoValid = true;
	return notification;
}

} // namespace bmsx
