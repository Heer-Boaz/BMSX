import {
	LuaAssignmentOperator,
	LuaSyntaxKind,
	LuaUnaryOperator,
	type LuaAssignmentStatement,
	type LuaChunk,
	type LuaFunctionDeclarationStatement,
	type LuaFunctionExpression,
	type LuaIdentifierExpression,
	type LuaLocalAssignmentStatement,
	type LuaStatement,
} from '../syntax/ast';
import { walkLuaAst, type LuaAstNode } from '../syntax/ast/traversal';
import type { LuaSemanticFrontendFile } from '../semantic/frontend';
import { getReferenceSymbolHandle, IMPLICIT_SELF_SYMBOL_HANDLE } from './bound_reference';

/** A local declared without a value whose function the next statement assigns. */
export type ForwardFunction = {
	readonly symbolHandle: string;
	readonly name: string;
	readonly expression: LuaFunctionExpression;
	/** The identifier the assignment writes: the definition, not a later write. */
	readonly target: LuaIdentifierExpression;
};

/**
 * `local a, b` directly followed by `a = function ... end` (or `function a()`)
 * and then the same for `b`, one statement per name in declaration order: the
 * function that `statement` assigns to name `index` of `local`. Nothing can read
 * the names before their assignment, since creating a function runs no code, so
 * this is what `local function` means, for mutual recursion too.
 */
export function matchForwardFunction(
	semantics: LuaSemanticFrontendFile,
	local: LuaLocalAssignmentStatement,
	index: number,
	statement: LuaStatement,
): ForwardFunction | undefined {
	let target: LuaIdentifierExpression;
	let expression: LuaFunctionExpression;
	if (statement.kind === LuaSyntaxKind.AssignmentStatement) {
		const assignment = statement as LuaAssignmentStatement;
		if (assignment.operator !== LuaAssignmentOperator.Assign || assignment.left.length !== 1 || assignment.right.length !== 1
			|| assignment.left[0].kind !== LuaSyntaxKind.IdentifierExpression
			|| assignment.right[0].kind !== LuaSyntaxKind.FunctionExpression) return undefined;
		target = assignment.left[0] as LuaIdentifierExpression;
		expression = assignment.right[0] as LuaFunctionExpression;
	} else if (statement.kind === LuaSyntaxKind.FunctionDeclarationStatement) {
		const declaration = statement as LuaFunctionDeclarationStatement;
		if (declaration.name.path.length !== 1 || declaration.name.method !== null) return undefined;
		target = declaration.name.path[0];
		expression = declaration.functionExpression;
	} else return undefined;
	const declaration = semantics.getDeclaration(local.names[index]);
	const reference = semantics.getReference(target);
	if (declaration === undefined || reference === undefined || reference.kind !== 'lexical' || reference.decl?.id !== declaration.id) return undefined;
	return { symbolHandle: declaration.id, name: declaration.name, expression, target };
}

/**
 * Syntax facts of one module for folding locals into constants: which locals
 * are written after their declaration, which are written by a function nested
 * in the one that declares them, and which outer locals a function reaches. A
 * local is written by an assignment or by `function name()`; its declaration is
 * not a write. Computed on first use, once per module.
 */
export class ConstantBindingFacts {
	private written: Set<string> | null = null;
	private readonly escaping = new Set<string>();
	private readonly closureWritten = new Set<string>();
	private readonly forwardGroups = new Map<LuaLocalAssignmentStatement, readonly ForwardFunction[]>();
	private readonly forwardDefinitions = new Map<LuaStatement, ForwardFunction>();
	private readonly outerByFunction = new Map<LuaFunctionExpression, ReadonlySet<string>>();

	public constructor(
		private readonly semantics: LuaSemanticFrontendFile,
		private readonly chunk: LuaChunk,
	) {}

	/** Written after its declaration; the assignment that defines a forward-declared function is its declaration. */
	public isWritten(symbolHandle: string): boolean {
		return this.facts().has(symbolHandle);
	}

	/** Written by a function nested in the one that declares it, so a call can change it. */
	public isWrittenByNestedClosure(symbolHandle: string): boolean {
		this.facts();
		return this.closureWritten.has(symbolHandle);
	}

	/**
	 * Every use reads an entry: `t.k` or `t[k]` as a value, or `#t`. Such a table
	 * is never written, compared, passed or stored, so where it lives cannot be
	 * observed. Any other use, a read in a nested function included, is an escape.
	 */
	public onlyReadsEntries(symbolHandle: string): boolean {
		return !this.facts().has(symbolHandle) && !this.escaping.has(symbolHandle);
	}

	/** The functions a `local` without values declares, when every name is assigned one directly after. */
	public forwardGroup(local: LuaLocalAssignmentStatement): readonly ForwardFunction[] | undefined {
		this.facts();
		return this.forwardGroups.get(local);
	}

	/** The forward-declared function a statement defines. */
	public forwardDefinition(statement: LuaStatement): ForwardFunction | undefined {
		this.facts();
		return this.forwardDefinitions.get(statement);
	}

