#pragma once

#include "mali_fence.h"
#include "mali_pixmap.h"

namespace bmsx {

// One CPU-writable image per retained texture. The most recent draw (also
// a repeated presentation) owns the pages until its fence signals.
struct MaliUpload {
	MaliPixmap pixmap;
	void* pixels = nullptr;
	MaliFence readers;
	EGLImageKHR image = EGL_NO_IMAGE_KHR;

	~MaliUpload();
	void import(unsigned width, unsigned height, MaliPixelSize pixelSize);
};

} // namespace bmsx
