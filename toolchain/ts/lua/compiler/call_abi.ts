/** Fixed incoming pairs start at FirstLocal in the callee window.
 * The callable occupies two ordinary words. */
export const enum WordCallRegister {
	Link,
	Count,
	First,
	Callable,
	CallableTag,
	ParentBase,
	CallerFunction,
	FirstLocal = 8,
}

// The current tuple transport shares the physical header prefix. Count
// and First describe caller-owned arguments on entry and results on return.
export const enum GuestCallRegister {
	Link = WordCallRegister.Link,
	Count = WordCallRegister.Count,
	First = WordCallRegister.First,
	Closure = WordCallRegister.Callable,
	ClosureTag = WordCallRegister.CallableTag,
	ParentBase = WordCallRegister.ParentBase,
	CallerFunction = WordCallRegister.CallerFunction,
	OutgoingWork, // Parent-relative start; not clobbered by tuple transfers.
	Source,
	Destination,
	Remaining,
	Limit,
	Index,
	Word,
	One,
	FirstLocal,
}
