#pragma once

#include "common/primitives.h"
#include "machine/memory/mapped_page.h"
#include "spec/bmsx/cartridge.h"
#include "spec/bmsx/memory_map.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {

struct DecodedInstructionPage;

// Execution-image-owned dispatch cells. Translation descriptors/allocations
// can retire independently; their cells are withdrawn before code is freed.
class NativeCodeLookup {
public:
	static constexpr u32 GROUP_PAGE_SHIFT = 12u;
	static constexpr u32 GROUP_PAGES = 1u << GROUP_PAGE_SHIFT;
	static constexpr u32 ROOT_SHIFT = MAPPED_PAGE_BYTE_SHIFT + GROUP_PAGE_SHIFT;
	static constexpr u32 ROOT_ENTRIES = 1u << (ADDRESS_BITS - ROOT_SHIFT);
	static constexpr u32 CART_ROOT = CART_ROM_BASE >> ROOT_SHIFT;
	static_assert((CART_ROM_BASE & ((1u << ROOT_SHIFT) - 1u)) == 0u);
	static constexpr u32 CELL_CHUNK_SHIFT = 4u;
	static constexpr u32 CELL_CHUNK_SIZE = 1u << CELL_CHUNK_SHIFT;
	static constexpr u32 WORDS_PER_PAGE = MAPPED_PAGE_BYTE_SIZE / INSTRUCTION_BYTES;
	struct DispatchPage {
		// One-based cell numbers. Before the page fills, zero is missing.
		// On a full page the only zero denotes the 256th cell.
		static_assert(WORDS_PER_PAGE == 256u);
		u8 indices[WORDS_PER_PAGE]{};
		struct Chunk { void* code[CELL_CHUNK_SIZE]{}; };
		Chunk* chunks[WORDS_PER_PAGE / CELL_CHUNK_SIZE]{};
		DecodedInstructionPage* decoded = nullptr;
		u16 used = 0;
		~DispatchPage() { for (auto* chunk : chunks) delete chunk; }

		void** cell(u32 word) const {
			const u32 number = indices[word];
			if (number == 0u && used != WORDS_PER_PAGE) return nullptr;
			const u32 index = static_cast<u8>(number - 1u);
			return &chunks[index >> CELL_CHUNK_SHIFT]->code[index & (CELL_CHUNK_SIZE - 1u)];
		}
	};
	struct Group {
		DispatchPage* pages[GROUP_PAGES]{};
		~Group() { for (auto* page : pages) delete page; }
	};
	using Root = Group* [ROOT_ENTRIES];

	NativeCodeLookup() = default;
	~NativeCodeLookup() {
		// Shared-memory groups are aliased in every bank, owned by bank zero.
		for (u32 bank = 0; bank < CARTRIDGE_SLOT_COUNT; ++bank)
			for (u32 root = bank == 0 ? 0u : CART_ROOT; root < ROOT_ENTRIES; ++root)
				delete m_groups[bank][root];
	}
	NativeCodeLookup(const NativeCodeLookup&) = delete;
	NativeCodeLookup& operator=(const NativeCodeLookup&) = delete;

	const Root& root(u32 slot) const { return m_groups[slot]; }
	size_t allocationBytes() const { return sizeof(*this) + m_pageBytes; }

	DecodedInstructionPage* find(u32 pc, u32 slot) const {
		return findInRoot(m_groups[slot], pc);
	}

	static DecodedInstructionPage* findInRoot(Group* const* root, u32 pc) {
		const auto* page = pageInRoot(root, pc);
		return page ? page->decoded : nullptr;
	}

	// Borrow an installed cell without allocating or admitting an unaligned
	// instruction fetch. Its contents may be null after code retirement.
	static void* const* findEntryCellInRoot(Group* const* root, u32 pc) {
		if ((pc & (INSTRUCTION_BYTES - 1u)) != 0u) return nullptr;
		const auto* page = pageInRoot(root, pc);
		return page ? page->cell((pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES) : nullptr;
	}

	void** entrySlot(DispatchPage& page, u32 word) {
		if (auto** cell = page.cell(word)) return cell;
		const auto index = page.used;
		auto*& chunk = page.chunks[index >> CELL_CHUNK_SHIFT];
		if ((index & (CELL_CHUNK_SIZE - 1u)) == 0u) {
			chunk = new DispatchPage::Chunk;
			m_pageBytes += sizeof(DispatchPage::Chunk);
		}
		page.indices[word] = static_cast<u8>(++page.used);
		return &chunk->code[index & (CELL_CHUNK_SIZE - 1u)];
	}

	void** entrySlot(u32 pc, u32 slot) {
		return entrySlot(dispatchPage(pc, slot), (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	}

	DispatchPage& install(u32 pageAddress, u32 slot, DecodedInstructionPage& decoded) {
		auto& page = dispatchPage(pageAddress, slot);
		page.decoded = &decoded;
		return page;
	}

private:
	static const DispatchPage* pageInRoot(Group* const* root, u32 pc) {
		const auto* group = root[pc >> ROOT_SHIFT];
		return group ? group->pages[(pc >> MAPPED_PAGE_BYTE_SHIFT) & (GROUP_PAGES - 1u)] : nullptr;
	}

	DispatchPage& dispatchPage(u32 pc, u32 slot) {
		const bool shared = pc < CART_ROM_BASE;
		const u32 root = pc >> ROOT_SHIFT;
		auto& group = m_groups[shared ? 0u : slot][root];
		if (!group) {
			group = new Group;
			m_pageBytes += sizeof(Group);
			if (shared) for (u32 bank = 1; bank < CARTRIDGE_SLOT_COUNT; ++bank)
				m_groups[bank][root] = group;
		}
		auto& page = group->pages[(pc >> MAPPED_PAGE_BYTE_SHIFT) & (GROUP_PAGES - 1u)];
		if (!page) {
			page = new DispatchPage;
			m_pageBytes += sizeof(DispatchPage);
		}
		return *page;
	}
	Root m_groups[CARTRIDGE_SLOT_COUNT]{};
	size_t m_pageBytes = 0;
};

} // namespace bmsx
