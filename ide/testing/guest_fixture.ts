import { stockTables } from '../../toolchain/ts/firmware/stock_tables';
import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { StockStringIndex } from '../../toolchain/ts/firmware/stock_string_index';

import { valueNil, valueString, type Value, valuePayload } from '../../machine/ts/machine/cpu/value';
import { inspectInferiorEntry, inferiorCallSlots, StudioInferiorCalls } from '../runtime/inferior_call';
import type { FrameState } from '../../machine/ts/machine/runtime/frame/state';
import type { ExecutionDomainId } from '../../machine/ts/spec/blua32/execution_domain';
import { buildModuleExportSlotName } from '../../toolchain/ts/lua/module_path';
import { TEST_EXECUTION_MODULE_PATH, type BuiltTestCartridge } from '../../toolchain/ts/rompack/test_cartridge';

const EXECUTION_SLOT = buildModuleExportSlotName(TEST_EXECUTION_MODULE_PATH, []);

/**
 * Physical admission and compiled fixture calls. The caller owns grants,
 * instrumentation, yielded operations and case/play policy; this owner never
 * creates a test result or chooses the phase after a guest return.
 */
export class GuestFixture {
	public initialized = false;
	public entryReached = false;
	public callPending = false;
	public readonly calls: StudioInferiorCalls;
	private awaitingWindow: { method: 'bind' | 'resume' | 'cancel'; args: readonly Value[] } | undefined;
	public lastCallCycles = 0;
	private returnThread!: number;
	private returnDepth = 0;
	private readonly suiteSlot: string;
	public readonly stringIndex: StockStringIndex;
	private readonly stoppedGrant: FrameState = {
		cycleBudgetRemaining: 0, cycleBudgetGranted: 0,
		cycleCarryGranted: 0, activeCpuUsedCycles: 0,
	};

	public constructor(public readonly runtime: Runtime, public readonly program: BuiltTestCartridge, private readonly bindHook: () => void) {
		this.calls = new StudioInferiorCalls(runtime.machine.cpu);
		this.suiteSlot = buildModuleExportSlotName(program.suite.modulePath, []);
		this.stringIndex = new StockStringIndex(runtime.machine.memory);
	}

	/** Composed into the target owner's hook, never installed over its debugger. */
	public observeInitialization(domain: ExecutionDomainId, pc: number): boolean {
		this.entryReached = domain === 0 && pc === this.program.entryCodeAddress;
		return this.entryReached;
	}

	public advanceInitialization(cycles: number): void {
		if (this.runtime.machine.scheduler.acceptedCpuCycles !== 0) return;
		this.runtime.vblank.beginTick();
		this.stoppedGrant.cycleBudgetRemaining = cycles;
		this.stoppedGrant.cycleBudgetGranted = cycles;
		if (this.runtime.machine.cpu.isHaltedUntilIrq() || this.runtime.machine.systemController.cpuHeld())
			this.runtime.cpuExecution.runStoppedCpu(this.stoppedGrant);
		else this.runtime.cpuExecution.runWithBudget(this.stoppedGrant);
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

	/** The compiled context retains recorder roots across history restore. No phase call or heap scan is needed. */
	public readContext(): number {
		const cpu = this.runtime.machine.cpu;
		const execution = valuePayload(readStockGlobalValue(cpu.memory, this.stringIndex.find(EXECUTION_SLOT)!));
		return valuePayload(stockTables(cpu.memory).getStringKey(execution, this.stringIndex.find('context')!));
	}

	private beginCall(method: 'bind' | 'resume' | 'cancel', args: readonly Value[], windowRequested = false): void {
		const cpu = this.runtime.machine.cpu;
		// Resolve the current guest module, not closures borrowed from an older heap.
		const execution = valuePayload(readStockGlobalValue(cpu.memory, this.stringIndex.find(EXECUTION_SLOT)!));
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
