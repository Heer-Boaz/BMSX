#include "machine/cpu/jit/ir/type_propagation.h"
#include <bit>

#include <algorithm>
#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/ir/liveness.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/memory_access_kind.h"

namespace bmsx {

void NativeTypePropagation::specializeRegion(std::span<NativeIrBlock> blocks,
	const NativeRegisterUses& uses, std::vector<NativeSlotType>& imports,
	std::span<const NativeImageConstant> constants) {
	m_assumptions.clear();
	m_dependencies.clear();
	const bool hasEdges = std::ranges::any_of(blocks, [&](const NativeIrBlock& block) {
		return block.nativeSuccessor && (block.successors[0] < blocks.size() || block.successors[1] < blocks.size());
	});
	if (!hasEdges) {
		for (auto& block : blocks) specialize(block, constants, blocks.size());
		return;
	}
	m_incoming.resize(blocks.size());
	m_worklist.clear();
	for (size_t i = blocks.size(); i-- > 0;) {
		auto& incoming = m_incoming[i];
		incoming.types.clear();
		incoming.queued = true;
		m_worklist.push_back(i);
	}

	// Entry types are guarded contracts. Discover their candidates over the
	// complete CFG before rewriting any instruction. A slot can only acquire
	// a candidate, then widen once after conflicting offers. The first pass
	// seeds loops; the second admits only facts proved by every predecessor.
	// This permits a preheader (or stable numeric feedback in a root loop) to
	// establish the same proof at every iteration without trusting a cycle.
	const auto argument = [](const NativeIrBlock& block, NativeValueRef lane) {
		return lane < 0 ? block.fieldParams.arguments[-1 - lane]
			: block.values.before(block.instructions, block.instructions.size(), lane);
	};
	for (const bool validate : {false, true}) {
		while (!m_worklist.empty()) {
			const size_t index = m_worklist.back();
			m_worklist.pop_back();
			auto& incoming = m_incoming[index];
			incoming.queued = false;
			auto& block = blocks[index];
			m_facts.clear();
			for (const auto& candidate : incoming.types)
				if (candidate.tag) define(block.values.parameter(candidate.lane), *candidate.tag);
			if (!transferBlock(block, constants, blocks.size(), false)
				|| !block.nativeSuccessor) continue;
			for (size_t edge = 0; edge < block.successors.size(); ++edge) {
				const size_t target = block.successors[edge];
				if (target >= blocks.size() || (edge != 0 && target == block.successors[0])) continue;
				auto& successor = m_incoming[target];
				bool changed = false;
				const auto offer = [&](NativeValueRef slot) {
					const auto fact = type(argument(block, slot));
					auto candidate = std::ranges::lower_bound(successor.types, slot, {}, &Candidate::lane);
					if (candidate == successor.types.end() || candidate->lane != slot) {
						if (validate || !fact) return;
						successor.types.insert(candidate, Candidate{slot, fact->tag});
						changed = true;
					} else if (candidate->tag && ((fact && candidate->tag != fact->tag) || (validate && !fact))) {
						candidate->tag.reset();
						changed = true;
					}
				};
				uses.forEachEntryRead(target, offer);
				for (unsigned fields = blocks[target].fieldParams.valuesIn; fields; fields &= fields - 1)
					offer(-1 - std::countr_zero(fields));
				if (changed && !successor.queued) {
					successor.queued = true;
					m_worklist.push_back(target);
				}
			}
		}
		if (!validate) {
			for (size_t i = blocks.size(); i-- > 0;) {
				m_incoming[i].queued = true;
				m_worklist.push_back(i);
			}
		}
	}

	// Stable identities let a consumed entry proof depend on predecessors
	// emitted later as well as earlier ones. Read the SSA argument of each
	// private edge; public inputs still require admission.
	for (auto& incoming : m_incoming) {
		incoming.first = m_assumptions.size();
		for (const auto& candidate : incoming.types)
			if (candidate.tag) m_assumptions.push_back({{candidate.lane, *candidate.tag}});
		incoming.count = m_assumptions.size() - incoming.first;
	}
	for (size_t index = 0; index < blocks.size(); ++index) {
		auto& block = blocks[index];
		const auto& incoming = m_incoming[index];
		specialize(block, constants, blocks.size(), incoming.first, incoming.count);
		if (!block.nativeSuccessor) continue;
		for (size_t edge = 0; edge < block.successors.size(); ++edge) {
			const size_t target = block.successors[edge];
			if (target >= blocks.size()) continue;
			const auto& successor = m_incoming[target];
			bool proved = true;
			for (size_t i = successor.first; i < successor.first + successor.count; ++i) {
				auto& assumption = m_assumptions[i];
				const auto fact = type(argument(block, assumption.type.lane));
				if (!fact || fact->tag != assumption.type.tag) {
					if (assumption.type.lane < 0) block.fieldParams.edgeTagGuards[edge] |= 1u << (-1 - assumption.type.lane);
					else proved = false;
					continue;
				}
				if (fact->assumption != 0 && fact->assumption != i + 1u) {
					m_dependencies.push_back({fact->assumption, assumption.firstDependency});
					assumption.firstDependency = static_cast<u32>(m_dependencies.size());
				}
			}
			block.provesSuccessorTypes[edge] = proved;
		}
	}

	// Follow each used dependency once, including cycles. Unused imported
	// tags need neither a public admission check nor an edge check.
	for (size_t i = 0; i < m_assumptions.size(); ++i)
		if (m_assumptions[i].required) m_worklist.push_back(i);
	while (!m_worklist.empty()) {
		const size_t index = m_worklist.back();
		m_worklist.pop_back();
		for (u32 link = m_assumptions[index].firstDependency; link != 0;) {
			const auto dependency = m_dependencies[link - 1u];
			auto& source = m_assumptions[dependency.source - 1u];
			if (!source.required) {
				source.required = true;
				m_worklist.push_back(dependency.source - 1u);
			}
			link = dependency.next;
		}
	}
	imports.reserve(std::ranges::count_if(m_assumptions, &Assumption::required));
	for (size_t index = 0; index < blocks.size(); ++index) {
		const auto& incoming = m_incoming[index];
		auto& block = blocks[index];
		const size_t first = imports.size();
		for (const auto& assumption : std::span(m_assumptions).subspan(incoming.first, incoming.count)) {
			if (!assumption.required) continue;
			const auto [lane, tag] = assumption.type;
			if (lane < 0) block.fieldParams.types[-1 - lane] = tag;
			else imports.push_back({static_cast<u16>(lane), tag});
		}
		block.entryTypes = std::span(imports).subspan(first);
	}
	for (auto& b : blocks) for (size_t e = 0; e < b.successors.size(); ++e) {
		auto& mask = b.fieldParams.edgeTagGuards[e];
		for (unsigned fields = mask; fields; fields &= fields - 1) {
			const int f = std::countr_zero(fields);
			if (!blocks[b.successors[e]].fieldParams.types[f]) mask &= ~(1u << f);
		}
	}
}

NativeTypePropagation::Type NativeTypePropagation::type(NativeValueId value) const {
	if (value.site == 0) return {};
	const auto binding = std::ranges::lower_bound(m_facts, value, {}, &Binding::value);
	return binding != m_facts.end() && binding->value == value ? Type{binding->fact} : Type{};
}

void NativeTypePropagation::define(NativeValueId value, Fact fact) {
	if (m_facts.empty() || m_facts.back().value < value) {
		m_facts.push_back({value, fact});
		return;
	}
	const auto binding = std::ranges::lower_bound(m_facts, value, {}, &Binding::value);
	if (binding->value == value) binding->fact = fact;
	else m_facts.insert(binding, {value, fact});
}

void NativeTypePropagation::require(Type type) {
	if (type && type->assumption != 0)
		m_assumptions[type->assumption - 1u].required = true;
}

struct NativeTypePropagation::Transfer {
	NativeTypePropagation& facts;
	NativeRowValues values;
	const NativeIrBlock& block;
	size_t row;
	bool inlineBuiltin;
	std::optional<Value> rightConstant;
	bool invalidOperand = false;
	// A proven non-Number operand: the CPU executes the instruction.
	bool replayOperation = false;

