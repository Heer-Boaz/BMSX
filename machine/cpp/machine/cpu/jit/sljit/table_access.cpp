#include "machine/cpu/jit/sljit/table_access.h"

#include "machine/cpu/table.h"
#include "spec/blua32/opcode.h"

namespace bmsx {

void emitArraySlotOffset(sljit_compiler* c, sljit_s32 destination, bool word) {
	if (word) {
		sljit_emit_op2(c, SLJIT_SHL32, destination, 0, SLJIT_R1, 0, SLJIT_IMM, 2);
	} else {
		sljit_emit_op2(c, SLJIT_SHL32, destination, 0, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::Array), SLJIT_IMM, 2);
		sljit_emit_op2(c, SLJIT_ADD32, destination, 0, destination, 0, SLJIT_R1, 0);
	}
	sljit_emit_op2(c, SLJIT_ADD32, destination, 0, destination, 0, SLJIT_MEM1(SLJIT_R0),
		static_cast<u32>(TableHeader::ArrayStorage));
	NativeBlockAbi::emitRamMask(c, destination, destination, word ? RAM_RECORD_WORD_MASK : MAIN_RAM_SIZE - 1u);
}

namespace {
constexpr sljit_sw nodeKeyWord = static_cast<u32>(HashNodeField::KeyWord);
constexpr sljit_sw nodeValueWord = static_cast<u32>(HashNodeField::ValueWord);
constexpr sljit_sw nodeKeyTag = static_cast<u32>(HashNodeField::KeyTag);
constexpr sljit_sw nodeValueTag = static_cast<u32>(HashNodeField::ValueTag);
constexpr sljit_sw nodeLink = static_cast<u32>(HashNodeField::Link);
} // namespace

void emitHashKeyOffsets(sljit_compiler* c) {
	sljit_emit_op2(c, SLJIT_SHL32, SLJIT_R2, 0, SLJIT_R1, 0, SLJIT_IMM, HASH_NODE_SHIFT);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::HashStorage));
	NativeBlockAbi::emitRamMask(c, SLJIT_R1, SLJIT_R2, RAM_RECORD_WORD_MASK);
	// The tag shares the masked node; the host RAM tail covers its offset.
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R3, 0, SLJIT_R1, 0, SLJIT_IMM, nodeKeyTag);
}

void emitHashValueOffsets(sljit_compiler* c) {
	// Value offsets are written by stores and watched writes: keep them in guest RAM.
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, nodeValueWord - nodeKeyWord);
	NativeBlockAbi::emitRamMask(c, SLJIT_R1, SLJIT_R1, RAM_RECORD_WORD_MASK);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_IMM, nodeValueTag - nodeKeyTag);
	NativeBlockAbi::emitRamMask(c, SLJIT_R3, SLJIT_R3, MAIN_RAM_SIZE - 1u);
}

namespace {

constexpr sljit_sw array = static_cast<u32>(TableHeader::Array);
constexpr sljit_sw hash = static_cast<u32>(TableHeader::Hash);
constexpr sljit_sw meta = static_cast<u32>(TableHeader::Metatable);
constexpr sljit_sw stringTag = static_cast<u8>(ValueTag::String);
constexpr sljit_sw nilTag = static_cast<u8>(ValueTag::Nil);

// The returning probe meters collision walks in tables beyond this many nodes.
constexpr u32 METERED_WALK_NODES = 128;

// R3 = R2 + (R1 << 4): the host address of node R1 in the bound hash.
void emitNodeAddress(sljit_compiler* c) {
	sljit_emit_op2(c, SLJIT_SHL, SLJIT_R3, 0, SLJIT_R1, 0, SLJIT_IMM, HASH_NODE_SHIFT);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R2, 0, SLJIT_R3, 0);
}

// destination = signed collision link of the node at R3.
void emitNodeLink(sljit_compiler* c, sljit_s32 destination) {
	sljit_emit_op1(c, SLJIT_MOV_S32, destination, 0, SLJIT_MEM1(SLJIT_R3), nodeLink);
}

