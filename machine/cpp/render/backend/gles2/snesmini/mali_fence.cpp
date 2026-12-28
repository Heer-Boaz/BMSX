#include "mali_fence.h"
#include "common/primitives.h"

namespace bmsx {
namespace {

const auto createSync = reinterpret_cast<PFNEGLCREATESYNCKHRPROC>(eglGetProcAddress("eglCreateSyncKHR"));
const auto waitSync = reinterpret_cast<PFNEGLCLIENTWAITSYNCKHRPROC>(eglGetProcAddress("eglClientWaitSyncKHR"));
const auto destroySync = reinterpret_cast<PFNEGLDESTROYSYNCKHRPROC>(eglGetProcAddress("eglDestroySyncKHR"));

} // namespace

MaliFence::~MaliFence() {
	if (sync != EGL_NO_SYNC_KHR) destroySync(display, sync);
}

void MaliFence::submitted() {
	if (sync != EGL_NO_SYNC_KHR) destroySync(display, sync);
	sync = createSync(display, EGL_SYNC_FENCE_KHR, nullptr);
	if (sync == EGL_NO_SYNC_KHR) throw BMSX_RUNTIME_ERROR("Mali GX fence creation failed");
}

void MaliFence::acquire() {
	if (sync == EGL_NO_SYNC_KHR) return;
	if (waitSync(display, sync, EGL_SYNC_FLUSH_COMMANDS_BIT_KHR, EGL_FOREVER_KHR) != EGL_CONDITION_SATISFIED_KHR) {
		throw BMSX_RUNTIME_ERROR("Mali GX fence wait failed");
	}
	destroySync(display, sync);
	sync = EGL_NO_SYNC_KHR;
}

} // namespace bmsx
