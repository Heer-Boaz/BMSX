#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/ir/value_flow.h"
#include "machine/memory/mapped_page.h"

#include <algorithm>

namespace bmsx {
namespace {

struct HistoryWrite {
	NativeValueId receiver;
	NativeTableKey kind;
	i16 key;
	NativeValueId keyValue;
	bool operator==(const HistoryWrite&) const = default;
};

NativeTableAccess* fixedFieldRead(NativeOperation& operation) {
	auto* access = std::get_if<NativeTableAccess>(&operation);
	return access && access->readsFixedField() ? access : nullptr;
}

bool invalidatesFieldAddresses(const NativeOperation& operation) {
	if (const auto* table = std::get_if<NativeTableAccess>(&operation); table && table->mode == NativeTableMode::Write)
		return true;
	if (const auto* global = std::get_if<NativeGlobalAccess>(&operation))
		return global->access == NativeAccess::Write;
	return nativeOperationFlow(operation) != NativeOperationFlow::Linear;
}

// Only the checked, straight-line path can retain an address. Slot identity
// is the reaching definition, not the guest register or its current host
// location. Matching seeds are a profitability choice; lowering still
// admits the physical footprint and checks each consumer's live prediction.
struct FieldAddressUse {
	u8 definition;
	std::optional<u8> lastUse{};
};

void selectFieldAddresses(std::span<NativeInstruction> instructions,
	std::span<const NativeRowValues> rows, std::span<FieldAddressUse> uses) {
	std::array<u8, NATIVE_BLOCK_MAX_INSTRUCTIONS> candidates;
	std::array<u8, NATIVE_BLOCK_MAX_INSTRUCTIONS> lastUses{};
	size_t count = 0, addressFloor = 0;
	const auto pageWord = [&](size_t row) { return static_cast<u16>((instructions[row].pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES); };
	for (size_t index = 0; index < instructions.size(); ++index) {
		auto& operation = instructions[index].operation;
		auto* field = fixedFieldRead(operation);
		if (!field) {
			if (invalidatesFieldAddresses(operation)) count = 0;
			continue;
		}
		uses[index] = {static_cast<u8>(index)};
		const bool hasSlot = field->predictedSlot >= 0;
		if (!hasSlot) addressFloor = index + 1;
		const auto receiver = rows[index].inputs[0];
		if (receiver.open()) continue;
		std::optional<u8> reuse, learn;
		for (const u8 row : std::span(candidates).first(count)) {
			auto& prior = std::get<NativeTableAccess>(instructions[row].operation);
			if (rows[row].inputs[0] != receiver || prior.key != field->key) continue;
			if (row >= addressFloor && hasSlot && prior.predictedSlot == field->predictedSlot) {
				reuse = row;
				break;
			}
			if (!hasSlot || prior.predictedSlot < 0) learn = row;
		}
		if (reuse) {
			uses[index].definition = static_cast<u8>(*reuse);
			lastUses[*reuse] = static_cast<u8>(index);
			continue;
		}
		if (learn) {
			// A cold pair keeps independent semantic miss exits. Request
			// reprojection only when the owning slots establish reuse.
			auto& peer = std::get<NativeTableAccess>(instructions[*learn].operation);
			if (!hasSlot) field->reusePeerWord = pageWord(*learn);
			if (peer.predictedSlot < 0 && !peer.reusePeerWord) peer.reusePeerWord = pageWord(index);
		}
		candidates[count++] = static_cast<u8>(index);
	}

	std::array<int, NATIVE_OWN_FIELD_TEMPORARIES> liveEnds;
	liveEnds.fill(-1);
	for (size_t index = 0; index < instructions.size(); ++index) {
		auto* field = fixedFieldRead(instructions[index].operation);
		if (!field) continue;
		auto& use = uses[index];
		if (lastUses[index] > index) {
			const auto available = std::ranges::find_if(liveEnds, [index](int end) { return end < static_cast<int>(index); });
			if (available != liveEnds.end()) {
				use.lastUse = static_cast<u8>(lastUses[index]);
				*available = lastUses[index];
			}
		}
		if (const size_t definition = use.definition; definition != index && !uses[definition].lastUse)
			use.definition = static_cast<u8>(index);
	}
}

} // namespace

void NativeIrRegion::planFieldReads(NativeIrBlock& block, NativeCompileSpecializations specializations) {
	auto instructions = block.instructions;
	const auto rows = block.values.rows;
	if (std::ranges::none_of(instructions, [](auto& row) { return fixedFieldRead(row.operation); })) return;
	struct Selection {
		bool selected = false;
		ValueTag tag = ValueTag::Nil;
	};
	std::array<Selection, NATIVE_BLOCK_MAX_INSTRUCTIONS> selections;
	size_t frontier = 0;
	const auto select = [&](size_t index, NativeValueId value, ValueTag tag) {
		if (!value.defined() || value.lane < 0) return;
		const size_t producer = value.instruction() - block.values.firstRow;
		if (producer < frontier || producer >= index) return;
		auto* field = fixedFieldRead(instructions[producer].operation);
		auto& candidate = selections[producer];
		if (!field || field->predictedSlot < 0 || candidate.selected) return;
		const u32 pc = instructions[producer].pc;
		const auto rejected = std::ranges::equal_range(specializations.rejectedFieldProofs, pc, {}, &NativeRejectedFieldProof::pc);
		if (std::ranges::find(rejected, tag, &NativeRejectedFieldProof::tag) == rejected.end())
			candidate = {true, tag};
	};
	for (size_t index = 0; index < instructions.size(); ++index) {
		auto& operation = instructions[index].operation;
		// Fixed-key loads can each acquire a checked fast path. Other
		// checkpoints delimit the native path used by this optimization.
		if (fixedFieldRead(operation)) {
			select(index, rows[index].inputs[0], ValueTag::Table);
			continue;
		}
		if (invalidatesFieldAddresses(operation)) {
			frontier = index + 1;
			continue;
		}
		const auto* arithmetic = std::get_if<NativeArithmetic>(&operation);
		if (!arithmetic || (arithmetic->operation != OpCode::ADD && arithmetic->operation != OpCode::SUB
			&& arithmetic->operation != OpCode::MUL)) continue;
		const auto& hint = std::get<NativeArithmeticHint>(arithmetic->strategy);
		if (!hint.feedback) continue;
		const auto& inputs = rows[index].inputs;
		select(index, inputs[0], hint.feedback->left);
		select(index, inputs[1], hint.feedback->right);
	}
	for (size_t producer = 0; producer < instructions.size(); ++producer)
		if (selections[producer].selected)
			std::get<NativeTableAccess>(instructions[producer].operation).resultTag = selections[producer].tag;
	std::array<FieldAddressUse, NATIVE_BLOCK_MAX_INSTRUCTIONS> uses;
	selectFieldAddresses(instructions, rows, uses);
	const size_t firstAddress = m_ownFieldAddresses.size();
	for (size_t row = 0; row < block.instructions.size(); ++row) {
		auto* field = fixedFieldRead(block.instructions[row].operation);
		if (!field) continue;
		const auto& use = uses[row];
		const size_t definition = use.definition;
		if (definition == row) {
			field->ownFieldAddress = static_cast<NativeOwnFieldAddressId>(m_ownFieldAddresses.size() - firstAddress);
			const auto lastUse = use.lastUse ? std::optional<u8>{static_cast<u8>(*use.lastUse)}
				: std::nullopt;
			m_ownFieldAddresses.push_back({static_cast<u8>(row), field->receiver, static_cast<u16>(field->key), lastUse});
		} else {
			field->ownFieldAddress = std::get<NativeTableAccess>(block.instructions[definition].operation).ownFieldAddress;
		}
	}
	block.ownFieldAddresses = std::span(m_ownFieldAddresses).subspan(firstAddress);
}

void NativeIrRegion::truncateOwnFieldAddresses(NativeIrBlock& block) {
	if (block.ownFieldAddresses.empty()) return;
	auto addresses = std::span(m_ownFieldAddresses).subspan(
		block.ownFieldAddresses.data() - m_ownFieldAddresses.data(), block.ownFieldAddresses.size());
	const size_t rows = block.instructions.size();
	const auto discarded = std::ranges::lower_bound(addresses, rows, {}, &NativeOwnFieldAddress::definingRow);
	addresses = addresses.first(discarded - addresses.begin());
	block.ownFieldAddresses = addresses;
	for (auto& address : addresses)
		if (address.lastUseRow && *address.lastUseRow >= rows) address.lastUseRow.reset();
	for (size_t row = rows; row-- > 0;) {
		const auto* op = fixedFieldRead(block.instructions[row].operation);
		if (!op) continue;
		auto& address = addresses[*op->ownFieldAddress];
		if (address.definingRow != row && !address.lastUseRow) address.lastUseRow = static_cast<u8>(row);
	}
}

void planNativeHistoryWrites(NativeIrBlock& block) {
	const auto instructions = block.instructions;
	std::array<HistoryWrite, NATIVE_BLOCK_MAX_INSTRUCTIONS> writes;
	size_t count = 0;
	for (u16 row = 0; row < instructions.size(); ++row) {
		auto& instruction = instructions[row];
		const auto& inputs = block.values.rows[row].inputs;
		// A failed guard leaves this span. A semantic continuation or a new
		// public entry plans from an empty set; no fact crosses a call, GC,
		// capture, general RAM access or independently entered block.
		if (nativeOperationFlow(instruction.operation) != NativeOperationFlow::Linear) {
			count = 0;
			continue;
		}
		if (const auto* global = std::get_if<NativeGlobalAccess>(&instruction.operation);
			global && global->access == NativeAccess::Write) {
			count = 0;
			continue;
		}
		auto* access = std::get_if<NativeTableAccess>(&instruction.operation);
		if (!access || access->mode != NativeTableMode::Write) continue;
		if (inputs[0].open()) continue;
		// Literal field/index selectors are stable within the span. Dynamic
		// keys need the same captured guest bits, including through MOV.
		const bool dynamicKey = access->keyKind == NativeTableKey::Value;
		if (dynamicKey && (access->key < 0 || inputs[1].open())) continue;
		const HistoryWrite write{inputs[0], access->keyKind, dynamicKey ? i16{0} : access->key,
			dynamicKey ? inputs[1] : NativeValueId{}};
		const auto prior = std::span(writes).first(count);
		access->store.historyValueAdmitted = std::ranges::find(prior, write) != prior.end();
		if (!access->store.historyValueAdmitted) writes[count++] = write;
	}
}

} // namespace bmsx
