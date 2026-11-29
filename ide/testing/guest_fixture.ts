import { FixtureMachine } from './fixture_machine';
import { stockTables } from '../../toolchain/ts/firmware/stock_tables';
import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';

import { valueNil, valueString, type Value } from '../../machine/ts/machine/cpu/value';
import { inspectInferiorEntry, inferiorCallSlots, StudioInferiorCalls } from '../runtime/inferior_call';
import { buildModuleExportSlotName } from '../../toolchain/ts/lua/module_path';
import { type BuiltTestCartridge } from '../../toolchain/ts/rompack/test_cartridge';

/**
 * Physical admission and compiled fixture calls. The caller owns grants,
 * instrumentation, yielded operations and case/play policy; this owner never
 * creates a test result or chooses the phase after a guest return.
 */
export class GuestFixture extends FixtureMachine {
	public readonly calls: StudioInferiorCalls;
	private awaitingWindow: { method: 'bind' | 'resume' | 'cancel'; args: readonly Value[] } | undefined;
	private returnThread!: number;
	private returnDepth = 0;
	private readonly suiteSlot: string;

	public constructor(runtime: Runtime, program: BuiltTestCartridge, private readonly bindHook: () => void) {
		super(runtime, program);
		this.calls = new StudioInferiorCalls(runtime.machine.cpu);
		this.suiteSlot = buildModuleExportSlotName(program.suite.modulePath, []);
	}
	/** Null binds only the module's shared setup/teardown fixture, not a case body. */
	public bind(caseName: string | null): void {
		if (!this.runtime.admitExternalCpuMutation()) throw new Error('Guest fixture requires a settled CPU and device frontier.');
		const cpu = this.runtime.machine.cpu;
		this.initialized = true;
		// The preloaded suite exports and its literal case keys are already installed.
		this.beginCall('bind', [readStockGlobalValue(cpu.memory, this.stringIndex.find(this.suiteSlot)!), caseName === null ? valueNil() : valueString(this.stringIndex.find(caseName)!)]);
	}

	/** A physical exception returns first; it is never truncated to admit a host call. */
	public advance(args: readonly Value[], cycles: number): boolean {
		const runtime = this.runtime, cpu = runtime.machine.cpu;
		this.lastCallCycles = 0;
		if (runtime.machine.scheduler.acceptedCpuCycles !== 0) return false;
		const before = runtime.machine.scheduler.nowCycles;
		if (runtime.machine.systemController.cpuHeld()) {
			this.advanceHeldCpu(cycles);
			this.lastCallCycles = runtime.machine.scheduler.nowCycles - before;
			return false;
		}
		if (!this.callPending) {
			const exceptionDepth = cpu.readExceptionReturnFrameDepth();
			if (exceptionDepth !== -1) {
				runtime.cpuExecution.runSuspendedUntilDepth(exceptionDepth, cycles, cpu.activeThread.address);
				this.lastCallCycles = runtime.machine.scheduler.nowCycles - before;
				return false;
			}
			if (!runtime.admitExternalCpuMutation()) return false;
			this.beginCall('resume', args);
		}
		runtime.cpuExecution.runSuspendedUntilDepth(this.returnDepth, cycles, this.returnThread);
		this.lastCallCycles = runtime.machine.scheduler.nowCycles - before;
		if (this.awaitingWindow !== undefined) {
			if (!cpu.hasFramesAbove(this.returnThread, this.returnDepth)) {
				const { method, args } = this.awaitingWindow;
				this.awaitingWindow = undefined;
				this.beginCall(method, args, true);
			}
			return false;
		}
		if (!this.calls.atReturn()) return false;
		this.calls.retire();
		this.callPending = false;
		this.bindHook();
		return true;
	}

	/** Quiescing devices need time; a stopped grant never admits a fixture call or runs guest instructions. */
	private advanceHeldCpu(cycles: number): void {
		this.stoppedGrant.cycleBudgetRemaining = cycles;
		this.stoppedGrant.cycleBudgetGranted = cycles;
		this.runtime.cpuExecution.runStoppedCpu(this.stoppedGrant);
	}

	public cancelPhase(phase: string): void {
		if (!this.runtime.admitExternalCpuMutation()) throw new Error('Guest fixture requires a settled CPU and device frontier.');
		this.beginCall('cancel', [valueString(this.stringIndex.find(phase)!)]);
	}

	private beginCall(method: 'bind' | 'resume' | 'cancel', args: readonly Value[], windowRequested = false): void {
		const cpu = this.runtime.machine.cpu;
		// Resolve the current guest module, not closures borrowed from an older heap.
		const execution = this.executionModule();
		this.returnThread = cpu.activeThread.address;
		this.returnDepth = cpu.getFrameDepth();
		const callable = stockTables(cpu.memory).getStringKey(execution, this.stringIndex.find(method)!);
		const entry = inspectInferiorEntry(cpu, callable);
		const end = cpu.activeThread.stackTop + inferiorCallSlots(entry.maxStack, args.length);
		if (!windowRequested && !cpu.activeThread.frameSpaceFits(end)) {
			this.awaitingWindow = { method, args };
			cpu.requestRegisterWindow(end, this.returnDepth + 2);
		} else {
			this.calls.begin(entry, callable, args);
		}
		this.callPending = true;
		this.bindHook();
	}
}
