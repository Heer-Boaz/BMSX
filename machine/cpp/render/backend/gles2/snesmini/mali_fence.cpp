#include "mali_fence.h"
#include "common/primitives.h"

namespace bmsx {
namespace {

const auto createSync = reinterpret_cast<PFNEGLCREATESYNCKHRPROC>(eglGetProcAddress("eglCreateSyncKHR"));
const auto waitSync = reinterpret_cast<PFNEGLCLIENTWAITSYNCKHRPROC>(eglGetProcAddress("eglClientWaitSyncKHR"));
const auto destroySync = reinterpret_cast<PFNEGLDESTROYSYNCKHRPROC>(eglGetProcAddress("eglDestroySyncKHR"));

// The Mali kernel driver (r4p0) can miss the wake-up of a fence wait: it marks
// the wait done and then looks for a sleeper without a barrier in between. It
// reads that mark again when a timed wait ends, so a wait in slices sees the
// fence at most one slice late. A wait without an end never returns, and the
// kernel lets nothing interrupt it.
constexpr EGLTimeKHR WAIT_SLICE_NS = 16'000'000;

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
	EGLint state;
	do {
		state = waitSync(display, sync, EGL_SYNC_FLUSH_COMMANDS_BIT_KHR, WAIT_SLICE_NS);
	} while (state == EGL_TIMEOUT_EXPIRED_KHR);
	if (state != EGL_CONDITION_SATISFIED_KHR) throw BMSX_RUNTIME_ERROR("Mali GX fence wait failed");
	destroySync(display, sync);
	sync = EGL_NO_SYNC_KHR;
}

} // namespace bmsx
