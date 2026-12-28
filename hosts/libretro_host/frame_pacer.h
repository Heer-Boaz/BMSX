#pragma once

#include <stdbool.h>
#include <stdint.h>

typedef struct BmsxFramePacer {
	uint64_t frame_period_ns;
	uint64_t next_deadline_ns;
	uint64_t previous_frame_start_ns;
	int64_t display_error_ns;
	int64_t present_margin_ns;
	bool has_previous_frame;
	bool phase_locked;
	bool flip_overdue;
} BmsxFramePacer;

typedef struct BmsxFramePacerDecision {
	uint64_t elapsed_ns;
	uint64_t finish_deadline_ns;
	bool has_elapsed;
	bool drop_presentation;
} BmsxFramePacerDecision;

void bmsx_frame_pacer_init(BmsxFramePacer* pacer, uint64_t now_ns, uint64_t frame_period_ns);
BmsxFramePacerDecision bmsx_frame_pacer_begin(BmsxFramePacer* pacer, uint64_t now_ns);
void bmsx_frame_pacer_complete(BmsxFramePacer* pacer, uint64_t now_ns, bool paced, uint64_t next_frame_period_ns);
void bmsx_frame_pacer_lock_vblank(BmsxFramePacer* pacer, uint64_t vblank_ns, uint64_t refresh_period_ns);
