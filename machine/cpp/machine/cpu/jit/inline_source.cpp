#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/source.h"
#include "machine/cpu/jit/source_policy.h"

#include "machine/memory/memory.h"

namespace bmsx {
namespace {

void appendInlineBlocks(NativeSourceWorkspace& workspace) {
	// Derive the private basic blocks from physical PCs. A private entry is
	// never installed at that PC; two callers can inline the same prototype.
	auto& operands = workspace.inlineInstructions;
	const auto& rows = workspace.inlineRows;
	const auto& bodies = workspace.inlineBodies;
	operands.clear();
	operands.reserve(rows.size());
	for (const auto& row : rows) operands.push_back({&row.decoded, row.pc});
	for (size_t i = 0; i < bodies.size(); ++i) {
		const auto body = bodies[i];
		const auto slice = std::span(operands).subspan(body.start, body.count);
		const u32 first = slice[0].pc;
		std::bitset<NATIVE_INLINE_FUNCTION_WORDS> leaders;
		for (size_t j = 0; j < slice.size(); ++j) {
			const auto& row = slice[j];
			const auto& d = *row.decoded;
			const auto op = static_cast<OpCode>(d.op);
			if (nativeBlockCanSkip(d.op) && j + 1 < slice.size() && slice[j + 1].pc == row.pc + d.width * INSTRUCTION_BYTES) {
				const auto next = slice[j + 1];
				const u32 word = (next.pc - first) / INSTRUCTION_BYTES + next.decoded->width;
				if (word < leaders.size()) leaders.set(word);
			}
			if (op == OpCode::JMP || op == OpCode::JMPIF || op == OpCode::JMPIFNOT) {
				const u32 word = (d.bx() - first) / INSTRUCTION_BYTES;
				if (word < leaders.size()) leaders.set(word);
			}
		}
		for (size_t start = 0, j = 0; j < slice.size(); ++j) {
			const auto& row = slice[j];
			const auto& d = *row.decoded;
			const bool end = j + 1 == slice.size();
			const bool adjacent = !end && row.pc + d.width * INSTRUCTION_BYTES == slice[j + 1].pc;
			const bool skip = nativeBlockCanSkip(d.op) && adjacent;
			if (adjacent && !nativeBlockEndsBlock(d.op, d.b) && j + 1 - start < NATIVE_BLOCK_MAX_INSTRUCTIONS
				&& !leaders[(slice[j + 1].pc - first) / INSTRUCTION_BYTES]
				&& (row.pc & ~MAPPED_PAGE_BYTE_MASK) == (slice[j + 1].pc & ~MAPPED_PAGE_BYTE_MASK)) continue;
			workspace.sources.push_back({slice.subspan(start, j + 1 - start), skip ? slice[j + 1].decoded : nullptr, static_cast<u16>(i + 1)});
			// A fused JMP is already represented by the comparison's charged
			// edge and pre-JMP exit. In a private frame it is not also an
			// independently entered predecessor unless a real edge targets it.
			if (skip && d.op != static_cast<u8>(OpCode::ITERN) && nativeComparisonPairsJump(*slice[j + 1].decoded)
				&& !leaders[(slice[j + 1].pc - first) / INSTRUCTION_BYTES]) ++j;
			start = j + 1;
		}
	}
}

} // namespace

void CPU::captureNativeCallees(Blua32ExecutionImage& image, NativeSourceWorkspace& workspace,
	std::span<NativeCodeSourcePage> pages, size_t& pageCount, size_t publicRows, MappedBusSignals signals) {
	auto& rows = workspace.inlineRows;
	auto& specs = workspace.specializations;
	auto& frames = specs.inlineFrames;
	rows.clear();
	auto& bodies = workspace.inlineBodies;
	bodies.clear();
	const size_t maxWords = std::min<size_t>(NATIVE_REGION_MAX_INSTRUCTIONS - publicRows, NATIVE_INLINE_REGION_WORDS);
	size_t words = 0;
	auto capture = [&](const DecodedInstruction& call, u32 callPc, u16 parent) {
		if (call.op != static_cast<u8>(OpCode::CALL) || call.b == 0 || call.c == 0
			|| call.dispatchOp == static_cast<u8>(DecodedDispatchOp::Observe)) return;
		const u32 proto = call.nativeCallTarget();
		const auto* version = image.romFunctions.find(proto);
		if (!version || version->contains(callPc)) return;
		const u16 depth = parent ? frames[parent - 1].depth + 1 : 1;
		if (depth > NATIVE_INLINE_DEPTH) return;
		for (u16 f = parent; f; f = frames[f - 1].parent)
			if (frames[f - 1].target.prototype == proto || version->contains(frames[f - 1].callPc)) return;
		const u32 entry = version->entry.codeAddress;
		const size_t extent = (version->endPc - entry) / INSTRUCTION_BYTES;
		if (extent > NATIVE_INLINE_FUNCTION_WORDS || extent > maxWords - words) return;
		if (!image.romFunctions.instructionHead(entry)) return;
		const auto plan = captureNativeFixedCall(image, proto, decodeValueCount(call.b, -1));
		if (!plan) return;
		const u32 base = (parent ? frames[parent - 1].base : 0u) + call.a + 1u;
		const int requested = decodeValueCount(call.c, -1);
		if (base > INT16_MAX || plan->capacity > INT16_MAX - base || requested > 1 || plan->padded != 0) return;
		if (parent && call.a + 1u + decodeValueCount(call.b, -1) > frames[parent - 1].target.capacity) return;

		// Acquire at most two physical bindings. Decode only reachable heads;
		// an unavailable source is not a partially admitted worker input.
		static_assert(NATIVE_INLINE_FUNCTION_WORDS <= DECODED_PAGE_WORDS);
		struct Page { DecodedInstructionPage* decoded; u32 pc; size_t index; };
		std::array<Page, 2> bodyPages;
		const u32 page0 = entry & ~MAPPED_PAGE_BYTE_MASK;
		const u32 last = (version->endPc - 1u) & ~MAPPED_PAGE_BYTE_MASK;
		const size_t n = 1u + (last - page0) / MAPPED_PAGE_BYTE_SIZE;
		size_t nextPage = pageCount;
		for (size_t j = 0; j < n; ++j) {
			const u32 pc = page0 + j * MAPPED_PAGE_BYTE_SIZE;
			const auto existing = pages.first(pageCount);
			const auto found = std::ranges::find(existing, pc, &NativeCodeSourcePage::pc);
			if (found != existing.end()) {
				bodyPages[j] = {found->page, pc, static_cast<size_t>(found - existing.begin())};
			} else {
				if (nextPage == pages.size()) return;
				MappedPageBinding binding;
				m_memory.bindMappedPage(pc, signals | MAPPED_BUS_INSTRUCTION_FETCH, binding);
				if (!binding.cacheable || binding.writeWatch.groups) return;
				bodyPages[j] = {&image.decodedPages.bind(binding), pc, nextPage++};
			}
		}

		NativePageWords reachable;
		std::array<u16, NATIVE_INLINE_FUNCTION_WORDS> pending;
		size_t count = 0;
		const auto enqueue = [&](u32 pc) {
			const u32 word = (pc - entry) / INSTRUCTION_BYTES;
			if (word < extent && !reachable[word] && image.romFunctions.instructionHead(pc)) {
				pending[count++] = static_cast<u16>(word);
				reachable.set(word);
			}
		};
		const auto decode = [&](u32 pc) -> const DecodedInstruction* {
			const auto& source = bodyPages[(pc - page0) / MAPPED_PAGE_BYTE_SIZE];
			auto& page = *source.decoded;
			const u32 word = (pc - source.pc) / INSTRUCTION_BYTES;
			if ((page.refreshState[word] & DECODED_REFRESH_DECODE)
				&& !decodeBackedInstruction(image, page, word, pc, signals)) return nullptr;
			return &page.words[word];
		};
		enqueue(entry);
		for (size_t j = 0; j < count; ++j) {
			const u32 pc = entry + pending[j] * INSTRUCTION_BYTES;
			const auto* d = decode(pc);
			if (!d) return;
			const auto op = static_cast<OpCode>(d->op);
			const u32 next = pc + d->width * INSTRUCTION_BYTES;
			if (op == OpCode::JMP || op == OpCode::JMPIF || op == OpCode::JMPIFNOT) enqueue(d->bx());
			if (op == OpCode::JMP || op == OpCode::RET || op == OpCode::HALT || op == OpCode::RFE) continue;
			enqueue(next);
			if (nativeBlockCanSkip(d->op) && next < version->endPc) {
				const auto* skipped = decode(next);
				if (!skipped) return;
				enqueue(next + skipped->width * INSTRUCTION_BYTES);
			}
		}
		for (const auto& source : std::span(bodyPages).first(n)) {
			if (source.index >= pageCount)
				pages[source.index] = {source.pc, source.decoded, source.decoded->mapping.key, true};
		}
		pageCount = nextPage;
		const size_t first = rows.size();
		reachable.forEach([&](u32 offset) {
			const u32 pc = entry + offset * INSTRUCTION_BYTES;
			const auto& source = bodyPages[(pc - page0) / MAPPED_PAGE_BYTE_SIZE];
			const u32 word = (pc - source.pc) / INSTRUCTION_BYTES;
			const auto& page = *source.decoded;
			const auto& decoded = page.words[word];
			auto& footprint = pages[source.index].footprint;
			if (decoded.op == static_cast<u8>(OpCode::SETFIELD)) {
				const u8 extra = instructionFieldExtraHashSlots(page.sourceWords[word], decoded.width);
				if (extra) specs.fieldGrowth.push_back({pc, extra});
			}
			footprint.include(word, decoded.width);
			rows.push_back({decoded, pc});
		});
		frames.push_back({*plan, callPc, callPc + call.width * INSTRUCTION_BYTES, parent, static_cast<u16>(base), depth,
			static_cast<u16>(requested)});
		bodies.push_back({first, rows.size() - first});
		words += extent;
	};
	for (const auto& source : workspace.sources)
		for (const auto& row : source.instructions) capture(*row.decoded, row.pc, 0);
	for (size_t i = 0; i < bodies.size(); ++i) {
		const auto body = bodies[i];
		for (size_t j = body.start; j < body.start + body.count; ++j) {
			// A nested capture may grow the row vector.
			const auto row = rows[j];
			capture(row.decoded, row.pc, static_cast<u16>(i + 1));
		}
	}

	if (frames.empty()) return;
	appendInlineBlocks(workspace);
	std::ranges::sort(pages.first(pageCount), {}, &NativeCodeSourcePage::pc);
}

} // namespace bmsx
