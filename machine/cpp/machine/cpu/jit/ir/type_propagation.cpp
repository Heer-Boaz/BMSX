#include "machine/cpu/jit/ir/type_propagation.h"

#include <algorithm>
#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/ir/liveness.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/memory_access_kind.h"

namespace bmsx {

void NativeTypePropagation::specializeRegion(std::span<NativeIrBlock> blocks,
	const NativeRegisterUses& uses, NativeSlotValues& values, std::vector<NativeSlotType>& imports,
	std::span<const NativeImageConstant> constants) {
	m_assumptions.clear();
	if (blocks.size() == 1) {
		specialize(blocks.front(), values, constants);
		return;
	}
	// The forward meet proves tags, not identities: two branches can
	// produce different values with the same tag for one entry slot.
	m_importRanges.assign(blocks.size(), {});
	auto& ranges = m_importRanges;
	for (size_t index = 0; index < blocks.size(); ++index) {
		auto& block = blocks[index];
		const auto& incoming = ranges[index];
		specialize(block, values, constants, incoming.first, incoming.count);
		if (!block.nativeSuccessor) continue;
		for (size_t edge = 0; edge < block.successors.size(); ++edge) {
			const size_t target = block.successors[edge];
			if (target <= index || target >= blocks.size() || (edge != 0 && target == block.successors[0])) continue;
			const int delta = edge == 0 ? block.basisDelta : 0;
			auto& range = ranges[target];
			const size_t start = m_assumptions.size();
			if (range.received) {
				for (size_t previous = range.first; previous < range.first + range.count; ++previous) {
					const auto candidate = m_assumptions[previous].type;
					const auto fact = type(values.current(candidate.slot + delta));
					if (fact && fact->tag == candidate.tag)
						m_assumptions.push_back({candidate, fact->assumption, static_cast<u32>(previous + 1u)});
				}
			} else {
				uses.forEachEntryRead(target, [&](int slot) {
					const auto fact = type(values.current(slot + delta));
					if (fact)
						m_assumptions.push_back({{static_cast<u16>(slot), fact->tag}, fact->assumption});
				});
			}
			range = {start, m_assumptions.size() - start, true};
			block.provesSuccessorTypes[edge] = true;
		}
	}

	// Assumptions always depend on earlier offers. Follow dependencies of
	// consumed tags once, after specialization; unused meets need no checks.
	for (size_t index = m_assumptions.size(); index-- > 0;) {
		const auto& proof = m_assumptions[index];
		if (!proof.required) continue;
		if (proof.source != 0) m_assumptions[proof.source - 1u].required = true;
		if (proof.alternate != 0) m_assumptions[proof.alternate - 1u].required = true;
	}
	size_t required = 0;
	for (const auto& range : ranges)
		required += std::ranges::count_if(std::span(m_assumptions).subspan(range.first, range.count), &Assumption::required);
	imports.reserve(required);
	for (auto& range : ranges) {
		const size_t first = imports.size();
		for (const auto& assumption : std::span(m_assumptions).subspan(range.first, range.count))
			if (assumption.required) imports.push_back(assumption.type);
		range = {first, imports.size() - first, false};
	}
	for (size_t index = 0; index < blocks.size(); ++index) {
		const auto& range = ranges[index];
		blocks[index].entryTypes = std::span(imports).subspan(range.first, range.count);
	}
}

NativeTypePropagation::Type NativeTypePropagation::type(NativeValueId value) const {
	const auto index = static_cast<u16>(value);
	return index < m_facts.size() ? m_facts[index] : std::nullopt;
}

void NativeTypePropagation::define(NativeValueId value, Fact fact) {
	const auto index = static_cast<u16>(value);
	if (index >= m_facts.size()) m_facts.resize(index + 1u);
	m_facts[index] = fact;
}

void NativeTypePropagation::require(Type type) {
	if (type && type->assumption != 0)
		m_assumptions[type->assumption - 1u].required = true;
}

struct NativeTypePropagation::Transfer {
	NativeTypePropagation& facts;
	NativeRowValues values;

