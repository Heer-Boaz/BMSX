import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { inlineCallSiteChainsEqual } from '../../toolchain/ts/lua/compiler/inline_debug';
import type { InlineCallSite } from '../../toolchain/ts/lua/compiler/program';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import type { Blua32ToolingImage } from '../../toolchain/ts/rompack/blua32_media';
import { blua32DebugValueAtPc } from '../../toolchain/ts/rompack/blua32_symbols';
import type { Blua32DebugValueLocation } from '../../machine/ts/spec/blua32/debug_value';
import { typedDebugValueLocation } from './debug_values';

export type FunctionProbe = { readonly pc: number; readonly locations: readonly Blua32DebugValueLocation[] };
export type FunctionProbeBinding =
	| { readonly status: 'bound'; readonly points: readonly FunctionProbe[] }
	| { readonly status: 'symbols-unavailable' | 'function-unavailable' | 'ambiguous-function' | 'arguments-unavailable' };

/** Bind formal argument positions once per installed image, never parameter spellings.
 * The hook only indexes PCs and reads compiler-owned physical locations. */
export function bindFunctionProbe(image: Blua32ToolingImage, modulePath: string, name: string, arguments_: readonly number[]): FunctionProbeBinding {
	if (image.symbols === null) return { status: 'symbols-unavailable' };
	const metadata = image.symbols.metadata;
	const functions: number[] = [];
	for (let i = 0; i < metadata.functionIds.length; i++) {
		const definition = metadata.functionDefinitions[i];
		if (definition !== null && toLuaModulePath(definition.path) === modulePath && metadata.functionDisplayNames[i] === name) functions.push(i);
	}
	if (functions.length === 0) return { status: 'function-unavailable' };
	if (functions.length !== 1) return { status: 'ambiguous-function' };
	const target = functions[0], id = metadata.functionIds[target], points: FunctionProbe[] = [];
	for (let fn = 0; fn < metadata.functionIds.length; fn++) {
		const seen: (readonly InlineCallSite[])[] = [];
		const address = image.layout.functions[fn].codeAddress;
		for (const point of metadata.statementPointsByFunction[fn]) {
			const chain = point.inlineCallSites;
			if ((chain.length === 0 ? metadata.functionIds[fn] : chain[chain.length - 1].calleeFunctionId) !== id) continue;
			if (seen.some(previous => inlineCallSiteChainsEqual(previous, chain))) continue;
			seen.push(chain);
			const pc = address + point.wordOffset * INSTRUCTION_BYTES, locations: Blua32DebugValueLocation[] = [];
			for (const argumentIndex of arguments_) {
				const slots = metadata.localSlotsByFunction[fn].filter(slot => slot.argumentIndex === argumentIndex
					&& inlineCallSiteChainsEqual(slot.inlineCallSites, chain) && blua32DebugValueAtPc(slot.valueLocations, address, pc) !== undefined);
				if (slots.length !== 1) return { status: 'arguments-unavailable' };
				locations.push(typedDebugValueLocation(blua32DebugValueAtPc(slots[0].valueLocations, address, pc)!, slots[0].scalarType));
			}
			points.push({ pc, locations });
		}
	}
	return points.length === 0 ? { status: 'function-unavailable' } : { status: 'bound', points };
}
