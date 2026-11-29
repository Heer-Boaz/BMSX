#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <optional>
#include <span>
#include <vector>

#include "common/primitives.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/value_slots.h"
#include "machine/memory/bus_signals.h"
#include "machine/memory/mapped_page.h"
#include "spec/blua32/execution_domain.h"
#include "spec/bmsx/cartridge.h"
#include "spec/bmsx/memory_map.h"

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
#include <bitset>

#include "machine/cpu/jit/page_words.h"
#include "machine/cpu/jit/runtime/code_lookup.h"
#include "machine/cpu/jit/runtime/code_cache.h"
#endif


namespace bmsx {

struct Blua32ExecutionImage;
class Memory;

// Callable ROM values name a physical record, including its cartridge socket.
// Instruction addresses and Frame.Function retain the unqualified bus address.
constexpr u32 codeFunctionWord(u32 address, ExecutionDomainId domain) {
	return address | (static_cast<u32>(domain == 1) << 31u);
}
constexpr u32 codeFunctionAddress(u32 word) { return word & 0x7fffffffu; }
constexpr ExecutionDomainId codeFunctionDomain(u32 word) {
	return codeFunctionAddress(word) < CART_ROM_BASE ? SYSTEM_EXECUTION_DOMAIN_ID : static_cast<ExecutionDomainId>(word >> 31u);
}

// The directory is scoped to one mounted execution image. A version names a
// checked ROM span, not a latched copy of physical RAM or MMIO code.
struct Blua32RomFunctionVersion {
	u32 codeAddress, endPc, maxStack;
	bool contains(u32 pc) const { return pc >= codeAddress && pc < endPc; }
};

struct Blua32RomFunctionDirectory {
	u32 tableAddress = 0;
	u32 textAddress = 0;
	bool mappedCode = false;
	std::vector<Blua32RomFunctionVersion> versions;
	std::vector<u32> codeOrder;
	std::vector<u32> instructionHeads;
	static Blua32RomFunctionDirectory read(const Memory&, ExecutionDomainId, const u8* imageHeader);
	static constexpr bool ownsAddress(ExecutionDomainId domain, u32 address) {
		return domain == SYSTEM_EXECUTION_DOMAIN_ID
			? address - SYSTEM_ROM_BASE < SYSTEM_ROM_SIZE : address - CART_ROM_BASE < CART_ROM_SIZE;
	}
	const Blua32RomFunctionVersion* find(u32 record) const;
	const Blua32RomFunctionVersion* atPc(u32 pc) const;
	bool instructionHead(u32 pc) const;
};

struct Blua32FunctionRecordLatch {
	Blua32ExecutionImage* image = nullptr;
	u32 address = 0;
	u32 codeAddress = 0;
	u32 maxStack = 0;
};

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
class NativeBlock;
class NativeCodeRegion;
struct DecodedInstructionPage;

struct NativeCodeSourcePage {
	u32 pc;
	DecodedInstructionPage* page;
	u64 key;
	bool immutable = false;
};

struct NativeBlockPage {
	~NativeBlockPage();
	const std::unique_ptr<NativeBlock>& entry(u32 word) const {
		return occupied[word] ? m_blocks[m_indices[word]] : EMPTY_ENTRY;
	}
	NativeBlock* residentEntry(u32 word) const { return m_blocks[m_indices[word]].get(); }
	std::span<const std::unique_ptr<NativeBlock>> blocks() const { return m_blocks; }
	size_t allocationBytes() const { return m_blocks.capacity() * sizeof(m_blocks.front()); }
	void insert(u32 word, std::unique_ptr<NativeBlock> block);
	void erase(u32 word);

	NativePageWords occupied;
private:
	static const std::unique_ptr<NativeBlock> EMPTY_ENTRY;
	static_assert(DECODED_PAGE_WORDS <= 256);
	std::array<u8, DECODED_PAGE_WORDS> m_indices{};
	std::vector<std::unique_ptr<NativeBlock>> m_blocks;
};

#endif

struct DecodedInstructionPage {
	explicit DecodedInstructionPage(const MappedPageBinding& binding)
		: mapping(binding) {}

