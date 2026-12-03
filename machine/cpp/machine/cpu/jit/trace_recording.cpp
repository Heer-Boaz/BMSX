#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/source_policy.h"
#include "machine/memory/memory.h"
#if defined(BMSX_NATIVE_COMPILER_WORKER)
#include "machine/cpu/jit/worker.h"
#endif

namespace bmsx {

void CPU::submitNativeRecording() {
	auto& trace = m_nativeTrace;
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (!m_nativeCompilerWorker->idle()) return;
#endif
	compileNativeRoot(*trace.image, trace.prototype, *trace.rootPage, trace.rootPc, mappedBusSignalsForCartridgeSlot(trace.slot));
	trace.phase = NativeTraceRecording::Idle;
}

void CPU::finishNativeRecording(NativeTraceLink link) {
	auto& trace = m_nativeTrace;
	if (trace.steps.empty()) { trace.phase = NativeTraceRecording::Idle; return; }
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
	const auto* version = trace.image->romFunctions.find(prototype);
	if (trace.image != frame.executionImage || trace.thread != m_activeThread->address
		|| trace.slot != m_memory.cartridgeController().selectedSlot(m_executionBusSignals)
		|| depth > NATIVE_INLINE_DEPTH || !version || !version->contains(pc) || page.mapping.writeWatch.groups
		|| trace.steps.size() == NATIVE_REGION_MAX_INSTRUCTIONS) {
		finishNativeRecording();
		return dispatch;
	}
	if (dispatch == static_cast<u8>(DecodedDispatchOp::NativeBlock)) {
		// rec_func_jit records through a returning Lua callee, not through
		// an already compiled loop. No bytecode or entry cell is unpatched.
		using Link = NativeTraceLink;
		const auto link = page.nativeBlocks->entry(word)->region->traceLink;
		if (!depth || (link != Link::NotRecorded && link != Link::Return)) {
			finishNativeRecording();
			return dispatch;
		}
		frame.compilationEntry = nativeBlockEndsBlock(row.op, row.b);
	} else if (dispatch == static_cast<u8>(DecodedDispatchOp::Observe)) {
		finishNativeRecording();
		return dispatch;
	}
	// The scalar opcode, rather than a two-instruction dispatch fusion,
	// issues each recorded step and performs its usual accounting.
	if (!nativeSourceCanEmit(row)) { finishNativeRecording(); return dispatch; }

	const u32 pagePc = pc & ~MAPPED_PAGE_BYTE_MASK;
	auto pos = std::ranges::find(trace.pages, pagePc, &NativeTraceRecording::Page::pc);
	if (pos == trace.pages.end()) {
		if (trace.pages.size() == NATIVE_VERSION_REGION_MAX_PAGES) { finishNativeRecording(); return dispatch; }
		trace.pages.push_back({pagePc, &page, {}, {}});
		pos = trace.pages.end() - 1;
	}
	u16 id = trace.frame;
	const auto parentDepth = id ? trace.frames[id - 1].plan.depth : 0u;
	if (depth > parentDepth) {
		if (depth != parentDepth + 1u || trace.steps.empty() || !trace.lastCall) { finishNativeRecording(); return dispatch; }
		const auto callPc = trace.steps.back().pc;
		const auto& call = *trace.lastCall;
		const u32 base = (id ? trace.frames[id - 1].plan.base : 0u) + call.a + 1u;
		const auto requested = decodeValueCount(call.c, -1), supplied = decodeValueCount(call.b, -1);
		const ClosureRecord::BindingFlags binding{m_memory.readRamRecordByte(frame.closureAddress() + CLOSURE_BINDING_FLAGS)};
		if (binding.latched() || binding.domain() != trace.image->executionDomainId || supplied < 0 || requested < 0
			|| requested > 1 || pc != version->entry.codeAddress || prototype == trace.prototype
			|| (id && call.a + 1u + supplied > trace.frames[id - 1].plan.target.capacity)) {
			finishNativeRecording(); return dispatch;
		}
		for (u16 f = id; f; f = trace.frames[f - 1].plan.parent)
			if (trace.frames[f - 1].plan.target.prototype == prototype) { finishNativeRecording(); return dispatch; }
		const auto plan = captureNativeFixedCall(*trace.image, prototype, supplied);
		if (!plan || plan->padded || base > INT16_MAX || plan->capacity > INT16_MAX - base
			|| trace.privateWords == NATIVE_INLINE_REGION_WORDS) { finishNativeRecording(); return dispatch; }
		trace.frames.push_back({{*plan, callPc, callPc + call.width * INSTRUCTION_BYTES, id, static_cast<u16>(base),
			static_cast<u16>(depth), static_cast<u16>(requested)}, static_cast<u16>(trace.steps.size()), UINT16_MAX});
		id = static_cast<u16>(trace.frames.size());
	} else {
		while (id && trace.frames[id - 1].plan.depth > depth) id = trace.frames[id - 1].plan.parent;
		if (prototype != (id ? trace.frames[id - 1].plan.target.prototype : trace.prototype)) {
			finishNativeRecording(); return dispatch;
		}
	}
	trace.frame = id;
	if (id) {
		auto& seen = pos->nested[depth - 1];
		if (seen.frame != id) seen = {id, {}};
		if (seen.heads[word] || trace.privateWords == NATIVE_INLINE_REGION_WORDS) { finishNativeRecording(); return dispatch; }
		seen.heads.set(word);
		++trace.privateWords;
		auto& f = trace.frames[id - 1];
		const auto index = static_cast<u16>(trace.steps.size());
		if (f.last != UINT16_MAX) trace.nextInFrame[f.last] = index;
		f.last = index;
	} else {
		if (pos->heads[word]) { finishNativeRecording(pc == trace.rootPc ? NativeTraceLink::Loop : NativeTraceLink::Interpreter); return dispatch; }
		pos->heads.set(word);
	}
	trace.nextInFrame.push_back(UINT16_MAX);
	trace.steps.push_back({pc, id});
	trace.lastCall = row.op == u8(OpCode::CALL) ? &row : nullptr;
	if (!id && row.op == u8(OpCode::RET)) finishNativeRecording(NativeTraceLink::Return);
	else if (!id && row.op == u8(OpCode::JMP) && row.bx() == trace.rootPc) finishNativeRecording(NativeTraceLink::Loop);
	else if (row.op == u8(OpCode::HALT) || row.op == u8(OpCode::RFE)) finishNativeRecording();
	return row.op;
}

} // namespace bmsx