	Type input(size_t ordinal) const { return facts.type(values.inputs[ordinal]); }
	void result(ValueTag tag) const { facts.define(values.result, tag); }

	// The value flow has already bound untyped writes to fresh identities.
	void operator()(const auto&) const {}

	void operator()(const NativeWordArithmetic& op) const {
		if (op.writesIntegerTag()) result(ValueTag::Integer);
	}

	void operator()(const NativeLiteral& op) const { result(valueTag(op.value)); }
	void operator()(const NativeWindowMove& op) const {
		if (op.kind == ValueMoveKind::ReadBase) result(ValueTag::Integer);
	}
	void operator()(const NativeJump& op) const {
		if (op.link >= 0) result(ValueTag::Integer);
	}

	NativeWordSource wordSource(size_t operand) const {
		const auto type = input(operand);
		if (!type) return NativeWordSource::Dynamic;
		facts.require(type);
		if (type->tag == ValueTag::Integer) return NativeWordSource::Integer;
		if (type->tag == ValueTag::Float) return NativeWordSource::Float;
		return NativeWordSource::Invalid;
	}

	void operator()(NativeControlAccess& op) const {
		switch (op.mode) {
		case NativeControlMode::ReadWord: case NativeControlMode::ReadZero:
			result(ValueTag::Integer);
			break;
		case NativeControlMode::WriteWord: case NativeControlMode::ConsumeWord:
		case NativeControlMode::ReadFault: case NativeControlMode::WriteSemantic:
			break;
		}
	}

	void operator()(NativeMove& op) {
		const auto type = input(0);
		// A conversion can read a typed lane without establishing a new
		// speculative admission check when its producer proves the tag.
		if (type && type->assumption == 0) op.sourceTag = type->tag;
		switch (op.conversion) {
			case ValueMoveKind::Copy: break;
			case ValueMoveKind::Payload: case ValueMoveKind::Tag: result(ValueTag::Integer); break;
			case ValueMoveKind::FloatFromBits: result(ValueTag::Float); break;
			default: BMSX_UNREACHABLE();
		}
	}

	void operator()(const NativeMemoryAccess& op) const {
		if (op.format == MemoryAccessKind::Value) return; // The load can produce any tag.
		if (op.mode == NativeMemoryMode::Load) {
			result(ValueTag::Integer);
		}
	}


	void operator()(const NativeClearSlots&) const {
		if (values.result != NativeValueId::None) result(ValueTag::Nil);
	}

};

void NativeTypePropagation::specialize(NativeIrBlock& block, NativeSlotValues& values,
	std::span<const NativeImageConstant> constants, size_t first, size_t count) {
	values.beginScope();
	m_facts.clear();
	for (size_t index = first; index < first + count; ++index) {
		const auto& type = m_assumptions[index].type;
		define(values.slot(type.slot), Fact{type.tag, static_cast<u32>(index + 1u)});
	}
	for (u16 row = 0; row < block.instructions.size(); ++row) {
		auto& instruction = block.instructions[row];
		const auto rowValues = values.advance(instruction, row);
			for (size_t operand = 0; operand < instruction.slots.reads.size(); ++operand) {
			const int selector = instruction.slots.reads[operand];
			if (selector < 0 && selector != NATIVE_NO_OPERAND) {
				if (const auto constant = nativeImageConstant(constants, -1 - selector)) {
					define(rowValues.inputs[operand], valueTag(*constant));
				}
			}
		}
		if (auto* access = std::get_if<NativeMemoryAccess>(&instruction.operation)) {
			std::optional<Value> address;
			if (access->address < 0) {
				address = nativeImageConstant(constants, -1 - access->address);
			} else {
				const auto origin = values.origin(rowValues.inputs[0]);
				if (origin.producer < row)
					if (const auto* literal = std::get_if<NativeLiteral>(&block.instructions[origin.producer].operation))
						address = literal->value;
			}
			if (address) access->fixedAddress = valuePayload(*address) + (u32{access->displacementWords} << 2u);
		}
		Transfer transfer{*this, rowValues};
		std::visit(transfer, instruction.operation);

	}
}

} // namespace bmsx
