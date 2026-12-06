#pragma once

#include "machine/cpu/jit/sljit/word_constraints.h"

#include <array>
#include <optional>
#include <vector>
#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/jit/sljit/table_access.h"
#include "machine/cpu/jit/sljit/register_cache.h"
#include "machine/cpu/jit/compiler.h"
#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/ir/liveness.h"
#include "machine/cpu/jit/ir/type_propagation.h"
#include "spec/blua32/memory_access_kind.h"
#include "sljitLir.h"

namespace bmsx {

class NativeLowering {
public:
	struct Workspace;
	NativeLowering(Workspace&, std::span<const std::unique_ptr<NativeBlock>> blocks,
		const NativeCodeBindings& bindings, const NativeIrRegion& ir, std::span<const NativeRecordTemplate> records, std::span<NativeBlockExitSite> replays,
		NativeRegisterUses& uses, const NativeCompileSpecializations& specs, const NativeRegisterCache::State* parentState);
	~NativeLowering();
	void* generate(size_t& codeBytes, std::vector<u32>& snapshotMaps);

private:
	unsigned edgeWordUses(const NativeIrBlock& block) const;
	void beginBlock(size_t index);
	void lower(const NativeInstruction& instruction);
	void endBlock();
	using State = NativeRegisterCache::State;
	NativeBlockExitSite* sideExit(NativeIrSideExit id) {
		return id ? &m_blocks[m_current]->sideExits[*id] : nullptr;
	}
	void lowerOperation(const NativeReplay&, const NativeInstruction&);
	void lowerOperation(const NativeClosingSlot&, const NativeInstruction&);
	void lowerOperation(const NativeForControl&, const NativeInstruction&);
	void lowerOperation(const NativeMachineTrap&, const NativeInstruction&);
	void lowerOperation(const NativeJump&, const NativeInstruction&);
	void lowerOperation(const auto& op, const NativeInstruction&)
		requires requires { op.terminalExit; }
	{
		emitExit(m_blocks[m_current]->terminal);
	}
	void lowerOperation(const NativeLiteral&, const NativeInstruction&);
	void lowerOperation(const NativeConstantLoad&, const NativeInstruction&);
	void lowerOperation(const NativeForwardedLoad&, const NativeInstruction&);
	void lowerOperation(const NativeMove&, const NativeInstruction&);
	void lowerOperation(const NativeNot&, const NativeInstruction&);
	void lowerOperation(const NativeClearSlots&, const NativeInstruction&);
	void lowerOperation(const NativeArithmetic&, const NativeInstruction&);
	void lowerOperation(const NativeGlobalAccess&, const NativeInstruction&);
	void lowerOperation(const NativePoolRead&, const NativeInstruction&);
	void lowerOperation(const NativeUpvalueAccess&, const NativeInstruction&);
	void lowerOperation(const NativeControlAccess&, const NativeInstruction&);
	void lowerOperation(const NativeTableAllocation&, const NativeInstruction&);
	void lowerOperation(const NativeLength&, const NativeInstruction&);
	void lowerOperation(const NativeMemoryAccess&, const NativeInstruction&);
	void lowerOperation(const NativeForLoop&, const NativeInstruction&);
	void lowerOperation(const NativeTruthBranch&, const NativeInstruction&);
	void lowerOperation(const NativeComparison&, const NativeInstruction&);
	sljit_jump* emitStringSliceEquality(const NativeStringSliceEquality&, const NativeInstruction&);
	std::array<sljit_jump*, 3> emitBuiltinBoundaryGuards();
	void lowerOperation(const NativeIsNext&, const NativeInstruction&);
	void lowerOperation(const NativeTableIterator&, const NativeInstruction&);
	void lowerOperation(const NativeInlineEnter&, const NativeInstruction&);
	void guardFrameTop(NativeBlockExitSite&, int min, int max);
	void emitCallSpecialization(const NativeInlineEnter&, NativeSlot, NativeBlockExitSite& changed, NativeBlockExitSite& insufficient);
	void lowerOperation(const NativeInlineReturn&, const NativeInstruction&);
	void lowerOperation(const NativeCallSite&, const NativeInstruction&);
	void emitAbsentKey(NativeValueRef receiver, i16 key, NativeTableKey, const NativeAbsentKey&, bool insert, NativeBlockExitSite&);
	void emitNewReference(const NativeNewReference&, const NativeInstruction&);
	void lowerOperation(const NativeMissingIndex&, const NativeInstruction&);
	void lowerOperation(const NativeReferencedSlot&, const NativeInstruction&);
	void lowerOperation(const NativeTableAccess&, const NativeInstruction&);
	void lowerOperation(const NativeVararg&, const NativeInstruction&);

