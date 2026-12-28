#pragma once

#include "mali_fence.h"
#include "mali_pixmap.h"

namespace bmsx {

// Shared linear surface for a CPU-produced scanout or GPU-produced readback.
// Transfer ownership to the CPU only after the last GPU use has completed.
struct MaliMappedImage {
	enum class Direction { Upload, Readback };
	MaliPixmap pixmap;
	void* pixels = nullptr;
	MaliFence access;
	EGLImageKHR image = EGL_NO_IMAGE_KHR;

	~MaliMappedImage();
	void import(unsigned width, unsigned height, MaliPixelSize pixelSize, Direction direction);
	const void* read(unsigned width, unsigned height);

private:
	int m_ion = -1;
};

} // namespace bmsx
