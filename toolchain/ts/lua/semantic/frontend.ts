import type { ScopeID } from './scope_facts';
import type { LuaSourceLocations } from '../syntax/source_locations';
import { LuaSyntaxKind, type LuaChunk, type LuaExpression, type LuaIdentifierExpression, type LuaSourceRange } from '../syntax/ast';
import type { LuaBuiltinDescriptor, LuaSymbolEntry } from '../semantic_contracts';
import { getLuaBuiltinDescriptorLookup } from '../builtin_descriptors';
import type { ParsedLuaChunk } from '../analysis/parse';
import {
	buildLuaSemanticWorkspaceSnapshot,
	type Decl,
	type FileSemanticData,
	type LuaSemanticWorkspaceSnapshot,
	type Ref,
	type SymbolID,
} from './model';
import type { LuaModuleLinkExports, LuaProjectModuleBindings } from './module_resolution';
import {
	computeLuaDiagnosticsFromAnalysis,
	getDefaultLuaBuiltinDescriptors,
} from './diagnostics';
import { LuaCompileError, type LuaDiagnostic } from '../errors';
import type { StructLayout } from '../static/struct_types';
import {
	compareSourcePosition,
	findOrderedSourceSpanEntryAtPosition,
} from './source_range';
import { collectVisibleDeclarationsAt, getLuaCallHierarchyCallers } from './scope_query';
import {
	findLuaMemberCompletionContext,
	type LuaMemberCompletionContext,
} from './completion';
import { buildLuaKnownNameSet, isReservedIntrinsicName, isReservedMemoryMapName, semanticSymbolKindToLuaSymbolKind } from './common';
import {
	provideLuaSignatureHelp,
	type LuaSignatureHelp,
} from './signature_help';
import { provideLuaHover, type LuaHover } from './hover';
import {
	provideLuaEvaluatableExpression,
	type LuaEvaluatableExpression,
} from './evaluatable_expression';
import { findLuaSemanticOccurrenceAt } from './position_query';

export type LuaSemanticFrontendSource = {
	path: string;
	source: string;
	parsed?: ParsedLuaChunk;
	chunk?: LuaChunk;
	analysis?: FileSemanticData;
};

export type LuaSemanticFrontendOptions = {
	builtinDescriptors?: readonly LuaBuiltinDescriptor[];
	extraGlobalNames?: readonly string[];
	externalGlobalSymbols?: readonly LuaSymbolEntry[];
	linkExports?: LuaModuleLinkExports;
};

// The binder already owns lexical identity. Only free names require a
// workspace decision. An occurrence's span and write role stay on Ref.
export type LuaBoundReference =
	| Decl
	| { kind: 'implicit_self'; name: string; id: ScopeID }
	| { kind: 'global_access'; name: string; id: null; decl: Decl | null; readOnly: boolean }
	| { kind: 'map' | 'reserved_intrinsic'; name: string; id: null }
	| { kind: 'unresolved'; name: string; id: null; undeclared: boolean };

export type LuaSemanticNavigationTarget =
	| {
		kind: 'declaration';
		declaration: Decl;
		range: LuaSourceRange;
	}
	| {
		kind: 'require_module';
		range: LuaSourceRange;
		moduleName: string;
	};

export type LuaSemanticPositionTarget = {
	id: SymbolID;
	declaration: Decl;
	range: LuaSourceRange;
};

export type LuaSemanticPositionSymbols = {
	origin: LuaSourceRange;
	label: string;
	targets: readonly LuaSemanticPositionTarget[];
};

export type LuaSemanticReferenceQuery = LuaSemanticPositionSymbols & {
	references: readonly Ref[];
};

export type LuaSemanticNavigationQuery = {
	origin: LuaSourceRange;
	label: string;
	targets: readonly LuaSemanticNavigationTarget[];
};

export type LuaCallHierarchySymbolItem = {
	kind: 'symbol';
	key: string;
	label: string;
	symbolId: SymbolID;
	range: LuaSourceRange;
};

export type LuaCallHierarchyChunkItem = {
	kind: 'chunk';
	key: string;
	label: string;
	range: LuaSourceRange;
};

export type LuaCallHierarchyItem = LuaCallHierarchySymbolItem | LuaCallHierarchyChunkItem;

export type LuaCallHierarchyIncomingCall = {
	from: LuaCallHierarchyItem;
	fromRanges: readonly LuaSourceRange[];
};

