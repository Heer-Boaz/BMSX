#include "pages.h"
#include "../memory_bytes.h"

enum { PAGE_BYTES = 1024 };

struct HistoryPages {
	size_t slots;
	size_t pages;
	size_t first;
	size_t count;
	size_t available;
	uint32_t *maps;
	uint32_t *free_offsets;
	uint8_t *data;
	uint32_t *current;
	const uint32_t *previous;
};

// Keep room for the previous image and its completely different successor,
// even with a full-size cartridge RAM and a GPU image for every slot.
size_t history_capacity(size_t budget, size_t limit, size_t image_bytes, size_t resident_bytes) {
	const size_t pages = (image_bytes + PAGE_BYTES - 1) / PAGE_BYTES;
	const size_t pair = 2 * pages * (PAGE_BYTES + sizeof(uint32_t));
	const size_t slots = (budget - sizeof(HistoryPages) - 63 - pair) / (pages * sizeof(uint32_t) + resident_bytes);
	return slots < limit ? slots : limit;
}

void history_init(HistoryPages *s, size_t budget, size_t slots, size_t image_bytes) {
	s->slots = slots;
	s->pages = (image_bytes + PAGE_BYTES - 1) / PAGE_BYTES;
	s->first = s->count = 0;
	s->maps = (uint32_t *)(s + 1);
	s->free_offsets = s->maps + slots * s->pages;
	// Allocate the page data from the high end. Offsets and all slot
	// maps come out of the same budget; the data itself is first-touched
	// only when a page actually changes.
	uintptr_t end = ((uintptr_t)s + budget) & ~(uintptr_t)63;
	s->available = (end - (uintptr_t)s->free_offsets) / (PAGE_BYTES + sizeof(uint32_t));
	s->data = (uint8_t *)(end - s->available * PAGE_BYTES);
	for (size_t i = 0; i < s->available; ++i) {
		s->free_offsets[i] = (uint32_t)((s->available - i - 1) * PAGE_BYTES);
	}
}

// A page can only be inherited from the preceding image, never interned
// across gaps. Its owners form one uninterrupted run. Popping either end
// therefore requires just its neighbour, not per-page reference counts.
static void release_end(HistoryPages *s, size_t slot, size_t neighbour) {
	const uint32_t *out = s->maps + slot * s->pages;
	const uint32_t *keep = s->maps + neighbour * s->pages;
	for (size_t i = 0; i < s->pages; ++i) {
		if (s->count == 1 || out[i] != keep[i]) s->free_offsets[s->available++] = out[i];
	}
	--s->count;
}

size_t history_reserve(HistoryPages *s, size_t slot, size_t retained) {
	// Truncate abandoned futures before reusing a slot after rewind.
	while (s->count && (s->first + s->count) % s->slots != slot) {
		size_t last = (s->first + s->count - 1) % s->slots;
		release_end(s, last, (last + s->slots - 1) % s->slots);
	}
	// Reclaim at admission, never inside a guest store. Even a completely
	// different, incompressible image must fit without stalling the worker.
	while (s->count > retained || s->count == s->slots || s->available < s->pages) {
		size_t next = (s->first + 1) % s->slots;
		release_end(s, s->first, next);
		s->first = next;
	}
	s->current = s->maps + slot * s->pages;
	s->previous = s->count ? s->maps + ((slot + s->slots - 1) % s->slots) * s->pages : NULL;
	return s->count++;
}

void history_store(HistoryPages *s, size_t offset, const void *bank, size_t bytes) {
	const uint8_t *src = (const uint8_t *)bank;
	size_t page = offset / PAGE_BYTES;
	for (size_t pos = 0; pos < bytes; pos += PAGE_BYTES, ++page) {
		size_t n = bytes - pos < PAGE_BYTES ? bytes - pos : PAGE_BYTES;
		if (s->previous && bytesEqual(src + pos, s->data + s->previous[page], n)) {
			s->current[page] = s->previous[page];
		} else {
			uint32_t block = s->free_offsets[--s->available];
			copyMemoryImage(s->data + block, src + pos, n);
			s->current[page] = block;
		}
	}
}

void history_load(const HistoryPages *s, size_t slot, size_t offset, void *bank, size_t bytes) {
	const uint32_t *map = s->maps + slot * s->pages + offset / PAGE_BYTES;
	uint8_t *dst = (uint8_t *)bank;
	for (size_t pos = 0; pos < bytes; pos += PAGE_BYTES) {
		size_t n = bytes - pos < PAGE_BYTES ? bytes - pos : PAGE_BYTES;
		copyMemoryImage(dst + pos, s->data + *map++, n);
	}
}
