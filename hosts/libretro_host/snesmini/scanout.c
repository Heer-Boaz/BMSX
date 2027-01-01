#include "scanout.h"
#include "mali_pixmap.h"

#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/fb.h>
#include <pthread.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <time.h>
#include <unistd.h>

#include "host_fatal.h"
#include "video_context.h"

// Nintendo's sunxi disp2 layer ABI: arguments are {screen, layer, &info, 0}.
// Only layer 0 is composed. In normal mode a layer repeats its source over a
// larger window; in scaler mode it scales, once enabling the layer has given it
// a scaler. The console's pans rewrite only the layer's address and crop.
enum {
	DISP_LAYER_ENABLE = 0x40,
	DISP_LAYER_DISABLE = 0x41,
	DISP_LAYER_SET_INFO = 0x42,
	DISP_LAYER_GET_INFO = 0x43,
	DISPLAY_LAYER = 0,
	LAYER_WORK_MODE_NORMAL = 0,
	LAYER_WORK_MODE_SCALER = 4,
	LAYER_INFO_WORDS = 64,
	LAYER_INFO_MODE = 0,
	LAYER_INFO_WINDOW = 3,
	LAYER_INFO_ADDRESS = 7,
	LAYER_INFO_FRAMEBUFFER_SIZE = 10,
	LAYER_INFO_CROP = 20,
};

static int display_layer_command(int display, unsigned command, unsigned* info) {
	unsigned long arguments[4] = {0, DISPLAY_LAYER, (unsigned long)info, 0};
	return ioctl(display, command, arguments);
}

// Takes the layer's work mode, window and source from info; enabling it again
// gives it a scaler or gives one back.
static void display_layer_configure(int display, unsigned* info) {
	display_layer_command(display, DISP_LAYER_SET_INFO, info);
	display_layer_command(display, DISP_LAYER_DISABLE, NULL);
	display_layer_command(display, DISP_LAYER_ENABLE, NULL);
}

// The layer as the console framebuffer shows it, whatever a killed scanout
// left behind: the other words of info keep the layer's format and blending.
static void display_layer_console(unsigned* info, int display, int framebuffer) {
	struct fb_var_screeninfo variable;
	struct fb_fix_screeninfo fixed;
	ioctl(framebuffer, FBIOGET_VSCREENINFO, &variable);
	ioctl(framebuffer, FBIOGET_FSCREENINFO, &fixed);
	display_layer_command(display, DISP_LAYER_GET_INFO, info);
	info[LAYER_INFO_MODE] = LAYER_WORK_MODE_NORMAL;
	info[LAYER_INFO_WINDOW + 0] = 0u;
	info[LAYER_INFO_WINDOW + 1] = 0u;
	info[LAYER_INFO_WINDOW + 2] = variable.xres;
	info[LAYER_INFO_WINDOW + 3] = variable.yres;
	info[LAYER_INFO_ADDRESS] = (unsigned)fixed.smem_start;
	info[LAYER_INFO_FRAMEBUFFER_SIZE + 0] = variable.xres;
	info[LAYER_INFO_FRAMEBUFFER_SIZE + 1] = variable.yres;
	info[LAYER_INFO_CROP + 0] = 0u;
	info[LAYER_INFO_CROP + 1] = variable.yoffset;
	info[LAYER_INFO_CROP + 2] = variable.xres;
	info[LAYER_INFO_CROP + 3] = variable.yres;
}

typedef struct ScanoutBuffer {
	int fd;
	unsigned address;
	MaliPixmap pixmap;
	EGLImageKHR image;
} ScanoutBuffer;