export type LuaCallHierarchyOutgoingCall = {
	to: LuaCallHierarchySymbolItem;
	fromRanges: readonly LuaSourceRange[];
};

export type LuaSemanticFrontendFile = {
	readonly declarationValuesByDeclaration: FileSemanticData['declarationValuesByDeclaration'];
	readonly locations: LuaSourceLocations;
	diagnostics: readonly LuaDiagnostic[];
	getDeclaration(identifier: LuaIdentifierExpression): Decl | undefined;
	/** The name binding an identifier reads or writes; a member or method name binds no name. */
	getReference(identifier: LuaIdentifierExpression): LuaBoundReference | undefined;
	getVisibleDeclarationsAt(line: number, column: number): readonly Decl[];
	findMemberCompletionContextAt(line: number, memberStartColumn: number): LuaMemberCompletionContext | null;
	findModuleCompletionRangeAt(line: number, column: number): LuaSourceRange | null;
	getMemberCompletionDeclarations(context: LuaMemberCompletionContext): readonly Decl[];
	findNavigationAt(line: number, column: number): LuaSemanticNavigationQuery | null;
};

export type LuaSemanticFrontend = {
	snapshot: LuaSemanticWorkspaceSnapshot;
	getFile(path: string): LuaSemanticFrontendFile;
	findSymbolsByPosition(path: string, line: number, column: number): LuaSemanticPositionSymbols | null;
	findReferencesByPosition(path: string, line: number, column: number): LuaSemanticReferenceQuery | null;
	provideSignatureHelp(path: string, line: number, column: number): LuaSignatureHelp | null;
	provideHover(path: string, line: number, column: number): LuaHover | null;
	provideEvaluatableExpression(path: string, line: number, column: number): LuaEvaluatableExpression | null;
	provideIncomingCalls(
		symbolId: SymbolID,
		allowedPaths?: ReadonlySet<string>,
	): readonly LuaCallHierarchyIncomingCall[];
	provideOutgoingCalls(
		symbolId: SymbolID,
		allowedPaths?: ReadonlySet<string>,
	): readonly LuaCallHierarchyOutgoingCall[];
};

export function buildLuaSemanticFrontend(
	sources: ReadonlyArray<LuaSemanticFrontendSource>,
	moduleBindings: LuaProjectModuleBindings,
	options: LuaSemanticFrontendOptions = {},
): LuaSemanticFrontend {
	const snapshot = buildLuaSemanticWorkspaceSnapshot(sources, moduleBindings, options.linkExports);
	return buildLuaSemanticFrontendFromSnapshot(snapshot, options);
}

export function buildLuaSemanticFrontendFromSnapshot(
	snapshot: LuaSemanticWorkspaceSnapshot,
	options: LuaSemanticFrontendOptions = {},
): LuaSemanticFrontend {
	return new SnapshotSemanticFrontend(snapshot, options);
}

class SnapshotSemanticFrontend implements LuaSemanticFrontend {
	public readonly snapshot: LuaSemanticWorkspaceSnapshot;
	private readonly builtinDescriptors: readonly LuaBuiltinDescriptor[];
	private readonly builtinDescriptorLookup: ReadonlyMap<string, LuaBuiltinDescriptor>;
	private readonly extraGlobalNames: readonly string[] | undefined;
	private readonly globalSymbols: readonly LuaSymbolEntry[];
	private readonly knownGlobalNames: ReadonlySet<string>;
	private readonly files: Map<string, LuaSemanticFrontendFile> = new Map();

	constructor(snapshot: LuaSemanticWorkspaceSnapshot, options: LuaSemanticFrontendOptions) {
		this.snapshot = snapshot;
		this.builtinDescriptors = options.builtinDescriptors ?? getDefaultLuaBuiltinDescriptors();
		this.builtinDescriptorLookup = getLuaBuiltinDescriptorLookup(this.builtinDescriptors);
		this.extraGlobalNames = options.extraGlobalNames;
		// Queries remain bound to this immutable source and global-symbol generation.
		this.globalSymbols = buildCombinedGlobalSymbols(snapshot, options.externalGlobalSymbols);
		this.knownGlobalNames = buildLuaKnownNameSet(
			this.globalSymbols,
			this.builtinDescriptors,
			this.extraGlobalNames,
		);
	}

