#include "mali_mapped_image.h"
#include "common/primitives.h"

#include <GLES2/gl2.h>
#include <GLES2/gl2ext.h>
#include <sys/mman.h>
#include <unistd.h>

namespace bmsx {
namespace {

const auto createImage = reinterpret_cast<PFNEGLCREATEIMAGEKHRPROC>(eglGetProcAddress("eglCreateImageKHR"));
const auto destroyImage = reinterpret_cast<PFNEGLDESTROYIMAGEKHRPROC>(eglGetProcAddress("eglDestroyImageKHR"));
const auto bindImage = reinterpret_cast<PFNGLEGLIMAGETARGETTEXTURE2DOESPROC>(eglGetProcAddress("glEGLImageTargetTexture2DOES"));

} // namespace

void MaliMappedImage::import(unsigned width, unsigned height, MaliPixelSize pixelSize, Direction direction) {
	const bool readback = direction == Direction::Readback;
	const int fd = mali_create_pixmap(&pixmap, width, height, pixelSize, nullptr, readback ? &m_ion : nullptr);
	if (fd < 0) throw BMSX_RUNTIME_ERROR("ION allocation for GX image failed");
	const size_t bytes = pixmap.width * height * pixelSize;
	pixels = mmap(nullptr, bytes, readback ? PROT_READ : PROT_WRITE, MAP_SHARED, fd, 0);
	image = createImage(access.display, EGL_NO_CONTEXT, EGL_NATIVE_PIXMAP_KHR, &pixmap, nullptr);
	close(fd);
	if (pixels == MAP_FAILED || image == EGL_NO_IMAGE_KHR) throw BMSX_RUNTIME_ERROR("Mali GX image import failed");
	bindImage(GL_TEXTURE_2D, image);
}

const void* MaliMappedImage::read(unsigned width, unsigned height) {
	access.submitted();
	access.acquire();
	const unsigned bytes = ((height - 1u) * pixmap.width + width) * pixmap.bytes_per_pixel;
	if (mali_invalidate_mapping(m_ion, pixels, bytes) != 0)
		throw BMSX_RUNTIME_ERROR("Mali GX readback cache invalidation failed");
	return pixels;
}

MaliMappedImage::~MaliMappedImage() {
	if (image != EGL_NO_IMAGE_KHR) destroyImage(access.display, image);
	if (pixels && pixels != MAP_FAILED) munmap(pixels, pixmap.width * pixmap.height * pixmap.bytes_per_pixel);
	if (m_ion >= 0) close(m_ion);
}

} // namespace bmsx