	Type input(size_t ordinal) const { return facts.type(values.inputs[ordinal]); }
	void result(ValueTag tag) const { facts.define(values.result, tag); }

	// The value flow has already bound untyped writes to fresh identities.
	void operator()(const auto&) const {}

	void operator()(NativeArithmetic& op) {
		const auto& hint = std::get<NativeArithmeticHint>(op.strategy);
		const auto left = input(0);
		const auto right = input(1);
		const auto tag = [](Type input) { return input ? std::optional(input->tag) : std::nullopt; };
		auto plan = planNativeNumeric(op.operation, tag(left), tag(right), hint.feedback, values.inputs[0] == values.inputs[1], hint.mode, rightConstant);
		bool needsLeft = true, needsRight = !op.unary();
		if (plan.action == NativeNumericAction::Fault) {
			// Coercion, the event metamethod or the fault belongs to the CPU
			// (lj_meta_arith). The admitted proof selects that replay.
			replayOperation = true;
			const auto nonnumeric = [](Type type) {
				return type && type->tag != ValueTag::Integer && type->tag != ValueTag::Float;
			};
			const bool leftInvalid = nonnumeric(left), rightInvalid = nonnumeric(right);
			needsLeft = leftInvalid && (!rightInvalid || left->assumption == 0 || right->assumption != 0);
			needsRight = !needsLeft && rightInvalid;
		} else if (plan.action == NativeNumericAction::Kernel) {
			if (!plan.resultDependsOnInputs) {
				needsLeft = needsRight = false;
			} else if (plan.result == ValueTag::Float) {
				// A successful generic numeric operation yields Float if
				// either input is Float. Prefer a local proof to an admission.
				const auto rank = [](Type input, std::optional<ValueTag> inferred) {
					return inferred != ValueTag::Float ? 0 : input ? input->assumption == 0 ? 3 : 2 : 1;
				};
				needsLeft = op.unary() || rank(left, plan.left) >= rank(right, plan.right);
				needsRight = !needsLeft;
			}
		}
		if (needsLeft) facts.require(left);
		if (needsRight) facts.require(right);
		plan.guardLeft &= needsLeft;
		plan.guardRight &= needsRight;
		if (plan.guardLeft || plan.guardRight) plan.feedbackAssumption = hint.feedback;
		if (plan.guardLeft) facts.define(values.inputs[0], *plan.left);
		if (plan.guardRight) facts.define(values.inputs[1], *plan.right);
		if (plan.result) result(*plan.result);
		op.strategy.emplace<NativeNumericPlan>(plan);
	}