	public getFile(path: string): LuaSemanticFrontendFile {
		let file = this.files.get(path);
		if (file) {
			return file;
		}
		const source = this.snapshot.getFileData(path);
		if (!source) {
			throw new Error(`[LuaSemanticFrontend] Missing semantic file '${path}'.`);
		}
		const diagnostics = computeLuaDiagnosticsFromAnalysis({
			analysis: source,
			chunk: source.chunk,
			globalSymbols: this.globalSymbols,
			builtinDescriptors: this.builtinDescriptors,
			extraGlobalNames: this.extraGlobalNames,
			symbolResolver: this.snapshot.symbolResolver,
		});
		file = createBoundFile(
			source,
			diagnostics,
			this.knownGlobalNames,
			this.snapshot,
		);
		this.files.set(path, file);
		return file;
	}

	public findSymbolsByPosition(path: string, line: number, column: number): LuaSemanticPositionSymbols | null {
		const source = this.snapshot.getFileData(path);
		if (!source) {
			return null;
		}
		return findPositionSymbols(source, this.snapshot, line, column);
	}

	public findReferencesByPosition(path: string, line: number, column: number): LuaSemanticReferenceQuery | null {
		const symbols = this.findSymbolsByPosition(path, line, column);
		if (!symbols) {
			return null;
		}
		const symbolIds = new Array<SymbolID>(symbols.targets.length);
		for (let targetIndex = 0; targetIndex < symbols.targets.length; targetIndex += 1) {
			symbolIds[targetIndex] = symbols.targets[targetIndex].id;
		}
		return {
			origin: symbols.origin,
			label: symbols.label,
			targets: symbols.targets,
			references: this.snapshot.symbolResolver.getReferencesForSymbols(symbolIds),
		};
	}

	public provideSignatureHelp(path: string, line: number, column: number): LuaSignatureHelp | null {
		const source = this.snapshot.getFileData(path);
		if (!source) {
			return null;
		}
		return provideLuaSignatureHelp(
			source,
			this.snapshot.symbolResolver,
			this.builtinDescriptorLookup,
			line,
			column,
		);
	}

	public provideHover(path: string, line: number, column: number): LuaHover | null {
		const source = this.snapshot.getFileData(path);
		if (!source) {
			return null;
		}
		return provideLuaHover(
			source,
			this.snapshot.symbolResolver,
			this.builtinDescriptorLookup,
			line,
			column,
		);
	}

	public provideEvaluatableExpression(
		path: string,
		line: number,
		column: number,
	): LuaEvaluatableExpression | null {
		const source = this.snapshot.getFileData(path);
		return source
			? provideLuaEvaluatableExpression(source, line, column)
			: null;
	}

	public provideIncomingCalls(
		symbolId: SymbolID,
		allowedPaths?: ReadonlySet<string>,
	): readonly LuaCallHierarchyIncomingCall[] {
		const grouped = new Map<string, IncomingCallerGroup>();
		const references = this.snapshot.symbolResolver.incomingCalls(symbolId);
		for (let index = 0; index < references.length; index += 1) {
			const reference = references[index];
			if (allowedPaths && !allowedPaths.has(reference.file)) {
				continue;
			}
			const file = this.snapshot.getFileData(reference.file)!;
			const callerId = getLuaCallHierarchyCallers(file).get(reference.call!);
			const callerKey = callerId !== undefined ? `decl:${callerId}` : `chunk:${reference.file}`;
			let bucket = grouped.get(callerKey);
			if (!bucket) {
				const caller = callerId !== undefined
					? buildSymbolCallHierarchyItem(this.snapshot.symbolResolver.getDeclaration(callerId), this.snapshot)
					: buildChunkCallerScope(reference.file);
				bucket = {
					from: caller,
					fromRanges: [],
				};
				grouped.set(callerKey, bucket);
			}
			bucket.fromRanges.push(file.chunk.locations.range(reference.span));
		}
		const groups = Array.from(grouped.values());
		for (let index = 0; index < groups.length; index += 1) {
			groups[index].fromRanges.sort(compareSourceRangesByStart);
		}
		groups.sort((left, right) => compareCallHierarchyItems(left.from, right.from));
		return groups;
	}

