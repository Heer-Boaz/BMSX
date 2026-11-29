export type FrameState = {
	cycleBudgetRemaining: number;
	cycleBudgetGranted: number;
	cycleCarryGranted: number;
	activeCpuUsedCycles: number;
};

export const enum InstructionStepResult {
	Blocked,
	Advanced,
	Executed,
	ExecutionStopped,
}
