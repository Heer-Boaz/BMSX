#include "execution_profile.h"

BmsxExecutionProfileInterval bmsx_execution_profile_delta(
		const BmsxExecutionProfile* before, const BmsxExecutionProfile* after) {
	return (BmsxExecutionProfileInterval){
		.scheduler_before_cycles = before->scheduler_now_cycles,
		.scheduler_after_cycles = after->scheduler_now_cycles,
		.cpu_slice_count = after->cpu_slice_count - before->cpu_slice_count,
		.cpu_slice_consumed_cycles = after->cpu_slice_consumed_cycles - before->cpu_slice_consumed_cycles,
		.gc_collections = after->gc_collections - before->gc_collections,
		.gc_total_nanoseconds = after->gc_total_nanoseconds - before->gc_total_nanoseconds,
		.gc_roots_nanoseconds = after->gc_roots_nanoseconds - before->gc_roots_nanoseconds,
		.gc_trace_nanoseconds = after->gc_trace_nanoseconds - before->gc_trace_nanoseconds,
		.gc_weak_nanoseconds = after->gc_weak_nanoseconds - before->gc_weak_nanoseconds,
		.gc_sweep_nanoseconds = after->gc_sweep_nanoseconds - before->gc_sweep_nanoseconds,
		.gc_string_reclaim_nanoseconds = after->gc_string_reclaim_nanoseconds - before->gc_string_reclaim_nanoseconds,
		.gc_full_collections = after->gc_full_collections - before->gc_full_collections,
		.gc_steps = after->gc_steps - before->gc_steps,
		.gc_max_step_nanoseconds = after->gc_max_step_nanoseconds,
		.gc_steps_over_2ms = after->gc_steps_over_2ms - before->gc_steps_over_2ms,
		.gc_steps_over_8ms = after->gc_steps_over_8ms - before->gc_steps_over_8ms,
		.gc_mark_again_nanoseconds = after->gc_mark_again_nanoseconds - before->gc_mark_again_nanoseconds,
		.gc_atomic_nanoseconds = after->gc_atomic_nanoseconds - before->gc_atomic_nanoseconds,
		.interpreter_newt_count = after->interpreter_newt_count - before->interpreter_newt_count,
		.interpreter_call_count = after->interpreter_call_count - before->interpreter_call_count,
		.interpreter_setfield_count = after->interpreter_setfield_count - before->interpreter_setfield_count,
		.interpreter_concat_count = after->interpreter_concat_count - before->interpreter_concat_count,
		.interpreter_concatn_count = after->interpreter_concatn_count - before->interpreter_concatn_count,
	};
}

void bmsx_execution_profile_print(FILE* stream, const BmsxExecutionProfileInterval* p) {
	fprintf(stream,
		" scheduler_before_cycles=%lld scheduler_after_cycles=%lld cpu_slices=%llu cpu_consumed_cycles=%lld gc_collections=%llu gc_total_ns=%llu gc_roots_ns=%llu gc_trace_ns=%llu gc_weak_ns=%llu gc_sweep_ns=%llu gc_string_reclaim_ns=%llu",
		(long long)p->scheduler_before_cycles, (long long)p->scheduler_after_cycles,
		(unsigned long long)p->cpu_slice_count, (long long)p->cpu_slice_consumed_cycles,
		(unsigned long long)p->gc_collections, (unsigned long long)p->gc_total_nanoseconds,
		(unsigned long long)p->gc_roots_nanoseconds, (unsigned long long)p->gc_trace_nanoseconds,
		(unsigned long long)p->gc_weak_nanoseconds, (unsigned long long)p->gc_sweep_nanoseconds,
		(unsigned long long)p->gc_string_reclaim_nanoseconds);
	fprintf(stream,
		" gc_full_collections=%llu gc_steps=%llu gc_max_step_lifetime_ns=%llu gc_steps_over_2ms=%llu gc_steps_over_8ms=%llu gc_mark_again_ns=%llu gc_atomic_ns=%llu",
		(unsigned long long)p->gc_full_collections,
		(unsigned long long)p->gc_steps,
		(unsigned long long)p->gc_max_step_nanoseconds,
		(unsigned long long)p->gc_steps_over_2ms,
		(unsigned long long)p->gc_steps_over_8ms,
		(unsigned long long)p->gc_mark_again_nanoseconds,
		(unsigned long long)p->gc_atomic_nanoseconds);
	fprintf(stream,
		" interpreter_newt_count=%llu interpreter_call_count=%llu interpreter_setfield_count=%llu interpreter_concat_count=%llu interpreter_concatn_count=%llu",
		(unsigned long long)p->interpreter_newt_count,
		(unsigned long long)p->interpreter_call_count,
		(unsigned long long)p->interpreter_setfield_count,
		(unsigned long long)p->interpreter_concat_count,
		(unsigned long long)p->interpreter_concatn_count);
}
