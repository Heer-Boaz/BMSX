#pragma once

#include "bmsx_libretro.h"
#include "render/video_output.h"

namespace bmsx {

inline constexpr char PICTURE_OPTION[] = "bmsx_picture";
inline constexpr char CRT_OPTION[] = "bmsx_crt_postprocessing";
inline constexpr char CRT_NOISE_OPTION[] = "bmsx_crt_noise";
inline constexpr char CRT_COLOR_BLEED_OPTION[] = "bmsx_crt_color_bleed";
inline constexpr char CRT_SCANLINES_OPTION[] = "bmsx_crt_scanlines";
inline constexpr char CRT_BLUR_OPTION[] = "bmsx_crt_blur";
inline constexpr char CRT_GLOW_OPTION[] = "bmsx_crt_glow";
inline constexpr char CRT_FRINGING_OPTION[] = "bmsx_crt_fringing";
inline constexpr char CRT_APERTURE_OPTION[] = "bmsx_crt_aperture";
inline constexpr char OPTION_OFF[] = "off";
inline constexpr char OPTION_ON[] = "on";
struct PictureMode {
	retro_core_option_value option;
	f32 visibleFraction;
};
inline constexpr PictureMode PICTURE_MODES[] = {
	{{"fit", "FIT"}, 1.0f},
	{{"overscan_2_5", "OVERSCAN 2.5%"}, 0.95f},
	{{"overscan_5", "OVERSCAN 5%"}, 0.90f},
};

struct PresentationRaster {
	i32 width, height;
	i32 insetX, insetY;
};

enum class LibretroAvInfoNotification : u8 {
	None,
	Geometry,
	System,
};

class LibretroVideoOutput final : public VideoOutput {
public:
	LibretroVideoOutput();
	void setEnvironment(retro_environment_t callback) { m_environment = callback; }
	void resetAvInfo(i32 picture);
	void clearFrontendAvInfo() { m_frontendAvInfoValid = false; }
	void getSystemAvInfo(retro_system_av_info& info);
	const retro_system_av_info& avInfo() const { return m_avInfo; }
	void setFrameRate(i64 ufpsScaled);
	void setDisplayAspect(f32 aspect);
	i32 picture() const { return m_picture; }
	void setPicture(i32 index);
	void selectPicture(i32 index);
	// Tells the frontend what the player chose; it remembers the option for the next game.
	void setOption(const char* key, const char* value);
	const PresentationRaster& raster() const { return m_raster; }
	// Init/reset/restore can stage parameters outside retro_run. Only the
	// presentation path publishes in-envelope geometry before acquiring its FBO.
	void stageScanoutSize(i32 width, i32 height, bool crt);
	i32 presentationScale(bool crt, i32 width, i32 height) const override;
	void setDisplaySize(i32 width, i32 height, i32 viewportWidth, i32 viewportHeight) override;
	// Driver-reinitializing System notifications belong to entry's safe frame
	// boundaries, never an active presenter/render-graph execution.
	LibretroAvInfoNotification publishPendingAvInfo();

private:
	void stageDisplaySize(i32 width, i32 height, i32 viewportWidth, i32 viewportHeight);
	LibretroAvInfoNotification pendingAvInfoNotification() const;
	retro_environment_t m_environment = nullptr;
	i32 m_picture = 0;
	f32 m_displayAspect;
	PresentationRaster m_raster{};
	i32 m_viewportWidth = 0;
	i32 m_viewportHeight = 0;
	retro_system_av_info m_avInfo{};
	retro_system_av_info m_frontendAvInfo{};
	bool m_frontendAvInfoValid = false;
};

} // namespace bmsx
