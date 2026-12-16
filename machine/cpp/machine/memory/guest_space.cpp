#include "machine/memory/guest_space.h"

#include "spec/bmsx/memory_map.h"

#include <new>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#else
#include <sys/mman.h>
#include <unistd.h>
#endif

namespace bmsx {

namespace {
constexpr size_t GUEST_SPACE_BYTES = CART_BUS_END;
}

#ifdef _WIN32

GuestSpace::GuestSpace()
	: m_base(static_cast<u8*>(VirtualAlloc(nullptr, GUEST_SPACE_BYTES, MEM_RESERVE, PAGE_NOACCESS))) {
	if (!m_base) throw std::bad_alloc();
}

GuestSpace::~GuestSpace() {
	VirtualFree(m_base, 0, MEM_RELEASE);
}

u8* GuestSpace::commit(u32 address, size_t byteCount) {
	u8* const start = m_base + address;
	if (byteCount && !VirtualAlloc(start, byteCount, MEM_COMMIT, PAGE_READWRITE)) throw std::bad_alloc();
	return start;
}

#else

GuestSpace::GuestSpace()
	: m_base(static_cast<u8*>(mmap(nullptr, GUEST_SPACE_BYTES, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0))) {
	if (m_base == MAP_FAILED) throw std::bad_alloc();
}

GuestSpace::~GuestSpace() {
	munmap(m_base, GUEST_SPACE_BYTES);
}

// Guest regions start on host page boundaries (memory_map.h).
u8* GuestSpace::commit(u32 address, size_t byteCount) {
	u8* const start = m_base + address;
	if (byteCount && mprotect(start, byteCount, PROT_READ | PROT_WRITE) != 0) throw std::bad_alloc();
	return start;
}

#endif

} // namespace bmsx
