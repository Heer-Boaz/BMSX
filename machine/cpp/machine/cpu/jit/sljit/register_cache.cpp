#include "machine/cpu/jit/sljit/register_cache.h"

#include "machine/cpu/jit/sljit/word_constraints.h"

#include <algorithm>
#include <bit>
#include <cassert>

namespace bmsx {

NativeRegisterCache::NativeRegisterCache(NativeSlotRecovery& recipes, sljit_compiler* compiler, sljit_s32 slots,
	std::span<const NativeRegisterHost> integers, std::span<const NativeRegisterHost> floats)
	: m_recipes(recipes), m_compiler(compiler), m_slots(slots), m_integers(integers), m_floats(floats) {}

const NativeRegisterHost& NativeRegisterCache::host(int slot) const {
	return floating(slot) ? m_floats[slot - m_integers.size()] : m_integers[slot];
}

int NativeRegisterCache::find(int index, bool tagLane, Bank bank) const {
	return location(m_state, index, tagLane, bank);
}

int NativeRegisterCache::location(const State& state, int index, bool tagLane, Bank bank) const {
	for (int slot = 0; slot < static_cast<int>(m_integers.size() + m_floats.size()); ++slot)
		if (state.registers[slot].slot == index && state.registers[slot].tagLane == tagLane && state.registers[slot].bank == bank)
			return slot;
	return -1;
}

void NativeRegisterCache::beginInstruction() {
	m_pinned.fill(false);
	m_lastInputCount = 0;
}

void NativeRegisterCache::reserveScratch(unsigned fixed) {
	const unsigned changed = m_scratchMask ^ fixed;
	if (!changed) return;
	const int first = static_cast<int>(m_integers.size()) - 4;
	for (int i = 0; i < 4; ++i) {
		if (!(changed & (1u << i))) continue;
		const int slot = first + i;
		m_reserved[slot] = (fixed & (1u << i)) != 0;
		auto& value = m_state.registers[slot];
		if (m_reserved[slot] && value.slot >= 0) {
			// Free location first. At a blocked register, compare the
			// incoming value's next read to the resident's next read and
			// the destination's next fixed use (V8 AllocateBlockedReg).
			int to = -1, until = value.nextUse;
			for (int r = 0; r < first + 4; ++r) {
				if (r >= first && (fixed & (1u << (r - first)))) continue;
				const auto& resident = m_state.registers[r];
				if (resident.slot < 0) { to = r; break; }
				int available = resident.nextUse;
				if (m_constraints && r >= first)
					available = std::min(available, int(m_constraints->freeUntil[r - first]));
				if (available > until) { to = r; until = available; }
			}
			if (to >= 0) {
				if (m_state.registers[to].slot >= 0) evict(to);
				if (value.hostPointer())
					sljit_emit_op1(m_compiler, SLJIT_MOV_P, host(to).reg, 0, host(slot).reg, 0);
				else movePayload(to, host(slot).reg, false);
				m_state.registers[to] = value;
			} else evict(slot);
			value = {};
		}
	}
	m_scratchMask = fixed;
}

void NativeRegisterCache::applyConstraints(const NativeWordConstraints& constraints, std::span<const ResultReg> results) {
	m_constraints = &constraints;
	m_results = results;
	reserveScratch(constraints.fixed);
}

sljit_s32 NativeRegisterCache::acquireScratch() {
	const int first = static_cast<int>(m_integers.size()) - 4;
	int selected = -1;
	for (int i = 0; i < 4; ++i) {
		if (m_scratchMask & (1u << i)) continue;
		if (m_state.registers[first + i].slot < 0) { selected = i; break; }
		if (selected < 0 || m_state.registers[first + i].nextUse > m_state.registers[first + selected].nextUse) selected = i;
	}
	assert(selected >= 0);
	reserveScratch(m_scratchMask | (1u << selected));
	return host(first + selected).reg;
}

sljit_jump* NativeRegisterCache::guard(int guest, ValueTag tag, sljit_s32 scratch) const {
	const auto* resident = binding(guest);
	if (resident && resident->tag)
		return resident->tag == tag ? nullptr : sljit_emit_jump(m_compiler, SLJIT_JUMP);
	const auto recipe = m_recipes.get(m_state.recovery, NativeSlotRecovery::lane(guest, true));
	if (recipe.kind == Source::Immediate)
		return recipe.value == u8(tag) ? nullptr : sljit_emit_jump(m_compiler, SLJIT_JUMP);
	if (const int lane = find(guest, true); lane >= 0) scratch = host(lane).reg;
	else emitTag(guest, scratch);
	return sljit_emit_cmp(m_compiler, SLJIT_NOT_EQUAL | SLJIT_32, scratch, 0, SLJIT_IMM, static_cast<u8>(tag));
}

std::pair<sljit_s32, sljit_sw> NativeRegisterCache::wordOperand(int index, sljit_s32 floatBitsScratch, Bank bank) const {
	const int slot = find(index, false, bank);
	if (slot < 0) {
		if (bank == Bank::Guest) {
			const auto recipe = m_recipes.get(m_state.recovery, NativeSlotRecovery::lane(index, false));
			if (recipe.kind) {
				const auto from = recoveryOperand(m_state, recipe, false, true);
				if (!from.fp) return {from.kind, from.arg};
				sljit_emit_fcopy(m_compiler, SLJIT_COPY32_FROM_F32, from.kind, floatBitsScratch);
				return {floatBitsScratch, 0};
			}
		}
		if (bank == Bank::Guest) return {SLJIT_MEM1(m_slots), NativeBlockAbi::slotWord(index)};
		return {SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::forwardedWords + index * sljit_sw(sizeof(u32))};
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

std::pair<sljit_s32, sljit_sw> NativeRegisterCache::tagOperand(int index, Bank bank) const {
	const auto from = recoveryOperand(m_state, {bank == Bank::Guest ? Source::Guest : Source::Retained, u32(index)}, true, true);
	return {from.kind, from.arg};
}

void NativeRegisterCache::emitTag(int index, sljit_s32 destination, Bank bank) const {
	const auto [src, arg] = tagOperand(index, bank);
	if (src != destination) sljit_emit_op1(m_compiler, SLJIT_IS_MEM(src) ? SLJIT_MOV_U8 : SLJIT_MOV32, destination, 0, src, arg);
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

std::pair<sljit_s32, bool> NativeRegisterCache::hashBase(u16 ref, u16 nextUse) {
	int at = find(ref, false, Bank::HashBase);
	const bool present = at >= 0;
	if (!present) {
		if (!nextUse) return {SLJIT_R1, false};
		at = allocate(ref, {}, false, Bank::HashBase);
	}
	auto& binding = m_state.registers[at];
	if (nextUse) {
		binding.nextUse = nextUse;
		binding.lastUse = ++m_clock;
	} else binding = {};
	m_pinned[at] = true;
	return {host(at).reg, present};
}

void NativeRegisterCache::defineTableRef(u8 home, sljit_s32 base, sljit_sw displacement) {
	int reg = find(home, false, Bank::TableRef);
	const int assigned = resultReg(home, Bank::TableRef, false, false);
	if (assigned >= 0 && reg >= 0 && reg != assigned) {
		m_state.registers[reg] = {};
		reg = -1;
	}
	if (reg < 0) reg = allocate(home, {}, false, Bank::TableRef, 0, assigned);
	const sljit_s32 dest = reg < 0 ? SLJIT_MEM1(SLJIT_SP) : host(reg).reg;
	const sljit_sw offset = reg < 0 ? NativeBlockAbi::tableRefSpill(home) : 0;
	if (displacement) sljit_emit_op2(m_compiler, SLJIT_ADD, dest, offset, base, 0, SLJIT_IMM, displacement);
	else sljit_emit_op1(m_compiler, SLJIT_MOV_P, dest, offset, base, 0);
	if (reg >= 0) m_state.registers[reg].dirty = true;
}

sljit_s32 NativeRegisterCache::readTableRef(u8 home, sljit_s32 scratch) {
	int reg = find(home, false, Bank::TableRef);
	if (reg < 0) {
		reg = allocate(home, {}, false, Bank::TableRef, scratch ? 0 : -1);
		sljit_emit_op1(m_compiler, SLJIT_MOV_P, reg < 0 ? scratch : host(reg).reg, 0, SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::tableRefSpill(home));
		if (reg < 0) return scratch;
	}
	m_pinned[reg] = true;
	m_state.registers[reg].lastUse = ++m_clock;
	return host(reg).reg;
}

void NativeRegisterCache::load(int slot, int index, Bank bank) const {
	const bool guest = bank == Bank::Guest;
	const auto base = SLJIT_MEM1(guest ? m_slots : SLJIT_SP);
	const sljit_sw offset = guest ? NativeBlockAbi::slotWord(index) : NativeBlockAbi::forwardedWords + index * sljit_sw(sizeof(u32));
	if (floating(slot)) sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, host(slot).reg, 0, base, offset);
	else sljit_emit_op1(m_compiler, SLJIT_MOV32, host(slot).reg, 0, base, offset);
}

void NativeRegisterCache::store(int slot, const Binding& binding, bool dirty, bool immediateTag) const {
	if (binding.bank == Bank::TableRef) {
		if (dirty) sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP),
			NativeBlockAbi::tableRefSpill(binding.slot), host(slot).reg, 0);
		return;
	}
	const bool guest = binding.bank == Bank::Guest;
	const auto base = SLJIT_MEM1(guest ? m_slots : SLJIT_SP);
	const sljit_sw tagOffset = guest ? NativeBlockAbi::slotTag(binding.slot) : NativeBlockAbi::forwardedTags + binding.slot;
	if (binding.tagLane) {
		if (dirty) sljit_emit_op1(m_compiler, SLJIT_MOV_U8, base, tagOffset, host(slot).reg, 0);
		return;
	}
	if (dirty) {
		const sljit_sw offset = guest ? NativeBlockAbi::slotWord(binding.slot) : NativeBlockAbi::forwardedWords + binding.slot * sljit_sw(sizeof(u32));
		if (floating(slot))
			sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, base, offset, host(slot).reg, 0);
		else
			sljit_emit_op1(m_compiler, SLJIT_MOV32, base, offset, host(slot).reg, 0);
	}
	if (immediateTag)
		sljit_emit_op1(
			m_compiler, SLJIT_MOV_U8, base, tagOffset, SLJIT_IMM, static_cast<u8>(*binding.tag));
}

