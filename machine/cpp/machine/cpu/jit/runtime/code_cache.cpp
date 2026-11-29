#include "machine/cpu/jit/runtime/code_cache.h"

#include <algorithm>
#include <chrono>

#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/jit/runtime/compilation_profile.h"

namespace bmsx {

bool NativeCodeCache::tryInstall(NativeCodeRegion& region, std::span<const NativeCodeSourcePage> pages,
	NativeCodeAdmission admission, NativeCompilationProfile* profile) {
	const bool immutable = std::ranges::all_of(pages, &NativeCodeSourcePage::immutable);
	auto& resident = m_residency[immutable];
	if (!immutable) {
		if (region.codeBytes > m_capacity) return false;
		if (region.codeBytes > m_capacity - resident.bytes) {
			if (admission == NativeCodeAdmission::Warmup) return false;
			using Clock = std::chrono::steady_clock;
			const auto start = profile ? Clock::now() : Clock::time_point{};
			const size_t before = resident.bytes;
			do {
				auto* victim = resident.oldest;
				victim->retire();
				if (profile) ++profile->capacityEvictedRegions;
			} while (region.codeBytes > m_capacity - resident.bytes);
			if (profile) {
				profile->capacityRetiredCodeBytes += before - resident.bytes;
				const u64 elapsed = static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
					Clock::now() - start).count());
				profile->retirementNanoseconds += elapsed;
				profile->prepareNanoseconds += elapsed;
			}
		}
	}
	region.synchronizeInstructionStream();
	region.m_pages.reserve(pages.size());
	for (const auto& source : pages) region.m_pages.push_back({source.page});
	region.m_cache = this;
	region.m_immutableSource = immutable;
	region.m_older = resident.newest;
	if (resident.newest) resident.newest->m_newer = &region;
	else resident.oldest = &region;
	resident.newest = &region;
	m_codeBytes += region.codeBytes;
	resident.bytes += region.codeBytes;
	return true;
}

size_t NativeCodeCache::regionMetadataBytes() const {
	size_t bytes = 0;
	for (const auto& resident : m_residency)
		for (auto* region = resident.oldest; region; region = region->m_newer)
			bytes += sizeof(*region) + region->m_exitSites.capacity() * sizeof(NativeBlockExitSite)
				+ region->m_pages.capacity() * sizeof(NativeCodeRegion::SourcePage)
				+ region->m_externalLinks.capacity() * sizeof(NativeBlockLink)
				+ region->m_indirectTargets.capacity() * sizeof(NativeIndirectTarget);
	return bytes;
}

void NativeCodeCache::clear() {
	for (auto& resident : m_residency)
		while (resident.oldest) resident.oldest->retire();
}

void NativeCodeCache::withdraw(NativeCodeRegion& region) {
	if (region.m_residentFunction) {
		*region.m_residentFunction = 0;
		region.m_residentFunction = nullptr;
	}
	auto& resident = m_residency[region.m_immutableSource];
	if (region.m_older) region.m_older->m_newer = region.m_newer;
	else resident.oldest = region.m_newer;
	if (region.m_newer) region.m_newer->m_older = region.m_older;
	else resident.newest = region.m_older;
	m_codeBytes -= region.codeBytes;
	resident.bytes -= region.codeBytes;
	region.m_cache = nullptr;
	region.m_pages.clear();
	region.m_older = nullptr;
	region.m_newer = nullptr;
}

void NativeCodeRegion::withdrawFromCache() {
	if (m_cache) m_cache->withdraw(*this);
}

} // namespace bmsx
