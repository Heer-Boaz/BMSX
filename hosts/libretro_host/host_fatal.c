#include "host_fatal.h"

#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>

void host_fatal(const char* format, ...) {
	va_list arguments;
	va_start(arguments, format);
	vfprintf(stderr, format, arguments);
	va_end(arguments);
	fputc('\n', stderr);
	// A fatal error can stop the host inside a core call, while the core's
	// threads still work: its static destructors would wait on them forever.
	// Only the handlers registered for quick exit run.
	quick_exit(1);
}
