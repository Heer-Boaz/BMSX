import { LuaSyntaxKind, type LuaChunk, type LuaFunctionExpression } from '../syntax/ast';
import { walkLuaAst } from '../syntax/ast/traversal';
import type { LuaSemanticFrontendFile } from '../semantic/frontend';
import { getReferenceSymbolHandle } from './bound_reference';

/**
 * Syntax facts of one module for folding locals into constants: which locals
 * are written after their declaration, and which outer locals a function
 * reaches. A local is written by an assignment or by `function name()`; its
 * declaration is not a write. Computed on first use, once per module.
 */
export class ConstantBindingFacts {
	private written: Set<string> | null = null;
	private readonly outerByFunction = new Map<LuaFunctionExpression, ReadonlySet<string>>();

	public constructor(
		private readonly semantics: LuaSemanticFrontendFile,
		private readonly chunk: LuaChunk,
	) {}

	public isWritten(symbolHandle: string): boolean {
		if (this.written === null) {
			const written = this.written = new Set<string>();
			walkLuaAst(this.chunk, node => {
				if (node.kind !== LuaSyntaxKind.IdentifierExpression) return;
				const reference = this.semantics.getReference(node);
				if (reference === undefined || !reference.ref.isWrite) return;
				const handle = getReferenceSymbolHandle(reference);
				if (handle !== null) written.add(handle);
			});
		}
		return this.written.has(symbolHandle);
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