	public provideOutgoingCalls(
		symbolId: SymbolID,
		allowedPaths?: ReadonlySet<string>,
	): readonly LuaCallHierarchyOutgoingCall[] {
		const calls = this.snapshot.symbolResolver.outgoingCalls(symbolId);
		const grouped = new Map<SymbolID, OutgoingCalleeGroup>();
		for (let callIndex = 0; callIndex < calls.length; callIndex += 1) {
			const call = calls[callIndex];
			let bucket = grouped.get(call.callee);
			if (!bucket) {
				const target = this.snapshot.symbolResolver.getDeclaration(call.callee);
				if (allowedPaths && !allowedPaths.has(target.file)) {
					continue;
				}
				bucket = {
					to: buildSymbolCallHierarchyItem(target, this.snapshot),
					fromRanges: [],
				};
				grouped.set(call.callee, bucket);
			}
			bucket.fromRanges.push(this.snapshot.getFileData(call.reference.file)!.chunk.locations.range(call.reference.span));
		}
		const groups = Array.from(grouped.values());
		for (let index = 0; index < groups.length; index += 1) {
			groups[index].fromRanges.sort(compareSourceRangesByStart);
		}
		groups.sort((left, right) => compareCallHierarchyItems(left.to, right.to));
		return groups;
	}
}

type IncomingCallerGroup = {
	from: LuaCallHierarchyItem;
	fromRanges: LuaSourceRange[];
};

type OutgoingCalleeGroup = {
	to: LuaCallHierarchySymbolItem;
	fromRanges: LuaSourceRange[];
};

function buildSymbolCallHierarchyItem(decl: Decl, snapshot: LuaSemanticWorkspaceSnapshot): LuaCallHierarchySymbolItem {
	const label = decl.namePath.length > 0 ? decl.namePath.join('.') : decl.name;
	return {
		kind: 'symbol',
		key: `decl:${decl.id}`,
		label,
		symbolId: decl.id,
		range: snapshot.getFileData(decl.file)!.chunk.locations.range(decl.span),
	};
}

function buildChunkCallerScope(path: string): LuaCallHierarchyChunkItem {
	return {
		kind: 'chunk',
		key: `chunk:${path}`,
		label: '<chunk>',
		range: {
			path,
			start: { line: 1, column: 1 },
			end: { line: 1, column: 1 },
		},
	};
}

function compareCallHierarchyItems(left: LuaCallHierarchyItem, right: LuaCallHierarchyItem): number {
	if (left.range.path !== right.range.path) {
		return left.range.path.localeCompare(right.range.path);
	}
	const lineDiff = left.range.start.line - right.range.start.line;
	if (lineDiff !== 0) {
		return lineDiff;
	}
	const columnDiff = left.range.start.column - right.range.start.column;
	if (columnDiff !== 0) {
		return columnDiff;
	}
	return left.label.localeCompare(right.label);
}

function compareSourceRangesByStart(left: LuaSourceRange, right: LuaSourceRange): number {
	if (left.path !== right.path) {
		return left.path.localeCompare(right.path);
	}
	return compareSourcePosition(
		left.start.line,
		left.start.column,
		right.start.line,
		right.start.column,
	);
}