// An own prediction miss is not an absence proof. Follow the live chain,
// with the signed cursor and visit bound of TableRecord::HashBody.
sljit_jump* emitReceiverSearch(sljit_compiler* c, bool stringKey, sljit_jump** meteredExit = nullptr) {
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R0), hash);
	auto* empty = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R3, 0, SLJIT_IMM, 0);
	// Preserve the header and initial traversal bound across the home probe.
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::header, SLJIT_R0, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::remaining, SLJIT_R3, 0);
	if (stringKey) {
		sljit_emit_op2(c, SLJIT_LSHR32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::keyWord,
			SLJIT_IMM, BLUA32_STRING_RECORD_ALIGNMENT_SHIFT);
	} else {
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::keyWord);
		sljit_emit_op2(c, SLJIT_ROTL32, SLJIT_R1, 0, SLJIT_R2, 0, SLJIT_IMM, TABLE_HASH_ROTATE);
		sljit_emit_op2(c, SLJIT_XOR32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_R2, 0);
		sljit_emit_op2(c, SLJIT_MUL32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, TABLE_HASH_MULTIPLIER);
		sljit_emit_op2(c, SLJIT_LSHR32, SLJIT_R2, 0, SLJIT_R1, 0, SLJIT_IMM, TABLE_HASH_SHIFT);
		sljit_emit_op2(c, SLJIT_XOR32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_R2, 0);
	}
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R2, 0, SLJIT_R3, 0, SLJIT_IMM, 1);
	sljit_emit_op2(c, SLJIT_AND32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_R2, 0);
	// A shifted unsigned StringId cannot have a negative home; a mixed key can.
	auto* negativeHome = stringKey ? nullptr : sljit_emit_cmp(c, SLJIT_SIG_LESS | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::HashStorage));
	NativeBlockAbi::emitRamMask(c, SLJIT_R2, SLJIT_R2, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R2, SLJIT_R2);
	emitNodeAddress(c);
	// Most colliding field names are also Strings. Reject the wrong identity
	// before reading the tag; equal payload bits alone are not a match.
	auto compareWord = [&] {
		return sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R3), nodeKeyWord,
			SLJIT_MEM1(SLJIT_SP), NativeTableScratch::keyWord);
	};
	auto* otherKey = compareWord();
	auto* checkTag = sljit_emit_label(c);
	auto rejectTag = [&] {
		sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R3), nodeKeyTag);
		return sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R0, 0,
			stringKey ? SLJIT_IMM : SLJIT_MEM1(SLJIT_SP), stringKey ? stringTag : NativeTableScratch::keyTag);
	};
	auto* otherTag = rejectTag();
	auto* loadValue = sljit_emit_label(c);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::header);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), hash);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), nodeValueWord);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R3), nodeValueTag);
	auto* nilMatch = stringKey ? sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R3, 0, SLJIT_IMM, nilTag) : nullptr;
	auto* found = sljit_emit_jump(c, SLJIT_JUMP);

	auto* different = sljit_emit_label(c);
	sljit_set_label(otherTag, different);
	sljit_set_label(otherKey, different);
	// Beyond a rejected home, R2 keeps the node base, R3 the current node and
	// R0 the remaining node count. Only a matching payload reads the tag.
	if (meteredExit) {
		// The returning probe cannot retain a cursor across grants. Do not
		// start a large-table collision walk speculatively if its remaining
		// bound exceeds the grant. A terminal home needs no walk.
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::header);
		auto* small = sljit_emit_cmp(c, SLJIT_LESS_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), hash, SLJIT_IMM, METERED_WALK_NODES);
		auto* admitted = sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::remaining,
			NativeBlockAbi::budget, 0);
		emitNodeLink(c, SLJIT_R0);
		*meteredExit = sljit_emit_cmp(c, SLJIT_SIG_GREATER_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, 0);
		auto* walk = sljit_emit_label(c);
		sljit_set_label(small, walk);
		sljit_set_label(admitted, walk);
	}
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::remaining);
	auto* rejected = sljit_emit_label(c);
	sljit_emit_op2(c, SLJIT_SUB32 | SLJIT_SET_Z, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, 1);
	auto* exhausted = sljit_emit_jump(c, SLJIT_EQUAL);
	emitNodeLink(c, SLJIT_R1);
	auto* end = sljit_emit_cmp(c, SLJIT_SIG_LESS | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
	emitNodeAddress(c);
	sljit_set_label(compareWord(), rejected);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::remaining, SLJIT_R0, 0);
	if (meteredExit) {
		// A home hit visits one included node. Only a matching successor
		// needs the saved walk distance; a wrong tag must not charge a hit.
		sljit_set_label(rejectTag(), different);
		sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::header);
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R0), hash,
			SLJIT_MEM1(SLJIT_SP), NativeTableScratch::remaining);
		auto* included = sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, TABLE_STRING_HIT_BASE_NODES);
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, TABLE_STRING_HIT_BASE_NODES - 1);
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::linkCycles,
			SLJIT_MEM1(SLJIT_SP), NativeTableScratch::linkCycles, SLJIT_R0, 0);
		sljit_set_label(included, sljit_emit_label(c));
	}
	sljit_set_label(sljit_emit_jump(c, SLJIT_JUMP), meteredExit ? loadValue : checkTag);
	auto* missed = sljit_emit_label(c);
	sljit_set_label(exhausted, missed);
	sljit_set_label(end, missed);
	if (meteredExit) sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::remaining, SLJIT_R0, 0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::header);

	if (meteredExit) {
		// Only an exhausted key search pays for nodes past home. The bound
		// already counted every rejection, including the terminal node.
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), hash,
			SLJIT_MEM1(SLJIT_SP), NativeTableScratch::remaining);
		sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, 1);
		sljit_emit_op2(c, SLJIT_ADD32, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::linkCycles,
			SLJIT_MEM1(SLJIT_SP), NativeTableScratch::linkCycles, SLJIT_R2, 0);
	}

	auto* absent = sljit_emit_label(c);
	sljit_set_label(empty, absent);
	if (negativeHome) sljit_set_label(negativeHome, absent);
	if (nilMatch) sljit_set_label(nilMatch, absent);
	return found;
}

