#pragma once

#include "bmsx_libretro.h"

// The saves of a game are files with its name in the save directory. Without a directory there are none.
void save_storage_open(const char* directory, const char* game_path);
bool save_storage_interface(BmsxSaveStorageInterface* storage);