typedef struct Scanout {
	int display;
	int framebuffer;
	EGLDisplay egl;
	ScanoutBuffer buffers[SNESMINI_SCANOUT_BUFFERS];
	unsigned console[LAYER_INFO_WORDS];
	unsigned layer[LAYER_INFO_WORDS];
	// One flip in flight: Mali completes the page, then disp2 latches it.
	atomic_bool pending;
	_Atomic uint64_t last_vblank_ns;
	EGLSyncKHR fence;
	unsigned address;
	SnesminiScanoutWindow window;
	bool timed;
	bool scaling;
	bool stopping;
	SnesminiScanoutStatistics statistics;
	pthread_t thread;
	pthread_mutex_t lock;
	pthread_cond_t changed;
	PFNEGLCREATEIMAGEKHRPROC create_image;
	PFNEGLDESTROYIMAGEKHRPROC destroy_image;
	PFNEGLCREATESYNCKHRPROC create_sync;
	PFNEGLCLIENTWAITSYNCKHRPROC client_wait_sync;
	PFNEGLDESTROYSYNCKHRPROC destroy_sync;
	void (*flush)(void);
} Scanout;

static Scanout g_scanout = {.display = -1, .framebuffer = -1};
static bool g_restore_registered;

static uint64_t monotonic_ns(void) {
	struct timespec time;
	clock_gettime(CLOCK_MONOTONIC, &time);
	return (uint64_t)time.tv_sec * 1000000000ull + (uint64_t)time.tv_nsec;
}

#define ASSIGN_PROC(destination, name) do { \
	void* address = bmsx_video_context_get_gl_proc(name); \
	if (!address) host_fatal("SNES Mini scanout needs %s", name); \
	memcpy(&(destination), &address, sizeof(destination)); \
} while (0)

static void open_device(int* fd, const char* path) {
	*fd = open(path, O_RDWR | O_CLOEXEC);
	if (*fd < 0) host_fatal("Failed to open %s: %s", path, strerror(errno));
}

void snesmini_scanout_restore_display(void) {
	if (g_scanout.display < 0) return;
	display_layer_configure(g_scanout.display, g_scanout.console);
}

// The replaced page is still live until the display latches the new address.
static void display_wait_for_latch(int framebuffer) {
	unsigned crtc = 0;
	if (ioctl(framebuffer, FBIO_WAITFORVSYNC, &crtc) < 0) {
		host_fatal("SNES Mini scanout FBIO_WAITFORVSYNC failed: %s", strerror(errno));
	}
}

