#ifndef BMSX_DLMALLOC_H
#define BMSX_DLMALLOC_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// Native pointers are only views; all persistent words contain RAM offsets.
// The caller supplies the private metadata area.
typedef struct {
	unsigned char* ram;
	uint32_t state;
} bmsx_dlmalloc_arena;

enum {
	BMSX_DLMALLOC_STATE_OFFSET = 0x400,
};

void bmsx_dlmalloc_reset(bmsx_dlmalloc_arena, uint32_t floor, uint32_t limit);
int bmsx_dlmalloc_set_floor(bmsx_dlmalloc_arena, uint32_t floor);
uint32_t bmsx_dlmalloc_floor(bmsx_dlmalloc_arena);
uint32_t bmsx_dlmalloc_allocate(bmsx_dlmalloc_arena, uint32_t bytes, int object);
void bmsx_dlmalloc_free(bmsx_dlmalloc_arena, uint32_t offset);
// Resize a nonempty backing allocation. On failure the old offset is still live.
uint32_t bmsx_dlmalloc_resize_backing(bmsx_dlmalloc_arena, uint32_t offset, uint32_t bytes);
// The owner has retired the suffix of this allocation; the retained prefix keeps its object identity.
void bmsx_dlmalloc_shrink(bmsx_dlmalloc_arena, uint32_t offset, uint32_t bytes);
uint32_t bmsx_dlmalloc_allocation_bytes(bmsx_dlmalloc_arena, uint32_t offset);
uint32_t bmsx_dlmalloc_occupied_bytes(bmsx_dlmalloc_arena);
int bmsx_dlmalloc_is_object(bmsx_dlmalloc_arena, uint32_t offset);

#ifdef __cplusplus
}
#endif
#endif