void emitTableHeaderAddress(sljit_compiler* c) {
	NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
}

} // namespace

sljit_label* emitStringReadProbe(sljit_compiler* c) {
	constexpr auto field = NativeTableScratch::fieldKey;
	constexpr auto cost = NativeTableScratch::visitCost;
	constexpr auto key = NativeTableScratch::keyWord;
	auto* entry = sljit_emit_label(c);
	sljit_emit_op_dst(c, SLJIT_FAST_ENTER, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), field, SLJIT_MEM1(SLJIT_SP), key);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), cost, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::linkCycles, SLJIT_IMM, 0);
	auto* receiver = sljit_emit_label(c);
	sljit_jump *ownBudget, *metaBudget;
	auto* found = emitReceiverSearch(c, true, &ownBudget);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R0), meta);
	auto* noMeta = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, 0);
	emitTableHeaderAddress(c);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), key,
		SLJIT_MEM1(NativeBlockAbi::state), offsetof(NativeBlockRunState, tableIndexKey));
	auto* hasIndex = emitReceiverSearch(c, true, &metaBudget);

	// End of the live path: nil is a successful guest result.
	sljit_set_label(noMeta, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_IMM, nilTag);
	auto* noOwnSlot = sljit_emit_jump(c, SLJIT_JUMP);

	sljit_set_label(hasIndex, sljit_emit_label(c));
	auto* semantic = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R3, 0, SLJIT_IMM, static_cast<u8>(ValueTag::Table));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_R2, 0);
	emitTableHeaderAddress(c);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), key, SLJIT_MEM1(SLJIT_SP), field);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), cost, SLJIT_IMM, TABLE_INDEX_VISIT_CYCLES);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), cost, SLJIT_R1, 0);
	sljit_set_label(sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM,
		TABLE_INDEX_CHAIN_LIMIT * TABLE_INDEX_VISIT_CYCLES), receiver);
	// Let the semantic owner handle calls, forwarding and loop faults.
	// No visit charge or guest result has been published on this path.
	auto* replay = sljit_emit_label(c);
	sljit_set_label(semantic, replay);
	sljit_set_label(ownBudget, replay);
	sljit_set_label(metaBudget, replay);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, -1);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);

	sljit_set_label(found, sljit_emit_label(c));
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), hash);
	auto* own = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_SP), cost, SLJIT_IMM, 0);
	sljit_set_label(noOwnSlot, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, -1);
	sljit_set_label(own, sljit_emit_label(c));
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), cost,
		SLJIT_MEM1(SLJIT_SP), NativeTableScratch::linkCycles);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);
	return entry;
}

