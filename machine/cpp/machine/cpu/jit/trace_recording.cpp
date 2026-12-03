#include "machine/cpu/cpu.h"
#include "machine/cpu/upvalue.h"
#include "machine/cpu/jit/source.h"
#include "machine/cpu/jit/ir/region.h"
#include "machine/cpu/jit/sljit/snapshot.h"
#include "machine/cpu/jit/source_policy.h"
#include "machine/memory/memory.h"
#if defined(BMSX_NATIVE_COMPILER_WORKER)
#include "machine/cpu/jit/worker.h"
#endif

namespace bmsx {

void NativeTraceRecording::setFunctionRange(u32 first, u32 end, bool constant) {
	const auto begin = std::ranges::lower_bound(functionSlots, first);
	const auto last = std::lower_bound(begin, functionSlots.end(), end);
	const auto at = functionSlots.erase(begin, last);
	if (constant) functionSlots.insert(at, static_cast<u16>(first));
}

void NativeTraceRecording::recordFunctionSlots(const DecodedInstruction& row, const NativeTracePoint& at) {
	const u32 base = at.frame ? frames[at.frame - 1].plan.base : 0u;
	if (row.op == u8(OpCode::CALL)) {
		constantCall = std::ranges::binary_search(functionSlots, base + row.a);
		return; // The next recorded frame admits the argument window.
	}
	const auto* k = at.literal(literals);
	const bool kfunc = k && valueIsClosure(*k);
	if (functionSlots.empty() && !kfunc) return;
	if (row.op == u8(OpCode::RET) && at.frame) {
		const bool result = frames[at.frame - 1].plan.requested && decodeValueCount(row.b, -1) > 0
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

void CPU::startNativeRecording(CallFrame& frame, DecodedInstructionPage& page, u32 pc, u32 slot, NativeSideOrigin origin) {
	auto& trace = m_nativeTrace;
	auto* root = &frame;
	trace.hashSlots.clear(); trace.closedCells.clear(); trace.literals.clear();
	trace.steps.clear(); trace.frames.clear(); trace.pages.clear(); trace.nextInFrame.clear();
	trace.origin = std::move(origin);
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
	trace.frames.resize(trace.inheritedFrames);
	for (auto* f = activation; f; f = f->parent) {
		const auto& call = *f->call;
		const auto parent = static_cast<u16>(f->depth - 1);
		trace.frames[parent] = {{f->target, call.currentPc, call.nextPc, parent, f->base, f->depth,
			static_cast<u16>(call.operands.call.requested), call.top, f->closure}, UINT16_MAX, UINT16_MAX};
		if (f->closure.address) m_nativeTraceRoots.intern(trace.constants, m_heap, valueClosure(f->closure.address));
		root = root->previous;
	}
	trace.image = frame.executionImage; trace.rootPage = &page; trace.rootPc = pc;
	trace.prototype = root->readControl(FrameField::Function);
	trace.thread = m_activeThread->address; trace.depth = m_activeThread->frameDepth() - trace.inheritedFrames; trace.slot = slot;
	trace.stopPc.reset();
	trace.privateWords = 0; trace.frame = trace.inheritedFrames; trace.lastCall = nullptr;
	trace.phase = NativeTraceRecording::Recording;
}

void CPU::submitNativeRecording() {
	auto& trace = m_nativeTrace;
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (!m_nativeCompilerWorker->idle()) return;
#endif
	const auto signals = mappedBusSignalsForCartridgeSlot(trace.slot);
	if (trace.origin.exit) {
		if (trace.origin.parent->m_cache) {
			NativeCompilationSource start(*trace.rootPage, trace.rootPc & ~MAPPED_PAGE_BYTE_MASK, signals, trace.slot, true);
			NativeCompilationSource* pages[]{&start};
			prepareNativeSources(*trace.image, pages, trace.rootPc);
		}
	} else compileNativeRoot(*trace.image, trace.prototype, *trace.rootPage, trace.rootPc, signals);
	trace.cancel();
}

void CPU::finishNativeRecording(NativeTraceLink link) {
	auto& trace = m_nativeTrace;
	if (trace.steps.empty()) { trace.cancel(); return; }
	trace.link = link;
	trace.phase = NativeTraceRecording::Ready;
	submitNativeRecording();
}

// Called only while a hot execution is being recorded, before its scalar
// instruction. Never combine branch outcomes from different invocations.
u8 CPU::recordNativeInstruction(CallFrame& frame, DecodedInstructionPage& page, u32 pc, u8 dispatch) {
	auto& trace = m_nativeTrace;
	const auto depth = m_activeThread->frameDepth() - trace.depth;
	const u32 prototype = frame.readControl(FrameField::Function);
	const u32 word = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	const auto& row = page.words[word];
	const auto stop = [&](NativeTraceLink link = NativeTraceLink::Interpreter) {
		finishNativeRecording(link);
		// Synchronous publication can evict the public destination before
		// this already-admitted instruction dispatches. Do not retry its heat.
		return dispatch == u8(DecodedDispatchOp::NativeBlock) && row.dispatchOp != dispatch ? row.op : dispatch;
	};
	const auto* version = trace.image->romFunctions.find(prototype);
	if (trace.image != frame.executionImage || trace.thread != m_activeThread->address
		|| trace.slot != m_memory.cartridgeController().selectedSlot(m_executionBusSignals)
		|| depth > NATIVE_INLINE_DEPTH || !version || !version->contains(pc) || page.mapping.writeWatch.groups
		|| trace.steps.size() == NATIVE_REGION_MAX_INSTRUCTIONS) {
		return stop();
	}
	if (dispatch == static_cast<u8>(DecodedDispatchOp::NativeBlock)) {
		// rec_func_jit records through a returning Lua callee, not through
		// an already compiled loop. No bytecode or entry cell is unpatched.
		using Link = NativeTraceLink;
		const auto& target = *page.nativeBlocks->entry(word)->region;
		const auto link = target.traceLink;
		const bool compiledHead = !trace.origin.exit || (!trace.steps.empty()
			&& pc == target.traceStartPc);
		if (compiledHead && (!depth || (link != Link::NotRecorded && link != Link::Return))) {
			trace.stopPc = pc;
			return stop(Link::Root);
		}
		frame.compilationEntry = nativeBlockEndsBlock(row.op, row.b);
	} else if (dispatch == static_cast<u8>(DecodedDispatchOp::Observe)) {
		return stop();
	}
	// The scalar opcode, rather than a two-instruction dispatch fusion,
	// issues each recorded step and performs its usual accounting.
	if (!nativeSourceCanEmit(row)) return stop();

	const u32 pagePc = pc & ~MAPPED_PAGE_BYTE_MASK;
	auto pos = std::ranges::find(trace.pages, pagePc, &NativeTraceRecording::Page::pc);
	if (pos == trace.pages.end()) {
		if (trace.pages.size() == NATIVE_VERSION_REGION_MAX_PAGES) return stop();
		trace.pages.push_back({pagePc, &page, {}, {}});
		pos = trace.pages.end() - 1;
	}
	u16 id = trace.frame;
	const auto parentDepth = id ? trace.frames[id - 1].plan.depth : 0u;
	if (depth > parentDepth) {
		if (depth != parentDepth + 1u || trace.steps.empty() || !trace.lastCall) return stop();
		const auto callPc = trace.steps.back().pc;
		const auto& call = *trace.lastCall;
		const u32 base = (id ? trace.frames[id - 1].plan.base : 0u) + call.a + 1u;
		const auto requested = decodeValueCount(call.c, -1), supplied = decodeValueCount(call.b, -1);
		const ClosureRecord::BindingFlags binding{m_memory.readRamRecordByte(frame.closureAddress() + CLOSURE_BINDING_FLAGS)};
		if (binding.latched() || binding.domain() != trace.image->executionDomainId || supplied < 0 || requested < 0
			|| requested > 1 || pc != version->entry.codeAddress || prototype == trace.prototype
			|| (id && call.a + 1u + supplied > trace.frames[id - 1].plan.target.capacity)) {
			return stop();
		}
		for (u16 f = id; f; f = trace.frames[f - 1].plan.parent)
			if (trace.frames[f - 1].plan.target.prototype == prototype) return stop();
		const auto plan = captureNativeFixedCall(*trace.image, prototype, supplied);
		if (!plan || plan->padded || base > INT16_MAX || plan->capacity > INT16_MAX - base
			|| trace.privateWords == NATIVE_INLINE_REGION_WORDS) return stop();
		trace.frames.push_back({{*plan, callPc, callPc + call.width * INSTRUCTION_BYTES, id, static_cast<u16>(base),
			static_cast<u16>(depth), static_cast<u16>(requested)}, static_cast<u16>(trace.steps.size()), UINT16_MAX});
		if (!trace.functionSlots.empty()) trace.setFunctionRange(base + plan->copied, UINT32_MAX, false);
		if (trace.constantCall || version->nativeClosuresCreated < NATIVE_POLYMORPHIC_CLOSURES) {
			const u32 address = frame.closureAddress();
			m_nativeTraceRoots.intern(trace.constants, m_heap, valueClosure(address));
			trace.frames.back().plan.closure = {address, frame.captureCount()};
		}
		id = static_cast<u16>(trace.frames.size());
	} else {
		if (trace.lastCall) trace.functionSlots.clear(); // A call not entered on this recording.
		while (id && trace.frames[id - 1].plan.depth > depth) id = trace.frames[id - 1].plan.parent;
		if (prototype != (id ? trace.frames[id - 1].plan.target.prototype : trace.prototype)) {
			return stop();
		}
	}
	trace.frame = id;
	if (id) {
		auto& seen = pos->nested[depth - 1];
		if (seen.frame != id) seen = {id, {}};
		if (seen.heads[word]) { trace.stopPc = pc; return stop(); }
		if (trace.privateWords == NATIVE_INLINE_REGION_WORDS) return stop();
		seen.heads.set(word);
		++trace.privateWords;
		auto& f = trace.frames[id - 1];
		const auto index = static_cast<u16>(trace.steps.size());
		if (f.first == UINT16_MAX) f.first = index;
		if (f.last != UINT16_MAX) trace.nextInFrame[f.last] = index;
		f.last = index;
	} else {
		if (pos->heads[word]) {
			trace.stopPc = pc;
			return stop(!trace.origin.exit && pc == trace.rootPc ? NativeTraceLink::Loop : NativeTraceLink::Interpreter);
		}
		pos->heads.set(word);
	}
	trace.nextInFrame.push_back(UINT16_MAX);
	auto& step = trace.steps.emplace_back(NativeTracePoint{pc, id});
	if (row.op == u8(OpCode::GETUP)) {
		const u32 known = id ? trace.frames[id - 1].plan.closure.address : trace.rootClosure.address;
		const auto capture = static_cast<u32>(row.b);
		if ((known || (!id && version->nativeClosuresCreated < NATIVE_POLYMORPHIC_CLOSURES))
			&& capture < frame.captureCount()) {
			const u32 cell = frame.captureAddress(capture);
			const u8 flags = m_memory.readRamRecordByte(cell + UPVALUE_FLAGS);
			if (flags & UPVALUE_IMMUTABLE) {
				const Value value = Upvalue::load(m_memory, cell);
				const auto tag = valueTag(value);
				// rec_upvalue_constify: do not pin a table or thread graph.
				if (tag != ValueTag::Table && tag != ValueTag::Thread) {
					if (!known) {
						trace.rootClosure = {frame.closureAddress(), frame.captureCount()};
						m_nativeTraceRoots.intern(trace.constants, m_heap, valueClosure(trace.rootClosure.address));
					}
					if (valueTagHasGcEdge(tag)) m_nativeTraceRoots.intern(trace.constants, m_heap, value);
					step.observeLiteral(trace.literals, value);
				}
			}
			if (!step.observation && known && !(flags & UPVALUE_OPEN)) {
				trace.closedCells.push_back(cell);
				step.observation = static_cast<u16>(trace.closedCells.size());
			}
		}
	}
	const bool store = row.op == u8(OpCode::SETFIELD);
	if (store || row.op == u8(OpCode::GETFIELD) || row.op == u8(OpCode::SELF)) {
		const Value base = frame.registers.get(store ? row.a : row.b);
		if (valueIsTable(base)) {
			const auto key = asStringId(trace.image->constPool.get(store ? row.b : row.c));
			const TableRecord table(m_heap, valuePayload(base));
			int slot = row.tableCacheSlot();
			if (!isNil(table.getStringKeyCached(key, slot))) {
				trace.hashSlots.push_back({table.hashSlots(), static_cast<u32>(slot)});
				step.observation = static_cast<u16>(trace.hashSlots.size());
			}
		}
	}
	trace.recordFunctionSlots(row, step);
	trace.lastCall = row.op == u8(OpCode::CALL) ? &row : nullptr;
	if (!id && row.op == u8(OpCode::RET)) finishNativeRecording(NativeTraceLink::Return);
	else if (!trace.origin.exit && !id && row.op == u8(OpCode::JMP) && row.bx() == trace.rootPc) finishNativeRecording(NativeTraceLink::Loop);
	else if (row.op == u8(OpCode::HALT) || row.op == u8(OpCode::RFE)) finishNativeRecording();
	return row.op;
}

} // namespace bmsx
