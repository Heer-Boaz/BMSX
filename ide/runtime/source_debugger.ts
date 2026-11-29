import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import { walkSoftwareStack } from './stack_trace';
import { SYSTEM_ROM_SIZE } from '../../machine/ts/spec/bmsx/memory_map';
import { STOCK_CURRENT_THREAD_ADDRESS, StockThreadField, ThreadStatus } from '../../toolchain/ts/firmware/stock_thread';
import type { Blua32InstalledMedia } from './sources';
import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import { ALL_EXECUTION_DOMAINS_MASK, executionDomainBit, type ExecutionDomainId, type ExecutionDomainMask } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import type { SourceLocationPcs } from './source_breakpoints';

export const enum RuntimeDebuggerResumeMode { Continue, StepInto, StepOver, StepOut }
export const SOURCE_EXECUTION_MODES = { continue: RuntimeDebuggerResumeMode.Continue, into: RuntimeDebuggerResumeMode.StepInto,
	over: RuntimeDebuggerResumeMode.StepOver, out: RuntimeDebuggerResumeMode.StepOut };
export type SourceExecutionMode = keyof typeof SOURCE_EXECUTION_MODES;
export const enum RuntimeDebuggerStopReason { Breakpoint, Step }
/** A source stop retained while a completion call owns execution above it. */
export type RuntimeDebuggerSourceStop = {
	readonly id: number;
	readonly thread: number;
	readonly depth: number;
	readonly media: Blua32InstalledMedia;
	readonly domain: ExecutionDomainId;
	readonly pc: number;
	readonly inlineDepth: number;
	readonly reason: RuntimeDebuggerStopReason;
};
type Suppression = { thread: number; depth: number; basis: number; pc: number; domain: ExecutionDomainId; exception: boolean };

/** Physical source stops. Composition owns hook installation, scheduling and suspension lifetime. */
export class SourceDebugger {
	public stop: RuntimeDebuggerSourceStop | undefined;
	// Host suspension identities are never recycled, including after machine reset.
	private stopSerial = 0;
	private retiredStopId = 0;
	private mode = RuntimeDebuggerResumeMode.Continue;
	public stepThread: number | undefined;
	private readonly visitedFrames = new Set<number>();
	private stepDepth = 0;
	private stepException = false;
	private stepInlineDepth = 0;
	private stepMedia: Blua32InstalledMedia | undefined;
	private readonly stepPcs = [new Map<number, number>(), new Map<number, number>(), new Map<number, number>()];
	private readonly suppression: Suppression[] = [];
	private notifiedStop: RuntimeDebuggerSourceStop | undefined;
	private readonly stopListeners = new Set<(stop: RuntimeDebuggerSourceStop | undefined) => void>();

	public constructor(private readonly cpu: CPU, private media: Blua32InstalledMedia,
		private breakpoints: SourceLocationPcs, private readonly bindingChanged: () => void) {}

	public onDidChangeStop(listener: (stop: RuntimeDebuggerSourceStop | undefined) => void): () => void {
		this.stopListeners.add(listener); return () => this.stopListeners.delete(listener);
	}
	private changed(): void {
		this.bindingChanged();
		if (this.notifiedStop === this.stop) return;
		this.notifiedStop = this.stop;
		for (const listener of this.stopListeners) listener(this.stop);
	}

