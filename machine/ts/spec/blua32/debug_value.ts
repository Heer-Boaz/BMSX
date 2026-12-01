import { ValueTag } from './value_tag';

export const enum Blua32DebugValueKind { Constant = 0, Scalar = 1, Boolean = 2, Pair = 3 }

export type Blua32DebugValueLocation =
	| { readonly kind: Blua32DebugValueKind.Constant; readonly tag: ValueTag; readonly word: number }
	| { readonly kind: Blua32DebugValueKind.Scalar; readonly registerIndex: number; readonly tag: ValueTag; readonly zeroIsNil: boolean }
	| { readonly kind: Blua32DebugValueKind.Boolean; readonly registerIndex: number }
	| { readonly kind: Blua32DebugValueKind.Pair; readonly registerIndex: number; readonly tagRegisterIndex: number };

export type Blua32DebugValueRange = {
	readonly start: number;
	readonly end: number;
	readonly location: Blua32DebugValueLocation;
};

export function blua32DebugValueLocationsEqual(a: Blua32DebugValueLocation, b: Blua32DebugValueLocation): boolean {
	switch (a.kind) {
		case Blua32DebugValueKind.Constant:
			return b.kind === a.kind && a.tag === b.tag && a.word === b.word;
		case Blua32DebugValueKind.Scalar:
			return b.kind === a.kind && a.registerIndex === b.registerIndex && a.tag === b.tag && a.zeroIsNil === b.zeroIsNil;
		case Blua32DebugValueKind.Boolean:
			return b.kind === a.kind && a.registerIndex === b.registerIndex;
		case Blua32DebugValueKind.Pair:
			return b.kind === a.kind && a.registerIndex === b.registerIndex && a.tagRegisterIndex === b.tagRegisterIndex;
	}
}
