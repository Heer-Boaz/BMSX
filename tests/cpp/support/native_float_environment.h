#pragma once

#include <cstdint>

namespace bmsx::test {

#if defined(__arm__) || defined(__aarch64__)
struct HostFloatEnvironment {
	std::uint32_t control, status;
	bool operator==(const HostFloatEnvironment&) const = default;
};

inline HostFloatEnvironment readHostFloatEnvironment() {
#if defined(__aarch64__)
	std::uint64_t control, status;
	asm volatile("mrs %0, fpcr\n\tmrs %1, fpsr" : "=r"(control), "=r"(status) :: "memory");
	return {static_cast<std::uint32_t>(control), static_cast<std::uint32_t>(status)};
#else
	std::uint32_t control;
	asm volatile("vmrs %0, fpscr" : "=r"(control) :: "memory");
	return {control, 0};
#endif
}

inline void writeHostFloatEnvironment(HostFloatEnvironment environment) {
#if defined(__aarch64__)
	asm volatile("msr fpcr, %0\n\tmsr fpsr, %1" :: "r"(std::uint64_t{environment.control}), "r"(std::uint64_t{environment.status}) : "memory");
#else
	asm volatile("vmsr fpscr, %0" :: "r"(environment.control) : "memory");
#endif
}
#endif

} // namespace bmsx::test
