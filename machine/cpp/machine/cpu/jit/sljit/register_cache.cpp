#include "machine/cpu/jit/sljit/register_cache.h"

#include "machine/cpu/jit/sljit/word_constraints.h"

#include <algorithm>
#include <cassert>

namespace bmsx {

NativeRegisterCache::NativeRegisterCache(sljit_compiler* compiler, sljit_s32 words, sljit_s32 tags,
	std::span<const NativeRegisterHost> integers, std::span<const NativeRegisterHost> floats)
	: m_compiler(compiler), m_words(words), m_tags(tags), m_integers(integers), m_floats(floats) {}

const NativeRegisterHost& NativeRegisterCache::host(int slot) const {
	return floating(slot) ? m_floats[slot - m_integers.size()] : m_integers[slot];
}

int NativeRegisterCache::find(int index, bool tagLane, Bank bank) const {
	for (int slot = 0; slot < static_cast<int>(m_integers.size() + m_floats.size()); ++slot)
		if (m_state[slot].slot == index && m_state[slot].tagLane == tagLane && m_state[slot].bank == bank)
			return slot;
	return -1;
}

void NativeRegisterCache::beginInstruction() {
	m_pinned.fill(false);
}

void NativeRegisterCache::reserveScratch(unsigned fixed) {
	const unsigned changed = m_scratchMask ^ fixed;
	if (!changed) return;
	const int first = static_cast<int>(m_integers.size()) - 4;
	for (int i = 0; i < 4; ++i) {
		if (!(changed & (1u << i))) continue;
		const int slot = first + i;
		m_reserved[slot] = (fixed & (1u << i)) != 0;
		auto& value = m_state[slot];
		if (m_reserved[slot] && value.slot >= 0) {
			// Free location first. At a blocked register, compare the
			// incoming value's next read to the resident's next read and
			// the destination's next fixed use (V8 AllocateBlockedReg).
			int to = -1, until = value.nextUse;
			for (int r = 0; r < first + 4; ++r) {
				if (r >= first && (fixed & (1u << (r - first)))) continue;
				const auto& resident = m_state[r];
				if (resident.slot < 0) { to = r; break; }
				int available = resident.nextUse;
				if (m_constraints && r >= first)
					available = std::min(available, int(m_constraints->freeUntil[r - first]));
				if (available > until) { to = r; until = available; }
			}
			if (to >= 0) {
				const auto& displaced = m_state[to];
				if (displaced.slot >= 0)
					store(to, displaced, displaced.dirty, displaced.immediateTagDirty);
				movePayload(to, host(slot).reg, false);
				m_state[to] = value;
			} else store(slot, value, value.dirty, value.immediateTagDirty);
			value = {};
		}
	}
	m_scratchMask = fixed;
}

void NativeRegisterCache::applyConstraints(const NativeWordConstraints& constraints) {
	m_constraints = &constraints;
	reserveScratch(constraints.fixed);
}

sljit_s32 NativeRegisterCache::acquireScratch() {
	const int first = static_cast<int>(m_integers.size()) - 4;
	int selected = -1;
	for (int i = 0; i < 4; ++i) {
		if (m_scratchMask & (1u << i)) continue;
		if (m_state[first + i].slot < 0) { selected = i; break; }
		if (selected < 0 || m_state[first + i].nextUse > m_state[first + selected].nextUse) selected = i;
	}
	assert(selected >= 0);
	reserveScratch(m_scratchMask | (1u << selected));
	return host(first + selected).reg;
}

sljit_jump* NativeRegisterCache::guard(int guest, ValueTag tag, sljit_s32 scratch) const {
	const auto* resident = binding(guest);
	if (resident && resident->tag)
		return resident->tag == tag ? nullptr : sljit_emit_jump(m_compiler, SLJIT_JUMP);
	if (const int lane = find(guest, true); lane >= 0) scratch = host(lane).reg;
	else emitTag(guest, scratch);
	return sljit_emit_cmp(m_compiler, SLJIT_NOT_EQUAL | SLJIT_32, scratch, 0, SLJIT_IMM, static_cast<u8>(tag));
}

std::pair<sljit_s32, sljit_sw> NativeRegisterCache::wordOperand(int index, sljit_s32 floatBitsScratch, Bank bank) const {
	const int slot = find(index, false, bank);
	if (slot < 0) {
		const bool frame = bank == Bank::Guest;
		return {SLJIT_MEM1(frame ? m_words : SLJIT_SP), (frame ? 0 : NativeBlockAbi::forwardedWords) + index * sizeof(u32)};
	}
	if (!floating(slot)) return {host(slot).reg, 0};
	sljit_emit_fcopy(m_compiler, SLJIT_COPY32_FROM_F32, host(slot).reg, floatBitsScratch);
	return {floatBitsScratch, 0};
}

void NativeRegisterCache::emitWord(int index, sljit_s32 destination, Bank bank) const {
	const auto [source, offset] = wordOperand(index, destination, bank);
	if (source != destination)
		sljit_emit_op1(m_compiler, SLJIT_MOV32, destination, 0, source, offset);
}

void NativeRegisterCache::emitTag(int index, sljit_s32 destination, Bank bank) const {
	const int payload = find(index, false, bank);
	if (payload >= 0 && m_state[payload].tag)
		sljit_emit_op1(m_compiler, SLJIT_MOV32, destination, 0, SLJIT_IMM, static_cast<u8>(*m_state[payload].tag));
	else if (const int source = find(index, true, bank); source >= 0)
		sljit_emit_op1(m_compiler, SLJIT_MOV32, destination, 0, host(source).reg, 0);
	else sljit_emit_op1(m_compiler, SLJIT_MOV_U8, destination, 0,
		SLJIT_MEM1(bank == Bank::Guest ? m_tags : SLJIT_SP), (bank == Bank::Guest ? 0 : NativeBlockAbi::forwardedTags) + index);
}

void NativeRegisterCache::movePayload(int destination, sljit_s32 source, bool sourceFloat) const {
	const auto reg = host(destination).reg;
	if (floating(destination)) {
		if (sourceFloat) sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, reg, 0, source, 0);
		else sljit_emit_fcopy(m_compiler, SLJIT_COPY32_TO_F32, reg, source);
	} else if (sourceFloat) {
		sljit_emit_fcopy(m_compiler, SLJIT_COPY32_FROM_F32, source, reg);
	} else {
		sljit_emit_op1(m_compiler, SLJIT_MOV32, reg, 0, source, 0);
	}
}

