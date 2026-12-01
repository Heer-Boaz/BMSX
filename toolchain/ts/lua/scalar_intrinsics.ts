import { LuaSyntaxKind as S, type LuaCallExpression } from './syntax/ast';

export type ScalarIntrinsic = 'i32' | 'u32' | 'f32' | 'i32.bits' | 'u32.bits' | 'f32.bits' | 'f32.from_bits';

/** Spelling only; the semantic owner must also establish that the base is unshadowed. */
export function scalarIntrinsicName(expression: LuaCallExpression): ScalarIntrinsic | undefined {
	if (expression.method !== null) return;
	const callee = expression.callee;
	if (callee.kind === S.IdentifierExpression)
		return callee.name === 'i32' || callee.name === 'u32' || callee.name === 'f32' ? callee.name : undefined;
	if (callee.kind !== S.MemberExpression || callee.base.kind !== S.IdentifierExpression) return;
	const base = callee.base.name, member = callee.member.name;
	if (member === 'bits' && (base === 'i32' || base === 'u32' || base === 'f32')) return `${base}.bits`;
	if (base === 'f32' && member === 'from_bits') return 'f32.from_bits';
}
