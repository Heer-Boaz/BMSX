import {
	LuaAssignmentOperator, LuaSyntaxKind,
	type LuaFunctionExpression, type LuaIdentifierExpression, type LuaLocalAssignmentStatement, type LuaStatement,
} from '../syntax/ast';
import type { Ref, SymbolID } from './model';
import type { ScopeID } from './scope_facts';

export type ForwardFunction = {
	readonly symbolHandle: SymbolID;
	readonly name: string;
	readonly expression: LuaFunctionExpression;
	readonly statement: LuaStatement;
};

/** Match the next definition against lexical storage, including shadowed names. */
export function matchForwardFunction(
	id: SymbolID, statement: LuaStatement, references: ReadonlyMap<LuaIdentifierExpression, Ref>,
): ForwardFunction | undefined {
	let target: LuaIdentifierExpression;
	let expression: LuaFunctionExpression;
	if (statement.kind === LuaSyntaxKind.AssignmentStatement) {
		if (statement.operator !== LuaAssignmentOperator.Assign || statement.left.length !== 1 || statement.right.length !== 1
			|| statement.left[0].kind !== LuaSyntaxKind.IdentifierExpression
			|| statement.right[0].kind !== LuaSyntaxKind.FunctionExpression) return undefined;
		target = statement.left[0];
		expression = statement.right[0];
	} else if (statement.kind === LuaSyntaxKind.FunctionDeclarationStatement) {
		if (statement.name.path.length !== 1 || statement.name.method !== null) return undefined;
		target = statement.name.path[0];
		expression = statement.functionExpression;
	} else return undefined;
	if (references.get(target)?.target !== id) return undefined;
	return { symbolHandle: id, name: target.name, expression, statement };
}

export const enum BindingEffect {
	Written = 1,
	NestedWrite = 2,
	Exposed = 4,
}

/** A body's own writes and escapes stay separate from those of retained children. */
export type BodyUses = {
	readonly effects?: ReadonlyMap<SymbolID, BindingEffect>;
	readonly forwards?: ReadonlyMap<LuaLocalAssignmentStatement, readonly ForwardFunction[]>;
	readonly outer?: ReadonlySet<SymbolID>;
};

export type BindingUses = {
	readonly effects: ReadonlyMap<SymbolID, BindingEffect>;
	readonly forwardGroups: ReadonlyMap<LuaLocalAssignmentStatement, readonly ForwardFunction[]>;
	readonly forwardDefinitions: ReadonlyMap<LuaStatement, ForwardFunction>;
	readonly outer: ReadonlyMap<LuaFunctionExpression, ReadonlySet<SymbolID>>;
	readonly receivers: ReadonlyMap<LuaFunctionExpression, ScopeID>;
};
