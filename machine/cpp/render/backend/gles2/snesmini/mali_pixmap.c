#include "mali_pixmap.h"

#include <fcntl.h>
#include <stdint.h>
#include <sys/ioctl.h>
#include <unistd.h>

// Both contiguous sunxi heaps can back a disp2 layer. CMA alone has
// room for only two 640x512 ARGB buffers.
enum {
	ION_HEAP_SYSTEM_MASK = 1u,
	ION_HEAP_SYSTEM_CONTIG_MASK = 1u << 1,
	ION_HEAP_CMA_MASK = 1u << 4,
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
	MaliPixelSize pixel_size, unsigned* display_address) {
	const int ion = open("/dev/ion", O_RDWR | O_CLOEXEC);
	if (ion < 0) return -1;

	// Mali requires whole 64-bit beats per row. The visible crop is independent.
	const unsigned pitch = (width * pixel_size + 7u) & ~7u;
	struct ion_allocation allocation = {
		.len = (size_t)pitch * height,
		.align = 4096u,
		.heap_mask = display_address ? ION_HEAP_SYSTEM_CONTIG_MASK | ION_HEAP_CMA_MASK : ION_HEAP_SYSTEM_MASK,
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
	close(ion); // Releases the allocation handle. The dma-buf now owns the pages.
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
