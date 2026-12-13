import { type Value, valuePayload } from '../../machine/ts/spec/blua32/value';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';

import { valueNil, valueString } from '../../machine/ts/machine/cpu/values/value';
import { GuestAdvance, advanceGuest, createGuestGrant } from '../runtime/guest_advance';
import type { FrameState } from '../../machine/ts/machine/runtime/frame/state';
import type { ExecutionDomainId } from '../../machine/ts/spec/blua32/execution_domain';
import { buildModuleSlotName } from '../../toolchain/ts/lua/module_path';
import { TEST_EXECUTION_MODULE_PATH, type BuiltTestCartridge } from '../../toolchain/ts/rompack/test_cartridge';

const EXECUTION_SLOT = buildModuleSlotName(TEST_EXECUTION_MODULE_PATH);

/**
 * Physical admission and compiled fixture calls. The caller owns grants,
 * instrumentation, yielded operations and case/play policy; this owner never
 * creates a test result or chooses the phase after a guest return.
 */
export class GuestFixture {
	public initialized = false;
	public entryReached = false;
	public callPending = false;
	public lastCallCycles = 0;
	private exceptionThread = 0;
	private exceptionDepth = -1;
	private readonly suiteSlot: string;
	private readonly stoppedGrant: FrameState = createGuestGrant();
	private readonly runGrant: FrameState = createGuestGrant();

	public constructor(public readonly runtime: Runtime, public readonly program: BuiltTestCartridge,
		private readonly bindingChanged: () => void) {
		this.suiteSlot = buildModuleSlotName(program.suite.modulePath);
	}

	/** Composed into the target owner's hook, never installed over its debugger. */
	public observeInitialization(domain: ExecutionDomainId, pc: number): boolean {
		const cpu = this.runtime.machine.cpu;
		this.entryReached = domain === 0 && cpu.activeThread === cpu.rootThread && pc === this.program.entryCodeAddress;
		return this.entryReached;
	}

	public advanceInitialization(cycles: number): void {
		if (this.runtime.machine.scheduler.acceptedCpuCycles !== 0) return;
		if (this.runtime.machine.systemController.cpuHeld()) {
			this.advanceHeldCpu(cycles);
			return;
		}
		advanceGuest(this.runtime, this.runGrant, cycles);
	}

	/** Null binds only the module's shared setup/teardown fixture, not a case body. */
	public bind(caseName: string | null): void {
		if (!this.runtime.admitExternalCpuMutation()) throw new Error('Guest fixture requires a settled CPU and device frontier.');
		const cpu = this.runtime.machine.cpu, pool = cpu.stringPool;
		this.initialized = true;
		this.beginCall('bind', [cpu.getGlobalByKey(pool.intern(this.suiteSlot)), caseName === null ? valueNil() : valueString(pool.intern(caseName))]);
	}

	public get observingException(): boolean { return this.exceptionDepth !== -1; }

	public atExceptionReturn(): boolean {
		return this.observingException && this.runtime.machine.cpu.readThreadFrameDepth(this.exceptionThread) <= this.exceptionDepth;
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
				// IRQ returns are not host completion frames. Observe the interrupted
				// thread before it executes ordinary game code on the fixture grant.
				this.exceptionThread = cpu.activeThread.address;
				this.exceptionDepth = exceptionDepth;
				this.bindingChanged();
				advanceGuest(runtime, this.runGrant, cycles);
				this.exceptionDepth = -1;
				this.bindingChanged();
				this.lastCallCycles = runtime.machine.scheduler.nowCycles - before;
				return false;
			}
			if (!runtime.admitExternalCpuMutation()) return false;
			this.beginCall('resume', args);
		}
		const status = advanceGuest(runtime, this.runGrant, cycles);
		this.lastCallCycles = runtime.machine.scheduler.nowCycles - before;
		if (status !== GuestAdvance.Returned) return false;
		this.callPending = false;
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
		this.beginCall('cancel', [valueString(this.runtime.machine.cpu.stringPool.intern(phase))]);
	}

	/** The compiled context retains recorder roots across history restore. No phase call or heap scan is needed. */
	public readContext(): number {
		const cpu = this.runtime.machine.cpu, pool = cpu.stringPool;
		const execution = valuePayload(cpu.getGlobalByKey(pool.find(EXECUTION_SLOT)!));
		return valuePayload(cpu.gc.tables.getStringKey(execution, pool.find('context')!));
	}

	private beginCall(method: 'bind' | 'resume' | 'cancel', args: readonly Value[]): void {
		const cpu = this.runtime.machine.cpu, pool = cpu.stringPool;
		// Resolve the current guest module, not closures borrowed from an older heap.
		const execution = valuePayload(cpu.getGlobalByKey(pool.intern(EXECUTION_SLOT)));
		cpu.beginCompletionCall(cpu.gc.tables.getStringKey(execution, pool.intern(method)), args);
		this.callPending = true;
	}
}
