export const enum RunResult {
	Halted,
	Yielded,
	ExecutionStopped,
	/** A completion frame returned to a live caller. */
	Returned,
}
