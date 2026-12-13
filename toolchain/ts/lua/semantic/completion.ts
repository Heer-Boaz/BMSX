import { LuaMemberOperator } from '../syntax/ast';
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
	if (ref?.memberOperator !== undefined) {
		receiver = ref.receiverValue!;
		op = ref.memberOperator;
		if (ref.namePath.length > 1) namePath = ref.namePath.slice(0, -1);
	} else {
		const missing = findOrderedSourceSpanEntryAtPosition(source.missingMembers, locations, line, memberStartColumn);
		if (missing === undefined) return null;
		receiver = missing.receiver;
		op = missing.operator;
		if (missing.namePath !== null) namePath = missing.namePath;
	}
	const receiverKey = semanticValueSourceKey(receiver);
	const operator = op === LuaMemberOperator.Dot ? '.' : op === LuaMemberOperator.Colon ? ':' : '->';
	return namePath === undefined ? { receiverKey, operator, receiver } : { receiverKey, operator, receiver, namePath };
}