	public install(media: Blua32InstalledMedia, breakpoints: SourceLocationPcs): void {
		if (this.media !== media) { this.stepMedia = undefined; this.stop = undefined; this.retiredStopId = this.stopSerial; }
		this.media = media; this.breakpoints = breakpoints;
		if (this.stepping) this.prepareSteps();
		this.changed();
	}
	public get stepping(): boolean { return this.mode !== RuntimeDebuggerResumeMode.Continue; }
	public get canStepOut(): boolean {
		return this.stop !== undefined && (this.stop.inlineDepth > 0 || this.stop.depth > 1 || this.cpu.memory.readRamRecordWord(this.stop.thread + StockThreadField.Resumer) !== 0);
	}
	public get stepThreadFinished(): boolean {
		if (this.stepThread === undefined || this.cpu.fixedInterruptActive()) return false;
		const status = this.cpu.memory.readRamRecordWord(this.stepThread + StockThreadField.Status);
		return status === ThreadStatus.Dead || status === ThreadStatus.Failed;
	}
	public get domainMask(): ExecutionDomainMask {
		// Thread return/failure is a step boundary even when its resumer has no symbols.
		if (this.stop !== undefined || this.stepping) return ALL_EXECUTION_DOMAINS_MASK;
		let mask = 0;
		for (let index = 0; index < 3; index++) if (this.breakpoints[index].size !== 0) {
			mask |= executionDomainBit((index - 1) as ExecutionDomainId);
		}
		for (const entry of this.suppression) mask |= executionDomainBit(entry.domain);
		return mask;
	}

	/** Instrumented path only. Misses allocate nothing; a real hit owns one stop record. */
	public shouldStop(domain: ExecutionDomainId, pc: number, honorStops = true): boolean {
		if (this.stop !== undefined) return true;
		const index = domain + 1;
		const breakpoint = honorStops ? this.breakpoints[index].get(pc) : undefined;
		const point = honorStops && this.stepping && this.stepException === this.cpu.fixedInterruptActive() ? this.stepPcs[index].get(pc) : undefined;
		if (!this.suppression.length && breakpoint === undefined && point === undefined) return false;
		const thread = this.cpu.memory.readRamRecordWord(STOCK_CURRENT_THREAD_ADDRESS);
		for (let index = this.suppression.length - 1; index >= 0; index--) {
			const entry = this.suppression[index];
			if (entry.thread !== thread || entry.domain !== domain || entry.basis !== this.cpu.registerBase || entry.pc !== pc || entry.exception !== this.cpu.fixedInterruptActive()) continue;
			this.suppression.copyWithin(index, index + 1); this.suppression.length--;
			this.changed(); return false;
		}
		if (breakpoint === undefined && (point === undefined || this.stepThread !== thread)) return false;
		const depth = this.softwareDepth();
		let inlineDepth: number | undefined;
		let reason = RuntimeDebuggerStopReason.Breakpoint;
		if (this.stepping && this.stepThread === thread) {
			if (point !== undefined && (this.mode === RuntimeDebuggerResumeMode.StepInto || depth < this.stepDepth
				|| depth === this.stepDepth && (this.mode === RuntimeDebuggerResumeMode.StepOver ? point <= this.stepInlineDepth : point < this.stepInlineDepth))) {
				inlineDepth = point; reason = RuntimeDebuggerStopReason.Step;
			}
		}
		// A selected-thread step never suppresses a breakpoint in another thread or domain.
		if (inlineDepth === undefined) inlineDepth = breakpoint;
		if (inlineDepth === undefined) return false;
		this.stop = { id: ++this.stopSerial, thread, depth, media: this.media, domain, pc, inlineDepth, reason };
		this.mode = RuntimeDebuggerResumeMode.Continue; this.stepThread = undefined;
		this.changed();
		return true;
	}

	public resume(mode: RuntimeDebuggerResumeMode): void {
		this.mode = mode;
		this.stepThread = this.stepping ? this.cpu.memory.readRamRecordWord(STOCK_CURRENT_THREAD_ADDRESS) : undefined;
		if (this.stepping) {
			this.stepException = this.cpu.fixedInterruptActive();
			this.stepDepth = this.stop === undefined ? this.softwareDepth() : this.stop.depth; this.stepInlineDepth = this.stop === undefined ? 0 : this.stop.inlineDepth;
			this.prepareSteps();
		}
		if (this.stop !== undefined && (this.stepping || this.breakpoints[this.stop.domain + 1].has(this.stop.pc))) {
			this.suppression.push({ thread: this.stop.thread, depth: this.stop.depth, basis: this.cpu.registerBase, pc: this.stop.pc, domain: this.stop.domain, exception: this.cpu.fixedInterruptActive() });
		}
		this.stop = undefined;
		this.changed();
	}