	void operator()(NativeComparison& op) const {
		if (std::holds_alternative<NativeStringSliceEquality>(op.strategy)) return;
		const auto left = input(0), right = input(1);
		if (op.operation == OpCode::EQ) {
			const auto rawTag = [](const auto& fact) {
				return fact && fact->tag != ValueTag::Integer && fact->tag != ValueTag::Float && fact->tag != ValueTag::Table;
			};
			const bool knownLeft = rawTag(left);
			if (knownLeft || rawTag(right)) {
				const auto& proof = knownLeft ? left : right;
				facts.require(proof);
				const bool same = left && right && left->tag == right->tag;
				if (same) facts.require(right);
				op.strategy = NativeTaggedEquality{proof->tag, knownLeft, same};
				return;
			}
		}
		if (!left || !right) {
			if (left && left->tag == ValueTag::Integer) {
				facts.require(left);
				op.strategy = NativeComparisonStrategy::LeftInteger;
			} else if (right && right->tag == ValueTag::Integer) {
				facts.require(right);
				op.strategy = NativeComparisonStrategy::RightInteger;
			}
			return;
		}
		if (left->tag != right->tag) return;
		if (left->tag == ValueTag::Integer) op.strategy = NativeComparisonStrategy::Word;
		else if (left->tag == ValueTag::Float) op.strategy = NativeComparisonStrategy::Float;
		else return;
		facts.require(left);
		facts.require(right);
	}