sljit_label* emitOwnStringSlotProbe(sljit_compiler* c) {
	auto* entry = sljit_emit_label(c);
	sljit_emit_op_dst(c, SLJIT_FAST_ENTER, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);
	// Home has already been tried in large tables. Only the semantic exit
	// may retire a variable-cost displaced hit from a fixed-cost region.
	auto* semantic = sljit_emit_cmp(c, SLJIT_GREATER | SLJIT_32, SLJIT_MEM1(SLJIT_R0), hash, SLJIT_IMM, TABLE_STRING_HIT_BASE_NODES);
	auto* found = emitReceiverSearch(c, true);
	sljit_set_label(semantic, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, -1);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);
	sljit_set_label(found, sljit_emit_label(c));
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), hash);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);
	return entry;
}

sljit_label* emitIndexReadProbe(sljit_compiler* c) {
	auto* entry = sljit_emit_label(c);
	sljit_emit_op_dst(c, SLJIT_FAST_ENTER, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::keyWord, SLJIT_R3, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::keyTag, SLJIT_R2, 0);
	auto* found = emitReceiverSearch(c, false);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_IMM, nilTag);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);
	sljit_set_label(found, sljit_emit_label(c));
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), NativeTableScratch::returnAddress);
	return entry;
}

sljit_label* emitTableLengthProbe(sljit_compiler* c) {
	auto* entry = sljit_emit_label(c);
	constexpr auto ret = NativeTableScratch::returnAddress;
	sljit_emit_op_dst(c, SLJIT_FAST_ENTER, SLJIT_MEM1(SLJIT_SP), ret);
	emitTableHeaderAddress(c);
	auto* metatable = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), meta, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::Length));
	auto* outside = sljit_emit_cmp(c, SLJIT_GREATER | SLJIT_32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), array);

	// Bind the tag at array[hint]. Neither a cached length nor an empty
	// array proves a boundary by itself: integer keys can live in the hash.
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::ArrayStorage));
	NativeBlockAbi::emitRamMask(c, SLJIT_R3, SLJIT_R3, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R3, SLJIT_R3);
	sljit_emit_op2(c, SLJIT_SHL32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), array, SLJIT_IMM, 2);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R2, 0);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R3, 0, SLJIT_R1, 0);
	auto* zero = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), -1);
	auto* hole = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, nilTag);
	sljit_set_label(zero, sljit_emit_label(c));
	auto* inside = sljit_emit_cmp(c, SLJIT_LESS | SLJIT_32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_R0), array);
	auto* hashTail = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_MEM1(SLJIT_R0), hash, SLJIT_IMM, 0);
	auto* end = sljit_emit_jump(c, SLJIT_JUMP);
	sljit_set_label(inside, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), 0);
	auto* extends = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, nilTag);
	sljit_set_label(end, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_R1, 0);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), ret);
	auto* search = sljit_emit_label(c);
	for (auto* miss : {metatable, outside, hole, hashTail, extends}) sljit_set_label(miss, search);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, -1);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), ret);
	return entry;
}

