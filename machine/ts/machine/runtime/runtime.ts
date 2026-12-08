import { EMPTY_CALL_ARGS, type Value } from '../cpu/value';
import type { RuntimeOptions } from './options';
import { FrameLoopState } from './frame/loop';
import { FrameSchedulerState } from '../scheduler/frame';
import { DEVICE_SERVICE_GPU } from '../scheduler/device';
import { TimingState } from './timing/state';
import { VblankState } from './vblank';
import { CpuExecutionState } from './cpu_executor';
import { refreshDeviceTimings } from './timing/config';
import { HZ_SCALE } from '../../spec/bmsx/timing';
import type { GxGpuPcrtcTiming } from '../devices/gx/gpu_pcrtc';
import type { InputControllerInputSource } from '../devices/input/contracts';
import { Machine } from '../machine';
import { Memory } from '../memory/memory';
import { RuntimeHistory } from './history/history';
import type { RuntimeRestoreOrigin } from './save_state';

export class Runtime {
	public readonly timing: TimingState;
	public readonly model: RuntimeOptions['machineModel'];
	public cpuUsageCyclesUsed(): number {
		return this.frameLoop.frameActive ? this.frameLoop.frameState.activeCpuUsedCycles : this.frameScheduler.lastTickCpuUsedCycles;
	}

	public cpuUsageCyclesGranted(): number {
		return this.frameLoop.frameActive
			? this.frameLoop.frameState.cycleBudgetGranted
			: (this.frameScheduler.lastTickSequence === 0 ? this.timing.cycleBudgetPerFrame : this.frameScheduler.lastTickCpuBudgetGranted);
	}

	public pendingCall: 'entry' | null = null;
	public get isDrawPending(): boolean {
		return this.pendingCall === 'entry' || this.machine.scheduler.acceptedCpuCycles !== 0;
	}

	public readonly frameScheduler: FrameSchedulerState;
	public readonly frameLoop: FrameLoopState;
	public readonly vblank: VblankState;
	public readonly cpuExecution: CpuExecutionState;
	public readonly machine: Machine;
	public readonly history: RuntimeHistory;
	/** Host/tooling observers must discard borrowed inspection state after a restore. */
	public onStateRestored: ((origin: RuntimeRestoreOrigin) => void) | null = null;
	public onStateReset: (() => void) | null = null;
	private readonly completionValues: Value[] = [];
	private videoBoundaryWaiters: Set<() => void> | undefined;

	public resetHardwareState(): void {
		this.history.stop();
		this.machine.scheduler.reset();
		this.machine.resetDevices();
		this.vblank.reset();
		refreshDeviceTimings(this, this.machine.scheduler.nowCycles);
		this.machine.runDeviceService(DEVICE_SERVICE_GPU);
		this.applyPublishedGxGpuPcrtcTiming(this.machine.gxGpu.readDeviceOutput().pcrtcTiming);
	}

	public resetForSystemBoot(): void {
		this.frameLoop.resetFrameState();
		this.pendingCall = null;
		this.completionValues.length = 0;
		this.machine.memory.clearIoSlots();
		this.resetHardwareState();
		// History observers reconcile the reviewed heap before its registers are cleared.
		this.machine.cpu.clearExecutionEnvironment();
	}

	public boot(): void {
		this.completionValues.length = 0;
		this.machine.cpu.reset();
		this.machine.cpu.installBootPrimitives();
		this.finishSystemBoot();
	}

	public rebootSystem(): void {
		this.resetForSystemBoot();
		this.machine.cpu.reset();
		this.machine.cpu.installBootPrimitives();
		this.finishSystemBoot();
	}

	public suspendExecution(): void {
		this.pendingCall = null;
		this.frameLoop.abandonFrameState();
		this.frameScheduler.clearQueuedTime();
	}

	private finishSystemBoot(): void {
		this.pendingCall = 'entry';
		this.onStateReset?.();
	}

	/** A host call may not consume clock already owned by scheduled ticks. */
	public admitExternalCpuMutation(): boolean {
		const { scheduler, gxGpu } = this.machine;
		return scheduler.acceptedCpuCycles === 0 && !scheduler.isCpuSliceActive() && !gxGpu.backendServiceBlocksMachine();
	}

	/** UI mutation waits for a completed video tick; explicit published debugger/fault stops are quiescent. */
	public admitVideoBoundaryMutation(stoppedFrame = false): boolean {
		return (!this.frameLoop.frameActive || stoppedFrame) && this.admitExternalCpuMutation();
	}

	public get videoBoundaryPending(): boolean { return this.videoBoundaryWaiters !== undefined && this.videoBoundaryWaiters.size !== 0; }

