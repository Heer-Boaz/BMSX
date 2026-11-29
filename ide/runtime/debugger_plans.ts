import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import { StudioInferiorCalls } from './inferior_call';
import type {
	ExecutionDomainId,
	ExecutionDomainMask,
} from '../../machine/ts/spec/blua32/execution_domain';

export const enum RuntimeDebuggerPlanResult {
	Active,
	Complete,
}

/** Evaluation can run behind workbench controls; recovery resumes the game. */
export type RuntimeDebuggerExecutionContext = 'game' | 'workbench';

export interface RuntimeDebuggerControlPlan {
	/** Settle physical devices while retaining the CPU stop, including pending IRQ entry. */
	readonly devicesOnly?: boolean;
	/** Internal rendezvous suppress user stops; an interactive evaluation can honor them. */
	readonly honorUserStops: boolean;
	readonly executionDomainMask: ExecutionDomainMask;
	readonly preMaskableInterruptDomainMask: ExecutionDomainMask;
	shouldStop(executionDomainId: ExecutionDomainId, pc: number): boolean;
	willExecute(): void;
	didExecute(): RuntimeDebuggerPlanResult;
	didFault(): RuntimeDebuggerPlanResult;
	discard(): void;
}

export class RuntimeDebuggerPlanManager {
	public readonly calls: StudioInferiorCalls;
	public constructor(cpu: CPU) { this.calls = new StudioInferiorCalls(cpu); }
	private controlPlan: RuntimeDebuggerControlPlan | null = null;
	private controlContext: RuntimeDebuggerExecutionContext = 'game';
	private suspended = false;

	public get activeControlPlan(): RuntimeDebuggerControlPlan | null { return this.controlPlan; }
	public get devicesOnly(): boolean { return this.controlPlan?.devicesOnly === true; }

	public get controlActive(): boolean {
		return this.controlPlan !== null;
	}
	public get honorUserStops(): boolean { return this.controlPlan!.honorUserStops; }

	public get controlSuspended(): boolean { return this.controlActive && this.suspended; }
	public get controlExecutionRequested(): boolean { return this.controlActive && !this.suspended; }
	public get workbenchControlActive(): boolean { return this.controlActive && this.controlContext === 'workbench'; }
	public get workbenchExecutionRequested(): boolean { return this.workbenchControlActive && !this.suspended; }

	/** Suspension retains the call stack and all mutations; it does not cancel/unwind. */
	public setControlSuspended(suspended: boolean): void { this.suspended = suspended; }

	/** Tool-driven execution is not a replayable interval of ordinary guest input. */
	public get mutationActive(): boolean {
		return this.controlPlan !== null;
	}

	public get executionDomainMask(): ExecutionDomainMask {
		return this.controlPlan === null ? 0 : this.controlPlan.executionDomainMask;
	}

	public get preMaskableInterruptDomainMask(): ExecutionDomainMask {
		return this.controlPlan === null ? 0 : this.controlPlan.preMaskableInterruptDomainMask;
	}

	public pushControlPlan(plan: RuntimeDebuggerControlPlan, context: RuntimeDebuggerExecutionContext = 'game'): void {
		if (this.controlPlan !== null) {
			this.controlPlan.discard();
		}
		this.controlPlan = plan;
		this.controlContext = context;
		this.suspended = false;
	}

	public shouldStop(executionDomainId: ExecutionDomainId, pc: number): boolean {
		return this.suspended || this.controlPlan!.shouldStop(executionDomainId, pc);
	}

	public willExecute(): boolean {
		const executionDomainMask = this.executionDomainMask;
		const preMaskableInterruptDomainMask = this.preMaskableInterruptDomainMask;
		this.controlPlan!.willExecute();
		return executionDomainMask !== this.executionDomainMask
			|| preMaskableInterruptDomainMask !== this.preMaskableInterruptDomainMask;
	}

	public didExecute(): boolean {
		this.calls.retire();
		const executionDomainMask = this.executionDomainMask;
		const preMaskableInterruptDomainMask = this.preMaskableInterruptDomainMask;
		if (this.controlPlan!.didExecute() === RuntimeDebuggerPlanResult.Complete) {
			this.controlPlan = null;
			return true;
		}
		return executionDomainMask !== this.executionDomainMask
			|| preMaskableInterruptDomainMask !== this.preMaskableInterruptDomainMask;
	}

	public didFault(): boolean {
		const executionDomainMask = this.executionDomainMask;
		const preMaskableInterruptDomainMask = this.preMaskableInterruptDomainMask;
		if (this.controlPlan!.didFault() === RuntimeDebuggerPlanResult.Complete) {
			this.controlPlan = null;
			return true;
		}
		this.suspended = true;
		return executionDomainMask !== this.executionDomainMask
			|| preMaskableInterruptDomainMask !== this.preMaskableInterruptDomainMask;
	}

	public discardAll(): void {
		this.calls.clear();
		if (this.controlPlan !== null) {
			this.controlPlan.discard();
			this.controlPlan = null;
		}
	}
}
