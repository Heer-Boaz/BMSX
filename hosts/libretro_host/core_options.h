#ifndef BMSX_LIBRETRO_HOST_CORE_OPTIONS_H
#define BMSX_LIBRETRO_HOST_CORE_OPTIONS_H

#include <stdbool.h>
#include <stddef.h>

#include "libretro.h"

typedef struct BmsxCoreOptionEntry {
	char* key;
	char* value;
	char** allowed_values;
	size_t allowed_value_count;
	bool registered;
	bool overridden;
	// Set by the player in the core's menu; kept for the next run.
	bool remembered;
} BmsxCoreOptionEntry;

typedef struct BmsxCoreOptions {
	BmsxCoreOptionEntry* entries;
	size_t count;
	size_t capacity;
	bool updated;
	// Where the remembered options are, or NULL.
	char* path;
} BmsxCoreOptions;

void bmsx_core_options_destroy(BmsxCoreOptions* options);
void bmsx_core_options_override(BmsxCoreOptions* options, const char* key, const char* value);
// Takes the options that the player set in earlier runs from the directory, and keeps new ones there.
// Those given to the host go before them.
void bmsx_core_options_remember(BmsxCoreOptions* options, const char* directory);
void bmsx_core_options_register(BmsxCoreOptions* options, const struct retro_core_options_v2* definitions);
bool bmsx_core_options_set_variable(BmsxCoreOptions* options, const struct retro_variable* variable);
bool bmsx_core_options_get(const BmsxCoreOptions* options, struct retro_variable* variable);
bool bmsx_core_options_take_updated(BmsxCoreOptions* options);

#endif
