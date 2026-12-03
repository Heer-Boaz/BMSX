#include "machine/cpu/jit/sljit/register_cache.h"
#include "machine/common/numeric.h"

#include <algorithm>
#include <bit>

namespace bmsx {

// For a snapshot, only dirty register lanes supersede backing storage.
// Thus clean register allocation decisions never affect publication sharing.
NativeRegisterCache::LaneOperand NativeRegisterCache::recoveryOperand(const State& state, Source src, bool tag, bool useClean) const {
	if (src.kind == Source::Immediate) return {SLJIT_IMM, toSignedWord(src.value)};
	if (src.kind == Source::Frame) return {SLJIT_MEM1(SLJIT_SP), static_cast<sljit_sw>(src.value)};
	const auto bank = src.kind == Source::Retained ? Bank::Retained : Bank::Guest;
	const int slot = static_cast<int>(src.value);
	if (bank == Bank::Guest) {
		const auto canonical = m_recipes.get(state.recovery, NativeSlotRecovery::lane(slot, tag));
		// An edge's type proof may specialize the canonical tag of a carried copy.
		if (canonical.kind) return recoveryOperand(state, canonical, tag, useClean);
	}
	for (int i = 0; i < static_cast<int>(m_integers.size() + m_floats.size()); ++i) {
		const auto& b = state.registers[i];
		if (b.bank != bank || b.slot != slot) continue;
		if (b.tagLane == tag && (useClean || b.dirty)) return {host(i).reg, 0, floating(i), i};
		if (tag && b.homeTagDirty) return {SLJIT_IMM, u8(*b.tag)};
	}
	const sljit_sw offset = tag ? slot : slot * sljit_sw(sizeof(u32));
	if (bank == Bank::Guest) return {SLJIT_MEM1(tag ? m_tags : m_words), offset};
	return {SLJIT_MEM1(SLJIT_SP), offset + (tag ? NativeBlockAbi::forwardedTags : NativeBlockAbi::forwardedWords)};
}

void NativeRegisterCache::loadOperand(int destination, LaneOperand from, bool tag) const {
	const auto reg = host(destination).reg;
	if (SLJIT_IS_REG(from.kind)) movePayload(destination, from.kind, from.fp);
	else if (!floating(destination)) sljit_emit_op1(m_compiler, tag ? SLJIT_MOV_U8 : SLJIT_MOV32, reg, 0, from.kind, from.arg);
	else if (from.kind == SLJIT_IMM) sljit_emit_fset32(m_compiler, reg, std::bit_cast<float>(static_cast<u32>(from.arg)));
	else sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, reg, 0, from.kind, from.arg);
}

void NativeRegisterCache::emitRecovery(const State& state, u32 lane, Source source) const {
	const bool tag = lane & 1;
	const auto from = recoveryOperand(state, source, tag);
	const int guest = lane >> 1;
	if (from.fp) sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, SLJIT_MEM1(m_words), guest * sizeof(u32), from.kind, 0);
	else sljit_emit_op1(m_compiler, tag ? SLJIT_MOV_U8 : SLJIT_MOV32, SLJIT_MEM1(tag ? m_tags : m_words),
		tag ? guest : guest * sizeof(u32), from.kind, from.arg);
}

void NativeRegisterCache::preserveBorrowers(int first, int end, bool overwriteRange) {
	if (first < int(Source::retainedBase)) end = std::min(end, int(Source::retainedBase));
	m_recipes.borrowers(m_state.recovery, first, end, [&](u32 lane) {
		const int guest = lane >> 1;
		if (overwriteRange && guest >= first && guest < end) return;
		emitRecovery(m_state, lane, m_recipes.get(m_state.recovery, lane));
		m_state.recovery = m_recipes.bind(m_state.recovery, lane, {});
	});
}

void NativeRegisterCache::eraseRecipes(int first, int end) {
	if (!first && end >= int(Source::retainedBase)) {
		m_state.recovery = {};
		return;
	}
	const u32 limit = NativeSlotRecovery::lane(std::min(end, int(Source::retainedBase)), false);
	m_recipes.each(m_state.recovery, NativeSlotRecovery::lane(first, false), limit, [&](u32 key, Source) {
		m_state.recovery = m_recipes.bind(m_state.recovery, key, {});
	});
}

void NativeRegisterCache::defineTag(int guest, std::optional<ValueTag> tag) {
	const auto key = NativeSlotRecovery::lane(guest, true);
	Source next{};
	if (tag) {
		const auto old = m_recipes.get(m_state.recovery, key);
		const auto* word = binding(guest);
		if (old.kind || !word || word->tag != tag || find(guest, true) >= 0)
			next = {Source::Immediate, u8(*tag)};
	}
	m_state.recovery = m_recipes.bind(m_state.recovery, key, next);
}

void NativeRegisterCache::defineValue(int guest, Source word, Source tag) {
	// Resolve a copy back to its own canonical lane before severing borrowers
	// (e.g. b=a; a=b). A self lane keeps its physical binding and dirtiness.
	const auto unchanged = [&](Source src, bool type) {
		return src == Source{Source::Guest, u32(guest)} || src == m_recipes.get(m_state.recovery, NativeSlotRecovery::lane(guest, type));
	};
	const bool keepWord = unchanged(word, false), keepTag = unchanged(tag, true);
	if (keepWord && keepTag) return;
	preserveBorrowers(guest, guest + 1);
	for (auto& b : m_state.registers) {
		if (b.bank != Bank::Guest || b.slot != guest) continue;
		if (b.tagLane ? !keepTag : !keepWord) b = {};
		else if (!b.tagLane && !keepTag) b.tag = tag.kind == Source::Immediate ? std::optional(ValueTag(tag.value)) : std::nullopt;
	}
	if (!keepWord) m_state.recovery = m_recipes.bind(m_state.recovery, NativeSlotRecovery::lane(guest, false), word);
	if (!keepTag) m_state.recovery = m_recipes.bind(m_state.recovery, NativeSlotRecovery::lane(guest, true), tag);
}

void NativeRegisterCache::useRetained(int guest, u8 home, std::optional<ValueTag> tag) {
	const Source value{Source::Retained, home};
	defineValue(guest, value, tag ? Source{Source::Immediate, u8(*tag)} : value);
}

void NativeRegisterCache::copyValue(int guest, int source, std::optional<ValueTag> tag) {
	if (guest == source) return;
	if (!tag) {
		if (const auto* b = binding(source)) tag = b->tag;
	}
	const auto from = [&](bool type) {
		const auto recipe = m_recipes.get(m_state.recovery, NativeSlotRecovery::lane(source, type));
		return recipe.kind ? recipe : Source{Source::Guest, static_cast<u32>(source)};
	};
	defineValue(guest, from(false), tag ? Source{Source::Immediate, u8(*tag)} : from(true));
}

void NativeRegisterCache::releaseLoopImports() {
	m_recipes.each(m_state.recovery, 0, NativeSlotRecovery::end, [&](u32 key, Source source) {
		if (source.kind != Source::Frame) return;
		emitRecovery(m_state, key, source);
		m_state.recovery = m_recipes.bind(m_state.recovery, key, {});
	});
}

} // namespace bmsx
