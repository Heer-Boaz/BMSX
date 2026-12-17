import { LUA_FAULT_REASON_CALL_NON_FUNCTION } from '../../../spec/blua32/cop0';
import { Bc, VARG_COUNT } from '../../../spec/blua32/bytecode';
import { INSTRUCTION_BYTES, instructionA, instructionB, instructionOp } from '../../../spec/blua32/instruction_format';
import { decodeValueCount } from '../../../spec/blua32/opcode';
import { ValueTag, valueTagIsLuaFunction } from '../../../spec/blua32/value';
import type { CPU } from '../cpu';
import { LuaExecutionError } from '../errors';
import { FRAME_MARK, FRAME_TYPE_MASK, frameFunctionTag, type CallFrame } from '../frames/call_state';
import { functionPc, protoFrameSize } from '../frames/closure';

// `word` is a CALL, CALLM, CALLT, CALLMT or ITERN with `argCount` arguments above A. A builtin's
// frame is entered and runs at the loop's next admission (CPU.settle; C++ CPU::executeCall).
export function executeCall(cpu: CPU, frame: CallFrame, word: number, argCount: number): void {
	const registers = frame.registers, a = instructionA(word);
	const tail = instructionOp(word) === Bc.CALLT || instructionOp(word) === Bc.CALLMT;
	const tag = registers.getTag(a), payload = registers.getPayload(a);
	if (valueTagIsLuaFunction(tag)) { cpu.pushFrame(frame, payload, a + 1, argCount, tail); return; }
	if (tag !== ValueTag.BuiltinFunction) throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
	// vm_arm.dasc ins_call into a fast function: it gets its frame as any callee.
	const thread = frame.thread;
	let slot = frame.stackBase + a;
	if (tail) {
		const real = frame.stackBase - frame.varargDistance - 1;
		frame.replaceTailFrame(real + 1, slot + 1, argCount, payload);
		slot = real;
	} else registers.setEncoded(a, (FRAME_MARK | frame.pc) >>> 0, payload);
	thread.enterBuiltin(slot, argCount);
}

// The interpreter's Lua-to-Lua call and return, as LuaJIT's BC_CALL with BC_FUNCF and BC_RET
// (vm_arm.dasc). BC_CALL checks the callee's tag, stores the caller's PC in the frame slot and
// continues at LFUNC->pc; BC_FUNCF checks maxstack and nils the missing parameters; BC_RET tests
// the link's type bits, copies the results and takes the caller's base from the CALL word's A.
// None of them calls the runtime. Return 0 for the general executeCall/executeReturn paths.

// ins_call: link the frame and make the `nargs` arguments the window; the callee's bc[0]
// completes the entry. Returns LFUNC->pc. A real CALL link is never zero; CALLT inherits its
// frame's link.
export function enterLuaCall(cpu: CPU, frame: CallFrame, a: number, nargs: number, link: number): number {
	const registers = frame.registers, tag = registers.getTag(a);
	if (!valueTagIsLuaFunction(tag)) return 0;
	const payload = registers.getPayload(a);
	const thread = frame.thread, slots = thread.stackRegisters, source = frame.stackBase + a + 1;
	const argumentBase = link ? source : frame.stackBase - frame.varargDistance;
	if (link) registers.setEncoded(a, link, payload);
	else frame.replaceTailFrame(argumentBase, source, nargs, payload);
	frame.stackBase = argumentBase;
	registers.rebase(slots, argumentBase, nargs);
	return functionPc(cpu.memory, tag, payload);
}

// The result replaces the real link. Until admission succeeds, the window still names the
// callee, so a special return can publish it for the runtime. Returns the caller's resume pc.
export function leaveLuaCall(cpu: CPU, frame: CallFrame, a: number, count: number): number {
	const registers = frame.registers, thread = frame.thread, slots = thread.stackRegisters;
	const distance = frame.varargDistance, slot = frame.stackBase - 1 - distance, link = slots.getTag(slot);
	if ((link & FRAME_TYPE_MASK) !== 0) return 0;
	const memory = cpu.memory, resume = link & ~FRAME_MARK;
	const site = memory.guestWords[(resume - INSTRUCTION_BYTES) >>> 2];
	const receiver = instructionA(site), base = slot - receiver;
	const payload = slots.getPayload(base - 1);
	const frameSize = protoFrameSize(memory.guestBytes, functionPc(memory, frameFunctionTag(payload), payload));
	const wanted = instructionB(site);
	let placed = wanted - 1;
	// The CALL selects the results. A discard reads no source at all. One fixed result
	// replaces the link directly.
	if (count === 1 && wanted === 2) {
		if (receiver >= frameSize) return 0;
		slots.copySlotFrom(registers, slot, a);
	} else if (wanted !== 1) {
		if (wanted === 0) placed = count;
		const copied = Math.min(count, placed);
		if (a + copied > registers.capacity() || receiver + placed > frameSize) return 0;
		registers.copyRangeTo(slots, slot, a, copied, placed - copied);
		if (wanted === 0) thread.multres = placed;
	}
	frame.stackBase = base;
	registers.rebase(slots, base, frameSize);
	return resume;
}

/** LuaJIT's BC_RET (vm_arm.dasc) reads the frame link once and takes the ordinary Lua-to-Lua
 * return inline (leaveLuaCall). Every other link leaves through the one return path (C++
 * CPU::executeReturn). */
export function executeReturn(cpu: CPU, frame: CallFrame, a: number, count: number): void {
	const slot = frame.stackBase - 1 - frame.varargDistance;
	cpu.returnValues(frame.thread.stackRegisters.getTag(slot), slot, frame.stackBase + a, count);
}

// LuaJIT's BC_VARG A,B,C: B is the result count + 1 (0: all, into MULTRES), C is numparams. The
// extras start numparams above the real frame slot, which the Varg distance below the window
// locates.
export function executeVararg(cpu: CPU, frame: CallFrame, a: number, operand: number, numParams: number): void {
	const distance = frame.varargDistance, available = Math.max(distance - 1 - numParams, 0);
	if (operand === VARG_COUNT) {
		frame.registers.setInteger(a, available);
		return;
	}
	const count = decodeValueCount(operand, available);
	if (count !== 0) {
		const registers = cpu.ensureRegisterCapacity(frame, a + count - 1);
		const copied = Math.min(count, available);
		frame.thread.stackRegisters.copyRangeTo(registers, a, frame.stackBase - distance + numParams, copied, count - copied);
	}
	// An open VARG is a MULTRES producer (call_state.ts MULTRES).
	if (operand === 0) frame.multres = count;
}
