import { LuaSyntaxKind } from '../syntax/ast';
import type { SemanticSymbolKind, SymbolID } from './symbols';
import type { FileSemanticData } from './model';
import type { LuaSyntaxSpan } from '../syntax/source_locations';

export type SemanticRole = 'definition' | 'usage';

/** Identifier spelling, in zero-based, end-exclusive source columns.
 * String keys can bind properties without becoming identifier tokens.
 */
export type TokenAnnotation = {
	start: number;
	end: number;
	kind: SemanticSymbolKind;
	role: SemanticRole;
};

export type SemanticAnnotations = Array<TokenAnnotation[]>;

const annotationsByFile = new WeakMap<FileSemanticData, SemanticAnnotations>();

/** Materialize highlighting only at the generation-owned presentation boundary. */
export function getLuaSemanticAnnotations(file: FileSemanticData): SemanticAnnotations {
	let annotations = annotationsByFile.get(file);
	if (annotations !== undefined) return annotations;
	const locations = file.chunk.locations;
	const eof = file.chunk.tokens.get(file.chunk.tokens.length - 1);
	annotations = new Array(locations.position(eof.unit, eof.end).line);
	const kinds = new Map<SymbolID, SemanticSymbolKind>();
	for (const decl of file.decls) kinds.set(decl.id, decl.kind);
	const emit = (span: LuaSyntaxSpan, width: number, kind: SemanticSymbolKind, role: SemanticRole) => {
		const position = locations.position(span.unit, span.start);
		const row = position.line - 1;
		let tokens = annotations[row];
		if (tokens === undefined) annotations[row] = tokens = [];
		const start = position.column - 1;
		tokens.push({ start, end: start + Math.max(width, 1), kind, role });
	};
	// Constructor identifiers and lexical declarations own their spelling.
	// An assignment that declares storage already has a write occurrence.
	file.declarationIdsBySyntax.forEach((id, node) => {
		if (node.kind === LuaSyntaxKind.IdentifierExpression && file.referencesBySyntax.has(node)) return;
		emit(node.span, node.name.length, kinds.get(id)!, 'definition');
	});
	file.referencesBySyntax.forEach((ref, node) => {
		const member = ref.referenceKind === 'member' || ref.referenceKind === 'method';
		const kind = ref.target !== undefined ? kinds.get(ref.target)!
			: ref.referenceKind === 'type' || ref.referenceKind === 'field' ? ref.referenceKind
			: ref.namePath.length > 1 ? 'property' : 'global';
		const definition = ref.isWrite && (member ||
			(ref.referenceKind === 'identifier' && ref.binding === undefined && ref.target !== undefined));
		emit(ref.span, node.name.length, kind, definition ? 'definition' : 'usage');
	});
	for (const tokens of annotations) if (tokens !== undefined) tokens.sort((left, right) => left.start - right.start);
	annotationsByFile.set(file, annotations);
	return annotations;
}
