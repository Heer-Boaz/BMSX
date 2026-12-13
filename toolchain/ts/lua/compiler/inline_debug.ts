import { sourceRangesEqual, type SourceRange } from '../source_range';
import type { InlineCallSite } from './program';

export const ROOT_INLINE_CALL_SITES: ReadonlyArray<InlineCallSite> = [];

type InlineLocalContext = {
	inlineCallSites: ReadonlyArray<InlineCallSite>;
};

const inlineCallSitesEqual = (left: InlineCallSite, right: InlineCallSite): boolean =>
	left.calleeFunctionId === right.calleeFunctionId
	&& sourceRangesEqual(left.callRange, right.callRange);

export function inlineCallChainContainsFunction(
	inlineCallSites: ReadonlyArray<InlineCallSite>,
	functionId: string,
): boolean {
	for (let index = 0; index < inlineCallSites.length; index += 1) {
		if (inlineCallSites[index].calleeFunctionId === functionId) {
			return true;
		}
	}
	return false;
}

/** Whether `chain` begins with the call sites of `prefix`. */
export function inlineCallSiteChainStartsWith(
	chain: ReadonlyArray<InlineCallSite>,
	prefix: ReadonlyArray<InlineCallSite>,
): boolean {
	if (prefix.length > chain.length) return false;
	for (let index = 0; index < prefix.length; index += 1) {
		if (!inlineCallSitesEqual(chain[index], prefix[index])) {
			return false;
		}
	}
	return true;
}

export function resolveInlineLocalContextRange(
	local: InlineLocalContext,
	currentRange: SourceRange,
	currentInlineCallSites: ReadonlyArray<InlineCallSite>,
): SourceRange | null {
	const localInlineCallSites = local.inlineCallSites;
	if (!inlineCallSiteChainStartsWith(currentInlineCallSites, localInlineCallSites)) {
		return null;
	}
	return localInlineCallSites.length === currentInlineCallSites.length
		? currentRange
		: currentInlineCallSites[localInlineCallSites.length].callRange;
}

export function inlineCallSiteChainsEqual(
	left: ReadonlyArray<InlineCallSite>,
	right: ReadonlyArray<InlineCallSite>,
): boolean {
	return left.length === right.length && inlineCallSiteChainStartsWith(left, right);
}
