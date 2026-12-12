#include "machine/cpu/jit/ir/dump.h"
#include <bit>

#include <array>
#include <ostream>

#if defined(BMSX_NATIVE_IR_TRACE)
#include <algorithm>
#include <charconv>
#include <cstdio>
#include <cstdlib>
#include <sstream>
#include <string_view>
#endif

#include "machine/cpu/jit/ir/region.h"

namespace bmsx {
namespace {

struct OperationName {
	const char* operator()(const NativeReplay&) const { return "replay"; }
	const char* operator()(const NativeJump&) const { return "jump"; }
	const char* operator()(const NativeClosingSlot&) const { return "to-be-closed"; }
	const char* operator()(const NativeMachineTrap&) const { return "machine-trap"; }
	const char* operator()(const NativeForControl& op) const { return op.prepare ? "for-prep" : "generic-for-loop"; }
	const char* operator()(const NativeHalt&) const { return "halt"; }
	const char* operator()(const NativeInvalidOperand&) const { return "invalid-operand"; }
	const char* operator()(const NativeExceptionReturn&) const { return "exception-return"; }
	const char* operator()(const NativeReturnSite&) const { return "return"; }
	const char* operator()(const NativeTableAllocation&) const { return "allocate-table"; }
	const char* operator()(const NativeTemplateCopy& op) const { return op.record ? "copy-record" : "copy-template"; }
	const char* operator()(const NativeConcat&) const { return "concat"; }
	const char* operator()(const NativeSetList&) const { return "set-list"; }
	const char* operator()(const NativeConcatRange&) const { return "concat-range"; }
	const char* operator()(const NativeClosure&) const { return "create-closure"; }
	const char* operator()(const NativeLiteral&) const { return "literal"; }
	const char* operator()(const NativeConstantLoad&) const { return "load-constant"; }
	const char* operator()(const NativeForwardedLoad&) const { return "forward-value"; }
	const char* operator()(const NativeMove&) const { return "move"; }
	const char* operator()(const NativeNot&) const { return "not"; }
	const char* operator()(const NativeClearSlots&) const { return "clear-slots"; }
	const char* operator()(const NativePoolRead&) const { return "read-pool"; }
	const char* operator()(const NativeLength&) const { return "length"; }
	const char* operator()(const NativeIsNext&) const { return "isnext"; }
	const char* operator()(const NativeTableIterator&) const { return "table-iterator"; }
	const char* operator()(const NativeGlobalAccess&) const { return "global"; }
	const char* operator()(const NativeUpvalueAccess&) const { return "capture"; }
	const char* operator()(const NativeControlAccess&) const { return "control"; }
	const char* operator()(const NativeMemoryAccess&) const { return "memory"; }
	const char* operator()(const NativeMissingIndex&) const { return "href-miss"; }
	const char* operator()(const NativeReferencedSlot& a) const { return a.write ? "hstore" : "hload"; }
	const char* operator()(const NativeTableAccess& op) const {
		if (op.prototype) return "load-prototype-field";
		if (op.loopField) return op.mode == NativeTableMode::Write ? "store-loop-field" : "load-loop-field";
		if (op.ownFieldAddress) return op.mode == NativeTableMode::Write ? "store-own-field" : "load-own-field";
		switch (op.mode) {
		case NativeTableMode::Read: return "table-read";
		case NativeTableMode::Write: return "table-write";
		case NativeTableMode::ReadMethod: return "table-read-method";
		}
		BMSX_UNREACHABLE();
	}
	const char* operator()(const NativeArithmetic&) const { return "arithmetic"; }
	const char* operator()(const NativeForLoop&) const { return "forloop"; }
	const char* operator()(const NativeTruthBranch&) const { return "branch"; }
	const char* operator()(const NativeComparison&) const { return "compare"; }
	const char* operator()(const NativeInlineEnter&) const { return "inline-enter"; }
	const char* operator()(const NativeInlineReturn&) const { return "inline-return"; }
	const char* operator()(const NativeCallSite&) const { return "call"; }
	const char* operator()(const NativeVararg&) const { return "vararg"; }
};

void writeValue(std::ostream& out, NativeValueRef operand) {
	if (operand < 0) out << 'K' << -1 - operand;
	else out << 'R' << operand;
}

void writeSlotRange(std::ostream& out, NativeSlotRange range) {
	out << 'R' << range.first;
	if (range.open) out << "..top";
	else if (range.count > 1) out << "..R" << range.end() - 1;
}

void writeRecord(std::ostream& out, const NativeRecordPlan& record) {
	out << " {";
	for (u32 field = 0; field < record.count; ++field) {
		if (field != 0) out << ", ";
		out << 'N' << record.nodes[field] << '=';
		writeValue(out, record.operands[field]);
	}
	out << "} required-slots=" << record.requiredSlots << " last-pc=" << record.lastInstructionPc << " -> pc=" << record.nextPc;
}

void writeNumericPlan(std::ostream& out, const NativeArithmetic& arithmetic) {
	out << " op=" << unsigned(arithmetic.operation);
	const auto& plan = std::get<NativeNumericPlan>(arithmetic.strategy);
	switch (plan.action) {
	case NativeNumericAction::Fault: out << " invalid"; break;
	case NativeNumericAction::Kernel: out << " kernel"; break;
	case NativeNumericAction::IntegerDivMod: out << " integer-divmod"; break;
	case NativeNumericAction::Word: out << " word"; break;
	case NativeNumericAction::Power: out << " power"; break;
	case NativeNumericAction::Float: out << " float"; break;
	case NativeNumericAction::DynamicNumber: out << " dynamic-number"; break;
	case NativeNumericAction::DynamicWord: out << " dynamic-word"; break;
	}
	if (plan.left) out << " left-tag=" << unsigned(*plan.left);
	if (plan.right && !arithmetic.unary()) out << " right-tag=" << unsigned(*plan.right);
	if (plan.result) out << " result-tag=" << unsigned(*plan.result);
	if (plan.guardLeft) out << " guard-left=" << unsigned(*plan.left);
	if (plan.guardRight) out << " guard-right=" << unsigned(*plan.right);
}

constexpr std::array tagChecks{"guard", "proved", "rejected"};
constexpr std::array wordSources{"dynamic", "integer", "float", "invalid"};

// Render the decisions in the finalized plan, without re-deriving them
// from the opcode, speculation feedback or the emitted instructions.
struct OperationPlan {
	std::ostream& out;
	void operator()(const auto&) const {}
	void operator()(const NativeInlineEnter& op) const {
		out << " R" << op.call.callee << " -> frame=" << op.child << " nargs=" << op.call.supplied
			<< " nresults=" << op.call.requested << (op.guardSlot == NativeInlineEnter::Retained ? " retained-callee" :
				op.guardSlot == NativeInlineEnter::Proved ? " proved-callee" : op.closure ? " guard=closure" : " guard=prototype");
		if (op.guardSlot >= 0) out << " entry-slot=" << op.guardSlot;
	}
	void operator()(const NativeInlineReturn& op) const {
		out << " first=R" << op.first << " produced=" << op.produced << " received=" << op.received;
	}
	void operator()(const NativeArithmetic& op) const { writeNumericPlan(out, op); }
	void operator()(const NativeJump& op) const { out << " target=" << op.target; }
	void operator()(const NativeIsNext& op) const { out << " target=" << op.target; }
	void operator()(const NativeTableIterator& op) const { if (op.iteratorCall) out << " iterator-call"; }
	void operator()(const NativeLiteral& op) const {
		out << " tag=" << unsigned(valueTag(op.value)) << " word=" << valuePayload(op.value);
	}
	void operator()(const NativeConstantLoad& op) const { out << " K" << op.index; }
	void operator()(const NativeTableAllocation& op) const {
		out << " array=" << op.arraySize << " hash=" << op.hashSize;
	}
	void operator()(const NativeTemplateCopy& op) const { out << " template=" << op.ordinal; }
	void operator()(const NativeClosure& op) const {
		out << (op.addressRegister ? " R" : " K") << op.operand;
	}
	void operator()(const NativeGlobalAccess& op) const {
		out << (op.access == NativeAccess::Read ? " read" : " write")
			<< (op.bank == NativeGlobalBank::System ? " system=" : " execution=") << op.index;
	}
	void operator()(const NativeForwardedLoad& op) const {
		out << " home=" << unsigned(op.home);
		if (op.tag) out << " tag=" << unsigned(*op.tag);
	}
	void operator()(const NativeMove& op) const {
		if (op.capture) out << " capture=" << op.capture->index << " stack-slot=" << op.captureSlot()
			<< (op.capture->guard ? " guard" : " proved");
		if (op.conversion == ValueMoveKind::Copy) {
			if (op.copyTag) out << " copy-tag=" << unsigned(*op.copyTag);
		} else out << " conversion=" << unsigned(op.conversion) << " source-tag=" << tagChecks[unsigned(op.conversionCheck)];
	}
	void operator()(const NativeNot& op) const {
		if (op.sourceTruthy) out << " constant=" << (*op.sourceTruthy ? "false" : "true");
	}
	void operator()(const NativeTruthBranch& op) const {
		out << " target=" << op.target << (op.lastFalse == ValueTag::Nil ? " when-not-nil" : op.takeOnTruthy ? " when-truthy" : " when-false");
	}
	void operator()(const NativeComparison& op) const {
		constexpr std::array strategies{"word", "float", "kernel", "left-integer", "right-integer"};
		out << " op=" << unsigned(op.operation) << " strategy=";
		if (const auto* eq = std::get_if<NativeTaggedEquality>(&op.strategy))
			out << "tagged-equality " << (eq->knownLeft ? "left=" : "right=") << unsigned(eq->tag);
		else if (const auto* slice = std::get_if<NativeStringSliceEquality>(&op.strategy))
			out << "strref-u8 byte=" << unsigned(slice->byte) << " callee=R" << slice->callee;
		else out << strategies[unsigned(std::get<NativeComparisonStrategy>(op.strategy))];
		out << (op.skipOnMatch ? " skip-on-match" : " skip-on-miss");
	}
	void operator()(const NativeMissingIndex& op) const {
		out << " key-tag=" << unsigned(op.guard.keyTag) << (op.guard.freshMiss ? " absence=proved-by-new-table" : " absence=guarded");
	}
	void operator()(const NativeReferencedSlot& op) const {
		out << " ref=@" << op.ref;
		if (op.elided == NativeReferencedSlot::Overwritten) out << " elided=overwritten";
		if (op.elided == NativeReferencedSlot::SameValue) out << " elided=unchanged-value";
	}
	void operator()(const NativeTableAccess& op) const {
		if (op.hash.count) out << " hash-count=" << op.hash.count << " kslot=" << op.hash.slot;
		if (op.hashRef) out << " base=" << op.hashRef << (op.hashInput ? ":reuse" : ":guard");
		if (op.keyKind == NativeTableKey::Field && (!op.ownFieldAddress || op.receiverCheck == NativeTagCheck::Rejected))
			out << " K" << op.key;
		if (op.keyKind == NativeTableKey::Integer) out << " key=" << op.key;
		if (op.loopField) out << " loop-field=" << unsigned(*op.loopField);
		else out << " receiver=" << tagChecks[unsigned(op.receiverCheck)];
		if (op.fieldNode) out << (op.fieldNode->input ? " use-node=" : " define-node=") << unsigned(op.fieldNode->home);
		if (op.retainValue) out << " retain=" << unsigned(op.retainValue->home);
		if (op.receiverCheck == NativeTagCheck::Rejected) return;
		if (op.keyKind == NativeTableKey::Value) {
			constexpr std::array indexTypes{"dynamic", "integer", "string", "identity", "guard-integer", "guard-identity"};
			out << " index=" << indexTypes[unsigned(op.indexType)];
		}
		if (op.rangeGuard) {
			out << " abc=range(";
			for (auto arg : op.rangeGuard->operands) {
				if (arg.slot >= 0) out << 'R' << arg.slot; else out << arg.constant;
				out << ',';
			}
			out << op.rangeGuard->offset << ')';
		} else if (op.boundsProved) out << " abc=covered";
		if (op.arrayLayout) out << " array-ref=" << unsigned(op.arrayLayout->size) << ',' << unsigned(op.arrayLayout->vector) << (op.arrayLayout->input ? ":use" : ":def");
		if (op.keyKind != NativeTableKey::Field && op.resultTag) out << " element-tag=" << unsigned(*op.resultTag);
		if (op.mode == NativeTableMode::Write) {
			constexpr std::array nilPlans{"dynamic", "nil", "present"};
			out << " value=" << nilPlans[unsigned(op.store.nilValue)];
			if (op.keyKind == NativeTableKey::Integer || (op.keyKind == NativeTableKey::Value
					&& (op.indexType == NativeTableIndexType::Dynamic || op.indexType == NativeTableIndexType::Integer))) {
			}
		}
	}
	void operator()(const NativeMemoryAccess& op) const {
		constexpr std::array modes{"load", "store", "store-words"};
		out << ' ' << modes[unsigned(op.mode)]
			<< " address=" << tagChecks[unsigned(op.addressCheck)] << " displacement=" << op.displacement
			<< " format=" << unsigned(op.format);
		if (op.mode == NativeMemoryMode::Store) out << " source-word=" << wordSources[unsigned(op.store)];
		if (op.mode == NativeMemoryMode::StoreWords) out << " words=" << op.wordCount;
	}
	void operator()(const NativePoolRead& op) const { out << " index-word=" << wordSources[unsigned(op.indexPlan)]; }
	void operator()(const NativeControlAccess& op) const {
		constexpr std::array modes{"read-word", "read-zero", "write-word", "consume-word", "read-fault", "write-semantic"};
		out << " field=" << op.field << " mode=" << modes[unsigned(op.mode)];
		if (op.checkPrivilege) out << " guard-privilege";
		if (op.mode == NativeControlMode::WriteWord || op.mode == NativeControlMode::ConsumeWord)
			out << " source-word=" << wordSources[unsigned(op.operand)];
	}
	void operator()(const NativeUpvalueAccess& op) const {
		out << (op.access == NativeAccess::Read ? " read" : " write") << " capture=" << op.capture;
		if (op.closedCell) out << " closed-cell=" << op.closedCell;
	}
	void operator()(const NativeCallSite& op) const {
		out << " supplied=" << op.supplied << " results=" << op.requested;
	}
	void operator()(const NativeVararg& op) const {
		if (op.requested == 0) out << " no-results";
	}
};

void writeExit(std::ostream& out, const NativeIrExit& exit) {
	out << " kind=" << unsigned(exit.exit) << " pc=" << exit.currentPc
		<< " last-word=" << exit.lastPc << " next=" << exit.nextPc << " charge=" << exit.cycles << " multres=";
	if (exit.top.exact()) out << exit.top.value(); else out << "inherited";
	if (exit.exit == NativeBlockExit::ScalarBoundary && exit.operands.replay.arithmetic) {
		const auto [left, right] = *exit.operands.replay.arithmetic;
		out << " assumed=" << unsigned(left) << ',' << unsigned(right);
	}
	out << '\n';
}

} // namespace

void dumpNativeIr(std::ostream& out, const NativeIrRegion& region) {
	const auto blocks = region.blocks();
	for (size_t index = 0; index < blocks.size(); ++index) {
		const auto& block = blocks[index];
		out << "block b" << index << " pc=" << block.firstPc;
		if (block.frame) out << " inline-frame=" << block.frame;
		if (block.entry == NativeIrBlock::Public) out << " guarded-entry replay=r" << block.entryReplay;
		if (block.entry == NativeIrBlock::ParentSnapshot) out << " parent-entry replay=r" << block.entryReplay;
		out << " required-slots=" << block.requiredSlots;
		if (block.deadAfter.first < block.deadAfter.end) out << " dead-after=R[" << block.deadAfter.first << ',' << block.deadAfter.end << ')';
		if (block.checkedStack.depth)
			out << " checked-stack=" << block.checkedStack.slots << " checked-depth=" << block.checkedStack.depth;
		out << '\n';
		if (block.grantPrefix || block.entryTop.operand || block.groupEdge) {
			out << "  grant-prefix=" << block.grantPrefix << " entry-multres=";
			if (block.entryTop.exact()) out << block.entryTop.value(); else out << "inherited";
			if (block.groupEdge) out << " carry=b" << block.successors[*block.groupEdge];
			out << '\n';
		}
		for (size_t home = 0; home < block.loop.captures.size(); ++home)
			out << "  loop=" << block.loop.id << " capture " << home << " = closed U" << block.loop.captures[home] << '\n';
		for (size_t home = 0; home < block.loop.fields.size(); ++home) {
			const auto& field = block.loop.fields[home];
			out << "  loop-field " << home << " = capture " << unsigned(field.receiver) << " key=S" << field.lookup.key
				<< (field.readOnly ? " value" : " node") << '\n';
		}
		const auto& params = block.fieldParams;
		for (unsigned mask = params.valuesIn | params.nodesIn; mask; mask &= mask - 1) {
			const auto f = std::countr_zero(mask);
			const auto& field = params.fields[f];
			out << "  field " << (field.receiver.loop ? "capture " : "R") << field.receiver.index << "[S" << field.lookup.key << ']';
			if (params.nodesIn & (1u << f)) out << " node=" << NATIVE_OWN_FIELD_TEMPORARIES + f;
			if (params.valuesIn & (1u << f)) out << " value=" << NATIVE_LOCAL_VALUE_HOMES + f;
			if (params.types[f]) out << " tag=" << unsigned(*params.types[f]);
			out << '\n';
		}
		for (auto type : block.entryTypes)
			out << "  admit R" << type.slot << " tag=" << unsigned(type.tag) << '\n';
		for (size_t edge = 0; edge < block.successors.size(); ++edge) {
			const auto target = block.successors[edge];
			if (target == blocks.size() || (edge != 0 && target == block.successors[0]
				&& block.edgeReplay[edge] == block.edgeReplay[0])) continue;
			out << "  edge b" << target;
			if (!blocks[target].entryTypes.empty()) out << (block.provesEntryTo(target) ? " proven" : " checked");
			if (const auto replay = block.edgeReplay[edge]) out << " replay=r" << *replay;
			out << '\n';
		}
		for (size_t row = 0; row < block.instructions.size(); ++row) {
			const auto& inst = block.instructions[row];
			const auto* tableAccess = std::get_if<NativeTableAccess>(&inst.operation);
			const bool rejectedField = tableAccess && tableAccess->receiverCheck == NativeTagCheck::Rejected;
			if (tableAccess && tableAccess->ownFieldAddress && !rejectedField) {
				const unsigned id = *tableAccess->ownFieldAddress;
				const auto& address = block.ownFieldAddresses[id];
				if (address.definingRow == row) {
					out << "  @" << inst.pc << " %addr" << id << " = checked-own-field ";
					writeValue(out, address.receiver);
					out << ", K" << address.key << " miss=e" << unsigned(*inst.slow);
					if (tableAccess->receiverCheck == NativeTagCheck::Dynamic) out << " guard-table";
					if (address.lastUseRow) out << " through=@" << block.instructions[*address.lastUseRow].pc;
					out << '\n';
				}
			}

			if (inst.newRef) {
				const auto& ref = region.newReferences()[inst.newRef - 1];
				out << "  @" << inst.pc << " ref=@" << inst.newRef << " = newref r" << ref.receiver
					<< " key=" << ref.key << " key-tag=" << unsigned(ref.guard.keyTag)
					<< (ref.guard.freshMiss ? " absence=proved-by-new-table" : " absence=guarded") << '\n';
			}
			out << "  @" << inst.pc << ' ';
			const auto& writes = inst.slots.writes;
			if (writes.count != 0 || writes.open) {
				writeSlotRange(out, writes);
				out << " = ";
			}
			out << (rejectedField ? "table-semantic" : std::visit(OperationName{}, inst.operation));
			if (tableAccess && tableAccess->ownFieldAddress && !rejectedField) {
				out << " %addr" << unsigned(*tableAccess->ownFieldAddress);
				if (tableAccess->mode == NativeTableMode::Write) {
					out << ' ';
					writeValue(out, tableAccess->value);
				} else if (tableAccess->resultTag) out << " tag=" << unsigned(*tableAccess->resultTag);
				else out << " present";
			} else {
				for (const auto operand : inst.slots.reads) {
					if (operand == NATIVE_NO_OPERAND) continue;
					out << ' ';
					writeValue(out, operand);
				}
			}
			const auto& readsRange = inst.slots.readsRange;
			if (readsRange.count != 0 || readsRange.open) {
				out << " reads=";
				writeSlotRange(out, readsRange);
			}
			if (const auto* copy = std::get_if<NativeTemplateCopy>(&inst.operation); copy && copy->record)
				writeRecord(out, *copy->record);
			std::visit(OperationPlan{out}, inst.operation);
			if (row + 1 == block.instructions.size()) {
				if (block.taken) out << " taken=e" << unsigned(*block.taken);
				if (block.hasFusedJump)
					out << " fused-jump-pc=" << block.terminal.currentPc << " jump-target=" << block.terminal.nextPc
						<< " jump-cycles=" << unsigned(block.fusedJumpCycles) << " before-jump=e" << unsigned(*block.beforeFusedJump);
				if (block.completedCall)
					out << " builtin-tag=" << tagChecks[unsigned(std::get<NativeCallSite>(inst.operation).calleeCheck)]
						<< " completed-call=e" << unsigned(*block.completedCall);
			}
			if (inst.slow) out << " miss=e" << unsigned(*inst.slow);
			if (inst.replay) out << " replay=e" << unsigned(*inst.replay);
			out << '\n';
		}
		const auto exits = region.sideExits(block);
		for (size_t id = 0; id < exits.size(); ++id) {
			out << "  e" << id;
			writeExit(out, exits[id]);
		}
		out << "  terminal";
		writeExit(out, block.terminal);
	}
	const auto replays = region.admissionReplays();
	for (size_t id = 0; id < replays.size(); ++id) {
		const auto& replay = replays[id];
		out << "r" << id << " replay next=" << replay.nextPc;
		if (replay.operands.replay.hasCompletedInstruction)
			out << " completed=" << replay.currentPc << " last-word=" << replay.lastPc;
		out << '\n';
	}
}

#if defined(BMSX_NATIVE_IR_TRACE)
void traceNativeIr(const NativeIrRegion& region) {
	const char* selection = std::getenv("BMSX_NATIVE_IR");
	if (!selection) return;
	std::string_view filter(selection);
	const auto blocks = region.blocks();
	if (filter != "all") {
		if (filter.starts_with("0x")) filter.remove_prefix(2);
		u32 pc;
		const auto end = filter.data() + filter.size();
		const auto parsed = std::from_chars(filter.data(), end, pc, 16);
		if (parsed.ec != std::errc{} || parsed.ptr != end || !std::ranges::any_of(blocks, [&](const auto& block) {
			return (block.hasFusedJump && block.terminal.currentPc == pc)
				|| std::ranges::any_of(block.instructions, [&](const auto& row) { return row.pc == pc; });
		})) return;
	}
	std::ostringstream output;
	output << "native-ir pc=" << blocks.front().firstPc << '\n';
	dumpNativeIr(output, region);
	const auto text = std::move(output).str();
	// Write one whole region, including when the compiler runs on the worker.
	std::fwrite(text.data(), 1, text.size(), stderr);
}
#endif

} // namespace bmsx
