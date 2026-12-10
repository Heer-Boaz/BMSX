#include "native_compilation_profile.h"

BmsxNativeCompilationProfile bmsx_native_compilation_profile_delta(
		const BmsxNativeCompilationProfile* before, const BmsxNativeCompilationProfile* after) {
	BmsxNativeCompilationProfile interval = *after;
	interval.prepare_requests -= before->prepare_requests;
	interval.regions_published -= before->regions_published;
	interval.entries_published -= before->entries_published;
	interval.source_instructions -= before->source_instructions;
	interval.emitted_code_bytes -= before->emitted_code_bytes;
	interval.prepare_nanoseconds -= before->prepare_nanoseconds;
	interval.discovery_nanoseconds -= before->discovery_nanoseconds;
	interval.retirement_nanoseconds -= before->retirement_nanoseconds;
	interval.compilation_nanoseconds -= before->compilation_nanoseconds;
	interval.merged_regions -= before->merged_regions;
	interval.merged_code_bytes -= before->merged_code_bytes;
	interval.capacity_evicted_regions -= before->capacity_evicted_regions;
	interval.capacity_retired_code_bytes -= before->capacity_retired_code_bytes;
	interval.background_completed -= before->background_completed;
	interval.background_cancelled -= before->background_cancelled;
	interval.background_nanoseconds -= before->background_nanoseconds;
	return interval;
}

void bmsx_native_compilation_profile_accumulate(BmsxNativeCompilationProfile* total,
		const BmsxNativeCompilationProfile* interval) {
	total->prepare_requests += interval->prepare_requests;
	total->regions_published += interval->regions_published;
	total->entries_published += interval->entries_published;
	total->source_instructions += interval->source_instructions;
	total->emitted_code_bytes += interval->emitted_code_bytes;
	total->prepare_nanoseconds += interval->prepare_nanoseconds;
	total->discovery_nanoseconds += interval->discovery_nanoseconds;
	total->retirement_nanoseconds += interval->retirement_nanoseconds;
	total->compilation_nanoseconds += interval->compilation_nanoseconds;
	total->merged_regions += interval->merged_regions;
	total->merged_code_bytes += interval->merged_code_bytes;
	total->capacity_evicted_regions += interval->capacity_evicted_regions;
	total->capacity_retired_code_bytes += interval->capacity_retired_code_bytes;
	total->background_completed += interval->background_completed;
	total->background_cancelled += interval->background_cancelled;
	total->background_nanoseconds += interval->background_nanoseconds;
	total->code_bytes = interval->code_bytes;
	total->peak_code_bytes = interval->peak_code_bytes;
	total->max_prepare_nanoseconds = interval->max_prepare_nanoseconds;
	total->max_prepare_domain = interval->max_prepare_domain;
	total->max_prepare_root_pc = interval->max_prepare_root_pc;
	total->max_prepare_page_pc = interval->max_prepare_page_pc;
}

void bmsx_native_compilation_profile_print(FILE* stream, uint64_t frames,
		const BmsxNativeCompilationProfile* profile) {
	fprintf(stream,
		"[libretro-host][native-compilation] frames=%llu prepares=%llu regions=%llu entries=%llu source_instructions=%llu emitted_code_bytes=%llu live_code_bytes=%llu lifetime_peak_code_bytes=%llu total_prepare_ms=%.3f discovery_ms=%.3f retirement_ms=%.3f compilation_ms=%.3f lifetime_max_prepare_ms=%.3f merged_regions=%llu merged_code_bytes=%llu capacity_retired_code_bytes=%llu max_prepare_domain=%d max_prepare_root_pc=%08x max_prepare_page_pc=%08x",
		(unsigned long long)frames,
		(unsigned long long)profile->prepare_requests,
		(unsigned long long)profile->regions_published,
		(unsigned long long)profile->entries_published,
		(unsigned long long)profile->source_instructions,
		(unsigned long long)profile->emitted_code_bytes,
		(unsigned long long)profile->code_bytes,
		(unsigned long long)profile->peak_code_bytes,
		(double)profile->prepare_nanoseconds / 1000000.0,
		(double)profile->discovery_nanoseconds / 1000000.0,
		(double)profile->retirement_nanoseconds / 1000000.0,
		(double)profile->compilation_nanoseconds / 1000000.0,
		(double)profile->max_prepare_nanoseconds / 1000000.0,
		(unsigned long long)profile->merged_regions,
		(unsigned long long)profile->merged_code_bytes,
		(unsigned long long)profile->capacity_retired_code_bytes,
		profile->max_prepare_domain,
		profile->max_prepare_root_pc, profile->max_prepare_page_pc);
	bmsx_native_compilation_profile_print_eviction_and_background(stream, profile);
	fputc('\n', stream);
}

void bmsx_native_compilation_profile_print_eviction_and_background(FILE* stream,
		const BmsxNativeCompilationProfile* profile) {
	fprintf(stream,
		" capacity_evicted_regions=%llu background_completed=%llu background_cancelled=%llu background_ns=%llu",
		(unsigned long long)profile->capacity_evicted_regions,
		(unsigned long long)profile->background_completed,
		(unsigned long long)profile->background_cancelled,
		(unsigned long long)profile->background_nanoseconds);
}
