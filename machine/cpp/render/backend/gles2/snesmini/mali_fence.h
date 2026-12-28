#pragma once

#include <EGL/egl.h>
#include <EGL/eglext.h>

namespace bmsx {

// Only the latest outstanding access to a surface must be fenced. The Mini
// exposes EGL_KHR_fence_sync but has no server-side EGL_KHR_wait_sync.
struct MaliFence {
	const EGLDisplay display = eglGetCurrentDisplay();
	EGLSyncKHR sync = EGL_NO_SYNC_KHR;

	~MaliFence();
	void submitted();
	void acquire();
};

} // namespace bmsx
