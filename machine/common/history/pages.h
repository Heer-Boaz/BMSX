#pragma once

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct HistoryPages HistoryPages;

// Each checkpoint has a complete map into a fixed pool of immutable pages.
// Only the last bank (optional cartridge RAM) can end inside a page.
// The remaining budget, after staging, covers both pool and resident VRAM.
size_t history_capacity(size_t budget, size_t limit, size_t image_bytes, size_t resident_bytes);
void history_init(HistoryPages *store, size_t budget, size_t slots, size_t image_bytes);
// Keep the indicated part of the timeline before slot, reclaiming more of
// the oldest images if necessary. Returns the number of surviving images.
size_t history_reserve(HistoryPages *store, size_t slot, size_t retained);
void history_store(HistoryPages *store, size_t offset, const void *bank, size_t bytes);
void history_load(const HistoryPages *store, size_t slot, size_t offset, void *bank, size_t bytes);

#ifdef __cplusplus
}
#endif
