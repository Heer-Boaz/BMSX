#include "machine/memory/guest_space.h"

#include "common/scope_exit.h"
#include "spec/bmsx/memory_map.h"

#include <new>
#include <utility>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#else
#include <fcntl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

namespace bmsx {

namespace {
constexpr size_t GUEST_SPACE_BYTES = CART_BUS_END;

// MAP_FIXED must never replace pages outside the window, even before the
// host has parsed the file's header and manifest.
size_t romLength(u32 address, u64 length) {
	if (!length || length > (address == SYSTEM_ROM_BASE ? SYSTEM_ROM_SIZE : CART_ROM_SIZE))
		throw BMSX_RUNTIME_ERROR("ROM file does not fit its guest window.");
	return static_cast<size_t>(length);
}
}

GuestSpace::GuestSpace(GuestSpace&& other) noexcept : m_base(std::exchange(other.m_base, nullptr)) {}

#ifdef _WIN32

GuestSpace::GuestSpace()
	: m_base(static_cast<u8*>(VirtualAlloc2(nullptr, nullptr, GUEST_SPACE_BYTES,
		MEM_RESERVE | MEM_RESERVE_PLACEHOLDER, PAGE_NOACCESS, nullptr, 0))) {
	if (!m_base) throw std::bad_alloc();
}

GuestSpace::~GuestSpace() {
	if (!m_base) return;
	// Each split leaves a separate allocation. Release views, private RAM
	// and unused placeholders, including partially populated spaces.
	for (u8* next = m_base; next != m_base + GUEST_SPACE_BYTES;) {
		MEMORY_BASIC_INFORMATION region;
		VirtualQuery(next, &region, sizeof(region));
		if (region.Type == MEM_MAPPED) UnmapViewOfFile(next);
		else VirtualFree(next, 0, MEM_RELEASE);
		next += region.RegionSize;
	}
}

// A replacement must match its placeholder exactly. Only the OS mapping
// is rounded to pages; the bus still sees the file's exact length.
static size_t splitPlaceholder(u8* start, size_t byteCount) {
	SYSTEM_INFO info;
	GetSystemInfo(&info);
	const size_t mask = info.dwPageSize - 1;
	const size_t length = (byteCount + mask) & ~mask;
	MEMORY_BASIC_INFORMATION region;
	VirtualQuery(start, &region, sizeof(region));
	if (start != region.AllocationBase &&
		!VirtualFree(start, region.RegionSize, MEM_RELEASE | MEM_PRESERVE_PLACEHOLDER)) throw std::bad_alloc();
	if (length != region.RegionSize &&
		!VirtualFree(start, length, MEM_RELEASE | MEM_PRESERVE_PLACEHOLDER)) throw std::bad_alloc();
	return length;
}

u8* GuestSpace::commit(u32 address, size_t byteCount) {
	u8* const start = m_base + address;
	const size_t length = splitPlaceholder(start, byteCount);
	if (!VirtualAlloc2(nullptr, start, length, MEM_RESERVE | MEM_COMMIT | MEM_REPLACE_PLACEHOLDER,
		PAGE_READWRITE, nullptr, 0)) throw std::bad_alloc();
	return start;
}

std::span<const u8> GuestSpace::mapRom(u32 address, const std::string& path) {
	const HANDLE file = CreateFileA(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
		OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
	if (file == INVALID_HANDLE_VALUE) throw BMSX_RUNTIME_ERROR("Cannot open " + path);
	ScopeExit closeFile([file] { CloseHandle(file); });
	LARGE_INTEGER size;
	if (!GetFileSizeEx(file, &size)) throw BMSX_RUNTIME_ERROR("Cannot size " + path);
	const size_t bytes = romLength(address, size.QuadPart);
	const HANDLE section = CreateFileMappingA(file, nullptr, PAGE_READONLY, 0, 0, nullptr);
	if (!section) throw BMSX_RUNTIME_ERROR("Cannot create ROM section for " + path);
	ScopeExit closeSection([section] { CloseHandle(section); });
	u8* const start = m_base + address;
	splitPlaceholder(start, bytes);
	if (!MapViewOfFile3(section, GetCurrentProcess(), start, 0, bytes, MEM_REPLACE_PLACEHOLDER,
		PAGE_READONLY, nullptr, 0)) throw BMSX_RUNTIME_ERROR("Cannot map " + path);
	return {start, bytes};
}

#else

GuestSpace::GuestSpace()
	: m_base(static_cast<u8*>(mmap(nullptr, GUEST_SPACE_BYTES, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0))) {
	if (m_base == MAP_FAILED) throw std::bad_alloc();
}

GuestSpace::~GuestSpace() {
	if (m_base) munmap(m_base, GUEST_SPACE_BYTES);
}

// Guest regions start on host page boundaries (memory_map.h).
u8* GuestSpace::commit(u32 address, size_t byteCount) {
	u8* const start = m_base + address;
	if (byteCount && mprotect(start, byteCount, PROT_READ | PROT_WRITE) != 0) throw std::bad_alloc();
	return start;
}

std::span<const u8> GuestSpace::mapRom(u32 address, const std::string& path) {
	const int fd = open(path.c_str(), O_RDONLY);
	if (fd < 0) throw BMSX_RUNTIME_ERROR("Cannot open " + path);
	ScopeExit closeFile([fd] { close(fd); });
	struct stat file;
	if (fstat(fd, &file) < 0) throw BMSX_RUNTIME_ERROR("Cannot size " + path);
	const size_t bytes = romLength(address, file.st_size);
	u8* const start = m_base + address;
	if (mmap(start, bytes, PROT_READ, MAP_PRIVATE | MAP_FIXED, fd, 0) == MAP_FAILED)
		throw BMSX_RUNTIME_ERROR("Cannot map " + path);
	return {start, bytes};
}

#endif

} // namespace bmsx