	/** Wait outside the mutation queue; a published stop cannot finish an unsettled frontier. */
	public async waitForVideoBoundary(signal: AbortSignal, stoppedFrame: () => boolean): Promise<'ready' | 'stopped'> {
		signal.throwIfAborted();
		const stopped = stoppedFrame();
		if (this.admitVideoBoundaryMutation(stopped)) return 'ready';
		if (stopped) return 'stopped';
		const waiters = this.videoBoundaryWaiters ??= new Set();
		let publish!: () => void;
		let abort!: () => void;
		try {
			return await new Promise<'ready' | 'stopped'>((resolve, reject) => {
				publish = () => {
					const stopped = stoppedFrame();
					if (this.admitVideoBoundaryMutation(stopped)) resolve('ready');
					else if (stopped) resolve('stopped');
				};
				abort = () => reject(signal.reason);
				waiters.add(publish);
				signal.addEventListener('abort', abort, { once: true });
			});
		} finally {
			waiters.delete(publish);
			signal.removeEventListener('abort', abort);
		}
	}

	/** Called after scheduled execution and device settlement, never from a guest instruction. */
	public publishCpuBoundary(): void {
		if (this.videoBoundaryWaiters !== undefined) for (const publish of this.videoBoundaryWaiters) publish();
	}

	/** The borrowed result view is invalidated by subsequent CPU execution, call entry, reset, or state restore. */
	public callClosure(fn: number, args: ReadonlyArray<Value> = EMPTY_CALL_ARGS): ReadonlyArray<Value> {
		if (!this.admitExternalCpuMutation()) {
			throw new Error('External Lua closure execution requires a settled CPU and device frontier.');
		}
		const cpu = this.machine.cpu;
		this.history.stop();
		const floor = cpu.activeThread.base;
		this.completionValues.length = 0;
		cpu.beginCompletionCall(fn, args);
		this.cpuExecution.runSuspendedUntilReturn(floor);
		return this.readCompletionValues();
	}

	/** The borrowed result view is invalidated by subsequent result reads. */
	public readCompletionValues(): ReadonlyArray<Value> {
		this.machine.cpu.readCompletionValues(this.completionValues);
		return this.completionValues;
	}

	public completionCallPending(): boolean {
		return this.machine.cpu.completionCallPending();
	}

	public constructor(
		options: RuntimeOptions,
		input: InputControllerInputSource,
	) {
		this.frameScheduler = new FrameSchedulerState(this);
		this.frameLoop = new FrameLoopState(this);
		this.vblank = new VblankState(this);
		this.cpuExecution = new CpuExecutionState(this);
		this.model = options.machineModel;
		this.timing = new TimingState(options.machineModel);
		this.history = new RuntimeHistory(this, input);
		this.machine = new Machine(
			new Memory({
				systemRom: options.systemRomBytes,
				cartridgeSlots: options.cartridgeSlots,
			}, options.machineModel.ramBytes),
			this.history.input,
			options.machineModel,
			options.cpuExecutionBackend,
		);
		this.machine.memory.clearIoSlots();
		this.machine.resetDevices();
		refreshDeviceTimings(this, this.machine.scheduler.currentNowCycles());
		this.machine.runDeviceService(DEVICE_SERVICE_GPU);
		this.applyPublishedGxGpuPcrtcTiming(this.machine.gxGpu.readDeviceOutput().pcrtcTiming);
	}

	public applyPublishedGxGpuPcrtcTiming(pcrtcTiming: GxGpuPcrtcTiming): void {
		const timing = this.timing;
		if (timing.pcrtcRevision === pcrtcTiming.revision
			&& timing.pcrtcRunning === pcrtcTiming.running
			&& timing.ufpsScaled === pcrtcTiming.refreshUfpsScaled
			&& timing.cycleBudgetPerFrame === pcrtcTiming.nextVblankCycleBudget
			&& timing.totalHalfLines === pcrtcTiming.totalHalfLines
			&& timing.activeDisplayHalfLines === pcrtcTiming.activeDisplayHalfLines) {
			return;
		}
		timing.pcrtcRevision = pcrtcTiming.revision;
		timing.pcrtcRunning = pcrtcTiming.running;
		timing.totalHalfLines = pcrtcTiming.totalHalfLines;
		timing.activeDisplayHalfLines = pcrtcTiming.activeDisplayHalfLines;
		if (!pcrtcTiming.running) {
			timing.ufpsScaled = 0;
			timing.ufps = 0;
			timing.frameDurationMs = 0;
			timing.cycleBudgetPerFrame = 0;
			return;
		}
		timing.cycleBudgetPerFrame = pcrtcTiming.nextVblankCycleBudget;
		timing.ufpsScaled = pcrtcTiming.refreshUfpsScaled;
		timing.ufps = pcrtcTiming.refreshUfpsScaled / HZ_SCALE;
		timing.frameDurationMs = pcrtcTiming.frameDurationMs;
	}

}
