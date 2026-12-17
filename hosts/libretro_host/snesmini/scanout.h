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

enum { SNESMINI_SCANOUT_BUFFERS = 4 };

typedef struct SnesminiScanoutWindow {
	int x;
	int y;
	int width;
	int height;
} SnesminiScanoutWindow;

typedef struct SnesminiScanoutStatistics {
	uint64_t shown;
	uint64_t replaced;
	uint64_t fence_wait_ns;
	uint64_t fence_wait_max_ns;
} SnesminiScanoutStatistics;

// Allocates the buffers at the given size and returns their EGLImages. They
// hold RGB565: the guest's RGB555 colours fit exactly, and four buffers at the
// presentation target's size fit the CMA heap the kernel gives the display.
void snesmini_scanout_open(void* egl_display, unsigned width, unsigned height, void* images[SNESMINI_SCANOUT_BUFFERS]);
// Stops presenting, shows the console framebuffer again and frees every buffer.
void snesmini_scanout_close(SnesminiScanoutStatistics* statistics);
// The buffer the next frame renders into.
unsigned snesmini_scanout_acquire(void);
// Fences the GL commands issued so far and hands the buffer to the display.
void snesmini_scanout_queue(unsigned buffer, SnesminiScanoutWindow window);
// Async-signal-safe: shows the console framebuffer again.
void snesmini_scanout_restore_display(void);
