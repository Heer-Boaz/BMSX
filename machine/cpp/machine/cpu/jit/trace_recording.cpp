#include "machine/cpu/cpu.h"
#include "machine/cpu/upvalue.h"
#include "machine/cpu/numeric_for.h"
#include "machine/cpu/jit/source.h"
#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/sljit/snapshot.h"
#include "machine/cpu/jit/source_policy.h"
#include "machine/memory/memory.h"
#if defined(BMSX_NATIVE_COMPILER_WORKER)
#include "machine/cpu/jit/worker.h"
#include "spec/blua32/machine_strings.h"
#endif

namespace bmsx {

// find_kinit: search only prepared predecessors inside this prototype.
static u8 forInitializers(const NativeTraceRecording& trace, const PreparedCode& code,
	const NativeSourceInstruction& latch, u32 after, i32 limit, i32 step) {
	u32 index = code.index(latch.operand);
	const auto previous = [&]() -> std::optional<NativeSourceInstruction> {
		if (index == 0) return std::nullopt;
		--index;
		if (instructionOp(code.words[index]) == dispatchByte(DispatchOp::Refresh)) return std::nullopt;
		return NativeSourceInstruction::decode(*trace.image, code, index);
	};
	const auto prep = previous();
	if (!prep || prep->op != u8(OpCode::FORPREP) || prep->a != latch.a || prep->operand != after) return 0;
	u8 pending = NativeRecordedFor::KLimit | NativeRecordedFor::KStep, found = 0;
	for (u32 n = 0; pending && n < NATIVE_BLOCK_MAX_INSTRUCTIONS; ++n) {
		const auto row = previous();
		if (!row) break;
		const auto op = translateNativeOperation(*row);
		if (nativeOperationFlow(op) != NativeOperationFlow::Linear) break;
		const auto writes = std::visit([](const auto& o) { return o.slots().writes; }, op);
		if (writes.open || writes.count > 1) break;
		if (!writes.count) continue;
		if (writes.first == latch.a) break;
		const u8 arg = writes.first == latch.a + 1u ? NativeRecordedFor::KLimit
			: writes.first == latch.a + 2u ? NativeRecordedFor::KStep : 0;
		if (!(pending & arg)) continue;
		pending ^= arg;
		const auto* k = std::get_if<NativeLiteral>(&op);
		const auto* load = std::get_if<NativeConstantLoad>(&op);
		if (!k && !load) continue;
		const Value value = k ? k->value : trace.image->constPool.get(load->index);
		if (value == valueInteger(arg == NativeRecordedFor::KStep ? step : limit)) found |= arg;
	}
	return found;
}

void NativeTraceRecording::setFunctionRange(u32 first, u32 end, bool constant) {
	const auto begin = std::ranges::lower_bound(functionSlots, first);
	const auto last = std::lower_bound(begin, functionSlots.end(), end);
	const auto at = functionSlots.erase(begin, last);
	if (constant) functionSlots.insert(at, static_cast<u16>(first));
}

void NativeTraceRecording::recordFunctionSlots(const NativeSourceInstruction& row, const NativeTracePoint& at) {
	const u32 base = at.frame ? frames[at.frame - 1].base : 0u;
	if (row.op == u8(OpCode::CALL)) {
		constantCall = std::ranges::binary_search(functionSlots, base + row.a);
		return; // The next recorded frame admits the argument window.
	}
	const auto* k = at.observation.literal(literals);
	const bool kfunc = k && valueTagIsLuaFunction(valueTag(*k));
	if (functionSlots.empty() && !kfunc) return;
	if (const auto slot = at.observation.openSlot()) {
		const bool load = row.op == u8(OpCode::GETUP);
		const u32 dest = load ? base + row.a : *slot;
		setFunctionRange(dest, dest + 1, std::ranges::binary_search(functionSlots, load ? *slot : base + row.a));
		return;
	}
	if (row.op == u8(OpCode::RET) && at.frame) {
		const bool result = frames[at.frame - 1].requested && decodeValueCount(row.b, -1) > 0
			&& std::ranges::binary_search(functionSlots, base + row.a);
		setFunctionRange(base - 1, UINT32_MAX, result);
		return;
	}
	const auto op = translateNativeOperation(row);
	if (nativeHeapEffect(op) == NativeHeapEffect::Boundary) { functionSlots.clear(); return; }
	const auto writes = std::visit([](const auto& operation) { return operation.slots().writes; }, op);
	if (!writes.open && !writes.count) return;
	const auto* move = std::get_if<NativeMove>(&op);
	const bool copy = move && move->conversion == ValueMoveKind::Copy && move->source >= 0
		&& std::ranges::binary_search(functionSlots, base + move->source);
	setFunctionRange(base + writes.first, base + writes.end(), kfunc || copy);
}

void CPU::startNativeRecording(CallFrame& frame, u32 pc, NativeSideOrigin origin, NativeTraceAnchor anchor) {
	auto& trace = m_nativeTrace;
	trace.hashSlots.clear(); trace.prototypeProbes.clear(); trace.arrays.clear(); trace.numericFors.clear(); trace.closedCells.clear(); trace.literals.clear();
	trace.steps.clear(); trace.frames.clear(); trace.functions.clear();
	trace.origin = std::move(origin);
	trace.anchor = anchor;
	trace.unrollCount = 0;
	trace.functionSlots.clear();
	if (trace.origin.exit && trace.origin.exit->snapshot.map) {
		// The snapshot writes its ordered immediate recipes before any
		// overriding register lanes. Inherit only a complete KFUNC pair.
		u32 wordLane = UINT32_MAX;
		NativeSnapshotMap::each(trace.origin.exit->snapshot.map, [&](u32 lane, auto from, u32 bits) {
			if (from == NativeSnapshotMap::Immediate) {
				if (!(lane & 1u)) wordLane = lane;
				else if (lane - 1 == wordLane && valueTagIsLuaFunction(static_cast<ValueTag>(bits))) trace.functionSlots.push_back(lane >> 1);
			} else if (!trace.functionSlots.empty()) trace.setFunctionRange(lane >> 1, (lane >> 1) + 1, false);
		});
	}
	trace.rootClosure = trace.origin.exit ? trace.origin.exit->snapshot.rootClosure : NativeClosureIdentity{};
	if (trace.rootClosure.address) m_nativeTraceRoots.intern(trace.constants, m_heap, valueClosure(trace.rootClosure.address));
	const auto* activation = trace.origin.exit ? trace.origin.exit->site->activation : nullptr;
	trace.inheritedFrames = activation ? activation->depth : 0;
	// lj_record_setup admits an extra loop only from the empty first snapshot.
	trace.extraLoop = trace.origin.exit && !activation && !trace.origin.exit->snapshot.map
		&& !trace.origin.exit->snapshot.hasCompletedInstruction && trace.origin.parent->traceLink == NativeTraceLink::Loop
		&& pc == trace.origin.parent->traceStartPc;
	trace.frames.resize(trace.inheritedFrames);
	for (auto* f = activation; f; f = f->parent) {
		const auto& call = *f->call;
		const auto parent = static_cast<u16>(f->depth - 1);
		trace.frames[parent] = {f->target, call.currentPc, call.nextPc, parent, f->base, f->depth,
			call.operands.call.requested, call.top, f->closure};
		if (f->closure.address) m_nativeTraceRoots.intern(trace.constants, m_heap, valueClosure(f->closure.address));
	}
	trace.image = frame.executionImage; trace.rootPc = pc;
	trace.rootBase = static_cast<u32>(frame.stackBase());
	if (!trace.inheritedFrames) {
		trace.prototype = frame.functionAddress();
		trace.rootCode = frame.code ? frame.code : &codeForFrame(frame);
	} else {
		// The root runs below the inherited activations: read its function
		// from the stack. Inlined calls stay in one image.
		FrameCursor root = ThreadRecord::runningFrame(m_memory, m_activeThread->address);
		for (u32 above = trace.inheritedFrames; above != 0u; --above) root.toCaller();
		const Value function = root.function();
		trace.prototype = functionPrototype(m_memory, valueTag(function), valuePayload(function));
		trace.rootCode = &codeForFunction(*frame.executionImage, function);
		trace.rootBase = root.base;
	}
	trace.thread = m_activeThread->address;
	trace.stopPc.reset();
	trace.privateWords = 0; trace.frame = trace.inheritedFrames; trace.lastCall = false;
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (!m_nativeCompilerWorker) m_nativeCompilerWorker = std::make_unique<NativeCompilerWorker>();
#endif
	trace.setPhase(NativeTraceRecording::Recording);
	BMSX_TRACE_ONLY(m_recordingWitnessPc = pc; m_recordingWitnessReason = nullptr;)
	BMSX_TRACE_ONLY(if (m_traceObserver) m_traceObserver->recording("start", pc, pc, trace.origin.exit ? trace.origin.parent->traceStartPc : 0,
		0, trace.origin.exit ? "side" : !anchor.code ? "hot-continuation" : anchor.loop() ? "loop" : "call");)
}

void CPU::submitNativeRecording() {
	auto& trace = m_nativeTrace;
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (!m_nativeCompilerWorker->idle()) return;
	auto& workspace = m_nativeCompilerWorker->beginCapture(trace.steps.size());
#else
	auto& workspace = m_nativeSourceWorkspace;
	workspace.prepare(trace.steps.size());
#endif
	if (!trace.origin.exit || trace.origin.parent->m_cache) {
		std::vector<NativeCodeSource> sources;
		sources.reserve(trace.functions.size());
		captureNativeTrace(trace, workspace, sources);
		compileNativeSources(*trace.image, *trace.rootCode, workspace, std::move(sources), trace.rootPc, &trace);
	}
	trace.cancel();
}

void CPU::abortNativeRecording(NativeTraceHotCounts::Abort reason) {
	BMSX_TRACE_ONLY(if (m_traceObserver) {
		const auto& t = m_nativeTrace;
		constexpr const char* causes[] = {"leave", "inner", "limit", "unsupported"};
		m_traceObserver->recording("abort", t.rootPc, m_recordingWitnessPc,
			t.origin.exit ? t.origin.parent->traceStartPc : 0, t.steps.size(), m_recordingWitnessReason ? m_recordingWitnessReason : causes[reason]);
	})
	if (m_nativeTrace.anchor.code) m_nativeHotCounts.penalize(m_nativeTrace.anchor, reason);
	m_nativeTrace.cancel();
}

void CPU::finishNativeRecording(NativeTraceLink link) {
	auto& trace = m_nativeTrace;
	if (trace.steps.empty()) {
		BMSX_TRACE_ONLY(if (m_traceObserver) m_traceObserver->recording("empty", trace.rootPc, m_recordingWitnessPc,
			trace.origin.exit ? trace.origin.parent->traceStartPc : 0, 0, m_recordingWitnessReason ? m_recordingWitnessReason : "no-rows");)
		trace.cancel(); return;
	}
	BMSX_TRACE_ONLY(if (m_traceObserver) {
		constexpr const char* links[] = {"baseline", "interpreter", "return", "loop", "root"};
		m_traceObserver->recording("stop", trace.rootPc, m_recordingWitnessPc,
			trace.origin.exit ? trace.origin.parent->traceStartPc : 0, trace.steps.size(), m_recordingWitnessReason ? m_recordingWitnessReason : links[u8(link)]);
	})
	trace.link = link;
	trace.setPhase(NativeTraceRecording::Ready);
	submitNativeRecording();
}

// Called only while a hot execution is being recorded, before its scalar
// instruction. Never combine branch outcomes from different invocations.
// lj_record_idx/lj_record_mm_lookup: after a raw miss, record a raw
// __index access, then continue on the observed table. Guards will consume
// *live* values, not the observed table addresses. The recorder budget does
// not change the length of a legal guest chain.
static NativeRecordedHashSlot recordedHashSlot(const GcHeap& heap, const TableRecord& table, const u8* node) {
	const auto* vector = heap.memory.ramData() + (table.hashAddress() & RAM_RECORD_WORD_MASK);
	return {table.hashSlots(), static_cast<u32>(node - vector) / HASH_NODE_BYTES};
}

static u16 recordPrototypeField(GcHeap& heap, TableRecord table, StringId key, const u8* own,
	std::vector<NativePrototypeProbe>& probes) {
	const size_t first = probes.size();
	constexpr size_t maxChain = 100; // LJ_MAX_IDXCHAIN, recording only.
	const size_t end = std::min(first + maxChain, NATIVE_REGION_MAX_INSTRUCTIONS);
	while (probes.size() < end) {
		if (own && own[u32(HashNodeField::ValueTag)] != u8(ValueTag::Nil)) {
			probes.push_back({recordedHashSlot(heap, table, own), static_cast<u16>(probes.size() - first),
				static_cast<ValueTag>(own[u32(HashNodeField::ValueTag)])});
			return NativeTraceObservation::Prototype | static_cast<u16>(probes.size());
		}
		const auto meta = table.metatableAddress();
		if (!meta) {
			// rec_idx_key + lj_record_mm_lookup: no value and no __index.
			// A later insertion or metatable install must fail this proof.
			probes.push_back({{}, static_cast<u16>(probes.size() - first), ValueTag::Nil, !table.hashSlots()});
			return NativeTraceObservation::Prototype | static_cast<u16>(probes.size());
		}
		if (probes.size() + 1 == end) break;
		const TableRecord methods(heap, meta);
		const auto* method = methods.stringNode(INDEX_KEY);
		if (!method || method[u32(HashNodeField::ValueTag)] != u8(ValueTag::Table)) break;
		probes.push_back({.hit = recordedHashSlot(heap, methods, method), .emptyReceiver = !table.hashSlots()});
		table = TableRecord(heap, readLE32(method + u32(HashNodeField::ValueWord)));
		own = table.stringNode(key);
	}
	probes.resize(first); // No terminal raw hit to record.
	return 0;
}

u8 CPU::recordNativeInstruction(CallFrame& frame, PreparedCode& code, u32 pc, u8 dispatch) {
	auto& trace = m_nativeTrace;
	// How many activations above the root this instruction runs in: a walk of
	// the links down to the root's base, at most the inline limit long. A
	// frame below the root, or a root that is gone, ends the recording like a
	// call that is too deep. (LuaJIT's recorder keeps J->framedepth in
	// lj_record_call/lj_record_ret; this recorder sees instructions, not
	// calls, and no thread word counts frames.)
	u32 depth = 0u;
	for (FrameCursor above = ThreadRecord::runningFrame(m_memory, m_activeThread->address);
		above.base != trace.rootBase; above.toCaller()) {
		if (above.base < trace.rootBase || ++depth > NATIVE_INLINE_DEPTH) { depth = NATIVE_INLINE_DEPTH + 1u; break; }
	}
	const u32 prototype = code.functionAddress;
	const u32 word = code.index(pc);
	const auto row = NativeSourceInstruction::decode(*frame.executionImage, code, word);
	const u8 scalar = instructionOp(code.base[word]);
	// ITERN calls any iterator but a table's traversal position (rec_iterc/rec_itern).
	const bool traversal = row.op == u8(OpCode::ITERN) && frame.registers.tag(row.a - 1) == ValueTag::KeyIndex
		&& (frame.registers.tag(row.a - 2) == ValueTag::Table || frame.registers.tag(row.a - 2) == ValueTag::RomTable);
	const bool iteratorCall = row.op == u8(OpCode::ITERN) && !traversal;
	const u32 rows = iteratorCall ? 5u : 1u;
	const bool loopBranch = nativeLoopBranch(scalar, code.base[word]);
	const bool callEntry = std::exchange(frame.hotCallEntry, false);
	BMSX_TRACE_ONLY(m_recordingWitnessPc = pc; m_recordingWitnessReason = nullptr;)
	const auto stop = [&](NativeTraceLink link = NativeTraceLink::Interpreter, NativeTraceHotCounts::Abort why = NativeTraceHotCounts::Unsupported) {
		if (trace.anchor.loop()) abortNativeRecording(why);
		else finishNativeRecording(link);
		return dispatch == dispatchByte(DispatchOp::Observe)
			|| (dispatch == dispatchByte(DispatchOp::Compiled) && instructionOp(code.words[word]) == dispatch) ? dispatch : scalar;
	};
	const auto* version = code.version < 0 ? nullptr : &frame.executionImage->romFunctions.versions[code.version];
	if (trace.image != frame.executionImage || trace.thread != m_activeThread->address) {
		BMSX_TRACE_ONLY(m_recordingWitnessReason = trace.image != frame.executionImage ? "cross-image" : "changed-thread";)
		return stop();
	}

	if (depth > NATIVE_INLINE_DEPTH || trace.steps.size() + rows > NATIVE_REGION_MAX_INSTRUCTIONS) {
		BMSX_TRACE_ONLY(m_recordingWitnessReason = depth > NATIVE_INLINE_DEPTH ? "inline-depth-limit" : "source-row-limit";)
		trace.stopPc = pc;
		return stop(NativeTraceLink::Interpreter, NativeTraceHotCounts::Limit);
	}
	// As with ILOOP/IFUNCF, a blacklisted instruction cannot start a second trace.
	if ((loopBranch || (callEntry && word == 0)) && dispatch == scalar) {
		BMSX_TRACE_ONLY(m_recordingWitnessReason = "penalized-anchor";)
		abortNativeRecording(NativeTraceHotCounts::Unsupported);
		return scalar;
	}

	if (!depth && trace.anchor.loop() && (pc < trace.rootPc || pc >= trace.anchor.nextPc())) {
		BMSX_TRACE_ONLY(m_recordingWitnessReason = "left-loop-range";)
		abortNativeRecording(NativeTraceHotCounts::Leave);
		return dispatch;
	}
	if (dispatch == dispatchByte(DispatchOp::Compiled)) {
		// rec_func_jit records through a returning Lua callee, not through
		// an already compiled loop. No bytecode or entry cell is unpatched.
		using Link = NativeTraceLink;
		const auto& target = *code.compiledEntry(pc)->region;
		const auto link = target.traceLink;
		const bool compiledHead = !trace.origin.exit || (!trace.steps.empty()
			&& pc == target.traceStartPc);
		if (trace.anchor.code && link == Link::Loop) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = "compiled-inner-loop";)
			abortNativeRecording(NativeTraceHotCounts::Inner);
			return dispatch;
		}
		if (compiledHead && (!depth || (link != Link::NotRecorded && link != Link::Return))) {
			trace.stopPc = pc;
			BMSX_TRACE_ONLY(if (trace.anchor.loop()) m_recordingWitnessReason = "compiled-head-in-loop";)
			// rec_loop_jit / lj_record_setup: a side from the empty head
			// snapshot that returns to the same compiled loop is itself a loop.
			if (trace.extraLoop && link == Link::Loop && !depth && pc == trace.rootPc)
				return stop(Link::Loop);
			return stop(Link::Root);
		}
	} else if (dispatch == dispatchByte(DispatchOp::Observe)) {
		BMSX_TRACE_ONLY(m_recordingWitnessReason = "instruction-observer";)
		return stop();
	}
	// Generated code steps only a heap table's position.
	if (traversal && frame.registers.tag(row.a - 2) == ValueTag::RomTable) {
		BMSX_TRACE_ONLY(m_recordingWitnessReason = "rom-table-traversal";)
		return stop();
	}

	if (std::ranges::find(trace.functions, &code) == trace.functions.end()) {
		if (trace.functions.size() == NATIVE_REGION_MAX_FUNCTIONS) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = "function-source-limit";)
			trace.stopPc = pc;
			return stop(NativeTraceLink::Interpreter, NativeTraceHotCounts::Limit);
		}
		trace.functions.push_back(&code);
	}

	u16 id = trace.frame;
	const auto parentDepth = id ? trace.frames[id - 1].depth : 0u;
	if (depth > parentDepth) {
		if (depth != parentDepth + 1u || trace.steps.empty() || !trace.lastCall) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = "unrecorded-call-frame";)
			return stop();
		}
		const auto callPc = trace.steps.back().pc;
		const auto& call = trace.steps.back().row;
		const u32 base = (id ? trace.frames[id - 1].base : 0u) + call.a + 1u;
		const auto requested = decodeValueCount(call.c, -1);
		const int argc = decodeValueCount(call.b, -1);
		const int supplied = argc < 0 ? std::max(frame.top() - call.a - 1, 0) : argc;
		const bool rom = frame.functionTag() == ValueTag::RomFunction;
		const ClosureRecord::BindingFlags binding{rom ? u8{0} : m_memory.readRamRecordByte(frame.functionWord() + CLOSURE_BINDING_FLAGS)};
		const ExecutionDomainId domain = rom ? romFunctionDomain(frame.functionWord()) : binding.domain();
		if (binding.latched() || domain != trace.image->executionDomainId
			|| pc != code.firstPc || prototype == trace.prototype
			|| (id && call.a + 1u + supplied > trace.frames[id - 1].target.capacity)) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = binding.latched() ? "latched-closure" : domain != trace.image->executionDomainId
				? "closure-domain"
				: pc != code.firstPc ? "non-entry-callee" : prototype == trace.prototype ? "recursive-root" : "caller-slot-window";)
			return stop();
		}
		for (u16 f = id; f; f = trace.frames[f - 1].parent)
			if (trace.frames[f - 1].target.prototype == prototype) {
				BMSX_TRACE_ONLY(m_recordingWitnessReason = "recursive-inline";)
				return stop();
			}
		const auto plan = captureNativeFixedCall(*trace.image, frame.function(), prototype, supplied);
		if (!plan || base > INT16_MAX || plan->capacity > INT16_MAX - base) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = !plan ? "no-fixed-call-plan" : "inline-slot-limit";)
			return stop();
		}
		trace.frames.push_back({*plan, callPc, callPc + INSTRUCTION_BYTES, id, static_cast<u16>(base),
			static_cast<u16>(depth), static_cast<i16>(requested)});
		if (!trace.functionSlots.empty()) trace.setFunctionRange(base + plan->copied, UINT32_MAX, false);
		// A RomFunction has no captures to specialize: its plan is its identity.
		if (!rom && (trace.constantCall || (version && version->nativeClosuresCreated < NATIVE_POLYMORPHIC_CLOSURES))) {
			const u32 address = frame.functionWord();
			m_nativeTraceRoots.intern(trace.constants, m_heap, valueClosure(address));
			trace.frames.back().closure = {address, frame.captureCount()};
		}
		id = static_cast<u16>(trace.frames.size());
	} else {
		if (trace.lastCall) trace.functionSlots.clear(); // A call not entered on this recording.
		while (id && trace.frames[id - 1].depth > depth) id = trace.frames[id - 1].parent;
		if (prototype != (id ? trace.frames[id - 1].target.prototype : trace.prototype)) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = "return-frame-mismatch";)
			return stop();
		}
	}
	trace.frame = id;
	if (id) {
		if (trace.privateWords + rows > NATIVE_INLINE_REGION_WORDS) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = "inline-word-limit";)
			trace.stopPc = pc;
			return stop(NativeTraceLink::Interpreter, NativeTraceHotCounts::Limit);
		}
		trace.privateWords += rows;
	}
	auto& step = trace.steps.emplace_back(NativeTracePoint{pc, id, &code, row});
	if (row.op == u8(OpCode::GETUP) || row.op == u8(OpCode::SETUP)) {
		const u32 known = id ? trace.frames[id - 1].closure.address : trace.rootClosure.address;
		const auto capture = static_cast<u32>(row.b);
		if (capture < frame.captureCount()) {
			const u32 cell = frame.captureAddress(capture);
			const u8 flags = m_memory.readRamRecordByte(cell + UPVALUE_FLAGS);
			const bool load = row.op == u8(OpCode::GETUP);
			if (load && (flags & UPVALUE_IMMUTABLE) && (known || (!id && (version && version->nativeClosuresCreated < NATIVE_POLYMORPHIC_CLOSURES)))) {
				const Value value = Upvalue::load(m_memory, cell);
				const auto tag = valueTag(value);
				// rec_upvalue_constify: do not pin a graph or a userdata's backing.
				if (tag != ValueTag::Table && tag != ValueTag::Thread && tag != ValueTag::Buffer) {
					if (!known) {
						trace.rootClosure = {frame.functionWord(), frame.captureCount()};
						m_nativeTraceRoots.intern(trace.constants, m_heap, valueClosure(trace.rootClosure.address));
					}
					if (valueTagHasGcEdge(tag)) m_nativeTraceRoots.intern(trace.constants, m_heap, value);
					step.observation.observeLiteral(trace.literals, value);
				}
			}
			if (!step.observation.index && (flags & UPVALUE_OPEN)) {
				const u32 base = id ? trace.frames[id - 1].base : 0u;
				const u32 root = frame.registers.slotAddress() - base * u32(sizeof(Value));
				const u32 slot = (m_memory.readRamRecordWord(cell + UPVALUE_REF) - root) / u32(sizeof(Value));
				if (slot <= INT16_MAX && slot < base + frame.registers.size())
					step.observation.observeOpenSlot(static_cast<u16>(slot));
			} else if (!step.observation.index && load && known) {
				trace.closedCells.push_back(cell);
				step.observation.index = static_cast<u16>(trace.closedCells.size());
			}
		}
	}
	const bool store = row.op == u8(OpCode::SETFIELD);
	if (store || row.op == u8(OpCode::GETFIELD) || row.op == u8(OpCode::SELF)) {
		const Value base = frame.registers.get(store ? row.a : row.b);
		if (!store && valueIsString(base) && m_heap.romTables.stringIndex) {
			// A string's field: the string index is a static table of the system
			// ROM, so its entry for this key is a constant of the trace.
			const Value entry = m_heap.romTables.getString(m_heap.romTables.stringIndex, asStringId(trace.image->constPool.get(row.c)));
			if (valueTagHasGcEdge(valueTag(entry))) m_nativeTraceRoots.intern(trace.constants, m_heap, entry);
			trace.prototypeProbes.push_back({.tag = valueTag(entry), .receiverTag = ValueTag::String, .value = entry});
			step.observation.index = NativeTraceObservation::Prototype | static_cast<u16>(trace.prototypeProbes.size());
		} else if (valueIsTable(base)) {
			const auto key = asStringId(trace.image->constPool.get(store ? row.b : row.c));
			const TableRecord table(m_heap, valuePayload(base));
			const auto* node = table.stringNode(key);
			if (node && node[u32(HashNodeField::ValueTag)] != u8(ValueTag::Nil)) {
				trace.hashSlots.push_back(recordedHashSlot(m_heap, table, node));
				step.observation.index = static_cast<u16>(trace.hashSlots.size());
			} else if (store && !node && !table.newIndexMetatable()) {
				step.observation.observeAbsent(ValueTag::String, !table.hashSlots(), !table.metatableAddress(),
					isNil(readRK(*trace.image, frame.registers, row.c)));
			} else if (!store) step.observation.index = recordPrototypeField(m_heap, table, key, node, trace.prototypeProbes);
		}
	} else if (row.op == u8(OpCode::GETT) || row.op == u8(OpCode::GETI) || row.op == u8(OpCode::SETT) || row.op == u8(OpCode::SETI)) {
		const bool write = row.op == u8(OpCode::SETT) || row.op == u8(OpCode::SETI);
		const Value base = frame.registers.get(write ? row.a : row.b);
		if (valueIsTable(base)) {
			const auto opcode = static_cast<OpCode>(row.op);
			const Value key = opcode == OpCode::GETI ? valueInteger(row.c) : opcode == OpCode::SETI ? valueInteger(row.b)
				: readRK(*trace.image, frame.registers, write ? row.b : row.c);
			const auto tag = valueTag(key);
			const TableRecord table(m_heap, valuePayload(base));
			const bool inArray = valueIsInteger(key) && valuePayload(key) - 1u < table.arrayCapacity();
			if (inArray) {
				if (!write || trace.anchor.loop())
					step.observation.observeArray(trace.arrays, table.arrayCapacity(), valueTag(table.values(table.arrayCapacity())[valuePayload(key) - 1u]));
			} else if (tag != ValueTag::Float && !isNil(key) && table.findNodeIndex(key) < 0
				&& !(write ? table.newIndexMetatable() : table.metatableAddress())) {
				step.observation.observeAbsent(tag, !table.hashSlots(), !table.metatableAddress(),
					write && isNil(readRK(*trace.image, frame.registers, row.c)));
			} else if (tableKeyIsGcIdentity(tag))
				step.observation.index = NativeTraceObservation::IdentityKey | u8(tag);
		}
	} else if (row.op == u8(OpCode::CALL) && decodeValueCount(row.b, -1) == 3 && decodeValueCount(row.c, -1) == 1
		&& frame.registers.containsRange(row.a, 4)
		&& frame.registers.get(row.a) == valueBuiltinFunction(BuiltinFunctionId::StringSub)) {
		const auto& slots = frame.registers;
		const Value text = slots.get(row.a + 1), start = slots.get(row.a + 2);
		if (valueIsString(text) && valueIsInteger(start) && start == slots.get(row.a + 3)) {
			const StringId id = asStringId(text);
			// recff_string_range: record the one-byte, in-range arm. Never
			// specialize to the character we happened to see.
			if (valuePayload(start) - 1u < u32(m_stringPool.byteLength(id)))
				step.observation.index = u16(stringIdBacking(id));
		}
	} else if (row.op == u8(OpCode::FORLOOP)) {
		const bool integer = frame.registers.tag(row.a) == ValueTag::Integer;
		const auto stride = frame.registers.get(row.a + 2);
		auto& loop = trace.numericFors.emplace_back();
		loop.tag = integer ? ValueTag::Integer : ValueTag::Float;
		loop.ascending = integer ? asInteger(stride) > 0 : asFloat(stride) > 0;
		if (integer) {
			loop.limit = asInteger(frame.registers.get(row.a + 1));
			loop.step = asInteger(stride);
			if ((trace.anchor.loop() && trace.anchor.code == &code && trace.anchor.pc == pc) || (trace.extraLoop && !id && row.operand == trace.rootPc))
				loop.initializers = forInitializers(trace, code, row, pc + INSTRUCTION_BYTES, loop.limit, loop.step);
		}
		step.observation.index = static_cast<u16>(trace.numericFors.size());
	}
	if (id && row.op == u8(OpCode::RET) && decodeValueCount(row.b, -1) < 0) {
		// Open RET: MULTRES of the open producer before it.
		const int produced = std::max(frame.top() - row.a, 0);
		const int requested = trace.frames[id - 1].requested;
		const int selected = requested < 0 ? produced : std::min(requested, produced);
		if (selected <= NATIVE_TRACE_MAX_RESULT_REFS) step.observation.index = static_cast<u16>(selected + 1);
	}
	if (row.op == u8(OpCode::ADD) || row.op == u8(OpCode::SUB) || row.op == u8(OpCode::MUL)) {
		const auto left = readRK(*trace.image, frame.registers, row.b);
		const auto right = readRK(*trace.image, frame.registers, row.c);
		if (valueIsNumber(left) && valueIsNumber(right)) step.row.arithmetic = NativeArithmeticFeedback{valueTag(left), valueTag(right)};
	}
	if (!iteratorCall) trace.recordFunctionSlots(row, step);
	else {
		// rec_iterc: copy the iterator, state and control, then record an ordinary CALL A,3,C.
		// This row only checks that no traversal position is present.
		step.width = 0;
		step.row.baseCycles = 0;
		step.observation.index = 1;
		const auto copy = [&](int to, int from) {
			const NativeSourceInstruction move{.a = static_cast<u16>(to), .b = from, .c = static_cast<i32>(ValueMoveKind::Copy),
				.op = u8(OpCode::MOV), .requiredSlots = static_cast<u16>(std::max(to, from) + 1)};
			trace.recordFunctionSlots(move, trace.steps.emplace_back(NativeTracePoint{pc, id, &code, move, {}, 0}));
		};
		copy(row.a + 2, row.a);
		copy(row.a + 1, row.a - 2);
		copy(row.a, row.a - 3);
		auto call = row;
		call.op = u8(OpCode::CALL);
		trace.recordFunctionSlots(call, trace.steps.emplace_back(NativeTracePoint{pc, id, &code, call}));
	}
	trace.lastCall = trace.steps.back().row.op == u8(OpCode::CALL);
	if (loopBranch) {
		const bool entered = row.op == u8(OpCode::FORLOOP) ? !isNil(nextNumericFor(frame.registers, row.a))
			: row.op == u8(OpCode::ITERL) ? !isNil(frame.registers.get(row.a))
			: row.op == u8(OpCode::JMP) || isTruthy(frame.registers.get(row.a)) == (row.op == u8(OpCode::JMPIF));
		if (!id && trace.anchor.loop() && trace.anchor.code == &code && trace.anchor.pc == pc) {
			if (entered) finishNativeRecording(NativeTraceLink::Loop);
			else abortNativeRecording(NativeTraceHotCounts::Leave);
		} else if (entered) {
			// rec_loop_interp: let the inner loop become a root first.
			// Only repeatedly short inner loops may unroll in another root.
			// Root-only inner-loop policy in rec_loop_interp requires BOTH
			// parent == 0 and exitno == 0. Continuations originate at exits.
			const bool root = trace.anchor.code != nullptr;
			if (root && row.operand != pc && !m_nativeHotCounts.repeatedlyLeft(code, pc)) {
				BMSX_TRACE_ONLY(m_recordingWitnessReason = "wait-for-inner-root";)
				abortNativeRecording(NativeTraceHotCounts::Inner);
			} else if (trace.unrollCount == trace.unrollEnds.size()) {
				BMSX_TRACE_ONLY(m_recordingWitnessReason = "inner-loop-unroll-count";)
				abortNativeRecording(NativeTraceHotCounts::Limit);
			} else trace.unrollEnds[trace.unrollCount++] = static_cast<u16>(trace.steps.size());
		}
	} else if (!id && (row.op == u8(OpCode::RET) || row.op == u8(OpCode::HALT) || row.op == u8(OpCode::RFE))) {
		if (trace.anchor.loop()) abortNativeRecording(NativeTraceHotCounts::Leave);
		else finishNativeRecording(row.op == u8(OpCode::RET) ? NativeTraceLink::Return : NativeTraceLink::Interpreter);
	}
	return scalar;
}

} // namespace bmsx
