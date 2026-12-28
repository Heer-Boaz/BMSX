#include "frame_pacer.h"

static const uint64_t kFrameScheduleResyncNs = 100000000u;

void bmsx_frame_pacer_init(BmsxFramePacer* pacer, uint64_t now_ns, uint64_t frame_period_ns) {
	*pacer = (BmsxFramePacer){.frame_period_ns = frame_period_ns, .next_deadline_ns = now_ns};
}

BmsxFramePacerDecision bmsx_frame_pacer_begin(BmsxFramePacer* pacer, uint64_t now_ns) {
	if (now_ns > pacer->next_deadline_ns
			&& now_ns - pacer->next_deadline_ns > kFrameScheduleResyncNs) {
		pacer->next_deadline_ns = now_ns;
		pacer->phase_locked = false;
		pacer->flip_overdue = false;
	}
	const uint64_t finish_deadline_ns = pacer->next_deadline_ns + pacer->frame_period_ns;
	BmsxFramePacerDecision decision = {
		.elapsed_ns = pacer->has_previous_frame ? now_ns - pacer->previous_frame_start_ns : 0u,
		.finish_deadline_ns = finish_deadline_ns,
		.has_elapsed = pacer->has_previous_frame,
		.drop_presentation = pacer->flip_overdue || now_ns >= finish_deadline_ns,
	};
	pacer->flip_overdue = false;
	pacer->previous_frame_start_ns = now_ns;
	pacer->has_previous_frame = true;
	return decision;
}

void bmsx_frame_pacer_complete(BmsxFramePacer* pacer, uint64_t now_ns, bool paced, uint64_t next_frame_period_ns) {
	if (!paced || next_frame_period_ns != pacer->frame_period_ns) pacer->phase_locked = false;
	pacer->frame_period_ns = next_frame_period_ns;
	if (!paced) {
		pacer->next_deadline_ns = now_ns;
		return;
	}
	pacer->next_deadline_ns += next_frame_period_ns;
	if (now_ns > pacer->next_deadline_ns
			&& now_ns - pacer->next_deadline_ns > kFrameScheduleResyncNs) {
		pacer->next_deadline_ns = now_ns;
		pacer->phase_locked = false;
	}
}

void bmsx_frame_pacer_lock_vblank(BmsxFramePacer* pacer, uint64_t vblank_ns, uint64_t refresh_period_ns) {
	// At one guest frame per refresh, begin work shortly before the front
	// page becomes free. Other rates (notably 50 Hz on 60 Hz) stay timed
	// by the core. Never quantize the guest clock or the run budget.
	const uint64_t frame_ns = pacer->frame_period_ns;
	if (!vblank_ns || frame_ns < refresh_period_ns || frame_ns > refresh_period_ns + refresh_period_ns / 20) {
		pacer->phase_locked = false;
		return;
	}

	// Carry the fractional refresh as in mpv display-sync: a 59.94 Hz field
	// stream holds one extra refresh per thousand, rather than running fast.
	const int64_t period = (int64_t)refresh_period_ns;
	const int64_t residual = (int64_t)frame_ns - period;
	if (!pacer->phase_locked) {
		pacer->display_error_ns = 0;
		pacer->present_margin_ns = 2000000;
	}
	pacer->display_error_ns += residual;
	int64_t next = (int64_t)pacer->next_deadline_ns - residual;
	if (pacer->display_error_ns >= period / 2) {
		pacer->display_error_ns -= period;
		next += period;
	}

	// DuckStation's vblank phase loop: snap once, then track the shortest
	// phase error at 1/8 gain with a maximum slew of 1/64 refresh.
	int64_t error = ((int64_t)vblank_ns - pacer->present_margin_ns - next) % period;
	if (!pacer->phase_locked) {
		// The first page may already be queued. Advancing its successor
		// across a vblank would leave the double buffer a frame behind.
		if (error < 0) error += period;
	} else {
		if (error >= period / 2) error -= period;
		else if (error < -(period / 2)) error += period;
		const int64_t slew = period / 64;
		error /= 8;
		if (error > slew) error = slew;
		else if (error < -slew) error = -slew;
	}
	// A flip which released our drawing page past the following start
	// time has already used up that slot. Run its guest work, but skip
	// the presentation so the next frame is not also one refresh late.
	pacer->flip_overdue = pacer->phase_locked && (int64_t)vblank_ns > next + error;
	// A confirmed late page also increases the lead by one millisecond,
	// up to a quarter refresh. Apply it through the same bounded slew.
	if (pacer->flip_overdue && pacer->present_margin_ns < period / 4) {
		pacer->present_margin_ns += 1000000;
		if (pacer->present_margin_ns > period / 4) pacer->present_margin_ns = period / 4;
	}
	pacer->phase_locked = true;
	pacer->next_deadline_ns = (uint64_t)(next + error);
}