	enum class EdgePosition { Tail, BeforeAlternate };
	void emitExit(NativeBlockExitSite& exit, size_t edge = 0, EdgePosition position = EdgePosition::Tail, sljit_label** sharedExternal = nullptr, bool transferred = false);
	void emitPublicEntry(size_t index);
	void emitSideEntry();
	void emitEntryProofs(size_t index);
	void emitTraceStackCheck(NativeTraceStack need, NativeTraceStack checked, NativeBlockExitSite& replay);
	void emitCaptureCell(const NativeInlineActivation* activation, u16 capture, sljit_s32 offset, sljit_s32 cell);
	struct FieldHomes { std::optional<sljit_sw> node{}, word{}, tag{}; };
	void emitPrototypeReceiver(u16 terminal, StringId key, NativeBlockExitSite& exit);
	NativeHashNode emitFieldImport(const NativeFieldLookup&, sljit_s32 header, bool vectorReady, std::optional<ValueTag> tag,
		NativeBlockExitSite& replay, FieldHomes);
	void emitFieldParameters(const NativeIrBlock::FieldParameters&, NativeBlockExitSite& replay);
	void emitLoopFieldImports(const NativeLoopInputs& loop, NativeBlockExitSite& replay);
	void emitLoopField(const NativeTableAccess&, const NativeInstruction&);
	void emitStringStore(int value, NativeStorePlan, NativeBlockExitSite*, std::optional<NativeRetainedValue> retainValue,
		NativeHashNode node = {});
	void emitLoopImports(const NativeLoopInputs& loop, NativeBlockExitSite& replay);
	void emitLinkedTop(NativeFrameTop);
	void emitConstant(int guest, Value value);
	void emitPoolWord(u32 index, sljit_s32 word);
	void emitPoolTag(u32 index, sljit_s32 tag);
	sljit_jump* guardTag(int selector, ValueTag tag, sljit_s32 scratch);
	void emitPayload(int selector, sljit_s32 word);
	void emitTag(int selector, sljit_s32 tag);
	void emitRawLoad(int selector, sljit_s32 word, sljit_s32 tag);
	void emitRawStore(int guest, sljit_s32 word, sljit_s32 tag, NativeOperandDemand demand = NativeOperandDemand::None);
	NativeRegisterCache::Operand readTyped(
		int selector, ValueTag tag, sljit_s32 wordScratch = SLJIT_R0, sljit_s32 floatScratch = SLJIT_FR0);
	std::pair<sljit_s32, sljit_sw> readIntegerOperand(int selector, sljit_s32 scratch);
	enum class Charge : u8 { Pending, Paid };
	enum ColdTransfer { Leave, Publish, LeaveInline, PublishInline, ColdTransferCount };
	struct SemanticExit {
		NativeBlockExitSite* site;
		Charge charge;
		bool operator==(const SemanticExit&) const = default;
	};
#if defined(BMSX_NATIVE_DECISION_MAP)
	// Preserve the guard producer when an admission forwards a branch to fault().
	struct Guard {
		sljit_jump* jump;
		const char* reason;
		std::source_location origin;
		Guard(sljit_jump* j, const char* r = "", std::source_location at = std::source_location::current())
			: jump(j), reason(r), origin(at) {}
	};
#define BMSX_GUARD(jump, reason) Guard{(jump), (reason)}
#else
	using Guard = sljit_jump*;
#define BMSX_GUARD(jump, reason) (jump)
#endif
	void fault(Guard guard, NativeBlockExitSite& site, const State& state, Charge charge = Charge::Pending
		BMSX_TRACE_ONLY(, NativeStopReason check = NativeStopReason::GuardReplay));
	template<NativeStopReason Check>
	void entryCheck(Guard guard, NativeBlockExitSite& replay) {
		fault(guard, replay, m_cache.state() BMSX_TRACE_ONLY(, Charge::Pending, Check));
	}
	void emitLeave(NativeBlockExitSite& exit, Charge charge);
	void emitPublishedLeave(NativeBlockExitSite& exit, Charge charge);
	void callNumericKernel(const NativeArithmetic&, NativeBlockExitSite& invalid, DecodedInstruction* sampleSource);
	void emitNumericKernel(const NativeArithmetic&, const NativeInstruction&, const NativeNumericPlan&);
	void emitDynamicWord(const NativeArithmetic&, const NativeInstruction&, const NativeNumericPlan&);
	void emitNumericWordMisses();
	void emitDynamicNumeric(const NativeArithmetic&, const NativeInstruction&, const NativeNumericPlan&);
	sljit_s32 readFloatOperand(int selector, ValueTag tag, sljit_s32 scratch);
	void emitCheckedFloat(sljit_s32 word, sljit_s32 tag, sljit_s32 dest, bool allowInteger, NativeBlockExitSite& invalid, const State& prefix);
	void emitFloatCanonicalization(sljit_s32 reg);
	void emitWordOperand(int selector, NativeWordSource source, NativeBlockExitSite& invalid);
	std::pair<sljit_s32, sljit_sw> emitArrayEndpoint(const NativeArrayRange&, NativeBlockExitSite&);
	sljit_s32 emitArrayReference(const NativeTableAccess&, NativeBlockExitSite&);
	void emitIdentityAccess(const NativeTableAccess&, NativeBlockExitSite&);
	void emitArrayRead(const NativeTableAccess&, NativeBlockExitSite&);
	void emitArrayStore(const NativeTableAccess&, NativeBlockExitSite&);
	void emitRamPairWriteWatch(NativeBlockExitSite&); // R1: four-byte-aligned RAM offset.
	sljit_jump* emitStringValueTag(sljit_s32 tag, std::optional<ValueTag> resultTag, NativeHashNode node);
	void retainFieldValue(NativeRetainedValue value, sljit_s32 word, sljit_s32 tag);
	void emitStringSlot(bool load, int value, NativeBlockExitSite&, std::optional<u16> keyIndex,
		std::optional<ValueTag> resultTag, NativeStorePlan store,
		std::optional<u8> temporary = {}, std::optional<NativeRetainedValue> retainValue = {}, std::optional<NativeHashNode> recorded = {});
	void emitLocatedField(const NativeTableAccess&, NativeBlockExitSite*, sljit_s32 base, sljit_sw data, sljit_sw type);
	void emitReusedField(u8 home, const NativeTableAccess&, NativeBlockExitSite*);
	void emitTableReadResult(int slot, std::optional<ValueTag> resultTag, sljit_s32 tag = SLJIT_R3, NativeHashNode node = {});
	enum class StoreBarrierRecord : u8 { Table, TableField, HashEntry, ClosedUpvalue, Global };
	void emitStoreBarrier(int source, NativeGcBarrier barrier, StoreBarrierRecord record);
	void emitStoreBarriers();
	void emitRamWordWriteWatch(NativeBlockExitSite&, sljit_s32 address, sljit_sw addressArg,
		sljit_s32 bits, sljit_s32 group);
	void emitRamRecordWriteWatch(sljit_s32 address, sljit_sw addressArg, sljit_s32 bits, sljit_s32 group);
	// R2 is the host address; result is a word in R0 or external binary64 in FR0.
	void emitBackingLoad(MemoryAccessKind kind, bool unaligned);
	void emitRomReads();
	void emitLocalIoWrites();

