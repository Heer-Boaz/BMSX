#pragma once

#include <stdbool.h>
#include <stdint.h>

typedef enum BmsxVideoContextKind {
	BMSX_VIDEO_CONTEXT_FBDEV,
	BMSX_VIDEO_CONTEXT_SDL_SOFTWARE,
	BMSX_VIDEO_CONTEXT_SDL_GLES2,
} BmsxVideoContextKind;

typedef struct BmsxVideoSurface {
	uint8_t* pixels;
	int width;
	int height;
	int bits_per_pixel;
	int stride;
} BmsxVideoSurface;

BmsxVideoSurface* bmsx_video_context_open(
		BmsxVideoContextKind kind,
		bool hidden_window);
void bmsx_video_context_close(void);

bool bmsx_video_context_enable_gles2(void);
void* bmsx_video_context_get_gl_proc(const char* name);
void* bmsx_video_context_egl_display(void);
void bmsx_video_context_swap_buffers(void);

#ifdef BMSX_LIBRETRO_HOST_SDL
bool bmsx_video_context_refresh_drawable_size(void);
void bmsx_video_context_draw_software(const void* data, int width, int height, int pitch,
		int x, int y, int destination_width, int destination_height);
void bmsx_video_context_draw_message(const uint8_t* rgba, int width, int height, int stride,
		int x, int y, bool dirty);
void bmsx_video_context_read_software(uint8_t* rgba);
bool bmsx_video_context_window_point_to_surface(
		int window_x,
		int window_y,
		int* surface_x,
		int* surface_y);
#endif