// A snapshot needs the bits, not an arithmetic register of a particular
// class. Keep a displaced word weakly in an otherwise unused FP location
// instead of writing it to a VM slot/private spill. No float conversion.
void NativeRegisterCache::evict(int slot) {
	const auto& old = m_state.registers[slot];
	if (!floating(slot) && old.dirty && !old.tagLane && !old.hostPointer()) {
		const int end = static_cast<int>(m_integers.size() + m_floats.size());
		for (int fp = static_cast<int>(m_integers.size()); fp < end; ++fp)
			if (!m_pinned[fp] && m_state.registers[fp].slot < 0) {
				movePayload(fp, host(slot).reg, false);
				m_state.registers[fp] = old;
				return;
			}
	}
	store(slot, old, old.dirty, old.homeTagDirty);
}

// asm_phi already allocated the RHS. Its instruction can use that register
// directly, including as a three-operand destination over a still-pinned
// input. A fixed ABI operand or a different register class cannot be used.
int NativeRegisterCache::resultReg(int index, Bank bank, bool fp, bool aliasesInput) const {
	for (const auto& result : m_results)
		if (result.bank == bank && result.slot == index && floating(result.reg) == fp &&
			!m_reserved[result.reg] && (aliasesInput || !m_pinned[result.reg])) return result.reg;
	return -1;
}

