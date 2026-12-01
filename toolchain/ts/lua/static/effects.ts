import { Blua32Effect as E } from '../../../../machine/ts/spec/blua32/type_format';

export const sourceEffects: ReadonlyMap<string, E> = new Map([
	['read_heap', E.ReadHeap], ['write_heap', E.WriteHeap], ['alloc', E.Alloc],
	['gc', E.Gc], ['suspend', E.Suspend], ['trap', E.Trap], ['callback', E.Callback],
	['mmio', E.Mmio], ['unsafe', E.Unsafe],
]);

export function expandEffects(mask: number): number {
	if (mask & E.Alloc) mask |= E.ReadHeap | E.WriteHeap | E.Gc | E.Suspend | E.Trap;
	if (mask & E.WriteHeap) mask |= E.ReadHeap;
	return mask;
}

export function effectNames(mask: number): string[] {
	return [...sourceEffects].filter(([, bit]) => (mask & bit) !== 0).map(([name]) => name);
}
