#include "machine/cpu/jit/runtime/code_cache.h"

#include <algorithm>
#include <chrono>

#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/jit/runtime/compilation_profile.h"

namespace bmsx {

bool NativeCodeCache::tryInstall(NativeCodeRegion& region, std::span<const NativeCodeSource> sources,
	NativeCodeAdmission admission, NativeCompilationProfile* profile) {
	size_t bytes = region.codeBytes + region.metadataBytes() + sources.size() * sizeof(NativeRegionSource);
	for (const auto& source : sources) bytes += source.footprint.words.size() * sizeof(u32);
	if (bytes > m_capacity) return false;
	if (bytes > m_capacity - m_codeBytes - m_metadataBytes) {
		if (admission == NativeCodeAdmission::Warmup) return false;
		using Clock = std::chrono::steady_clock;
		const auto start = profile ? Clock::now() : Clock::time_point{};
		const size_t before = m_codeBytes;
		do {
			auto* victim = m_oldest;
			// A side cannot evict its own source tree to make room.
			if (victim == region.m_root) break;
			victim->retire(NativeRetirement::Capacity);
			if (profile) ++profile->capacityEvictedRegions;
		} while (bytes > m_capacity - m_codeBytes - m_metadataBytes);
		if (profile) {
			profile->capacityRetiredCodeBytes += before - m_codeBytes;
			const u64 elapsed = static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
				Clock::now() - start).count());
			profile->retirementNanoseconds += elapsed;
			profile->prepareNanoseconds += elapsed;
		}
		if (bytes > m_capacity - m_codeBytes - m_metadataBytes) return false;
	}
	region.synchronizeInstructionStream();
	region.m_sources.reserve(sources.size());
	for (const auto& source : sources) {
		if (!source.code->native) source.code->native = std::make_unique<NativeFunctionCode>();
		auto& head = source.code->native->users;
		auto& use = region.m_sources.emplace_back(NativeRegionSource{&region, source.code, source.footprint, head, &head});
		if (head) head->previous = &use.next;
		head = &use;
	}
	region.m_cache = this;
	region.m_older = m_newest;
	if (m_newest) m_newest->m_newer = &region;
	else m_oldest = &region;
	m_newest = &region;
	m_codeBytes += region.codeBytes;
	m_metadataBytes += region.metadataBytes();
	return true;
}

void NativeCodeCache::clear() {
	while (m_oldest)
		m_oldest->retire(NativeRetirement::SourceChanged);
}

void NativeCodeCache::withdraw(NativeCodeRegion& region) {
	if (region.m_older) region.m_older->m_newer = region.m_newer;
	else m_oldest = region.m_newer;
	if (region.m_newer) region.m_newer->m_older = region.m_older;
	else m_newest = region.m_older;
	m_codeBytes -= region.codeBytes;
	m_metadataBytes -= region.metadataBytes();
	region.m_constants.reset();
	region.m_cache = nullptr;
	for (auto& use : region.m_sources) {
		*use.previous = use.next;
		if (use.next) use.next->previous = use.previous;
	}
	region.m_sources.clear();
	region.m_older = nullptr;
	region.m_newer = nullptr;
}

void NativeCodeRegion::withdrawFromCache() {
	if (m_cache) m_cache->withdraw(*this);
}

} // namespace bmsx
