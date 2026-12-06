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
#endif

namespace bmsx {

// find_kinit, on the already fetched instruction heads of this ROM prototype.
// FORPREP and WIDE can both straddle a page. Do not fetch new guest code for
// a hint. The bounded straight-line search stops at the loop's index producer.
static u8 forInitializers(const NativeTraceRecording& trace, const Blua32RomFunctionVersion& version,
	const DecodedInstruction& latch, u32 after, i32 limit, i32 step) {
	const auto& image = *trace.image;
	if (image.romFunctions.mappedCode) return 0;
	u32 pc = latch.bx();
	const auto previous = [&]() -> const DecodedInstruction* {
		if (pc == version.entry.codeAddress) return nullptr;
		pc -= INSTRUCTION_BYTES;
		if (!image.romFunctions.instructionHead(pc)) pc -= INSTRUCTION_BYTES;
		const auto* page = image.decodedPages.find(mappedPageAddressKey(pc & ~MAPPED_PAGE_BYTE_MASK, trace.slot));
		const auto word = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
		return page && !(page->refreshState[word] & DECODED_REFRESH_DECODE) ? &page->words[word] : nullptr;
	};
	const auto* prep = previous();
	if (!prep || prep->op != u8(OpCode::FORPREP) || prep->a != latch.a || prep->bx() != after) return 0;
	u8 pending = NativeRecordedFor::KLimit | NativeRecordedFor::KStep, found = 0;
	for (u32 n = 0; pending && n < NATIVE_BLOCK_MAX_INSTRUCTIONS; ++n) {
		const auto* row = previous();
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
		pending ^= arg; // Only the last writer can be its initializer.
		const auto* k = std::get_if<NativeLiteral>(&op);
		const auto* load = std::get_if<NativeConstantLoad>(&op);
		if (!k && !load) continue;
		const Value value = k ? k->value : image.constPool.get(load->index);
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

void NativeTraceRecording::recordFunctionSlots(const DecodedInstruction& row, const NativeTracePoint& at) {
	const u32 base = at.frame ? frames[at.frame - 1].base : 0u;
	if (row.op == u8(OpCode::CALL)) {
		constantCall = std::ranges::binary_search(functionSlots, base + row.a);
		return; // The next recorded frame admits the argument window.
	}
	const auto* k = at.observation.literal(literals);
	const bool kfunc = k && valueIsClosure(*k);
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

void CPU::startNativeRecording(CallFrame& frame, u32 pc, u32 slot, NativeSideOrigin origin, NativeTraceAnchor anchor) {
	auto& trace = m_nativeTrace;
	auto* root = &frame;
	trace.hashSlots.clear(); trace.prototypeProbes.clear(); trace.arrays.clear(); trace.numericFors.clear(); trace.closedCells.clear(); trace.literals.clear();
	trace.steps.clear(); trace.frames.clear(); trace.pages.clear();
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
				else if (lane - 1 == wordLane && bits == u8(ValueTag::Closure)) trace.functionSlots.push_back(lane >> 1);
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
		root = root->previous;
	}
	trace.image = frame.executionImage; trace.rootPc = pc;
	trace.prototype = root->readControl(FrameField::Function);
	trace.thread = m_activeThread->address; trace.depth = m_activeThread->frameDepth() - trace.inheritedFrames; trace.slot = slot;
	trace.stopPc.reset();
	trace.privateWords = 0; trace.frame = trace.inheritedFrames; trace.lastCall = nullptr;
	trace.setPhase(NativeTraceRecording::Recording);
	BMSX_TRACE_ONLY(m_recordingWitnessPc = pc; m_recordingWitnessReason = nullptr;)
	BMSX_TRACE_ONLY(if (m_traceObserver) m_traceObserver->recording("start", pc, pc, trace.origin.exit ? trace.origin.parent->traceStartPc : 0,
		0, trace.origin.exit ? "side" : !anchor.site ? "hot-continuation" : anchor.loop() ? "loop" : "call");)
}

void CPU::submitNativeRecording() {
	auto& trace = m_nativeTrace;
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (!m_nativeCompilerWorker->idle()) return;
#endif
	if (!trace.origin.exit || trace.origin.parent->m_cache)
		prepareNativeSources(*trace.image, &trace, trace.rootPc);
	trace.cancel();
}

void CPU::abortNativeRecording(NativeTraceHotCounts::Abort reason) {
	BMSX_TRACE_ONLY(if (m_traceObserver) {
		const auto& t = m_nativeTrace;
		constexpr const char* causes[] = {"leave", "inner", "limit", "unsupported"};
		m_traceObserver->recording("abort", t.rootPc, m_recordingWitnessPc,
			t.origin.exit ? t.origin.parent->traceStartPc : 0, t.steps.size(), m_recordingWitnessReason ? m_recordingWitnessReason : causes[reason]);
	})
	if (m_nativeTrace.anchor.site) m_nativeHotCounts.penalize(m_nativeTrace.anchor, reason);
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

static u16 recordPrototypeField(GcHeap& heap, TableRecord table, StringId key, ValueTag receiver, const u8* own,
	std::vector<NativePrototypeProbe>& probes) {
	const size_t first = probes.size();
	constexpr size_t maxChain = 100; // LJ_MAX_IDXCHAIN, recording only.
	const size_t end = std::min(first + maxChain, NATIVE_REGION_MAX_INSTRUCTIONS);
	while (probes.size() < end) {
		if (own && own[u32(HashNodeField::ValueTag)] != u8(ValueTag::Nil)) {
			probes.push_back({recordedHashSlot(heap, table, own), static_cast<u16>(probes.size() - first),
				static_cast<ValueTag>(own[u32(HashNodeField::ValueTag)]), false, receiver});
			return NativeTraceObservation::Prototype | static_cast<u16>(probes.size());
		}
		const auto meta = table.metatableAddress();
		if (!meta) {
			// rec_idx_key + lj_record_mm_lookup: no value and no __index.
			// A later insertion or metatable install must fail this proof.
			probes.push_back({{}, static_cast<u16>(probes.size() - first), ValueTag::Nil, !table.hashSlots(), receiver});
			return NativeTraceObservation::Prototype | static_cast<u16>(probes.size());
		}
		if (probes.size() + 1 == end) break;
		const TableRecord methods(heap, meta);
		const auto* method = methods.stringNode(heap.indexKey);
		if (!method || method[u32(HashNodeField::ValueTag)] != u8(ValueTag::Table)) break;
		probes.push_back({.hit = recordedHashSlot(heap, methods, method), .emptyReceiver = !table.hashSlots()});
		table = TableRecord(heap, readLE32(method + u32(HashNodeField::ValueWord)));
		own = table.stringNode(key);
	}
	probes.resize(first); // No terminal raw hit to record.
	return 0;
}

u8 CPU::recordNativeInstruction(CallFrame& frame, DecodedInstructionPage& page, u32 pc, u8 dispatch, int liveTop) {
	auto& trace = m_nativeTrace;
	const auto depth = m_activeThread->frameDepth() - trace.depth;
	const u32 prototype = frame.readControl(FrameField::Function);
	const u32 word = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	const auto& row = page.words[word];
	// While recording, dispatch individual bytecodes instead of collecting
	// more heat or issuing a two-instruction scalar fusion.
	const u8 selector = dispatch;
	BMSX_TRACE_ONLY(m_recordingWitnessPc = pc; m_recordingWitnessReason = nullptr;)
	if (dispatch != u8(DecodedDispatchOp::NativeBlock) && dispatch != u8(DecodedDispatchOp::Observe)) dispatch = row.op;
	const bool callEntry = std::exchange(frame.nativeCallEntry, false);
	const auto stop = [&](NativeTraceLink link = NativeTraceLink::Interpreter, NativeTraceHotCounts::Abort why = NativeTraceHotCounts::Unsupported) {
		if (trace.anchor.loop()) abortNativeRecording(why);
		else finishNativeRecording(link);
		// Synchronous publication can evict the public destination before
		// this already-admitted instruction dispatches. Do not retry its heat.
		return dispatch == u8(DecodedDispatchOp::NativeBlock) && row.dispatchOp != dispatch ? row.op : dispatch;
	};
	const auto* version = trace.image->romFunctions.find(prototype);
	if (trace.image != frame.executionImage || trace.thread != m_activeThread->address
		|| trace.slot != m_memory.cartridgeController().selectedSlot(m_executionBusSignals)
		|| !version || !version->contains(pc) || page.mapping.writeWatch.groups) {
		BMSX_TRACE_ONLY(m_recordingWitnessReason = trace.image != frame.executionImage ? "cross-image"
			: trace.thread != m_activeThread->address ? "changed-thread" : trace.slot != m_memory.cartridgeController().selectedSlot(m_executionBusSignals)
			? "changed-slot" : !version ? "unverified-function" : !version->contains(pc) ? "outside-function" : "writable-code";)
		return stop();
	}
	if (depth > NATIVE_INLINE_DEPTH || trace.steps.size() == NATIVE_REGION_MAX_INSTRUCTIONS) {
		BMSX_TRACE_ONLY(m_recordingWitnessReason = depth > NATIVE_INLINE_DEPTH ? "inline-depth-limit" : "source-row-limit";)
		trace.stopPc = pc;
		return stop(NativeTraceLink::Interpreter, NativeTraceHotCounts::Limit);
	}
	// ILOOP/IFUNCF abort even in another trace. One BLua32 word can
	// represent both events: skipping the function header via a jump is
	// not a call to a blacklisted function.
	if ((nativeLoopBranch(row, pc) && (selector == u8(DecodedDispatchOp::NativeNoTrace) || selector == u8(DecodedDispatchOp::NativeHotCall)))
		|| (callEntry && pc == version->entry.codeAddress && (selector == u8(DecodedDispatchOp::NativeNoTrace) || selector == u8(DecodedDispatchOp::NativeHotLoop)))) {
		BMSX_TRACE_ONLY(m_recordingWitnessReason = "penalized-anchor";)
		abortNativeRecording(NativeTraceHotCounts::Unsupported);
		return dispatch;
	}
	if (!depth && trace.anchor.loop() && (pc < trace.rootPc || pc >= trace.anchor.nextPc())) {
		BMSX_TRACE_ONLY(m_recordingWitnessReason = "left-loop-range";)
		abortNativeRecording(NativeTraceHotCounts::Leave);
		return dispatch;
	}
	if (dispatch == static_cast<u8>(DecodedDispatchOp::NativeBlock)) {
		// rec_func_jit records through a returning Lua callee, not through
		// an already compiled loop. No bytecode or entry cell is unpatched.
		using Link = NativeTraceLink;
		const auto& target = *page.nativeBlocks->entry(word)->region;
		const auto link = target.traceLink;
		const bool compiledHead = !trace.origin.exit || (!trace.steps.empty()
			&& pc == target.traceStartPc);
		if (trace.anchor.site && link == Link::Loop) {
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
		frame.compilationEntry = nativeBlockEndsBlock(row.op, row.b);
	} else if (dispatch == static_cast<u8>(DecodedDispatchOp::Observe)) {
		BMSX_TRACE_ONLY(m_recordingWitnessReason = "instruction-observer";)
		return stop();
	}

	const u32 pagePc = pc & ~MAPPED_PAGE_BYTE_MASK;
	if (std::ranges::find(trace.pages, pagePc, &NativeTraceRecording::Page::pc) == trace.pages.end()) {
		if (trace.pages.size() == NATIVE_VERSION_REGION_MAX_PAGES) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = "code-page-limit";)
			trace.stopPc = pc;
			return stop(NativeTraceLink::Interpreter, NativeTraceHotCounts::Limit);
		}
		trace.pages.push_back({pagePc, &page});
	}
	u16 id = trace.frame;
	const auto parentDepth = id ? trace.frames[id - 1].depth : 0u;
	if (depth > parentDepth) {
		if (depth != parentDepth + 1u || trace.steps.empty() || !trace.lastCall) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = "unrecorded-call-frame";)
			return stop();
		}
		const auto callPc = trace.steps.back().pc;
		const auto& call = *trace.lastCall;
		const u32 base = (id ? trace.frames[id - 1].base : 0u) + call.a + 1u;
		const auto requested = decodeValueCount(call.c, -1);
		const int argc = decodeValueCount(call.b, -1);
		const int supplied = argc < 0 ? std::max(frame.previous->readWindow(FrameField::Top) - call.a - 1, 0) : argc;
		const ClosureRecord::BindingFlags binding{m_memory.readRamRecordByte(frame.closureAddress() + CLOSURE_BINDING_FLAGS)};
		if (binding.latched() || binding.domain() != trace.image->executionDomainId
			|| pc != version->entry.codeAddress || prototype == trace.prototype
			|| (id && call.a + 1u + supplied > trace.frames[id - 1].target.capacity)) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = binding.latched() ? "latched-closure" : binding.domain() != trace.image->executionDomainId
				? "closure-domain"
				: pc != version->entry.codeAddress ? "non-entry-callee" : prototype == trace.prototype ? "recursive-root" : "caller-slot-window";)
			return stop();
		}
		for (u16 f = id; f; f = trace.frames[f - 1].parent)
			if (trace.frames[f - 1].target.prototype == prototype) {
				BMSX_TRACE_ONLY(m_recordingWitnessReason = "recursive-inline";)
				return stop();
			}
		const auto plan = captureNativeFixedCall(*trace.image, prototype, supplied);
		if (!plan || base > INT16_MAX || plan->capacity > INT16_MAX - base) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = !plan ? "no-fixed-call-plan" : "inline-slot-limit";)
			return stop();
		}
		trace.frames.push_back({*plan, callPc, callPc + call.width * INSTRUCTION_BYTES, id, static_cast<u16>(base),
			static_cast<u16>(depth), static_cast<i16>(requested)});
		if (!trace.functionSlots.empty()) trace.setFunctionRange(base + plan->copied, UINT32_MAX, false);
		if (trace.constantCall || version->nativeClosuresCreated < NATIVE_POLYMORPHIC_CLOSURES) {
			const u32 address = frame.closureAddress();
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
		if (trace.privateWords == NATIVE_INLINE_REGION_WORDS) {
			BMSX_TRACE_ONLY(m_recordingWitnessReason = "inline-word-limit";)
			trace.stopPc = pc;
			return stop(NativeTraceLink::Interpreter, NativeTraceHotCounts::Limit);
		}
		++trace.privateWords;
	}
	auto& step = trace.steps.emplace_back(NativeTracePoint{pc, id});
	if (row.op == u8(OpCode::GETUP) || row.op == u8(OpCode::SETUP)) {
		const u32 known = id ? trace.frames[id - 1].closure.address : trace.rootClosure.address;
		const auto capture = static_cast<u32>(row.b);
		if (capture < frame.captureCount()) {
			const u32 cell = frame.captureAddress(capture);
			const u8 flags = m_memory.readRamRecordByte(cell + UPVALUE_FLAGS);
			const bool load = row.op == u8(OpCode::GETUP);
			if (load && (flags & UPVALUE_IMMUTABLE) && (known || (!id && version->nativeClosuresCreated < NATIVE_POLYMORPHIC_CLOSURES))) {
				const Value value = Upvalue::load(m_memory, cell);
				const auto tag = valueTag(value);
				// rec_upvalue_constify: do not pin a graph or a userdata's backing.
				if (tag != ValueTag::Table && tag != ValueTag::Thread && tag != ValueTag::Buffer) {
					if (!known) {
						trace.rootClosure = {frame.closureAddress(), frame.captureCount()};
						m_nativeTraceRoots.intern(trace.constants, m_heap, valueClosure(trace.rootClosure.address));
					}
					if (valueTagHasGcEdge(tag)) m_nativeTraceRoots.intern(trace.constants, m_heap, value);
					step.observation.observeLiteral(trace.literals, value);
				}
			}
			if (!step.observation.index && (flags & UPVALUE_OPEN)) {
				const u32 base = id ? trace.frames[id - 1].base : 0u;
				const u32 root = frame.registers.wordAddress() - base * 4u;
				const u32 slot = (m_memory.readRamRecordWord(cell + UPVALUE_WORD_REF) - root) / 4u;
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
		const bool string = !store && valueIsString(base);
		const Value lookup = string ? m_heap.stringIndexTable : base;
		if (valueIsTable(lookup)) {
			const auto key = asStringId(trace.image->constPool.get(store ? row.b : row.c));
			const TableRecord table(m_heap, valuePayload(lookup));
			const auto* node = table.stringNode(key);
			if (!string && node && node[u32(HashNodeField::ValueTag)] != u8(ValueTag::Nil)) {
				trace.hashSlots.push_back(recordedHashSlot(m_heap, table, node));
				step.observation.index = static_cast<u16>(trace.hashSlots.size());
			} else if (store && !node && !table.newIndexMetatable()) {
				step.observation.observeAbsent(ValueTag::String, !table.hashSlots(), !table.metatableAddress(),
					isNil(readRK(*trace.image, frame.registers, row.c)));
			} else if (!store) step.observation.index = recordPrototypeField(m_heap, table, key, valueTag(base), node, trace.prototypeProbes);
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
			if ((trace.anchor.loop() && trace.anchor.site == &row) || (trace.extraLoop && !id && row.bx() == trace.rootPc))
				loop.initializers = forInitializers(trace, *version, row, pc + row.width * INSTRUCTION_BYTES, loop.limit, loop.step);
		}
		step.observation.index = static_cast<u16>(trace.numericFors.size());
	}
	if (id && row.op == u8(OpCode::RET) && decodeValueCount(row.b, -1) < 0) {
		const int produced = std::max(liveTop - row.a, 0);
		const int requested = trace.frames[id - 1].requested;
		const int selected = requested < 0 ? produced : std::min(requested, produced);
		if (selected <= NATIVE_TRACE_MAX_RESULT_REFS) step.observation.index = static_cast<u16>(selected + 1);
	}
	trace.recordFunctionSlots(row, step);
	trace.lastCall = row.op == u8(OpCode::CALL) ? &row : nullptr;
	if (nativeLoopBranch(row, pc)) {
		const bool entered = row.op == u8(OpCode::FORLOOP) ? !isNil(nextNumericFor(frame.registers, row.a))
			: row.op == u8(OpCode::JMP) || isTruthy(frame.registers.get(row.a)) == (row.op == u8(OpCode::JMPIF));
		if (!id && trace.anchor.loop() && trace.anchor.site == &row) {
			if (entered) finishNativeRecording(NativeTraceLink::Loop);
			else abortNativeRecording(NativeTraceHotCounts::Leave);
		} else if (entered) {
			// rec_loop_interp: let the inner loop become a root first.
			// Only repeatedly short inner loops may unroll in another root.
			// Root-only inner-loop policy in rec_loop_interp requires BOTH
			// parent == 0 and exitno == 0. Continuations originate at exits.
			const bool root = trace.anchor.site != nullptr;
			if (root && row.bx() != pc && !m_nativeHotCounts.repeatedlyLeft(row)) {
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
	return row.op;
}

} // namespace bmsx