void NativeRegisterCache::load(int slot, int index, Bank bank) const {
	const auto base = SLJIT_MEM1(bank == Bank::Guest ? m_words : SLJIT_SP);
	const sljit_sw offset = (bank == Bank::Guest ? 0 : NativeBlockAbi::forwardedWords) + index * sizeof(u32);
	if (floating(slot)) sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, host(slot).reg, 0, base, offset);
	else sljit_emit_op1(m_compiler, SLJIT_MOV32, host(slot).reg, 0, base, offset);
}

void NativeRegisterCache::store(int slot, const Binding& binding, bool dirty, bool immediateTag) const {
	const bool guest = binding.bank == Bank::Guest;
	const auto tags = SLJIT_MEM1(guest ? m_tags : SLJIT_SP);
	const auto tagOffset = binding.slot + (guest ? 0 : NativeBlockAbi::forwardedTags);
	if (binding.tagLane) {
		if (dirty) sljit_emit_op1(m_compiler, SLJIT_MOV_U8, tags, tagOffset, host(slot).reg, 0);
		return;
	}
	if (dirty) {
		const sljit_sw offset = binding.slot * sizeof(u32) + (guest ? 0 : NativeBlockAbi::forwardedWords);
		if (floating(slot))
			sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, SLJIT_MEM1(guest ? m_words : SLJIT_SP), offset, host(slot).reg, 0);
		else
			sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_MEM1(guest ? m_words : SLJIT_SP), offset, host(slot).reg, 0);
	}
	if (immediateTag)
		sljit_emit_op1(
			m_compiler, SLJIT_MOV_U8, tags, tagOffset, SLJIT_IMM, static_cast<u8>(*binding.tag));
}

