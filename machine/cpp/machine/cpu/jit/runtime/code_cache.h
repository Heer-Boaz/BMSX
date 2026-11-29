#pragma once

#include <array>
#include <span>
#include "machine/cpu/jit/limits.h"

namespace bmsx {

class NativeCodeRegion;
struct NativeCodeSourcePage;
struct NativeCompilationProfile;

enum class NativeCodeAdmission { Warmup, Adaptive };

// CPU-thread residency, in publication order. The cap covers emitted code
// bytes in published mutable-source regions, not in-flight work or the host allocator.
class NativeCodeCache {
public:
	explicit NativeCodeCache(size_t capacity = NATIVE_CODE_CACHE_MAX_BYTES) : m_capacity(capacity) {}
	NativeCodeCache(const NativeCodeCache&) = delete;
	NativeCodeCache& operator=(const NativeCodeCache&) = delete;
	size_t codeBytes() const { return m_codeBytes; }
	size_t regionMetadataBytes() const;
	bool tryInstall(NativeCodeRegion&, std::span<const NativeCodeSourcePage>, NativeCodeAdmission, NativeCompilationProfile*);
	void clear();
private:
	friend class NativeCodeRegion;
	void withdraw(NativeCodeRegion&);
	const size_t m_capacity;
	size_t m_codeBytes = 0;
	struct Residency {
		NativeCodeRegion* oldest = nullptr;
		NativeCodeRegion* newest = nullptr;
		size_t bytes = 0;
	};
	std::array<Residency, 2> m_residency{};
};

} // namespace bmsx