static void* present_main(void* argument) {
	(void)argument;
	// sunxi reports an interrupted vsync wait as success. Leave shutdown
	// signals to the host, including during the final handoff to the console.
	sigset_t shutdown_signals;
	sigemptyset(&shutdown_signals);
	sigaddset(&shutdown_signals, SIGINT);
	sigaddset(&shutdown_signals, SIGTERM);
	pthread_sigmask(SIG_BLOCK, &shutdown_signals, NULL);

	Scanout* scanout = &g_scanout;
	pthread_mutex_lock(&scanout->lock);
	for (;;) {
		while (!atomic_load_explicit(&scanout->pending, memory_order_relaxed) && !scanout->stopping) {
			pthread_cond_wait(&scanout->changed, &scanout->lock);
		}
		if (!atomic_load_explicit(&scanout->pending, memory_order_relaxed)) break;
		const EGLSyncKHR fence = scanout->fence;
		const SnesminiScanoutWindow window = scanout->window;
		const unsigned address = scanout->address;
		pthread_mutex_unlock(&scanout->lock);

		const uint64_t wait_start_ns = monotonic_ns();
		// The Mali kernel driver (r4p0) can miss the wake-up of a fence wait: it
		// marks the wait done and then looks for a sleeper without a barrier in
		// between. It reads that mark again when a timed wait ends, so a wait in
		// slices sees the fence at most one refresh late. A wait without an end
		// never returns, and the kernel lets nothing interrupt it.
		EGLint fence_state;
		do {
			fence_state = scanout->client_wait_sync(scanout->egl, fence, 0, SNESMINI_VBLANK_PERIOD_NS);
		} while (fence_state == EGL_TIMEOUT_EXPIRED_KHR);
		if (fence_state != EGL_CONDITION_SATISFIED_KHR) {
			host_fatal("Mali scanout fence wait failed");
		}
		const uint64_t fence_wait_ns = monotonic_ns() - wait_start_ns;
		scanout->destroy_sync(scanout->egl, fence);
		unsigned* layer = scanout->layer;
		layer[LAYER_INFO_WINDOW + 0] = (unsigned)window.x;
		layer[LAYER_INFO_WINDOW + 1] = (unsigned)window.y;
		layer[LAYER_INFO_WINDOW + 2] = (unsigned)window.width;
		layer[LAYER_INFO_WINDOW + 3] = (unsigned)window.height;
		layer[LAYER_INFO_ADDRESS] = address;
		if (scanout->scaling) {
			display_layer_command(scanout->display, DISP_LAYER_SET_INFO, layer);
		} else {
			display_layer_configure(scanout->display, layer);
			scanout->scaling = true;
		}
		display_wait_for_latch(scanout->framebuffer);
		const uint64_t vblank_ns = monotonic_ns();
		atomic_store_explicit(&scanout->last_vblank_ns, vblank_ns, memory_order_relaxed);

		pthread_mutex_lock(&scanout->lock);
		SnesminiScanoutStatistics* stats = &scanout->statistics;
		stats->shown++;
		stats->fence_wait_ns += fence_wait_ns;
		if (fence_wait_ns > stats->fence_wait_max_ns) stats->fence_wait_max_ns = fence_wait_ns;
		if (fence_wait_ns >= SNESMINI_VBLANK_PERIOD_NS) stats->fence_late++;
		if (scanout->timed) {
			// A submitted frame can wait for more than one refresh. Time
			// the completed flips, not the calls that queued them.
			if (stats->timed_flips++ == 0) {
				stats->first_flip_ns = vblank_ns;
			} else {
				const uint64_t interval_ns = vblank_ns - stats->last_flip_ns;
				if (interval_ns > stats->max_interval_ns) stats->max_interval_ns = interval_ns;
			}
			stats->last_flip_ns = vblank_ns;
		}
		atomic_store_explicit(&scanout->pending, false, memory_order_release);
		pthread_cond_signal(&scanout->changed);
	}
	pthread_mutex_unlock(&scanout->lock);
	snesmini_scanout_restore_display();
	display_wait_for_latch(scanout->framebuffer);
	return NULL;
}

void snesmini_scanout_open(void* egl_display, unsigned width, unsigned height, void* images[SNESMINI_SCANOUT_BUFFERS]) {
	Scanout* scanout = &g_scanout;
	scanout->egl = (EGLDisplay)egl_display;
	ASSIGN_PROC(scanout->create_image, "eglCreateImageKHR");
	ASSIGN_PROC(scanout->destroy_image, "eglDestroyImageKHR");
	ASSIGN_PROC(scanout->create_sync, "eglCreateSyncKHR");
	ASSIGN_PROC(scanout->client_wait_sync, "eglClientWaitSyncKHR");
	ASSIGN_PROC(scanout->destroy_sync, "eglDestroySyncKHR");
	ASSIGN_PROC(scanout->flush, "glFlush");
	open_device(&scanout->display, "/dev/disp");
	open_device(&scanout->framebuffer, "/dev/fb0");
	// Read the console layout before anything can fail: the restore after a
	// fatal error writes it back.
	memset(scanout->console, 0, sizeof(scanout->console));
	display_layer_console(scanout->console, scanout->display, scanout->framebuffer);
	if (!g_restore_registered) {
		at_quick_exit(snesmini_scanout_restore_display);
		g_restore_registered = true;
	}
	for (unsigned index = 0; index < SNESMINI_SCANOUT_BUFFERS; ++index) {
		ScanoutBuffer* buffer = &scanout->buffers[index];
		buffer->fd = mali_create_pixmap(&buffer->pixmap, width, height, MALI_ARGB8888, &buffer->address, NULL);
		if (buffer->fd < 0) host_fatal("ION scanout %ux%u failed: %s", width, height, strerror(errno));
		buffer->image = scanout->create_image(scanout->egl, EGL_NO_CONTEXT, EGL_NATIVE_PIXMAP_KHR,
			(EGLClientBuffer)&buffer->pixmap, NULL);
		if (buffer->image == EGL_NO_IMAGE_KHR) host_fatal("Mali refused the scanout buffer as an EGLImage");
		images[index] = buffer->image;
	}
	// The scanout keeps the console layer's format and blending.
	memcpy(scanout->layer, scanout->console, sizeof(scanout->layer));
	unsigned* layer = scanout->layer;
	layer[LAYER_INFO_MODE] = LAYER_WORK_MODE_SCALER;
	layer[LAYER_INFO_FRAMEBUFFER_SIZE + 0] = scanout->buffers[0].pixmap.width;
	layer[LAYER_INFO_FRAMEBUFFER_SIZE + 1] = height;
	layer[LAYER_INFO_CROP + 0] = 0u;
	layer[LAYER_INFO_CROP + 1] = 0u;
	layer[LAYER_INFO_CROP + 2] = width;
	layer[LAYER_INFO_CROP + 3] = height;
	scanout->scaling = false;
	scanout->stopping = false;
	scanout->statistics = (SnesminiScanoutStatistics){0};
	pthread_mutex_init(&scanout->lock, NULL);
	pthread_cond_init(&scanout->changed, NULL);
	if (pthread_create(&scanout->thread, NULL, present_main, NULL) != 0) {
		host_fatal("Failed to start the scanout thread");
	}
}