int NativeRegisterCache::allocate(int index, std::optional<ValueTag> tag, bool destination, Bank bank, int optionalUntil) {
	const int first = tag == ValueTag::Float ? static_cast<int>(m_integers.size()) : 0;
	const int end = tag == ValueTag::Float ? static_cast<int>(m_integers.size() + m_floats.size())
										   : static_cast<int>(m_integers.size());
	const int shared = static_cast<int>(m_integers.size()) - 4;
	int selected = -1;
	int longest = -1;
	for (int slot = first; slot < end; ++slot) {
		if (m_pinned[slot] || m_reserved[slot])
			continue;
		if (m_state[slot].slot < 0) {
			// V8's free-until choice: never evict for a free register, and
			// prefer the free location with the latest fixed-use intersection.
			if (!m_constraints || floating(slot) || slot < shared) {
				selected = slot;
				break;
			}
			const int available = m_constraints->freeUntil[slot - shared];
			if (available > longest && available > optionalUntil) { selected = slot; longest = available; }
			continue;
		}
		// Retaining a second name should not spill a guest value or buy a
		// move straight into a fixed clobber. Its native home is a single
		// store, whereas evicting a dirty guest can cost both lanes.
		if (optionalUntil >= 0 || longest >= 0) continue;
		if (selected < 0 || m_state[slot].nextUse > m_state[selected].nextUse ||
			(m_state[slot].nextUse == m_state[selected].nextUse &&
				(m_state[slot].dirty < m_state[selected].dirty ||
					(m_state[slot].dirty == m_state[selected].dirty &&
						m_state[slot].lastUse < m_state[selected].lastUse))))
			selected = slot;
	}
	// Three-operand instructions can reuse a pinned input as the destination.
	// Reads never evict another input still needed by this instruction.
	if (selected < 0 && destination) {
		for (int slot = first; slot < end; ++slot) {
			if (m_reserved[slot]) continue;
			if (selected < 0 || m_state[slot].nextUse > m_state[selected].nextUse ||
				(m_state[slot].nextUse == m_state[selected].nextUse &&
					m_state[slot].lastUse < m_state[selected].lastUse))
				selected = slot;
		}
	}
	if (selected < 0 && optionalUntil >= 0) return -1;
	assert(selected >= 0);
	const auto& old = m_state[selected];
	if (old.slot >= 0)
		store(selected, old, old.dirty, old.immediateTagDirty);
	m_state[selected] = Binding{.slot = index, .tag = tag, .bank = bank};
	return selected;
}

NativeRegisterCache::Operand NativeRegisterCache::operand(int slot) {
	m_state[slot].lastUse = ++m_clock;
	m_pinned[slot] = true;
	return {host(slot).reg, *m_state[slot].tag, slot};
}

NativeRegisterCache::Operand NativeRegisterCache::read(int index, ValueTag tag, Bank bank) {
	int slot = find(index, false, bank);
	if (slot < 0) {
		slot = allocate(index, tag, false, bank);
		load(slot, index, bank);
	} else if (floating(slot) != (tag == ValueTag::Float)) {
		const auto old = m_state[slot];
		const int destination = allocate(index, tag, false, bank);
		movePayload(destination, host(slot).reg, floating(slot));
		m_state[destination].dirty = old.dirty;
		m_state[destination].immediateTagDirty = old.immediateTagDirty;
		m_state[slot] = {};
		slot = destination;
	}
	m_state[slot].tag = tag;
	return operand(slot);
}

NativeRegisterCache::RawResult NativeRegisterCache::writeRaw(int index, NativeOperandDemand demand, Bank bank, int optionalUntil) {
	for (auto& binding : m_state) if (binding.bank == bank && binding.slot == index) binding = {};
	const bool frame = bank == Bank::Guest;
	RawResult result{SLJIT_MEM1(frame ? m_words : SLJIT_SP), SLJIT_MEM1(frame ? m_tags : SLJIT_SP),
		index * sljit_sw(sizeof(u32)) + (frame ? 0 : NativeBlockAbi::forwardedWords), index + (frame ? 0 : NativeBlockAbi::forwardedTags)};
	if (demand == NativeOperandDemand::None) return result;
	// Allocated outputs are defined after the inputs have been consumed.
	beginInstruction();
	if (demand != NativeOperandDemand::Tag) {
		const int payload = allocate(index, std::nullopt, false, bank, optionalUntil);
		if (payload >= 0) {
			m_pinned[payload] = true;
			m_state[payload].dirty = true;
			result.word = host(payload).reg;
			result.wordOffset = 0;
		}
	}
	if (demand == NativeOperandDemand::Payload) return result;
	const int type = allocate(index, std::nullopt, false, bank, optionalUntil);
	if (type >= 0) {
		m_state[type].tagLane = m_state[type].dirty = true;
		result.tag = host(type).reg;
		result.tagOffset = 0;
	}
	return result;
}

