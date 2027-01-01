#pragma once

#include <stdbool.h>
#include <stdint.h>

// The display engine of the SNES Mini (sunxi disp2) scans the core's frame out
// at its own size from contiguous ION memory and scales it to the screen. Mali
// renders into that memory through one EGLImage per buffer; a presentation
// thread waits for each frame's fence, points display layer 0 at it and frees
// the buffer it replaced after the next vertical blank. The console
// framebuffer is not scanned while the scanout is open, so its 1280x720 costs
// no memory bandwidth. Layer 0 is the only layer this firmware composes.

// The HDMI panel clock is fixed at 720p60, independent of the cart's PCRTC.
enum { SNESMINI_SCANOUT_BUFFERS = 2, SNESMINI_VBLANK_PERIOD_NS = 16666667 };

typedef struct SnesminiScanoutWindow {
	int x;
	int y;
	int width;
	int height;
} SnesminiScanoutWindow;

typedef struct SnesminiScanoutStatistics {
	uint64_t shown;
	uint64_t timed_flips;
	uint64_t first_flip_ns;
	uint64_t last_flip_ns;
	uint64_t max_interval_ns;
	uint64_t page_wait_ns;
	uint64_t page_wait_max_ns;
	uint64_t fence_wait_ns;
	uint64_t fence_wait_max_ns;
	// Waits that ran to the end of a slice: a missed wake-up, or a slow frame.
	uint64_t fence_late;
} SnesminiScanoutStatistics;

// Allocates the buffers at the given size and returns their EGLImages.
void snesmini_scanout_open(void* egl_display, unsigned width, unsigned height, void* images[SNESMINI_SCANOUT_BUFFERS]);
// Stops presenting, shows the console framebuffer again and frees every buffer.
void snesmini_scanout_close(SnesminiScanoutStatistics* statistics);
// CLOCK_MONOTONIC at the last completed flip, or zero before the first.
uint64_t snesmini_scanout_vblank_ns(void);
// Do not write to the previous front page until the new one has latched.
void snesmini_scanout_wait_flip(void);
// Fences the GL commands issued so far and hands the buffer to the display.
void snesmini_scanout_flip(unsigned buffer, SnesminiScanoutWindow window, bool timed);
// Async-signal-safe: shows the console framebuffer again.
void snesmini_scanout_restore_display(void);
