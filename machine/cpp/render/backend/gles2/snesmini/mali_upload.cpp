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
const auto createSync = reinterpret_cast<PFNEGLCREATESYNCKHRPROC>(eglGetProcAddress("eglCreateSyncKHR"));
const auto waitSync = reinterpret_cast<PFNEGLCLIENTWAITSYNCKHRPROC>(eglGetProcAddress("eglClientWaitSyncKHR"));
const auto destroySync = reinterpret_cast<PFNEGLDESTROYSYNCKHRPROC>(eglGetProcAddress("eglDestroySyncKHR"));

} // namespace

void MaliUpload::import(unsigned width, unsigned height, MaliPixelSize pixelSize) {
	const int fd = mali_create_pixmap(&pixmap, width, height, pixelSize, nullptr);
	if (fd < 0) throw BMSX_RUNTIME_ERROR("ION allocation for GX scanout failed");
	const size_t bytes = pixmap.width * height * pixelSize;
	pixels = mmap(nullptr, bytes, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
	image = createImage(display, EGL_NO_CONTEXT, EGL_NATIVE_PIXMAP_KHR, &pixmap, nullptr);
	close(fd);
	if (pixels == MAP_FAILED || image == EGL_NO_IMAGE_KHR) throw BMSX_RUNTIME_ERROR("Mali GX scanout import failed");
	bindImage(GL_TEXTURE_2D, image);
}

MaliUpload::~MaliUpload() {
	if (fence != EGL_NO_SYNC_KHR) destroySync(display, fence);
	if (image != EGL_NO_IMAGE_KHR) destroyImage(display, image);
	if (pixels && pixels != MAP_FAILED) munmap(pixels, pixmap.width * pixmap.height * pixmap.bytes_per_pixel);
}

void MaliUpload::acquire() {
	if (fence == EGL_NO_SYNC_KHR) return;
	if (waitSync(display, fence, EGL_SYNC_FLUSH_COMMANDS_BIT_KHR, EGL_FOREVER_KHR) != EGL_CONDITION_SATISFIED_KHR) {
		throw BMSX_RUNTIME_ERROR("Mali GX scanout fence wait failed");
	}
	destroySync(display, fence);
	fence = EGL_NO_SYNC_KHR;
}

void MaliUpload::submitted() {
	if (fence != EGL_NO_SYNC_KHR) destroySync(display, fence);
	fence = createSync(display, EGL_SYNC_FENCE_KHR, nullptr);
	if (fence == EGL_NO_SYNC_KHR) throw BMSX_RUNTIME_ERROR("Mali GX scanout fence creation failed");
}

} // namespace bmsx