// Coalesce a last use with its VM destination. A native interval is not a
// guest slot and its previously dirty lanes were not publication obligations.
bool NativeRegisterCache::takeRetained(u8 home, int guest, std::optional<ValueTag> tag) {
	const int word = find(home, false, Bank::Retained), type = find(home, true, Bank::Retained);
	if (word < 0 || (!tag && type < 0)) return false;
	const auto* old = binding(guest);
	const bool tagChanged = tag && (!old || old->tag != tag || old->immediateTagDirty || find(guest, true) >= 0);
	discardRange(guest, guest + 1);
	auto& payload = m_state[word];
	payload.bank = Bank::Guest;
	payload.slot = guest;
	payload.dirty = true;
	payload.tag = tag;
	payload.immediateTagDirty = tagChanged;
	if (type >= 0) {
		auto& t = m_state[type];
		if (tag) t = {};
		else { t.bank = Bank::Guest; t.slot = guest; t.dirty = true; }
	}
	return true;
}

NativeRegisterCache::Operand NativeRegisterCache::write(int guest, ValueTag tag) {
	int slot = find(guest);
	const int dynamic = find(guest, true);
	if (dynamic >= 0) m_state[dynamic] = {};
	const bool immediateTagDirty = dynamic >= 0 || slot < 0 || m_state[slot].immediateTagDirty || m_state[slot].tag != tag;
	if (slot >= 0 && floating(slot) != (tag == ValueTag::Float)) {
		m_state[slot] = {};
		slot = -1;
	}
	if (slot < 0)
		slot = allocate(guest, tag, true);
	m_state[slot].tag = tag;
	m_state[slot].dirty = true;
	m_state[slot].immediateTagDirty = immediateTagDirty;
	return operand(slot);
}

void NativeRegisterCache::discardRange(int first, int end) {
	for (auto& binding : m_state)
		if (binding.bank == Bank::Guest && binding.slot >= first && binding.slot < end)
			binding = {};
}

void NativeRegisterCache::publishRange(int first, int end) {
	for (int slot = 0; slot < static_cast<int>(m_integers.size() + m_floats.size()); ++slot) {
		auto& binding = m_state[slot];
		if (binding.bank != Bank::Guest || binding.slot < first || binding.slot >= end)
			continue;
		store(slot, binding, binding.dirty, binding.immediateTagDirty);
		binding.dirty = binding.immediateTagDirty = false;
	}
}

void NativeRegisterCache::publish() {
	publishRange(0, std::numeric_limits<int>::max());
}

void NativeRegisterCache::emitState(const State& state) const {
	for (int slot = 0; slot < static_cast<int>(m_integers.size() + m_floats.size()); ++slot) {
		const auto& binding = state[slot];
		if (binding.bank == Bank::Guest && binding.slot >= 0)
			store(slot, binding, binding.dirty, binding.immediateTagDirty);
	}
}

bool NativeRegisterCache::samePublication(const State& left, const State& right) const {
	// Only dirty planes emit stores. Clean facts and allocation priorities
	// cannot affect a handoff after control has left the native region.
	const size_t count = m_integers.size() + m_floats.size();
	for (size_t slot = 0; slot < count; ++slot) {
		const auto& a = left[slot];
		const auto& b = right[slot];
		const bool aw = a.bank == Bank::Guest && a.dirty, bw = b.bank == Bank::Guest && b.dirty;
		const bool at = a.bank == Bank::Guest && a.immediateTagDirty, bt = b.bank == Bank::Guest && b.immediateTagDirty;
		if (aw != bw || at != bt) return false;
		if ((aw || at) && (a.slot != b.slot || a.tagLane != b.tagLane)) return false;
		if (at && a.tag != b.tag) return false;
	}
	return true;
}

void NativeRegisterCache::setState(const State& state) {
	m_state = state;
	// Use stamps belong to this compilation, not to a control-flow arm.
	// The next stamp is newer than every binding imported from any arm.
	beginInstruction();
}

