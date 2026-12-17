#pragma once

#include <linux/fb.h>
#include <sys/ioctl.h>

// Nintendo's sunxi disp2 layer ABI: arguments are {screen, layer, &info, 0}.
// Only layer 0 is composed. In normal mode a layer repeats its source over a
// larger window; in scaler mode it scales, once enabling the layer has given it
// a scaler. The console's pans rewrite only the layer's address and crop.
enum {
	DISP_LAYER_ENABLE = 0x40,
	DISP_LAYER_DISABLE = 0x41,
	DISP_LAYER_SET_INFO = 0x42,
	DISP_LAYER_GET_INFO = 0x43,
	DISPLAY_LAYER = 0,
	LAYER_WORK_MODE_NORMAL = 0,
	LAYER_WORK_MODE_SCALER = 4,
	LAYER_INFO_WORDS = 64,
	LAYER_INFO_MODE = 0,
	LAYER_INFO_WINDOW = 3,
	LAYER_INFO_ADDRESS = 7,
	LAYER_INFO_FRAMEBUFFER_SIZE = 10,
	LAYER_INFO_CROP = 20,
};

static inline int display_layer_command(int display, unsigned command, unsigned* info) {
	unsigned long arguments[4] = {0, DISPLAY_LAYER, (unsigned long)info, 0};
	return ioctl(display, command, arguments);
}

// Takes the layer's work mode, window and source from info; enabling it again
// gives it a scaler or gives one back.
static inline void display_layer_configure(int display, unsigned* info) {
	display_layer_command(display, DISP_LAYER_SET_INFO, info);
	display_layer_command(display, DISP_LAYER_DISABLE, NULL);
	display_layer_command(display, DISP_LAYER_ENABLE, NULL);
}

// The layer as the console framebuffer shows it, whatever a killed scanout
// left behind: the other words of info keep the layer's format and blending.
static inline void display_layer_console(unsigned* info, int display, int framebuffer) {
	struct fb_var_screeninfo variable;
	struct fb_fix_screeninfo fixed;
	ioctl(framebuffer, FBIOGET_VSCREENINFO, &variable);
	ioctl(framebuffer, FBIOGET_FSCREENINFO, &fixed);
	display_layer_command(display, DISP_LAYER_GET_INFO, info);
	info[LAYER_INFO_MODE] = LAYER_WORK_MODE_NORMAL;
	info[LAYER_INFO_WINDOW + 0] = 0u;
	info[LAYER_INFO_WINDOW + 1] = 0u;
	info[LAYER_INFO_WINDOW + 2] = variable.xres;
	info[LAYER_INFO_WINDOW + 3] = variable.yres;
	info[LAYER_INFO_ADDRESS] = (unsigned)fixed.smem_start;
	info[LAYER_INFO_FRAMEBUFFER_SIZE + 0] = variable.xres;
	info[LAYER_INFO_FRAMEBUFFER_SIZE + 1] = variable.yres;
	info[LAYER_INFO_CROP + 0] = 0u;
	info[LAYER_INFO_CROP + 1] = variable.yoffset;
	info[LAYER_INFO_CROP + 2] = variable.xres;
	info[LAYER_INFO_CROP + 3] = variable.yres;
}