void snesmini_scanout_close(SnesminiScanoutStatistics* statistics) {
	Scanout* scanout = &g_scanout;
	pthread_mutex_lock(&scanout->lock);
	scanout->stopping = true;
	pthread_cond_signal(&scanout->changed);
	pthread_mutex_unlock(&scanout->lock);
	pthread_join(scanout->thread, NULL);
	pthread_cond_destroy(&scanout->changed);
	pthread_mutex_destroy(&scanout->lock);
	atomic_store_explicit(&scanout->last_vblank_ns, 0, memory_order_relaxed);
	*statistics = scanout->statistics;
	for (unsigned index = 0; index < SNESMINI_SCANOUT_BUFFERS; ++index) {
		ScanoutBuffer* buffer = &scanout->buffers[index];
		scanout->destroy_image(scanout->egl, buffer->image);
		close(buffer->fd);
	}
	close(scanout->framebuffer);
	close(scanout->display);
	scanout->framebuffer = scanout->display = -1;
}

uint64_t snesmini_scanout_vblank_ns(void) {
	return atomic_load_explicit(&g_scanout.last_vblank_ns, memory_order_relaxed);
}

void snesmini_scanout_wait_flip(void) {
	Scanout* scanout = &g_scanout;
	if (!atomic_load_explicit(&scanout->pending, memory_order_acquire)) return;
	// Drawing into VRAM does not depend on the scanout page. Let the
	// Mali finish that pass while disp2 still owns the other page.
	scanout->flush();
	const uint64_t start_ns = monotonic_ns();
	pthread_mutex_lock(&scanout->lock);
	while (atomic_load_explicit(&scanout->pending, memory_order_relaxed)) {
		pthread_cond_wait(&scanout->changed, &scanout->lock);
	}
	pthread_mutex_unlock(&scanout->lock);
	const uint64_t wait_ns = monotonic_ns() - start_ns;
	scanout->statistics.page_wait_ns += wait_ns;
	if (wait_ns > scanout->statistics.page_wait_max_ns) scanout->statistics.page_wait_max_ns = wait_ns;
}

void snesmini_scanout_flip(unsigned index, SnesminiScanoutWindow window, bool timed) {
	Scanout* scanout = &g_scanout;
	const EGLSyncKHR fence = scanout->create_sync(scanout->egl, EGL_SYNC_FENCE_KHR, NULL);
	scanout->flush();
	pthread_mutex_lock(&scanout->lock);
	scanout->address = scanout->buffers[index].address;
	scanout->window = window;
	scanout->timed = timed;
	scanout->fence = fence;
	atomic_store_explicit(&scanout->pending, true, memory_order_relaxed);
	pthread_cond_signal(&scanout->changed);
	pthread_mutex_unlock(&scanout->lock);
}
