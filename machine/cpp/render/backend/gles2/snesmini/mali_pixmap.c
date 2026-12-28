#include "mali_pixmap.h"

#include <fcntl.h>
#include <stdint.h>
#include <sys/ioctl.h>
#include <unistd.h>

// Framebuffer pages live in the display's reserved CMA pool. SYSTEM_CONTIG
// needs a single buddy allocation and can fail on a fragmented Mini.
enum {
	ION_HEAP_SYSTEM_MASK = 1u,
	ION_HEAP_CMA_MASK = 1u << 4,
	ION_FLAG_CACHED = 1u,
	ION_FLAG_CACHED_NEEDS_SYNC = 2u,
	SUNXI_ION_FLUSH_RANGE = 5,
	SUNXI_ION_PHYS_ADDR = 7,
	FBDEV_PIXMAP_DMA_BUF = 1u << 4,
};
struct ion_allocation { size_t len, align; unsigned heap_mask, flags; unsigned handle; };
struct ion_fd_data { unsigned handle; int fd; };
struct ion_custom_data { unsigned cmd; unsigned long arg; };
struct sunxi_phys_data { unsigned handle, phys_addr, size; };
#define ION_IOC_ALLOC _IOWR('I', 0, struct ion_allocation)
#define ION_IOC_SHARE _IOWR('I', 4, struct ion_fd_data)
#define ION_IOC_CUSTOM _IOWR('I', 6, struct ion_custom_data)

int mali_create_pixmap(MaliPixmap* pixmap, unsigned width, unsigned height,
	MaliPixelSize pixel_size, unsigned* display_address, int* readback_ion) {
	const int ion = open("/dev/ion", O_RDWR | O_CLOEXEC);
	if (ion < 0) return -1;

	// Mali requires whole 64-bit beats per row. The visible crop is independent.
	const unsigned pitch = (width * pixel_size + 7u) & ~7u;
	struct ion_allocation allocation = {
		.len = (size_t)pitch * height,
		.align = 4096u,
		.heap_mask = display_address ? ION_HEAP_CMA_MASK : ION_HEAP_SYSTEM_MASK,
		.flags = readback_ion ? ION_FLAG_CACHED | ION_FLAG_CACHED_NEEDS_SYNC : 0u,
	};
	if (ioctl(ion, ION_IOC_ALLOC, &allocation) != 0) goto fail;
	if (display_address) {
		struct sunxi_phys_data physical = {allocation.handle, 0u, 0u};
		struct ion_custom_data custom = {SUNXI_ION_PHYS_ADDR, (unsigned long)&physical};
		if (ioctl(ion, ION_IOC_CUSTOM, &custom) != 0) goto fail;
		*display_address = physical.phys_addr;
	}
	struct ion_fd_data share = {allocation.handle, -1};
	if (ioctl(ion, ION_IOC_SHARE, &share) != 0) goto fail;
	if (readback_ion) *readback_ion = ion;
	else close(ion); // The dma-buf now owns the pages.
	*pixmap = (MaliPixmap){
		height, pitch / pixel_size, pixel_size, pixel_size * 8u,
		pixel_size == MALI_RGB565 ? 5 : 8, pixel_size == MALI_RGB565 ? 6 : 8,
		pixel_size == MALI_RGB565 ? 5 : 8, pixel_size == MALI_RGB565 ? 0 : 8, 0u,
		FBDEV_PIXMAP_DMA_BUF, (unsigned short*)(intptr_t)share.fd, 0u,
	};
	return share.fd;

fail:
	close(ion);
	return -1;
}

// The Mini kernel predates DMA_BUF_IOCTL_SYNC. Its range operation
// cleans and invalidates CPU lines between these two virtual addresses.
int mali_invalidate_mapping(int ion, void* pixels, unsigned bytes) {
	const unsigned long range[2] = {(unsigned long)pixels, (unsigned long)pixels + bytes};
	struct ion_custom_data custom = {SUNXI_ION_FLUSH_RANGE, (unsigned long)range};
	return ioctl(ion, ION_IOC_CUSTOM, &custom);
}