	void operator()(const NativeLiteral& op) const { result(valueTag(op.value)); }
	void operator()(const NativeTableAllocation&) const { result(ValueTag::Table); }
	void operator()(const NativeTemplateCopy&) const { result(ValueTag::Table); }
	void operator()(const NativeLength&) const { result(ValueTag::Integer); }

	NativeTagCheck check(size_t operand, ValueTag expected) const {
		const auto type = input(operand);
		if (!type) return NativeTagCheck::Dynamic;
		facts.require(type);
		return type->tag == expected ? NativeTagCheck::Proved : NativeTagCheck::Rejected;
	}

	NativeWordSource wordSource(size_t operand) const {
		const auto type = input(operand);
		if (!type) return NativeWordSource::Dynamic;
		facts.require(type);
		if (type->tag == ValueTag::Integer) return NativeWordSource::Integer;
		if (type->tag == ValueTag::Float) return NativeWordSource::Float;
		return NativeWordSource::Invalid;
	}

	void operator()(NativePoolRead& op) const {
		op.indexPlan = wordSource(0);
	}

	void operator()(NativeControlAccess& op) const {
		switch (op.mode) {
		case NativeControlMode::ReadWord: case NativeControlMode::ReadZero:
			result(ValueTag::Integer);
			break;
		case NativeControlMode::WriteWord: case NativeControlMode::ConsumeWord:
			op.operand = wordSource(0);
			break;
		case NativeControlMode::ReadFault: case NativeControlMode::WriteSemantic:
			break;
		}
	}

	void operator()(NativeForwardedLoad& op) const {
		if (const auto fact = facts.type(values.result)) {
			facts.require(fact);
			op.tag = fact->tag;
		}
	}

	void operator()(NativeMove& op) {
		if (op.conversion == ValueMoveKind::Copy) {
			const auto type = input(0);
			// Copying bits does not need a speculative admission check. A
			// downstream typed consumer can still require the copied proof.
			if (type && type->assumption == 0) op.copyTag = type->tag;
		} else {
			const auto expected = op.conversion == ValueMoveKind::FloatBits ? ValueTag::Float : ValueTag::Integer;
			op.conversionCheck = check(0, expected);
			if (op.conversionCheck == NativeTagCheck::Rejected) {
				invalidOperand = true;
				return;
			}
			if (op.conversionCheck == NativeTagCheck::Dynamic) facts.define(values.inputs[0], expected);
			result(expected == ValueTag::Float ? ValueTag::Integer : ValueTag::Float);
		}
	}

	std::optional<bool> truth(ValueTag lastFalse = ValueTag::False) const {
		const auto type = input(0);
		if (!type) return std::nullopt;
		facts.require(type);
		return type->tag > lastFalse;
	}

	void operator()(NativeNot& op) const {
		op.sourceTruthy = truth();
		if (op.sourceTruthy)
			result(*op.sourceTruthy ? ValueTag::False : ValueTag::True);
	}

	void operator()(NativeForLoop& op) const {
		const auto type = input(0);
		if (type && (type->tag == ValueTag::Integer || type->tag == ValueTag::Float)) {
			facts.require(type); op.tag = type->tag; op.proved = true;
		}
		result(op.tag);
	}
	void operator()(NativeTruthBranch& op) const { op.sourceTruthy = truth(op.lastFalse); }

