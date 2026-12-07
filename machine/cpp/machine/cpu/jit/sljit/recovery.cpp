#include "machine/cpu/jit/sljit/register_cache.h"
#include "common/float32.h"
#include "machine/common/numeric.h"
#include "machine/cpu/jit/sljit/snapshot.h"

#include <algorithm>

namespace bmsx {

// For a snapshot, only dirty register lanes supersede backing storage.
// Thus clean register allocation decisions never affect publication sharing.
NativeRegisterCache::LaneOperand NativeRegisterCache::recoveryOperand(const State& state, Source src, bool tag, bool useClean) const {
	if (src.kind == Source::NoPayload) return {SLJIT_IMM, 0}; // A consumer of an untyped transport word.
	if (src.kind == Source::Immediate) return {SLJIT_IMM, toSignedWord(src.value)};
	if (src.kind == Source::Frame) return {SLJIT_MEM1(SLJIT_SP), static_cast<sljit_sw>(src.value)};
	const auto bank = src.kind == Source::Retained ? Bank::Retained : Bank::Guest;
	const int slot = static_cast<int>(src.value);
	// A PHI can consume the resident bits directly, even when their
	// cold recovery recipe names an import or a different guest slot.
	if (useClean) {
		const int reg = location(state, slot, tag, bank);
		if (reg >= 0) return {host(reg).reg, 0, floating(reg), reg};
		if (tag) {
			const int word = location(state, slot, false, bank);
			if (word >= 0 && state.registers[word].tag) return {SLJIT_IMM, u8(*state.registers[word].tag)};
		}
	}
	if (bank == Bank::Guest) {
		const auto canonical = m_recipes.get(state.recovery, NativeSlotRecovery::lane(slot, tag));
		// An edge's type proof may specialize the canonical tag of a carried copy.
		if (canonical.kind) return recoveryOperand(state, canonical, tag, useClean);
	}
	for (int i = 0; i < static_cast<int>(m_integers.size() + m_floats.size()); ++i) {
		const auto& b = state.registers[i];
		if (b.bank != bank || b.slot != slot) continue;
		if (b.tagLane == tag && b.dirty) return {host(i).reg, 0, floating(i), i};
		if (tag && b.homeTagDirty) return {SLJIT_IMM, u8(*b.tag)};
	}
	if (bank == Bank::Guest) return {SLJIT_MEM1(m_slots), tag ? NativeBlockAbi::slotTag(slot) : NativeBlockAbi::slotWord(slot)};
	return {SLJIT_MEM1(SLJIT_SP), tag ? NativeBlockAbi::forwardedTags + slot : NativeBlockAbi::forwardedWords + slot * sljit_sw(sizeof(u32))};
}

void NativeRegisterCache::loadOperand(int destination, LaneOperand from, bool tag) const {
	const auto reg = host(destination).reg;
	if (SLJIT_IS_REG(from.kind)) movePayload(destination, from.kind, from.fp);
	else if (!floating(destination)) sljit_emit_op1(m_compiler, tag ? SLJIT_MOV_U8 : SLJIT_MOV32, reg, 0, from.kind, from.arg);
	else if (from.kind == SLJIT_IMM) {
		// The Mini SDK's libstdc++ 10.2 lacks std::bit_cast; SLJIT needs the original binary32 bits.
		sljit_emit_fset32(m_compiler, reg, f32BitsToNumber(static_cast<u32>(from.arg)));
	} else sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, reg, 0, from.kind, from.arg);
}

void NativeRegisterCache::emitRecovery(const State& state, u32 lane, Source source) const {
	if (source.kind == Source::NoPayload) return;
	const bool tag = lane & 1;
	const auto from = recoveryOperand(state, source, tag);
	const int guest = lane >> 1;
	if (from.fp) sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, SLJIT_MEM1(m_slots), NativeBlockAbi::slotWord(guest), from.kind, 0);
	else sljit_emit_op1(m_compiler, tag ? SLJIT_MOV_U8 : SLJIT_MOV32, SLJIT_MEM1(m_slots),
		tag ? NativeBlockAbi::slotTag(guest) : NativeBlockAbi::slotWord(guest), from.kind, from.arg);
}