int NativeRegisterCache::allocate(int index, std::optional<ValueTag> tag, bool destination, Bank bank, int optionalUntil, int assigned) {
	const int first = tag == ValueTag::Float ? static_cast<int>(m_integers.size()) : 0;
	const int end = tag == ValueTag::Float ? static_cast<int>(m_integers.size() + m_floats.size())
										   : static_cast<int>(m_integers.size());
	const int shared = static_cast<int>(m_integers.size()) - 4;
	int selected = assigned;
	int longest = -1;
	for (int slot = first; assigned < 0 && slot < end; ++slot) {
		if (m_pinned[slot] || m_reserved[slot])
			continue;
		if (m_state.registers[slot].slot < 0) {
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
		if (selected < 0 || m_state.registers[slot].nextUse > m_state.registers[selected].nextUse ||
			(m_state.registers[slot].nextUse == m_state.registers[selected].nextUse &&
				(m_state.registers[slot].dirty < m_state.registers[selected].dirty ||
					(m_state.registers[slot].dirty == m_state.registers[selected].dirty &&
						m_state.registers[slot].lastUse < m_state.registers[selected].lastUse))))
			selected = slot;
	}
	// Three-operand instructions can reuse a pinned input as the destination.
	// Reads never evict another input still needed by this instruction.
	if (selected < 0 && destination) {
		for (int slot = first; slot < end; ++slot) {
			if (m_reserved[slot]) continue;
			if (selected < 0 || m_state.registers[slot].nextUse > m_state.registers[selected].nextUse ||
				(m_state.registers[slot].nextUse == m_state.registers[selected].nextUse &&
					m_state.registers[slot].lastUse < m_state.registers[selected].lastUse))
				selected = slot;
		}
	}
	if (selected < 0 && optionalUntil >= 0) return -1;
	assert(selected >= 0);
	const auto& old = m_state.registers[selected];
	if (old.slot >= 0) {
		const auto last = std::span(m_lastInputs).first(m_lastInputCount);
		if (!destination || old.bank != Bank::Guest || std::ranges::find(last, old.slot) == last.end()
			|| m_recipes.hasBorrowers(m_state.recovery, old.slot)) evict(selected);
	}
	m_state.registers[selected] = Binding{.slot = index, .tag = tag, .bank = bank};
	return selected;
}

NativeRegisterCache::Operand NativeRegisterCache::operand(int slot) {
	m_state.registers[slot].lastUse = ++m_clock;
	m_pinned[slot] = true;
	return {host(slot).reg, *m_state.registers[slot].tag, slot};
}

NativeRegisterCache::Operand NativeRegisterCache::read(int index, ValueTag tag, Bank bank) {
	int slot = find(index, false, bank);
	if (slot < 0) {
		const auto recipe = bank == Bank::Guest
			? m_recipes.get(m_state.recovery, NativeSlotRecovery::lane(index, false)) : Source{};
		if (recipe.borrowed()) {
			const int owner = find(recipe.value, false, recipe.kind == Source::Retained ? Bank::Retained : Bank::Guest);
			if (owner >= 0 && floating(owner) == (tag == ValueTag::Float)) {
				m_pinned[owner] = true;
				m_state.registers[owner].lastUse = ++m_clock;
				return {host(owner).reg, tag, owner};
			}
		}
		slot = allocate(index, tag, false, bank);
		if (!recipe.kind) load(slot, index, bank);
		else loadOperand(slot, recoveryOperand(m_state, recipe, false, true), false);
	} else if (floating(slot) != (tag == ValueTag::Float)) {
		const auto old = m_state.registers[slot];
		const int destination = allocate(index, tag, false, bank);
		movePayload(destination, host(slot).reg, floating(slot));
		m_state.registers[destination].dirty = old.dirty;
		m_state.registers[destination].homeTagDirty = old.homeTagDirty;
		m_state.registers[slot] = {};
		slot = destination;
	}
	m_state.registers[slot].tag = tag;
	return operand(slot);
}

NativeRegisterCache::RawResult NativeRegisterCache::writeRaw(int index, NativeOperandDemand demand, Bank bank, int optionalUntil) {
	if (bank == Bank::Guest) discardRange(index, index + 1);
	else {
		preserveBorrowers(Source::retainedBase + index, Source::retainedBase + index + 1);
		for (auto& binding : m_state.registers) if (binding.bank == bank && binding.slot == index) binding = {};
	}
	const bool frame = bank == Bank::Guest;
	RawResult result{SLJIT_MEM1(frame ? m_slots : SLJIT_SP), SLJIT_MEM1(frame ? m_slots : SLJIT_SP),
		frame ? NativeBlockAbi::slotWord(index) : NativeBlockAbi::forwardedWords + index * sljit_sw(sizeof(u32)),
		frame ? NativeBlockAbi::slotTag(index) : NativeBlockAbi::forwardedTags + index};
	const int assigned = resultReg(index, bank, false, false);
	if (demand == NativeOperandDemand::None && assigned < 0) return result;
	// Allocated outputs are defined after the inputs have been consumed.
	beginInstruction();
	if (assigned >= 0 || demand != NativeOperandDemand::Tag) {
		const int payload = allocate(index, std::nullopt, false, bank, optionalUntil, assigned);
		if (payload >= 0) {
			m_pinned[payload] = true;
			m_state.registers[payload].dirty = true;
			result.word = host(payload).reg;
			result.wordOffset = 0;
		}
	}
	if (demand == NativeOperandDemand::Payload || demand == NativeOperandDemand::None) return result;
	const auto [tag, offset] = allocateTagLane(index, bank, optionalUntil);
	result.tag = tag; result.tagOffset = offset;
	return result;
}

std::pair<sljit_s32, sljit_sw> NativeRegisterCache::allocateTagLane(int index, Bank bank, int optionalUntil) {
	const int type = allocate(index, std::nullopt, false, bank, optionalUntil);
	if (type >= 0) {
		m_state.registers[type].tagLane = m_state.registers[type].dirty = true;
		return {host(type).reg, 0};
	}
	if (bank == Bank::Guest) return {SLJIT_MEM1(m_slots), NativeBlockAbi::slotTag(index)};
	return {SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::forwardedTags + index};
}

std::pair<sljit_s32, sljit_sw> NativeRegisterCache::writePrimitiveTag(int index, NativeOperandDemand demand) {
	discardRange(index, index + 1);
	m_state.recovery = m_recipes.bind(m_state.recovery, NativeSlotRecovery::lane(index, false), {Source::NoPayload});
	if (demand == NativeOperandDemand::None || demand == NativeOperandDemand::Payload) return {SLJIT_MEM1(m_slots), NativeBlockAbi::slotTag(index)};
	beginInstruction();
	return allocateTagLane(index, Bank::Guest, -1);
}

// HSTORE consumes its value; it does not produce a second copy of it.
// Give the outgoing field argument its producer's register. Any VM names
// which still observe that definition now recover from the same interval.
std::optional<sljit_s32> NativeRegisterCache::coalesceStore(int guest, u8 home, bool needsTag, sljit_s32 floatBitsScratch) {
	const int reg = find(guest);
	if (reg < 0 || (needsTag && !m_state.registers[reg].tag)
		|| m_recipes.get(m_state.recovery, NativeSlotRecovery::lane(guest, false)).kind) return {};
	preserveBorrowers(Source::retainedBase + home, Source::retainedBase + home + 1);
	for (auto& b : m_state.registers) if (b.bank == Bank::Retained && b.slot == home) b = {};
	const Source stored{Source::Retained, home};
	m_recipes.forOwners(m_state.recovery, guest, guest + 1, [&](u32, NativeSlotRecovery::Root copies) {
		m_recipes.eachBorrower(copies, [&](u32 lane) {
			if (!(lane & 1)) m_state.recovery = m_recipes.bind(m_state.recovery, lane, stored);
		});
	});
	m_state.recovery = m_recipes.bind(m_state.recovery, NativeSlotRecovery::lane(guest, false), stored);
	auto& b = m_state.registers[reg];
	b.bank = Bank::Retained;
	b.slot = home;
	b.dirty = true;
	b.homeTagDirty = needsTag;
	if (!floating(reg)) return host(reg).reg;
	sljit_emit_fcopy(m_compiler, SLJIT_COPY32_FROM_F32, host(reg).reg, floatBitsScratch);
	return floatBitsScratch;
}

// Coalesce a last use with its VM destination. A native interval is not a
// guest slot and its previously dirty lanes were not publication obligations.
bool NativeRegisterCache::takeRetained(u8 home, int guest, std::optional<ValueTag> tag) {
	const int word = find(home, false, Bank::Retained), type = find(home, true, Bank::Retained);
	if (word < 0 || (!tag && type < 0) || m_recipes.hasBorrowers(m_state.recovery, Source::retainedBase + home)) return false;
	preserveBorrowers(guest, guest + 1, true);
	defineTag(guest, tag);
	m_state.recovery = m_recipes.bind(m_state.recovery, NativeSlotRecovery::lane(guest, false), {});
	for (auto& b : m_state.registers) if (b.slot == guest && b.bank == Bank::Guest) b = {};
	auto& payload = m_state.registers[word];
	payload.bank = Bank::Guest;
	payload.slot = guest;
	payload.dirty = true;
	payload.tag = tag;
	payload.homeTagDirty = false;
	if (type >= 0) {
		auto& t = m_state.registers[type];
		if (tag) t = {};
		else { t.bank = Bank::Guest; t.slot = guest; t.dirty = true; }
	}
	return true;
}

NativeRegisterCache::Operand NativeRegisterCache::write(int guest, ValueTag tag) {
	preserveBorrowers(guest, guest + 1, true);
	defineTag(guest, tag);
	m_state.recovery = m_recipes.bind(m_state.recovery, NativeSlotRecovery::lane(guest, false), {});
	int slot = find(guest);
	const int dynamic = find(guest, true);
	if (dynamic >= 0) m_state.registers[dynamic] = {};
	const int assigned = resultReg(guest, Bank::Guest, tag == ValueTag::Float, true);
	if (slot >= 0 && (floating(slot) != (tag == ValueTag::Float) || (assigned >= 0 && assigned != slot))) {
		m_state.registers[slot] = {};
		slot = -1;
	}
	if (slot < 0)
		slot = allocate(guest, tag, true, Bank::Guest, -1, assigned);
	m_state.registers[slot].tag = tag;
	m_state.registers[slot].dirty = true;
	return operand(slot);
}

void NativeRegisterCache::discardRange(int first, int end) {
	preserveBorrowers(first, end, true);
	eraseRecipes(first, end);
	for (auto& binding : m_state.registers)
		if (binding.bank == Bank::Guest && binding.slot >= first && binding.slot < end)
			binding = {};
}

void NativeRegisterCache::publishRange(int first, int end) {
	const u32 limit = NativeSlotRecovery::lane(std::min(end, int(Source::retainedBase)), false);
	m_recipes.each(m_state.recovery, NativeSlotRecovery::lane(first, false), limit, [&](u32 key, Source src) {
		emitRecovery(m_state, key, src);
	});
	eraseRecipes(first, end);
	for (int slot = 0; slot < static_cast<int>(m_integers.size() + m_floats.size()); ++slot) {
		auto& binding = m_state.registers[slot];
		if (binding.bank != Bank::Guest || binding.slot < first || binding.slot >= end)
			continue;
		store(slot, binding, binding.dirty, binding.homeTagDirty);
		binding.dirty = binding.homeTagDirty = false;
	}
}

void NativeRegisterCache::publish() {
	publishRange(0, std::numeric_limits<int>::max());
}

void NativeRegisterCache::emitState(const State& state) const {
	m_recipes.each(state.recovery, 0, NativeSlotRecovery::end, [&](u32 key, Source src) {
		emitRecovery(state, key, src);
	});
	for (int slot = 0; slot < static_cast<int>(m_integers.size() + m_floats.size()); ++slot) {
		const auto& binding = state.registers[slot];
		if (binding.bank == Bank::Guest && binding.slot >= 0)
			store(slot, binding, binding.dirty, binding.homeTagDirty);
	}
}

bool NativeRegisterCache::samePublication(const State& left, const State& right) const {
	// Only dirty planes emit stores. Clean facts and allocation priorities
	// cannot affect a handoff after control has left the native region.
	if (!m_recipes.same(left.recovery.lanes, right.recovery.lanes)) return false;
	const size_t count = m_integers.size() + m_floats.size();
	for (size_t slot = 0; slot < count; ++slot) {
		const auto& a = left.registers[slot];
		const auto& b = right.registers[slot];
		const auto observed = [&](const Binding& v) {
			return v.slot >= 0 && (v.bank == Bank::Guest || (v.bank == Bank::Retained
				&& m_recipes.hasBorrowers(left.recovery, Source::retainedBase + v.slot)));
		};
		const bool aw = a.dirty && observed(a), bw = b.dirty && observed(b);
		const bool at = a.homeTagDirty && observed(a), bt = b.homeTagDirty && observed(b);
		if (aw != bw || at != bt || ((aw || at) && (a.bank != b.bank || a.slot != b.slot || a.tagLane != b.tagLane))
			|| (at && a.tag != b.tag)) return false;
	}
	return true;
}

// Block admission has no predecessor instruction's fixed operands or
// free-until distances. A branch arm within an instruction still does.
void NativeRegisterCache::enterBlock(const State& entry) {
	m_constraints = nullptr;
	m_results = {};
	reserveScratch(0);
	setState(entry);
}

void NativeRegisterCache::setState(const State& state) {
	m_state = state;
	// Use stamps belong to this compilation, not to a control-flow arm.
	// The next stamp is newer than every binding imported from any arm.
	beginInstruction();
}

void NativeRegisterCache::spillCall(bool reload, sljit_sw stackOffset, FrameSlots slots) const {
	for (int slot = 0; slot < static_cast<int>(m_integers.size() + m_floats.size()); ++slot) {
		if (host(slot).calleeSaved) continue;
		const auto offset = stackOffset;
		stackOffset += floating(slot) ? sizeof(u32) : sizeof(void*);
		if (m_state.registers[slot].slot < 0) continue;
		const auto& value = m_state.registers[slot];
		if (value.bank == Bank::Guest && slots == FrameSlots::Unchanged && !value.dirty
			&& !m_recipes.get(m_state.recovery, NativeSlotRecovery::lane(value.slot, value.tagLane)).kind) {
			// The guest plane is already a valid spill location for this call.
			if (reload) {
				if (value.tagLane)
					sljit_emit_op1(m_compiler, SLJIT_MOV_U8, host(slot).reg, 0, SLJIT_MEM1(m_slots), NativeBlockAbi::slotTag(value.slot));
				else load(slot, value.slot);
			}
			continue;
		}
		if (floating(slot))
			sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, reload ? host(slot).reg : SLJIT_MEM1(SLJIT_SP),
				reload ? 0 : offset, reload ? SLJIT_MEM1(SLJIT_SP) : host(slot).reg, reload ? offset : 0);
		else
			sljit_emit_op1(m_compiler, value.hostPointer() ? SLJIT_MOV_P : SLJIT_MOV32,
				reload ? host(slot).reg : SLJIT_MEM1(SLJIT_SP), reload ? 0 : offset,
				reload ? SLJIT_MEM1(SLJIT_SP) : host(slot).reg, reload ? offset : 0);
	}
}