	NativeGcBarrier barrier(size_t operand) const {
		const auto type = input(operand);
		// A raw context store needs no speculative admission proof. Reuse
		// unconditional facts, without buying a new entry guard solely to
		// remove this short inline tag test.
		if (!type || type->assumption != 0) return NativeGcBarrier::Dynamic;
		return valueTagHasGcEdge(type->tag) ? NativeGcBarrier::Reference : NativeGcBarrier::None;
	}

	void operator()(NativeGlobalAccess& op) const {
		if (op.access == NativeAccess::Write) op.barrier = barrier(0);
	}

	void operator()(NativeUpvalueAccess& op) const {
		if (op.access == NativeAccess::Write) op.barrier = barrier(0);
	}

	void operator()(const NativeMissingIndex& op) const {
		if (!op.write) result(ValueTag::Nil);
	}
	NativeStorePlan tableStore() const {
		if (const auto type = input(2)) {
			facts.require(type);
			return {type->tag == ValueTag::Nil ? NativeNilValue::Nil : NativeNilValue::Present,
				valueTagHasGcEdge(type->tag) ? NativeGcBarrier::Reference : NativeGcBarrier::None};
		}
		return {};
	}
	void operator()(NativeReferencedSlot& op) const { if (op.write) op.store = tableStore(); }
	void operator()(NativeTableAccess& op) const {
		op.receiverCheck = check(0, op.receiverTag);
		if (op.receiverCheck == NativeTagCheck::Rejected) return;
		if (op.receiverCheck == NativeTagCheck::Dynamic)
			facts.define(values.inputs[0], op.receiverTag);
		const auto key = op.keyKind == NativeTableKey::Value ? input(1) : Type{};
		if (op.keyKind == NativeTableKey::Value && op.recordedArray) {
			// rec_idx_key specializes the observed arm, not the table contents.
			if (key && key->tag == ValueTag::Integer) {
				facts.require(key);
				op.indexType = NativeTableIndexType::Integer;
			} else {
				op.indexType = NativeTableIndexType::GuardInteger;
				facts.define(values.inputs[1], ValueTag::Integer);
			}
		} else if (op.identityTag) {
			if (key && key->tag == *op.identityTag) {
				facts.require(key);
				op.indexType = NativeTableIndexType::Identity;
			} else {
				op.indexType = NativeTableIndexType::GuardIdentity;
				facts.define(values.inputs[1], *op.identityTag);
			}
		} else if (key) {
			switch (key->tag) {
			case ValueTag::Integer: op.indexType = NativeTableIndexType::Integer; break;
			case ValueTag::String: op.indexType = NativeTableIndexType::String; break;
			case ValueTag::Table: case ValueTag::Closure: case ValueTag::Thread: case ValueTag::RomFunction:
				op.indexType = NativeTableIndexType::Identity;
				op.identityTag = key->tag;
				break;
			default: break;
			}
			if (op.indexType != NativeTableIndexType::Dynamic) facts.require(key);
		}
		if (op.mode == NativeTableMode::Write) {
			op.store = tableStore();
			return;
		}
		if (op.resultTag) result(*op.resultTag);
	}

	void operator()(NativeMemoryAccess& op) const {
		op.addressCheck = check(0, ValueTag::Integer);
		if (op.addressCheck == NativeTagCheck::Dynamic)
			facts.define(values.inputs[0], ValueTag::Integer);
		if (op.mode == NativeMemoryMode::Load) {
			result(op.format == MemoryAccessKind::F32LE || op.format == MemoryAccessKind::F64LE
				? ValueTag::Float : ValueTag::Integer);
		} else if (op.mode == NativeMemoryMode::Store && op.addressCheck != NativeTagCheck::Rejected) {
			op.store = wordSource(1);
		} else if (op.mode == NativeMemoryMode::StoreWords) {
			for (int slot = op.slot; slot < op.slot + op.wordCount; ++slot) {
				const auto type = facts.type(block.values.before(block.instructions, row, slot));
				if (!type || type->assumption != 0 || type->tag != ValueTag::Integer) return;
			}
			op.store = NativeWordSource::Integer;
		}
	}

