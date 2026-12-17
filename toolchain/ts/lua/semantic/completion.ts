import { LuaMemberOperator, LuaSyntaxKind, type LuaExpression } from '../syntax/ast';
import type { FileSemanticData } from './model';
import { findOrderedSourceSpanEntryAtPosition } from './source_range';
import {
	semanticValueSourceKey,
	type SemanticValueSource,
} from './value_graph';

export type LuaMemberCompletionContext = {
	readonly receiverKey: string;
	readonly operator: '.' | ':' | '->';
	readonly receiver: SemanticValueSource;
	readonly namePath?: readonly string[];
	/** The expression a member is selected from; a typed one has struct fields. */
	readonly base?: LuaExpression;
};

export function findLuaMemberCompletionContext(
	source: FileSemanticData,
	line: number,
	memberStartColumn: number,
): LuaMemberCompletionContext | null {
	const locations = source.chunk.locations;
	const ref = findOrderedSourceSpanEntryAtPosition(source.refs, locations, line, memberStartColumn);
	let receiver: SemanticValueSource;
	let op: LuaMemberOperator;
	let namePath: readonly string[] | undefined;
	let base: LuaExpression | undefined;
	if (ref?.memberOperator !== undefined) {
		receiver = ref.receiverValue!;
		op = ref.memberOperator;
		if (ref.namePath.length > 1) namePath = ref.namePath.slice(0, -1);
		if (ref.fieldOf?.kind === LuaSyntaxKind.MemberExpression) base = ref.fieldOf.base;
	} else {
		const missing = findOrderedSourceSpanEntryAtPosition(source.missingMembers, locations, line, memberStartColumn);
		if (missing === undefined) return null;
		receiver = missing.receiver;
		op = missing.operator;
		if (missing.namePath !== null) namePath = missing.namePath;
		if (op !== LuaMemberOperator.Colon) base = missing.base;
	}
	const receiverKey = semanticValueSourceKey(receiver);
	const operator = op === LuaMemberOperator.Dot ? '.' : op === LuaMemberOperator.Colon ? ':' : '->';
	return { receiverKey, operator, receiver, namePath, base };
}