function createBoundFile(
	source: FileSemanticData,
	diagnostics: readonly LuaDiagnostic[],
	knownGlobalNames: ReadonlySet<string>,
	snapshot: LuaSemanticWorkspaceSnapshot,
): LuaSemanticFrontendFile {
	const freeReferences = new Map<Ref, LuaBoundReference>();
	return {
		locations: source.chunk.locations,
		declarationValuesByDeclaration: source.declarationValuesByDeclaration,
		diagnostics,
		getDeclaration(identifier: LuaIdentifierExpression): Decl | undefined {
			const id = source.declarationIdsBySyntax.get(identifier);
			return id === undefined
				? undefined
				: snapshot.symbolResolver.getDeclaration(id);
		},
		getReference(identifier: LuaIdentifierExpression): LuaBoundReference | undefined {
			const ref = source.referencesBySyntax.get(identifier);
			if (ref === undefined || ref.referenceKind === 'member' || ref.referenceKind === 'method') return undefined;
			const root = ref.binding?.root;
			if (root?.kind === 'declaration') {
				const decl = snapshot.symbolResolver.getDeclaration(root.declId);
				if (!decl.isGlobal) return decl;
			}
			let reference = freeReferences.get(ref);
			if (reference === undefined) {
				reference = classifyReference(ref, snapshot, knownGlobalNames);
				freeReferences.set(ref, reference);
			}
			return reference;
		},
		// disable-next-line single_line_method_pattern -- the bound file owns its source while lexical scope traversal remains a shared semantic query.
		getVisibleDeclarationsAt(line: number, column: number): readonly Decl[] {
			return collectVisibleDeclarationsAt(source, line, column);
		},
		// disable-next-line single_line_method_pattern -- the bound file owns its source while member-access lookup remains a shared semantic query.
		findMemberCompletionContextAt(line: number, memberStartColumn: number): LuaMemberCompletionContext | null {
			return findLuaMemberCompletionContext(source, line, memberStartColumn);
		},
		// disable-next-line single_line_method_pattern -- the bound frontend resolves retained semantic receivers against its immutable workspace snapshot.
		getMemberCompletionDeclarations(context: LuaMemberCompletionContext): readonly Decl[] {
			const struct = context.base === undefined ? null : typedStruct(snapshot, source, context.base);
			return struct === null ? snapshot.symbolResolver.getMembers(context.receiver) : Array.from(struct.fields.values(), field => field.declaration);
		},
		findModuleCompletionRangeAt(line: number, column: number): LuaSourceRange | null {
			const reference = findOrderedSourceSpanEntryAtPosition(source.moduleReferences, source.chunk.locations, line, column);
			return reference === undefined ? null : source.chunk.locations.range(reference.span);
		},
		findNavigationAt(line: number, column: number): LuaSemanticNavigationQuery | null {
			const symbols = findPositionSymbols(source, snapshot, line, column);
			if (symbols) {
				const targets = new Array<LuaSemanticNavigationTarget>(symbols.targets.length);
				for (let index = 0; index < symbols.targets.length; index += 1) {
					const declaration = symbols.targets[index].declaration;
					targets[index] = {
						kind: 'declaration',
						declaration,
						range: symbols.targets[index].range,
					};
				}
				return {
					origin: symbols.origin,
					label: symbols.label,
					targets,
				};
			}
			const reference = findOrderedSourceSpanEntryAtPosition(source.moduleReferences, source.chunk.locations, line, column);
			if (reference === undefined) return null;
			const moduleName = reference.value;
			const path = snapshot.resolveModule(source.file, moduleName);
			if (path === undefined) return null;
			const target = snapshot.getFileData(path);
			if (!target) return null;
			return {
				origin: source.chunk.locations.range(reference.span),
				label: moduleName,
				targets: [{ kind: 'require_module', moduleName, range: target.chunk.locations.range(target.chunk.span) }],
			};
		},
	};
}

function findPositionSymbols(
	source: FileSemanticData,
	snapshot: LuaSemanticWorkspaceSnapshot,
	line: number,
	column: number,
): LuaSemanticPositionSymbols | null {
	const occurrence = findLuaSemanticOccurrenceAt(source, line, column);
	if (occurrence === null) {
		return null;
	}
	// A struct field is what the compiler selects; a write through a typed base declares no member.
	const selection = occurrence.kind === 'reference' ? occurrence.reference
		: occurrence.declaration.kind === 'property' ? findOrderedSourceSpanEntryAtPosition(source.refs, source.chunk.locations, line, column) : undefined;
	const field = selection?.fieldOf === undefined ? undefined : selectedStructField(snapshot, source, selection);
	if (field !== undefined) {
		return {
			origin: source.chunk.locations.range(selection!.span),
			label: field.symbolKey,
			targets: [{ id: field.id, declaration: field, range: snapshot.getFileData(field.file)!.chunk.locations.range(field.span) }],
		};
	}
	if (occurrence.kind === 'declaration') {
		const decl = occurrence.declaration;
		const origin = source.chunk.locations.range(decl.span);
		const id = snapshot.symbolResolver.resolveDeclaration(decl);
		const declaration = snapshot.symbolResolver.getDeclaration(id);
		return {
			origin,
			label: semanticOccurrenceLabel(decl.symbolKey, decl.name, false),
			targets: [{ id, declaration, range: id === decl.id ? origin : snapshot.getFileData(declaration.file)!.chunk.locations.range(declaration.span) }],
		};
	}
	const ref = occurrence.reference;
	const targetIds = snapshot.symbolResolver.resolveReferenceTargets(ref);
	if (targetIds.length === 0) {
		return null;
	}
	const targets = new Array<LuaSemanticPositionTarget>(targetIds.length);
	for (let targetIndex = 0; targetIndex < targetIds.length; targetIndex += 1) {
		const targetId = targetIds[targetIndex];
		const declaration = snapshot.symbolResolver.getDeclaration(targetId);
		targets[targetIndex] = {
			id: targetId,
			declaration,
			range: snapshot.getFileData(declaration.file)!.chunk.locations.range(declaration.span),
		};
	}
	return {
		origin: source.chunk.locations.range(ref.span),
		label: semanticOccurrenceLabel(ref.symbolKey, ref.name, ref.referenceKind === 'method'),
		targets,
	};
}