	void operator()(NativeCallSite& op) const {
		if (inlineBuiltin) op.calleeCheck = check(0, ValueTag::BuiltinFunction);
	}

	void operator()(const NativeInlineEnter& op) const { if (op.padded) result(ValueTag::Nil); }
	void operator()(const NativeClearSlots&) const {
		if (values.result.site != 0) result(ValueTag::Nil);
	}

};

void NativeTypePropagation::specialize(NativeIrBlock& block,
	std::span<const NativeImageConstant> constants, size_t noSuccessor, size_t first, size_t count) {
	m_facts.clear();
	for (size_t index = first; index < first + count; ++index) {
		const auto& type = m_assumptions[index].type;
		define(block.values.parameter(type.lane), Fact{type.tag, static_cast<u32>(index + 1u)});
	}
	transferBlock(block, constants, noSuccessor, true);
}

bool NativeTypePropagation::transferBlock(NativeIrBlock& block,
	std::span<const NativeImageConstant> constants, size_t noSuccessor, bool commit) {
	// IRSLOAD_INHERIT is a fact on every entrance, not a speculative
	// public parameter. Fold it before selecting operations and guards.
	for (const auto& value : block.values.inherited)
		if (value.tag && value.slot == value.canonical && value.slot <= INT16_MAX)
			define({block.values.parameterSite, static_cast<NativeValueRef>(value.slot)}, *value.tag);
	for (u16 row = 0; row < block.instructions.size(); ++row) {
		auto& instruction = block.instructions[row];
		const auto& rowValues = block.values.rows[row];
		std::optional<Value> rightConstant;
		for (size_t operand = 0; operand < instruction.slots.reads.size(); ++operand) {
			const int selector = instruction.slots.reads[operand];
			if (selector < 0 && selector != NATIVE_NO_OPERAND) {
				if (const auto constant = nativeImageConstant(constants, -1 - selector)) {
					define(rowValues.inputs[operand], valueTag(*constant));
					if (operand == 1) rightConstant = *constant;
				}
			}
		}
		if (rowValues.inputs[1].site == block.values.parameterSite) {
			const auto* p = block.values.parentValue(rowValues.inputs[1].lane);
			if (p && p->literal && p->tag) rightConstant = valueFromTag(*p->tag, *p->literal);
		}
		Transfer transfer{*this, rowValues, block, row, block.inlineBuiltin, rightConstant};
		if (commit) std::visit(transfer, instruction.operation);
		else {
			// One row of scratch retains original hints and branches until the
			// fixed point is stable; no duplicate region or rewritten IR cache.
			auto operation = instruction.operation;
			std::visit(transfer, operation);
		}
		if (!transfer.invalidOperand && !transfer.replayOperation) continue;
		if (!commit) return false;
		// A proven guest fault pays for the attempted instruction, but no
		// result or native successor exists. A proven replay leaves native
		// code before the instruction. Other public entries stay intact.
		instruction.slots = {};
		block.instructions = block.instructions.first(row + 1u);
		if (transfer.replayOperation) {
			instruction.operation = NativeReplay{};
			block.terminal = {.nextPc = instruction.pc + u32{instruction.width} * INSTRUCTION_BYTES};
		} else {
			instruction.operation = NativeInvalidOperand{};
			block.terminal = {.exit = NativeInvalidOperand::terminalExit,
				.nextPc = instruction.pc + u32{instruction.width} * INSTRUCTION_BYTES};
		}
		block.nativeSuccessor = false;
		block.inlineBuiltin = false;
		block.hasFusedJump = false;
		block.deadAfter = {};
		block.traceExit.reset(); // The folded prefix never reaches the recorded branch.
		block.skippedWidth = block.fusedJumpCycles = 0;
		block.successors = {noSuccessor, noSuccessor};
		return false;
	}
	return true;
}

} // namespace bmsx
