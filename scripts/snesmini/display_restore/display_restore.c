/* Shows the console framebuffer on the SNES Mini again after a host that
   scanned its own buffers out was killed before it could do so itself. */
#include <fcntl.h>
#include <stdio.h>

#include "snesmini/display_layer.h"

int main(void) {
	const int display = open("/dev/disp", O_RDWR | O_CLOEXEC);
	const int framebuffer = open("/dev/fb0", O_RDWR | O_CLOEXEC);
	if (display < 0 || framebuffer < 0) {
		perror("bmsx_snesmini_display_restore");
		return 1;
	}
	unsigned info[LAYER_INFO_WORDS] = {0};
	display_layer_console(info, display, framebuffer);
	display_layer_configure(display, info);
	return 0;
}