	std::array<DecodedInstruction, DECODED_PAGE_WORDS> words{};
	// Mutable or uncached fetches can decode the same word again after a
	// write. Immutable pages are invalidated as a unit on remapping.
	struct SourceWords {
		std::array<u32, DECODED_PAGE_WORDS> prefix{};
		std::array<u32, DECODED_PAGE_WORDS> body{};
	};
	std::unique_ptr<SourceWords> sourceWords;
	MappedPageBinding mapping;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	std::array<u8, DECODED_PAGE_WORDS> nativeVisits{};
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	std::array<std::bitset<DECODED_PAGE_WORDS>, CARTRIDGE_SLOT_COUNT> queuedNativeRoots;
#endif
	// Structural entry points on immutable code outlive a compiled region.
	NativePageWords nativeSourceLeaders;
	// Borrowed image-lifetime dispatch cells. Retiring regions zeros entries,
	// but leaves the cells available to suspended native continuations.
	NativeCodeLookup::DispatchPage* nativeCode = nullptr;
	std::unique_ptr<NativeBlockPage> nativeBlocks;

	void publishNativeEntry(size_t regionPage, u32 word, std::unique_ptr<NativeBlock> block);
	void retireNativeBlocks(u32 firstWord = 0, u32 endWord = DECODED_PAGE_WORDS + 1u);

#endif
};

// Physical source pages, including separate cartridge apertures. Decoded
// words have stable addresses across later fetches and native publication.
class DecodedPageDirectory {
public:
	struct Entry {
		Entry(const MappedPageBinding& binding) : key(binding.key), page(binding) {}
		const u64 key;
		DecodedInstructionPage page;
	};

	DecodedInstructionPage* find(u64 key) const {
		const auto& group = m_groups[key >> GROUP_SHIFT];
		return group ? (*group)[pageIndex(key)] : nullptr;
	}
	DecodedInstructionPage& bind(const MappedPageBinding&);
	std::span<const std::unique_ptr<Entry>> entries() const { return m_entries; }

private:
	static constexpr u32 GROUP_PAGE_BITS = 12u;
	static constexpr u32 GROUP_PAGES = 1u << GROUP_PAGE_BITS;
	static constexpr u32 GROUP_SHIFT = MAPPED_PAGE_BYTE_SHIFT + GROUP_PAGE_BITS;
	static constexpr u32 GROUPS_PER_APERTURE = 1u << (ADDRESS_BITS - GROUP_SHIFT);
	using Group = std::array<DecodedInstructionPage*, GROUP_PAGES>;
	static constexpr u32 pageIndex(u64 key) {
		return (static_cast<u32>(key) >> MAPPED_PAGE_BYTE_SHIFT) & (GROUP_PAGES - 1u);
	}

	std::array<std::unique_ptr<Group>, (1u + CARTRIDGE_SLOT_COUNT) * GROUPS_PER_APERTURE> m_groups{};
	// Invalidate all published pages without walking empty directory slots.
	std::vector<std::unique_ptr<Entry>> m_entries;
};

struct Blua32ExecutionImage {
	ExecutionDomainId executionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	u32 irqFunctionAddress = 0;
	// Borrowed identity of the installed ROM extent. A remount drops the
	// key without changing the values of the still-active image.
	Span<const u8> constantSource;
	ValueStorage decodedConstants;
	std::vector<u32> constantStringSlots;
	ConstValueSpan constPool;
	// The ROM counts bound ordinary and System namespace operand ordinals.
	Blua32RomFunctionDirectory romFunctions{};
	bool admitsFunctionPc(u32 record, u32 pc) const;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// Dispatch storage outlives the decoded descriptors which borrow its cells.
	std::unique_ptr<NativeCodeLookup> nativeCodeLookup;
	// Indexed by ROM directory ordinal; the resident region owns the mark.
	std::vector<u8> nativeResidentFunctions;
#endif
	DecodedPageDirectory decodedPages;
};

} // namespace bmsx
