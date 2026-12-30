#include "save_storage.h"

#include <limits.h>
#include <stdio.h>
#include <string.h>

#include "compressed_file.h"

static const char* g_directory;
static const char* g_name;

static bool save_path(unsigned slot, char (*path)[PATH_MAX]) {
	return snprintf(*path, sizeof(*path), "%s/%s.save%u", g_directory, g_name, slot + 1u) < (int)sizeof(*path);
}

static bool RETRO_CALLCONV read_save(unsigned slot, void* data, size_t size) {
	char path[PATH_MAX];
	return save_path(slot, &path) && read_compressed(path, data, size) == (int)size;
}

static bool RETRO_CALLCONV write_save(unsigned slot, const void* data, size_t size) {
	char path[PATH_MAX];
	return save_path(slot, &path) && write_compressed(path, data, size);
}

void save_storage_open(const char* directory, const char* game_path) {
	g_directory = directory;
	const char* folder_end = strrchr(game_path, '/');
	g_name = folder_end ? folder_end + 1 : game_path;
}

bool save_storage_interface(BmsxSaveStorageInterface* storage) {
	if (!g_directory) return false;
	*storage = (BmsxSaveStorageInterface){read_save, write_save};
	return true;
}