	// One walk in source order: a block's forward groups are recorded when the
	// walk enters the block, before it reaches the assignments that define them.
	private facts(): ReadonlySet<string> {
		if (this.written !== null) return this.written;
		const written = this.written = new Set<string>();
		const definitions = new Set<LuaIdentifierExpression>();
		// The walk visits a node before its operands, so an identifier knows
		// whether it is the base of an entry read before the walk reaches it.
		const entryBases = new Set<LuaAstNode>();
		const writtenBases = new Set<LuaAstNode>();
		// The function each local belongs to. Implicit `self` belongs to its method.
		const declaredIn = new Map<string, LuaAstNode>();
		const methods = new Set<LuaFunctionExpression>();
		let fn: LuaAstNode = this.chunk;
		const visit = (node: LuaAstNode): void | false => {
			if (node.kind === LuaSyntaxKind.FunctionExpression && node !== fn) {
				const outer = fn, outerSelf = declaredIn.get(IMPLICIT_SELF_SYMBOL_HANDLE);
				fn = node;
				if (methods.has(node)) declaredIn.set(IMPLICIT_SELF_SYMBOL_HANDLE, node);
				walkLuaAst(node, visit);
				fn = outer;
				if (outerSelf === undefined) declaredIn.delete(IMPLICIT_SELF_SYMBOL_HANDLE);
				else declaredIn.set(IMPLICIT_SELF_SYMBOL_HANDLE, outerSelf);
				return false;
			}
			switch (node.kind) {
				case LuaSyntaxKind.MemberExpression:
				case LuaSyntaxKind.IndexExpression:
					entryBases.add(node.base);
					break;
				case LuaSyntaxKind.UnaryExpression:
					if (node.operator === LuaUnaryOperator.Length) entryBases.add(node.operand);
					break;
				case LuaSyntaxKind.AssignmentStatement:
					for (const target of node.left) {
						if (target.kind === LuaSyntaxKind.MemberExpression || target.kind === LuaSyntaxKind.IndexExpression) writtenBases.add(target.base);
					}
					break;
				case LuaSyntaxKind.FunctionDeclarationStatement:
					if (node.name.method !== null) methods.add(node.functionExpression);
					break;
			}
			if (node.kind === LuaSyntaxKind.Chunk || node.kind === LuaSyntaxKind.Block) {
				let local: LuaLocalAssignmentStatement | null = null;
				let group: ForwardFunction[] = [];
				let statements: LuaStatement[] = [];
				for (const cursor = node.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
					const statement = cursor.statement;
					if (local !== null) {
						const forward = matchForwardFunction(this.semantics, local, group.length, statement);
						if (forward !== undefined) {
							group.push(forward);
							statements.push(statement);
							if (group.length === local.names.length) {
								this.forwardGroups.set(local, group);
								for (let index = 0; index < group.length; index += 1) {
									definitions.add(group[index].target);
									this.forwardDefinitions.set(statements[index], group[index]);
								}
								local = null;
							}
							continue;
						}
						local = null;
					}
					if (statement.kind === LuaSyntaxKind.LocalAssignmentStatement) {
						const candidate = statement as LuaLocalAssignmentStatement;
						if (candidate.values.length === 0 && candidate.attributes.every(attribute => attribute === null)) {
							local = candidate;
							group = [];
							statements = [];
						}
					}
				}
				return;
			}
			if (node.kind !== LuaSyntaxKind.IdentifierExpression || definitions.has(node)) return;
			const declaration = this.semantics.getDeclaration(node);
			if (declaration !== undefined && !declaration.isGlobal) declaredIn.set(declaration.id, fn);
			const reference = this.semantics.getReference(node);
			if (reference === undefined) return;
			const handle = getReferenceSymbolHandle(reference);
			if (handle === null) return;
			if (reference.ref.isWrite) {
				written.add(handle);
				if (declaredIn.get(handle) !== fn) this.closureWritten.add(handle);
			}
			else if (!entryBases.has(node) || writtenBases.has(node)) this.escaping.add(handle);
		};
		walkLuaAst(this.chunk, visit);
		return written;
	}

	/** The lexical bindings `fn` reads or writes, nested functions included, that it does not declare. */
	public outerReferences(fn: LuaFunctionExpression): ReadonlySet<string> {
		let outer = this.outerByFunction.get(fn);
		if (outer !== undefined) return outer;
		const declared = new Set<string>();
		const reached = new Set<string>();
		walkLuaAst(fn, node => {
			if (node === fn) return;
			if (node.kind === LuaSyntaxKind.FunctionExpression) {
				for (const handle of this.outerReferences(node)) reached.add(handle);
				return false;
			}
			if (node.kind !== LuaSyntaxKind.IdentifierExpression) return;
			const declaration = this.semantics.getDeclaration(node);
			if (declaration !== undefined) {
				declared.add(declaration.id);
				return;
			}
			const reference = this.semantics.getReference(node);
			const handle = reference === undefined ? null : getReferenceSymbolHandle(reference);
			if (handle !== null) reached.add(handle);
		});
		const result = new Set<string>();
		for (const handle of reached) if (!declared.has(handle)) result.add(handle);
		this.outerByFunction.set(fn, outer = result);
		return outer;
	}
}