sljit_label* emitTableIteratorScan(sljit_compiler* c) {
	using Scratch = NativeTableIteratorScratch;
	auto* entry = sljit_emit_label(c);
	sljit_emit_op_dst(c, SLJIT_FAST_ENTER, SLJIT_MEM1(SLJIT_SP), Scratch::returnAddress);
	NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R0), array);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R0), hash);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::hashStorage, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::HashStorage));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R0), static_cast<u32>(TableHeader::ArrayStorage));
	if constexpr (std::endian::native == std::endian::big) {
		for (const auto reg : {SLJIT_R0, SLJIT_R2, SLJIT_R3})
			sljit_emit_op1(c, SLJIT_REV32, reg, 0, reg, 0);
	}
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::arrayEnd, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::hashCount, SLJIT_R3, 0);
	NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_MEM1(SLJIT_SP), Scratch::words, SLJIT_R0, 0);
	sljit_emit_op2(c, SLJIT_SHL, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, 2);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_R2, 0);

	// R0 is the tag lane, R1 is the logical position. As in LuaJIT ARM
	// BC_ITERN, scan array holes before hash nodes and retain that position
	// as the next cursor. The split planes let holes skip payload loads.
	auto* arrayLoop = sljit_emit_label(c);
	auto* arrayDone = sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0,
		SLJIT_MEM1(SLJIT_SP), Scratch::arrayEnd);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R3, 0, SLJIT_MEM2(SLJIT_R0, SLJIT_R1), 0);
	auto* arrayHit = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R3, 0, SLJIT_IMM, nilTag);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	sljit_set_label(sljit_emit_jump(c, SLJIT_JUMP), arrayLoop);

	sljit_set_label(arrayHit, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV_P, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), Scratch::words);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R2, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::cursor, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM2(SLJIT_R0, SLJIT_R1), 2);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_R3, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_R0, 0);
	if constexpr (std::endian::native == std::endian::big)
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R3, 0, SLJIT_R3, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, static_cast<u8>(ValueTag::Integer));
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), Scratch::returnAddress);

	sljit_set_label(arrayDone, sljit_emit_label(c));
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), Scratch::arrayEnd);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), Scratch::hashStorage);
	if constexpr (std::endian::native == std::endian::big)
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R0, 0, SLJIT_R0, 0);
	NativeBlockAbi::emitRamMask(c, SLJIT_R0, SLJIT_R0, RAM_RECORD_WORD_MASK);
	NativeBlockAbi::emitRamAddress(c, SLJIT_R0, SLJIT_R0);
	// One node holds both tags and payloads; an empty mapping skips payloads.
	auto* hashLoop = sljit_emit_label(c);
	auto* exhausted = sljit_emit_cmp(c, SLJIT_GREATER_EQUAL | SLJIT_32, SLJIT_R1, 0,
		SLJIT_MEM1(SLJIT_SP), Scratch::hashCount);
	sljit_emit_op2(c, SLJIT_SHL, SLJIT_R3, 0, SLJIT_R1, 0, SLJIT_IMM, HASH_NODE_SHIFT);
	sljit_emit_op2(c, SLJIT_ADD, SLJIT_R3, 0, SLJIT_R0, 0, SLJIT_R3, 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), nodeKeyTag);
	auto* missingKey = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, nilTag);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), nodeValueTag);
	auto* hashHit = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, nilTag);
	sljit_set_label(missingKey, sljit_emit_label(c));
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	sljit_set_label(sljit_emit_jump(c, SLJIT_JUMP), hashLoop);

	sljit_set_label(hashHit, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::valueTag, SLJIT_R2, 0);
	sljit_emit_op1(c, SLJIT_MOV_U8, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_R3), nodeKeyTag);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_MEM1(SLJIT_R3), nodeKeyWord);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R3, 0, SLJIT_MEM1(SLJIT_R3), nodeValueWord);
	if constexpr (std::endian::native == std::endian::big) {
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R2, 0, SLJIT_R2, 0);
		sljit_emit_op1(c, SLJIT_REV32, SLJIT_R3, 0, SLJIT_R3, 0);
	}
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_R1, 0, SLJIT_R1, 0, SLJIT_IMM, 1);
	sljit_emit_op2(c, SLJIT_ADD32, SLJIT_MEM1(SLJIT_SP), Scratch::cursor, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), Scratch::arrayEnd);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_MEM1(SLJIT_SP), Scratch::valueTag);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), Scratch::returnAddress);

	sljit_set_label(exhausted, sljit_emit_label(c));
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_MEM1(SLJIT_SP), Scratch::cursor, SLJIT_IMM, 0);
	for (const auto reg : {SLJIT_R0, SLJIT_R1, SLJIT_R2, SLJIT_R3})
		sljit_emit_op1(c, SLJIT_MOV32, reg, 0, SLJIT_IMM, 0);
	sljit_emit_op_src(c, SLJIT_FAST_RETURN, SLJIT_MEM1(SLJIT_SP), Scratch::returnAddress);
	return entry;
}

} // namespace bmsx
