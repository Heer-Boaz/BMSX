// Studio is the caller. The target executes its compiled prologue and returns
// with JREG; the stopped-thread debugger owns the return breakpoint, not CP0.
import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import { valuePayload, valueTag, ValueTag, type Value } from '../../machine/ts/machine/cpu/value';
import { GuestCallRegister as R } from '../../toolchain/ts/lua/compiler/call_abi';
import { STOCK_FRAME_OPEN_HEAD } from '../../toolchain/ts/firmware/stock_upvalue';
import { readStockClosureBinding } from '../../toolchain/ts/firmware/stock_closure';
import { BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_MAX_STACK_OFFSET, BLUA32_FUNCTION_RECORD_SIZE } from '../../machine/ts/spec/blua32/image_format';
import { readLE32 } from '../../machine/ts/common/endian';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import type { ExecutionDomainId } from '../../machine/ts/spec/blua32/execution_domain';

const RETURN_BREAKPOINT = 0xfffffffc;
export type InferiorEntry = { functionAddress: number; codeAddress: number; maxStack: number; executionDomainId: ExecutionDomainId };

export function inspectInferiorEntry(cpu: CPU, callable: Value): InferiorEntry {
	const word = valuePayload(callable);
	if (valueTag(callable) === ValueTag.Closure) return readStockClosureBinding(cpu.memory, word);
	if (valueTag(callable) !== ValueTag.CodeFunction) throw new Error('Debugger target is not a function.');
	const functionAddress = word & 0x7fffffff;
	const socket = (word >>> 31) as 0 | 1;
	const view = { bytes: cpu.memory.ramData(), byteOffset: 0, byteLength: 0 };
	if (!cpu.memory.bindRomByteView(functionAddress, BLUA32_FUNCTION_RECORD_SIZE, socket, view))
		throw new Error('Debugger target function is not mounted.');
	return { functionAddress, executionDomainId: functionAddress < CART_ROM_BASE ? -1 : socket,
		codeAddress: readLE32(view.bytes, view.byteOffset + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET),
		maxStack: readLE32(view.bytes, view.byteOffset + BLUA32_FUNCTION_MAX_STACK_OFFSET) };
}

export function inferiorCallSlots(maxStack: number, argc: number): number {
	return R.FirstLocal + argc + Math.max(R.FirstLocal, maxStack);
}

export class StudioInferiorCalls {
	private readonly pending: { thread: number; depth: number; results: boolean }[] = [];
	public readonly values: Value[] = [];
	public constructor(private readonly cpu: CPU) {}
	public get active(): boolean { return this.pending.length !== 0; }
	public owns(thread: number, depth: number): boolean {
		return this.pending.some(call => call.thread === thread && call.depth === depth);
	}

	public begin(entry: InferiorEntry, callable: Value, args: readonly Value[], results = true): void {
		const cpu = this.cpu, thread = cpu.activeThread, base = thread.stackTop;
		const capacity = inferiorCallSlots(entry.maxStack, args.length);
		if (!thread.frameSpaceFits(base + capacity)) throw new Error('Debugger call exceeds the admitted register window.');
		const depth = thread.frameDepth, site = thread.currentFrame!.pc, frame = thread.acquireFrame();
		const parent = R.FirstLocal + args.length;
		frame.initializeControl(entry.functionAddress, entry.codeAddress, site,
			entry.executionDomainId === -1 ? thread.currentFrame!.savedExecutionBank : entry.executionDomainId,
			base, capacity);
		cpu.memory.writeRamRecordWord(frame.controlOffset + STOCK_FRAME_OPEN_HEAD, 0);
		frame.registers.clear(parent + R.FirstLocal);
		frame.registers.setInteger(R.OutgoingWork, parent);
		for (let i = 0; i < args.length; ++i) frame.registers.set(R.FirstLocal + i, args[i]);
		frame.setRegisterBase(parent, capacity);
		frame.registers.setInteger(R.Link, RETURN_BREAKPOINT);
		frame.registers.setInteger(R.Count, args.length);
		frame.registers.setInteger(R.First, R.FirstLocal);
		frame.registers.setInteger(R.ParentBase, 0);
		frame.registers.set(R.Closure, callable);
		thread.stackTop = base + capacity;
		thread.enterFrame(frame);
		cpu.bindPhysicalFrames(thread);
		this.pending.push({ thread: thread.address, depth, results });
	}
	public atReturn(pc?: number): boolean {
		if (!this.active || (pc !== undefined && pc !== RETURN_BREAKPOINT)) return false;
		const frame = this.cpu.activeThread.currentFrame;
		if (frame === null || frame.pc !== RETURN_BREAKPOINT) return false;
		return this.owns(frame.thread.address, frame.thread.frameDepth - 1);
	}
	public retire(): void {
		if (!this.atReturn()) return;
		const thread = this.cpu.activeThread, frame = thread.currentFrame!;
		const index = this.pending.findIndex(call => call.thread === thread.address && call.depth === thread.frameDepth - 1);
		this.values.length = 0;
		if (this.pending[index].results) {
			const first = frame.stackBase + frame.registers.getPayload(R.First), count = frame.registers.getPayload(R.Count);
			for (let i = 0; i < count; ++i) this.values.push(thread.stackRegisters.get(first + i));
		}
		this.pending.splice(index, 1);
		thread.leaveFrame();
	}
	public discardFrom(thread: number, depth: number): void {
		for (let i = this.pending.length - 1; i >= 0; --i)
			if (this.pending[i].thread === thread && this.pending[i].depth >= depth) this.pending.splice(i, 1);
	}
	public clear(): void { this.pending.length = this.values.length = 0; }
}
