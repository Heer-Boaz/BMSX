#pragma once

#include <cstddef>
#include <span>
#include <string>

#include "common/primitives.h"

namespace bmsx {

// The guest's address space as one host range: guest address A is host
// base() + A, for ROM and RAM alike. A function's PC is such a pointer, as
// LuaJIT's is a pointer into its one address space. The range is reserved
// whole and backed only where ROM or RAM is installed.
class GuestSpace {
public:
	GuestSpace();
	~GuestSpace();
	GuestSpace(GuestSpace&& other) noexcept;
	GuestSpace(const GuestSpace&) = delete;
	GuestSpace& operator=(const GuestSpace&) = delete;

	// Map a file once, before parsing it. Moving the reservation to Memory
	// preserves every view into the ROM.
	std::span<const u8> mapRom(u32 address, const std::string& path);
	u8* base() const { return m_base; }
	// Back [address, address + byteCount) with zeroed, writable memory.
	u8* commit(u32 address, size_t byteCount);

private:
	u8* m_base;
};

} // namespace bmsx
