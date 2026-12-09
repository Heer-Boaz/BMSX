#pragma once

#include <cstddef>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "machine/cpu/string_id.h"
#include "spec/blua32/execution_domain.h"

namespace bmsx {

inline constexpr u8 STRING_GC_EPOCH_MASK = 1u;
class HeapAllocator;
class LuaHeap;
class Memory;

// A String payload is the record's machine address. Cartridge ROM payloads
// carry their socket in bit 31, independently of the current bus selection.
class StringPool {
public:
	StringPool(LuaHeap& heap, Memory& memory, HeapAllocator& arena);
	StringId intern(std::string_view value);
	// On success the pool consumes the owned, header-prefixed backing.
	StringId internBuffer(u32 record, u32 length, u32 capacity, Value owner);
	// Intern the admitted byte range while rooting its source during allocation.
	StringId internSlice(StringId id, size_t offset, size_t count);
	std::optional<StringId> find(std::string_view value) const;
	std::string_view bytes(StringId id) const { return readBytes(id, 0, byteLength(id)); }
	std::string_view readBytes(StringId id, size_t offset, size_t count) const;
	int byteLength(StringId id) const;
	u32 byteAt(StringId id, size_t index) const;
	void appendBytes(std::string& target, StringId id) const;
	std::string toString(StringId id) const;
	int compare(StringId left, StringId right) const;

	void clearRomTables();
	void activateRomTable(ExecutionDomainId domain, u32 address, u32 count);
	// A ROM string record's identity. Resolving retains it while the image is
	// installed; a restore finds the identity that the saved state already holds.
	StringId resolveImageRecord(ExecutionDomainId domain, u32 address) { return retain(findImageRecord(domain, address)); }
	StringId findImageRecord(ExecutionDomainId domain, u32 address) const;

	void beginLocalRoots();
	void endLocalRoots();
	void beginReachabilityEpoch();
	void markReachable(StringId id);
	void markLocalRoots();
	size_t takeMarkWork();
	void beginSweep();
	u32 estimateSweepWork() const;
	size_t sweepStep(size_t allowance);
	bool sweeping() const;

private:
	Span<const u8> romStorage(u32 address) const;
	u32 readWord(u32 base, u32 displacement = 0) const;
	u32 metadata(u32 field) const;
	void writeMetadata(u32 field, u32 word);
	Span<const u8> bindRomStringHeader(u32 address, u32 cartridgeSlot) const;
	std::string_view bindRomStringBytes(u32 address, u32 cartridgeSlot, u32 length) const;
	u32 lookupRamChain(u32 bucket, u32 hash, std::string_view bytes) const;
	u32 lookupRam(u32 hash, std::string_view bytes) const;
	u32 lookupRom(u32 directory, u32 hash, std::string_view bytes, u32 self = 0u) const;
	u32 lookup(u32 hash, std::string_view bytes) const;
	StringId insert(std::string_view bytes, u32 hash, StringId source = 0);
	void prepareInsert(Value root);
	StringId publish(u32 id, u32 hash, u32 length);
	size_t rehashStep(u32 oldCount, u32 nextBase, size_t allowance);
	size_t shrinkStep(u32 oldCount, size_t allowance);
	bool mark(StringId id);
	StringId retain(StringId id);

	LuaHeap& m_heap;
	Memory& m_memory;
	HeapAllocator& m_arena;
	const u32 m_metadata;
	std::vector<StringId> m_localRoots;
	std::vector<size_t> m_localRootBases;
	size_t m_markWork = 0; // Collected before a GC step yields.
};

} // namespace bmsx