void NativeRegisterCache::spillCall(bool reload, sljit_sw stackOffset, FrameSlots slots) const {
	for (int slot = 0; slot < static_cast<int>(m_integers.size() + m_floats.size()); ++slot) {
		if (m_state[slot].slot < 0 || host(slot).calleeSaved)
			continue;
		const auto& value = m_state[slot];
		if (value.bank == Bank::Guest && slots == FrameSlots::Unchanged && !value.dirty) {
			// The guest plane is already a valid spill location for this call.
			if (reload) {
				if (value.tagLane)
					sljit_emit_op1(m_compiler, SLJIT_MOV_U8, host(slot).reg, 0, SLJIT_MEM1(m_tags), value.slot);
				else load(slot, value.slot);
			}
			continue;
		}
		const auto offset = stackOffset + slot * sizeof(u32);
		if (floating(slot))
			sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, reload ? host(slot).reg : SLJIT_MEM1(SLJIT_SP),
				reload ? 0 : offset, reload ? SLJIT_MEM1(SLJIT_SP) : host(slot).reg, reload ? offset : 0);
		else
			sljit_emit_op1(m_compiler, SLJIT_MOV32, reload ? host(slot).reg : SLJIT_MEM1(SLJIT_SP), reload ? 0 : offset,
				reload ? SLJIT_MEM1(SLJIT_SP) : host(slot).reg, reload ? offset : 0);
	}
}

void NativeRegisterCache::transferTo(const State& target, sljit_s32 integerScratch, sljit_s32 floatScratch, unsigned retained, unsigned retainedTags) {
	const int count = static_cast<int>(m_integers.size() + m_floats.size());
	std::array<int, capacity> sources;
	sources.fill(-1);
	for (int destination = 0; destination < count; ++destination)
		if (target[destination].slot >= 0)
			sources[destination] = find(target[destination].slot, target[destination].tagLane, target[destination].bank);

	for (int source = 0; source < count; ++source) {
		const auto& value = m_state[source];
		if (value.slot < 0) continue;
		const bool guest = value.bank == Bank::Guest;
		const bool keepTag = guest || (retainedTags & (1u << value.slot));
		if (!guest && (!(retained & (1u << value.slot)) || (value.tagLane && !keepTag))) continue;
		int destination = 0;
		while (destination < count && sources[destination] != source)
			++destination;
		store(source, value, value.dirty && (destination == count || !target[destination].dirty),
			keepTag && value.immediateTagDirty && (destination == count || !target[destination].immediateTagDirty));
	}
	struct Move {
		int source, destination;
	};
	std::array<Move, capacity> moves;
	int remaining = 0;
	bool savedFloat = false;
	for (int destination = 0; destination < count; ++destination)
		if (target[destination].slot >= 0 && sources[destination] != destination)
			moves[remaining++] = {sources[destination], destination};
	while (remaining != 0) {
		int ready = 0;
		for (; ready < remaining; ++ready) {
			int reader = 0;
			while (reader < remaining && moves[reader].source != moves[ready].destination)
				++reader;
			if (reader == remaining)
				break;
		}
		if (ready == remaining) {
			const int saved = moves[0].destination;
			savedFloat = floating(saved);
			if (savedFloat)
				sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, floatScratch, 0, host(saved).reg, 0);
			else
				sljit_emit_op1(m_compiler, SLJIT_MOV32, integerScratch, 0, host(saved).reg, 0);
			for (int index = 0; index < remaining; ++index)
				if (moves[index].source == saved)
					moves[index].source = -2;
			continue;
		}
		const auto move = moves[ready];
		if (move.source == -1) {
			if (target[move.destination].tagLane)
				sljit_emit_op1(m_compiler, SLJIT_MOV_U8, host(move.destination).reg, 0,
					SLJIT_MEM1(target[move.destination].bank == Bank::Guest ? m_tags : SLJIT_SP),
					target[move.destination].slot + (target[move.destination].bank == Bank::Guest ? 0 : NativeBlockAbi::forwardedTags));
			else
				load(move.destination, target[move.destination].slot, target[move.destination].bank);
		} else if (move.source == -2)
			movePayload(move.destination, savedFloat ? floatScratch : integerScratch, savedFloat);
		else
			movePayload(move.destination, host(move.source).reg, floating(move.source));
		moves[ready] = moves[--remaining];
	}
	setState(target);
}

} // namespace bmsx