	sljit_compiler* m_compiler;
	NativeRegisterCache m_cache;
	Workspace& m_workspace;
	std::span<const std::unique_ptr<NativeBlock>> m_blocks;
	const NativeCodeBindings& m_bindings;
	std::span<const NativeIrBlock> m_ir;
	std::span<const NativeNewReference> m_newReferences;
	std::span<const NativeRecordPlan> m_recordPlans;
	std::span<const NativeRecordTemplate> m_templates;
	std::span<NativeBlockExitSite> m_admissionReplays;
	NativeRegisterUses& m_uses;
	std::span<const NativeImageConstant> m_constants;
	std::span<const NativePrototypeProbe> m_prototypes;
	StringId m_indexKey, m_newIndexKey;
	NativeClosureIdentity m_rootClosure;
	const NativeTraceSnapshot* m_parentSnapshot;
	const NativeRegisterCache::State* m_parentState;
	void planEntries(std::span<const NativeInstruction> instructions);
	struct Entry {
		State state{};
		sljit_label* guarded = nullptr;
		sljit_label* proven = nullptr;
		size_t firstOverwrite = 0, overwriteEnd = 0;
		bool planned = false, fallthrough = false;
	};
	struct Branch {
		sljit_jump* jump;
		size_t target;
#if defined(BMSX_NATIVE_DECISION_MAP)
		std::source_location origin{};
		const char* reason = "";
#endif
	};
	struct ExternalBranch {
		sljit_jump* jump;
		sljit_label* coldEntry;
		NativeBlockExitSite* site;
	};
	struct NumericWordMiss {
		const NativeArithmetic* arithmetic;
		NativeBlockExitSite* invalid;
		std::array<sljit_jump*, 2> branches;
		sljit_label* result;
		State registers;
	};
	struct ColdExit {
		SemanticExit target;
		State state;
		sljit_label* label = nullptr;
		std::optional<size_t> map{}, hints{};
		sljit_jump* guard = nullptr;
		BMSX_TRACE_ONLY(NativeStopReason check = NativeStopReason::GuardReplay;)
	};
	struct LocalIoWrite {
		sljit_jump* io;
		sljit_label* resume;
		NativeBlockExitSite* bus;
		State registers;
		int slot;
		bool checkTag;
	};
	struct RomRead {
		sljit_jump* ramMiss;
		sljit_label* result;
		NativeBlockExitSite* bus;
		State registers;
		u32 width;
		MemoryAccessKind format;
	};
	struct StoreBarrier {
		sljit_jump* mutation;
		sljit_label* resume;
		State registers;
		StoreBarrierRecord record;
		int source;
	};
	std::array<NativeWordConstraints, NATIVE_BLOCK_MAX_INSTRUCTIONS> m_constraints;
	std::array<NativeRegisterCache::ResultReg, NativeRegisterCache::capacity> m_phis;
	size_t m_phiCount = 0, m_nextPhi = 0;
	size_t m_current = 0, m_instruction = 0;
	bool m_terminal = false;
};

// Compiler-owned relocation and slow-path scratch. Labels and borrowed
// exit descriptors belong to one emission only; only their capacities persist.
struct NativeLowering::Workspace {
	NativeSlotRecovery recipes;
	std::vector<Entry> entries;
	std::vector<NativeRegisterUses::Interval> entryOverwrites;
	std::vector<Branch> branches;
	std::vector<ExternalBranch> external;
	std::vector<ColdExit> coldExits;
	std::vector<u32> snapshotWords;
	std::vector<sljit_jump*> snapshotCalls;
	std::vector<Branch> coldBranches;
#if defined(BMSX_NATIVE_DECISION_MAP)
	struct Note {
		const char* kind;
		sljit_jump* jump;
		u32 pc;
		NativeBlockExit exit;
		std::source_location origin = std::source_location::current();
		const char* reason = "";
	};
	struct RowSpan { sljit_label* begin; sljit_label* end; u32 pc; };
	std::vector<RowSpan> spans;
	std::vector<Note> notes;
#endif
	std::array<std::vector<sljit_jump*>, ColdTransferCount> coldTransfers;
	std::vector<NumericWordMiss> numericWordMisses;
	std::vector<RomRead> romReads;
	std::vector<LocalIoWrite> localIoWrites;
	std::vector<StoreBarrier> storeBarriers;

	void prepare(std::span<const std::unique_ptr<NativeBlock>> blocks);
	void clear();
};

} // namespace bmsx
