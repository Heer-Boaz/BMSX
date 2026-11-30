/** Fixed incoming pairs start at FirstLocal in the callee window.
 * The callable occupies two ordinary words. */
export const enum WordCallRegister {
	Link,
	Count,
	ExtraLane,
	Callable,
	CallableTag,
	FrameDelta,
	CallerFunction,
	ExtraCount,
	OutgoingWork, Source, Destination, Remaining, Limit, Index, Word, One,
	FirstLocal,
}

/** A closed direct activation has neither an extra tuple nor an open
 * transfer. Keep its root and unwind fields at the common offsets; only
 * the pair temporary and one conversion word are needed between calls. */
export const closedCallScratch = {
	source: WordCallRegister.ExtraCount,
	word: WordCallRegister.ExtraLane,
	index: WordCallRegister.ExtraCount,
	firstLocal: WordCallRegister.ExtraCount + 2,
} as const;
/** Count and ExtraLane are adjacent and dead after entry normalization
 * when the source never reads argument_count. They can hold the staged
 * callable while the arguments are shuffled; ExtraCount is the conversion
 * word. The saved link, caller record, delta and callable stay untouched. */
export const closedUncountedScratch = {
	source: WordCallRegister.Count, index: WordCallRegister.Count,
	word: WordCallRegister.ExtraCount, firstLocal: WordCallRegister.ExtraCount + 1,
} as const;

/** Without pair staging the conversion word fits the unused ExtraLane. */
export const closedScalarScratch = {
	source: WordCallRegister.Count, index: WordCallRegister.ExtraLane,
	word: WordCallRegister.ExtraLane, firstLocal: WordCallRegister.CallerFunction + 1,
} as const;

export const tupleCallScratch = {
	source: WordCallRegister.Source, word: WordCallRegister.Word,
	index: WordCallRegister.Index, firstLocal: WordCallRegister.FirstLocal,
} as const;

/** A hardware vector has no incoming software call and no suspended
 * caller. In a fixed-arity body only the pair temporary and conversion
 * word precede its homes; child windows still carry the ordinary ABI. */
export const hardwareCallScratch = { source: 0, index: 0, word: 2, firstLocal: 3 } as const;