// Keep backing-to-backing copies before publishing their physical owners,
// just as on a direct transfer. Clean lanes never enter the map.
void NativeRegisterCache::appendSnapshot(const State& state, std::vector<u32>& words) const {
	using Map = NativeSnapshotMap;
	m_recipes.each(state.recovery, 0, NativeSlotRecovery::end, [&](u32 lane, Source source) {
		if (source.kind == Source::NoPayload) return;
		const auto op = recoveryOperand(state, source, lane & 1);
		if (op.physical >= 0) Map::append(words, lane, Map::FrameWord, op.physical * sizeof(u32));
		else if (op.kind == SLJIT_IMM) Map::append(words, lane, Map::Immediate, static_cast<u32>(op.arg));
		else if (op.kind == SLJIT_MEM1(SLJIT_SP)) Map::append(words, lane, lane & 1 ? Map::FrameByte : Map::FrameWord, op.arg);
		else Map::append(words, lane, Map::Guest, static_cast<u32>(op.arg / sljit_sw(sizeof(Value))));
	});
	for (size_t i = 0; i < m_integers.size() + m_floats.size(); ++i) {
		const auto& b = state.registers[i];
		if (b.slot < 0 || b.bank != Bank::Guest) continue;
		if (b.dirty) Map::append(words, NativeSlotRecovery::lane(b.slot, b.tagLane), Map::FrameWord, i * sizeof(u32));
	}
}

// The interpreter map only needs dirty lanes. A side can also coalesce
// clean parent registers. Keep the occupied guest locations, not an arena
// or a register file per guard. Low bits are the architectural slot/plane.
void NativeRegisterCache::appendRegisterHints(const State& state, std::vector<u32>& words) const {
	static_assert(capacity <= 32);
	for (u32 i = 0; i < state.registers.size(); ++i) {
		const auto& b = state.registers[i];
		if (b.slot < 0 || b.bank != Bank::Guest) continue;
		NativeSnapshotMap::appendRegister(words, NativeSlotRecovery::lane(b.slot, b.tagLane), i, b.tag);
	}
}

void NativeRegisterCache::preserveBorrowers(int first, int end, bool overwriteRange) {
	if (first < int(Source::retainedBase)) end = std::min(end, int(Source::retainedBase));
	m_recipes.forOwners(m_state.recovery, first, end, [&](u32 owner, NativeSlotRecovery::Root destinations) {
		std::array<Source, 2> survivor{};
		m_recipes.eachBorrower(destinations, [&](u32 lane) {
			const int guest = lane >> 1;
			const bool tag = lane & 1;
			if (overwriteRange && guest >= first && guest < end) return;
			// A killed SSA name is not a killed physical value. Rename its
			// register to the first surviving name and rebase other copies;
			// do not spill the loop accumulator merely to overwrite a temp.
			if (survivor[tag].kind) {
				m_state.recovery = m_recipes.bind(m_state.recovery, lane, survivor[tag]);
				return;
			}
			const int old = overwriteRange ? find(owner, tag) : -1;
			if (old >= 0) {
				const int copy = find(guest, tag);
				auto& b = m_state.registers[old];
				// Sharing one lane does not prove that the *other* lane matches.
				const auto type = m_recipes.get(m_state.recovery, lane | 1);
				b.tag = type.kind == Source::Immediate ? std::optional(ValueTag(type.value))
					: copy >= 0 ? m_state.registers[copy].tag : std::nullopt;
				if (copy >= 0) m_state.registers[copy] = {};
				b.slot = guest;
				b.dirty = true;
				survivor[tag] = {Source::Guest, u32(guest)};
			} else emitRecovery(m_state, lane, m_recipes.get(m_state.recovery, lane));
			m_state.recovery = m_recipes.bind(m_state.recovery, lane, {});
		});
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

// Primitive literals have only a tag. An older dirty word in any of these
// slots dies too; a copy outside the range keeps its own numeric/reference lanes.
void NativeRegisterCache::definePrimitives(int first, int count, ValueTag tag) {
	const int end = first + count;
	discardRange(first, end);
	for (int slot = first; slot < end; ++slot)
		m_state.recovery = m_recipes.bind(m_state.recovery, NativeSlotRecovery::lane(slot, true), {Source::Immediate, u8(tag)});
}

void NativeRegisterCache::defineValue(int guest, Source word, Source tag) {
	if (tag.kind == Source::Immediate && tag.value <= u8(ValueTag::True)) {
		definePrimitives(guest, 1, ValueTag(tag.value)); return;
	}
	// Resolve a copy back to its own canonical lane before severing borrowers
	// (e.g. b=a; a=b). A self lane keeps its physical binding and dirtiness.
	const auto unchanged = [&](Source src, bool type) {
		return src == Source{Source::Guest, u32(guest)} || src == m_recipes.get(m_state.recovery, NativeSlotRecovery::lane(guest, type));
	};
	const bool keepWord = unchanged(word, false), keepTag = unchanged(tag, true);
	if (keepWord && keepTag) return;
	preserveBorrowers(guest, guest + 1, !keepWord && !keepTag);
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
