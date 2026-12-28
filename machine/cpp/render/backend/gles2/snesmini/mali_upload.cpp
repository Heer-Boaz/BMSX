#include "mali_upload.h"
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

void MaliUpload::import(unsigned width, unsigned height, MaliPixelSize pixelSize) {
	const int fd = mali_create_pixmap(&pixmap, width, height, pixelSize, nullptr);
	if (fd < 0) throw BMSX_RUNTIME_ERROR("ION allocation for GX scanout failed");
	const size_t bytes = pixmap.width * height * pixelSize;
	pixels = mmap(nullptr, bytes, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
	image = createImage(readers.display, EGL_NO_CONTEXT, EGL_NATIVE_PIXMAP_KHR, &pixmap, nullptr);
	close(fd);
	if (pixels == MAP_FAILED || image == EGL_NO_IMAGE_KHR) throw BMSX_RUNTIME_ERROR("Mali GX scanout import failed");
	bindImage(GL_TEXTURE_2D, image);
}

MaliUpload::~MaliUpload() {
	if (image != EGL_NO_IMAGE_KHR) destroyImage(readers.display, image);
	if (pixels && pixels != MAP_FAILED) munmap(pixels, pixmap.width * pixmap.height * pixmap.bytes_per_pixel);
}

} // namespace bmsx
