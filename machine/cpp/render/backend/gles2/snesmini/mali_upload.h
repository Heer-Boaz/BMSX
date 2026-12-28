#pragma once

#include "mali_pixmap.h"
#include <EGL/egl.h>
#include <EGL/eglext.h>

namespace bmsx {

// One CPU-writable image per retained texture. The most recent draw (also
// a repeated presentation) owns the pages until its fence signals.
struct MaliUpload {
	MaliPixmap pixmap;
	void* pixels = nullptr;
	EGLDisplay display = eglGetCurrentDisplay();
	EGLImageKHR image = EGL_NO_IMAGE_KHR;
	EGLSyncKHR fence = EGL_NO_SYNC_KHR;

	~MaliUpload();
	void import(unsigned width, unsigned height, MaliPixelSize pixelSize);
	void acquire();
	void submitted();
};

} // namespace bmsx
