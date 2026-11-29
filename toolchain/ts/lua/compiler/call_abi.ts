// BLua software convention for indirect entries. The tuple is a range of
// slots in the backing register file, independent of the current window base.
// On entry it describes caller-owned arguments. On return it describes results.
export const enum GuestCallRegister {
	Link,
	Count,
	First,
	Closure,
	ParentBase,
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
