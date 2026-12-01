/** A page is presentation state, never a guest value or a managed object identity. */
export const RUNTIME_VALUE_PAGE_SIZE = 128;

/** Each expanded level has at most 128 children; a span of one exposes actual fields. */
export function runtimeValuePageSpan(length: number): number {
	let span = 1;
	while (Math.ceil(length / span) > RUNTIME_VALUE_PAGE_SIZE) span *= RUNTIME_VALUE_PAGE_SIZE;
	return span;
}

/** Ranges count flattened fields, so inline structs never acquire invented array identities. */
export function runtimeValuePageLabel(first: number, last: number): string {
	return `Fields ${first + 1}–${last}`;
}
