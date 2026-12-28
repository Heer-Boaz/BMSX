#pragma once

#ifdef __cplusplus
extern "C" {
#endif

// Mali fbdev native pixmap ABI. A dma-buf pixmap holds its fd in data.
// The driver keys the EGLImage by this struct's address; do not move it.
typedef struct MaliPixmap {
	unsigned height, width, bytes_per_pixel;
	unsigned char buffer_size, red_size, green_size, blue_size, alpha_size, luminance_size;
	unsigned flags;
	unsigned short* data;
	unsigned format;
} MaliPixmap;

typedef enum MaliPixelSize { MALI_RGB565 = 2, MALI_ARGB8888 = 4 } MaliPixelSize;

// Returns the owning dma-buf fd. disp2 requests a physical address;
// CPU readback requests a cached mapping and retains the ION descriptor
// for cache maintenance. Upload textures need neither.
int mali_create_pixmap(MaliPixmap* pixmap, unsigned width, unsigned height,
	MaliPixelSize pixel_size, unsigned* display_address, int* readback_ion);
int mali_invalidate_mapping(int ion, void* pixels, unsigned bytes);

#ifdef __cplusplus
}
#endif
