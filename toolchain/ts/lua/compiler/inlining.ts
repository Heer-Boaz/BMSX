import { MAX_FUNCTION_SLOTS } from '../../../../machine/ts/spec/blua32/instruction_format';
import type { FunctionValueFlowEntry } from '../semantic/value_graph';
import type { InlineCallSite } from './program';
import { inlineCallChainContainsFunction } from './inline_debug';

/** Bound code is shared. Each application has its own argument values and return edges. */
export type InlineCandidate = {
	readonly body: FunctionValueFlowEntry;
	readonly id: string;
	readonly owner: string;
	readonly cost: number;
	readonly ownCost: number;
	readonly slots: number;
};

export type InlineFrame = {
	readonly target: number;
	readonly count: number;
	readonly parameters: readonly number[];
	readonly exits: number[];
	readonly sites: readonly InlineCallSite[];
};

export class InlineBudget {
	private remaining = 256;
	private applications = 64;

	public admit(source: InlineCandidate, caller: string, sites: readonly InlineCallSite[], inLoop: boolean, base: number): boolean {
		if (source.cost > (inLoop ? 96 : 48) || source.cost > this.remaining || this.applications === 0
			|| base + source.slots > MAX_FUNCTION_SLOTS || sites.length >= 8
			|| source.id === caller || inlineCallChainContainsFunction(sites, source.id)) return false;
		// Check the expanded body against both limits, but charge its nested
		// applications when the caller emits them, not twice.
		this.remaining -= source.ownCost;
		this.applications--;
		return true;
	}
}