	/** Unlike Continue, the call will not execute the stopped instruction. */
	public suspendStopForCall(): RuntimeDebuggerSourceStop {
		const stop = this.stop!;
		this.stop = undefined;
		this.interrupt();
		return stop;
	}

	/** The completion boundary has stopped before the retained caller can run. */
	public returnToStop(stop: RuntimeDebuggerSourceStop): boolean {
		if (stop.media !== this.media || stop.id <= this.retiredStopId) return false;
		this.stop = stop;
		this.mode = RuntimeDebuggerResumeMode.Continue; this.stepThread = undefined;
		this.changed();
		return true;
	}
	public interrupt(): void {
		this.mode = RuntimeDebuggerResumeMode.Continue; this.stepThread = undefined; this.changed();
	}
	public reset(): void {
		this.retiredStopId = this.stopSerial;
		this.mode = RuntimeDebuggerResumeMode.Continue; this.stepThread = undefined;
		this.stop = undefined; this.suppression.length = 0;
		this.changed();
	}
	/** Hot Resume has installed new code; suppression must refer to the relocated activation. */
	public resumeAfterRecompile(wasStopped: boolean): void {
		this.retiredStopId = this.stopSerial;
		this.mode = RuntimeDebuggerResumeMode.Continue; this.stepThread = undefined;
		this.stop = undefined;
		// Relocation preserves actual activations. Pending parent suppressions survive nested init calls.
		this.didExecute();
		const pc = this.cpu.pc, domain = pc < SYSTEM_ROM_SIZE ? -1 : this.cpu.activeCartridgeSlot();
		if (wasStopped && this.breakpoints[domain + 1].has(pc)) {
			this.suppression.push({ thread: this.cpu.memory.readRamRecordWord(STOCK_CURRENT_THREAD_ADDRESS), depth: this.softwareDepth(),
				basis: this.cpu.registerBase, pc, domain, exception: this.cpu.fixedInterruptActive() });
		}
		this.changed();
	}
	public discardFrames(thread: number, firstFrame: number): void {
		for (let index = this.suppression.length - 1; index >= 0; index--) {
			const entry = this.suppression[index];
			if (entry.thread === thread && entry.depth > firstFrame) {
				this.suppression.copyWithin(index, index + 1); this.suppression.length--;
			}
		}
		this.changed();
	}
	/** Closed/unwound activations cannot keep the instrumentation port enabled indefinitely. */
	public didExecute(): void {
		let changed = false;
		for (let index = this.suppression.length - 1; index >= 0; index--) {
			const entry = this.suppression[index];
			const status = this.cpu.memory.readRamRecordWord(entry.thread + StockThreadField.Status);
			if (status !== ThreadStatus.Dead && status !== ThreadStatus.Failed) continue;
			this.suppression.copyWithin(index, index + 1); this.suppression.length--; changed = true;
		}
		if (changed) this.changed();
	}
	private softwareDepth(): number {
		return walkSoftwareStack(this.cpu.memory, this.media, this.cpu.activeCartridgeSlot(), this.cpu.pc, this.cpu.backingAddress,
			this.cpu.registerBase + this.cpu.registers.capacity(), this.cpu.registerBase, this.visitedFrames);
	}
	private prepareSteps(): void {
		if (this.stepMedia === this.media) return;
		this.stepMedia = this.media;
		for (let index = 0; index < 3; index++) {
			const target = this.stepPcs[index]; target.clear();
			const image = index === 0 ? this.media.system : this.media.cartridgeSlots[index - 1];
			if (image === null || image.symbols === null) continue;
			for (let fn = 0; fn < image.layout.functions.length; fn++) {
				const address = image.layout.functions[fn].codeAddress;
				for (const point of image.symbols.metadata.statementPointsByFunction[fn]) {
					if (image.sources.has(toLuaModulePath(point.range.path))) target.set(address + point.wordOffset * INSTRUCTION_BYTES, point.inlineCallSites.length);
				}
			}
		}
	}
}