/** The struct a typed expression has, as the compiler types it; null for an untyped one. */
function typedStruct(snapshot: LuaSemanticWorkspaceSnapshot, source: FileSemanticData, expression: LuaExpression): StructLayout | null {
	const read = snapshot.staticSourceReads.read(source, expression);
	return read?.kind === 'typed' ? read.type.struct : null;
}

/** The field a reference selects: a member of a typed base, or a name of an offsetof path. */
function selectedStructField(snapshot: LuaSemanticWorkspaceSnapshot, source: FileSemanticData, ref: Ref): Decl | undefined {
	const selection = ref.fieldOf!;
	if (selection.kind === LuaSyntaxKind.MemberExpression) return typedStruct(snapshot, source, selection.base)?.fields.get(ref.name)?.declaration;
	const count = selection.fieldPath.findIndex(name => name.span === ref.span) + 1;
	try {
		return snapshot.staticSourceReads.types.selectFields(source.file, selection, count)[count - 1].declaration;
	} catch (error) {
		// A path the compiler refuses selects no field.
		if (error instanceof LuaCompileError) return undefined;
		throw error;
	}
}

function semanticOccurrenceLabel(
	symbolKey: string,
	name: string,
	method: boolean,
): string {
	if (symbolKey.length === 0) {
		return name;
	}
	if (!method) {
		return symbolKey;
	}
	const separator = symbolKey.lastIndexOf('.');
	return separator === -1 ? name : `${symbolKey.slice(0, separator)}:${name}`;
}

function classifyReference(
	ref: Ref,
	snapshot: LuaSemanticWorkspaceSnapshot,
	knownGlobalNames: ReadonlySet<string>,
): LuaBoundReference {
	const name = ref.name;
	if (ref.referenceKind === 'self') return { kind: 'implicit_self', name, id: ref.receiverScope! };
	// Inside a global declaration a free name is global only by a collective one (Lua 5.5 §2.2).
	const undeclared = ref.freeAccess === 'undeclared';
	const target = snapshot.symbolResolver.resolveReference(ref);
	const decl = target === undefined ? null : snapshot.symbolResolver.getDeclaration(target);
	if (!decl || undeclared) {
		if (isReservedMemoryMapName(name)) return { kind: 'map', name, id: null };
		if (isReservedIntrinsicName(name)) return { kind: 'reserved_intrinsic', name, id: null };
		if (undeclared || !(ref.isWrite || knownGlobalNames.has(name) || ref.freeAccess === 'declared' || ref.freeAccess === 'const')) {
			return { kind: 'unresolved', name, id: null, undeclared };
		}
	}
	return { kind: 'global_access', name, id: null, decl, readOnly: decl?.readOnly === true || ref.freeAccess === 'const' };
}

function buildCombinedGlobalSymbols(snapshot: LuaSemanticWorkspaceSnapshot, externalGlobalSymbols?: readonly LuaSymbolEntry[]): LuaSymbolEntry[] {
	const decls = snapshot.listGlobalDecls();
	const symbols: LuaSymbolEntry[] = [];
	for (let index = 0; index < decls.length; index += 1) {
		const decl = decls[index];
		const range = snapshot.getFileData(decl.file)!.chunk.locations.range(decl.span);
		symbols.push({
			name: decl.name,
			path: decl.namePath.length > 0 ? decl.namePath.join('.') : decl.name,
			kind: semanticSymbolKindToLuaSymbolKind(decl.kind),
			location: {
				path: decl.file,
				range: {
					startLine: range.start.line,
					startColumn: range.start.column,
					endLine: range.end.line,
					endColumn: range.end.column,
				},
			},
		});
	}
	if (externalGlobalSymbols) {
		for (let index = 0; index < externalGlobalSymbols.length; index += 1) {
			symbols.push(externalGlobalSymbols[index]);
		}
	}
	return symbols;
}