void NativeRegisterCache::transferTo(const State& target, sljit_s32 integerScratch, sljit_s32 floatScratch, unsigned retained, unsigned retainedTags, unsigned nodes) {
	const int count = static_cast<int>(m_integers.size() + m_floats.size());
	// Compute all sources in the predecessor's namespace *before* any
	// moves. A new guest name can consume its SSA owner's register directly.
	std::array<LaneOperand, capacity> sources{};
	for (int d = 0; d < count; ++d) {
		const auto& b = target.registers[d];
		if (b.slot < 0) continue;
		if (b.hostPointer()) {
			const auto at = location(m_state, b.slot, false, b.bank);
			if (b.bank == Bank::TableRef && at < 0)
				sources[d] = {SLJIT_MEM1(SLJIT_SP), NativeBlockAbi::tableRefSpill(b.slot)};
			else sources[d] = {host(at).reg, 0, false, at};
			continue;
		}
		sources[d] = recoveryOperand(m_state, {b.bank == Bank::Guest ? Source::Guest : Source::Retained, u32(b.slot)}, b.tagLane, true);
	}
	if (m_state.recovery.lanes != target.recovery.lanes)
		m_recipes.each(m_state.recovery, 0, NativeSlotRecovery::end, [&](u32 key, Source src) {
			if (m_recipes.get(target.recovery, key).kind) return;
			const int d = location(target, key >> 1, key & 1, Bank::Guest);
			if (d < 0 || !target.registers[d].dirty) emitRecovery(m_state, key, src);
		});
	// A field with no further arithmetic use can still be the only home
	// of a guest snapshot operand in the target.
	m_recipes.forOwners(target.recovery, Source::retainedBase, Source::retainedBase + NATIVE_FORWARDED_VALUE_HOMES,
		[&](u32 owner, NativeSlotRecovery::Root) { retained |= 1u << (owner - Source::retainedBase); retainedTags |= 1u << (owner - Source::retainedBase); });
	for (int source = 0; source < count; ++source) {
		const auto& value = m_state.registers[source];
		if (value.slot < 0 || value.bank == Bank::HashBase) continue;
		if (value.bank == Bank::TableRef) {
			if (nodes & (1u << value.slot)) {
				const auto d = location(target, value.slot, false, Bank::TableRef);
				store(source, value, value.dirty && (d < 0 || !target.registers[d].dirty), false);
			}
			continue;
		}
		const bool guest = value.bank == Bank::Guest;
		const bool keepTag = guest || (retainedTags & (1u << value.slot));
		if (!guest && (!(retained & (1u << value.slot)) || (value.tagLane && !keepTag))) continue;
		const int destination = location(target, value.slot, value.tagLane, value.bank);
		const bool recovered = guest && m_recipes.get(target.recovery, NativeSlotRecovery::lane(value.slot, value.tagLane)).kind;
		store(source, value, value.dirty && !recovered && (destination < 0 || !target.registers[destination].dirty),
			keepTag && value.homeTagDirty && (destination < 0 || !target.registers[destination].homeTagDirty));
	}
	struct Move {
		int source, destination;
	};
	std::array<Move, capacity> moves;
	int remaining = 0;
	bool savedFloat = false;
	for (int destination = 0; destination < count; ++destination)
		if (target.registers[destination].slot >= 0 && sources[destination].physical != destination)
			moves[remaining++] = {sources[destination].physical, destination};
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
				sljit_emit_op1(m_compiler, SLJIT_MOV_P, integerScratch, 0, host(saved).reg, 0);
			for (int index = 0; index < remaining; ++index)
				if (moves[index].source == saved)
					moves[index].source = -2;
			continue;
		}
		const auto move = moves[ready];
		const auto& dest = target.registers[move.destination];
		if (dest.hostPointer()) {
			const auto from = sources[move.destination];
			sljit_emit_op1(m_compiler, SLJIT_MOV_P, host(move.destination).reg, 0,
				move.source == -2 ? integerScratch : from.kind, from.arg);
		} else if (move.source == -1) loadOperand(move.destination, sources[move.destination], dest.tagLane);
		else if (move.source == -2)
			movePayload(move.destination, savedFloat ? floatScratch : integerScratch, savedFloat);
		else
			movePayload(move.destination, host(move.source).reg, floating(move.source));
		moves[ready] = moves[--remaining];
	}
	setState(target);
}

} // namespace bmsx
