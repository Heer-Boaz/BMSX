import { BindingEffect, matchForwardFunction, type BindingUses, type ForwardFunction } from './binding_uses';
import { LuaStaticSourceReads } from '../static/source_reads';
import { composeLuaBindingFacts, finishLuaBindingContribution, type LuaBindingContribution, type LuaBindingFacts, type LuaBindingWork, type LuaBodyInsertion } from './body_facts';
import { composeLuaBuiltinOperations, type LuaBuiltinOperationSite } from './builtin_operations';
import { createScopeId, type ScopeID, type ScopeKind, type SemanticScope } from './scope_facts';
import type { LuaSyntaxPoint, LuaSyntaxSpan } from '../syntax/source_locations';
import { hashText } from '../../../../machine/ts/common/hash';
import { HashMapBuilder } from '../../collections/hash_map';
import { SourceChangeMap } from '../../text/source_changes';
import {
	LuaAssignmentOperator,
	LuaBinaryOperator,
	LuaMemberOperator,
	LuaSyntaxKind,
	LuaTableFieldKind,
	LuaUnaryOperator,
	isRecursiveConstClosureDeclaration,
	isMultiReturnExpression,
	type LuaChunk,
	type LuaBlock,
	type LuaLocalAssignmentStatement,
	type LuaStatement,
	type LuaExpression,
	type LuaAssignableExpression,
	type LuaIdentifierExpression,
	type LuaMemberExpression,
	type LuaIndexExpression,
	type LuaCallExpression,
	type LuaFunctionExpression,
	type LuaForGenericStatement,
	type LuaTableConstructorExpression,
	type LuaTableIdentifierField,
	type LuaStructDeclarationStatement,
	type LuaBssDeclarationStatement,
	type LuaDataDeclarationStatement,
	type LuaRodataDeclarationStatement,
	type LuaFunctionDeclarationStatement,
	type LuaFunctionName,
	type LuaGlobalAttribute,
	type LuaStringLiteralExpression,
	type LuaReturnStatement,
	type LuaTypeReference,
} from '../syntax/ast';
import type { LuaSymbolEntry } from '../semantic_contracts';
import { parseLuaChunkWithRecovery, updateLuaChunk, type ParsedLuaChunk } from '../analysis/parse';
import { LuaCompletionAnalysis, LuaCompletion } from '../analysis/completion';
import type { LuaSyntaxError } from '../errors';
import { createSymbolId, type SemanticSymbolKind, type SymbolID } from './symbols';
import type { SemanticTokenFact, SemanticRole } from './tokens';
import type { LuaModuleLinkExports, LuaProjectModuleBindings } from './module_resolution';
import { LUA_BUILTIN_TABLE_ITERATOR_ARGUMENTS } from '../builtin_descriptors';
import {
	findLuaModuleExport,
	resolveBuiltinRequireArgument,
} from './module_bindings';
import {
	appendValueElement,
	appendValueIndex,
	appendValueInstance,
	appendValueMember,
	declarationValueSource,
	globalValueSource,
	semanticValueSourceKey,
	literalExpressionValueSource,
	NIL_VALUE_SOURCE,
	moduleImportValueSource,
	ownedValueSource,
	unknownValueSource,
	type CallValueEntry,
	type DeclarationSemanticValueSource,
	type DeclarationValueEntry,
	type FunctionReturnValueEntry,
	type FunctionSemanticValueSource,
	type FunctionValueFlowEntry,
	type MemberValueEntry,
	type ModuleValueEntry,
	type OwnedSemanticValueSource,
	type SemanticValueSource,
	type ValueAssignmentEntry,
} from './value_graph';
import { WorkspaceSymbolResolver } from './workspace_symbol_resolver';
import { isLanguageFormName } from './common';
import {
	resolveStaticLuaExpressionPath,
	resolveStaticLuaNamePath,
} from './expression_path';

export type { SymbolID } from './symbols';
export type { SemanticScope } from './scope_facts';
export type { LuaModuleBindings, LuaProjectModuleBindings } from './module_resolution';

const EMPTY_FILE_PATHS: readonly string[] = [];

export type Decl = {
	id: SymbolID;
	file: string;
	name: string;
	namePath: readonly string[];
	symbolKey: string;
	kind: SemanticSymbolKind;
	span: LuaSyntaxSpan;
	scope: ScopeID;
	visibleFrom: LuaSyntaxPoint;
	isGlobal: boolean;
	/** `global<const>`: a read-only declaration of the global (Lua 5.5 §3.3.7). */
	readOnly?: true;
	/** Only explicitly annotated locals carry a typed address view. */
	pointerType?: LuaTypeReference;
};

export type Ref = {
	file: string;
	name: string;
	namePath: readonly string[];
	symbolKey: string;
	span: LuaSyntaxSpan;
	target?: SymbolID;
	isWrite: boolean;
	isCall: boolean;
	referenceKind: 'identifier' | 'self' | 'member' | 'method';
	receiverScope?: ScopeID;
	/** Identifier storage, independent of a written declaration/navigation target. */
	binding?: FunctionSemanticValueSource;
	staticExpressionPath: string | null;
	receiverSymbolKey?: string;
	receiverValue?: SemanticValueSource;
	call?: CallValueEntry;
	/** How a name without a binding reaches its global (Lua 5.5 §2.2). */
	freeAccess?: LuaFreeNameAccess;
};

/** A free name is global by the implicit `global *` while no global declaration
 * is in scope; inside one, only a collective declaration admits it. */
export type LuaFreeNameAccess = 'implicit' | 'declared' | 'const' | 'undeclared';

export type LuaCallSite = {
	readonly expression: LuaCallExpression;
	readonly call: CallValueEntry;
	readonly calleeValue: SemanticValueSource | undefined;
	readonly reference: Ref | undefined;
	readonly directTarget: SymbolID | undefined;
};

export type MemberAccessEntry = {
	readonly span: LuaSyntaxSpan;
	readonly receiver: SemanticValueSource;
	readonly operator: LuaMemberOperator;
	readonly namePath?: readonly string[];
};

/** Identity of immutable binder facts, without retaining their syntax or lookup tables. */
export type LuaFileSemanticRevision = {
	readonly file: string;
	readonly revision: symbol;
};

export type FileSemanticData = LuaFileSemanticRevision & {
	readonly bindingUses: BindingUses;
	readonly bindingWork: Readonly<LuaBindingWork>;
	readonly source: string;
	readonly syntaxError: LuaSyntaxError | null;
	readonly chunk: LuaChunk;
	readonly annotationFacts: readonly SemanticTokenFact[];
	readonly decls: readonly Decl[];
	/** Binder order and multiplicity, for snapshot global enumeration. */
	readonly globalDecls: readonly Decl[];
	/** All authored root-global publications, separate from navigation precedence. */
	readonly globalStorageDecls: readonly Decl[];
	readonly scopes: readonly SemanticScope[];
	readonly scopesById: ReadonlyMap<ScopeID, SemanticScope>;
	readonly scopeParents: ReadonlyMap<ScopeID, ScopeID>;
	readonly refs: readonly Ref[];
	readonly memberAccesses: readonly MemberAccessEntry[];
	readonly declarationIdsBySyntax: ReadonlyMap<LuaIdentifierExpression, SymbolID>;
	readonly referencesBySyntax: ReadonlyMap<LuaIdentifierExpression, Ref>;
	readonly referencesByName: ReadonlyMap<string, readonly Ref[]>;
	readonly moduleReferences: readonly { value: string; span: LuaSyntaxSpan }[];
	readonly callSites: readonly LuaCallSite[];
	readonly declarationValues: readonly DeclarationValueEntry[];
	readonly declarationValuesByDeclaration: ReadonlyMap<SymbolID, readonly DeclarationValueEntry[]>;
	/** Calls/indexers without a reference record; other expressions reuse their existing facts. */
	readonly readValuesBySyntax: ReadonlyMap<LuaExpression, SemanticValueSource>;
	readonly ownedValuesBySyntax: ReadonlyMap<LuaExpression, OwnedSemanticValueSource>;
	readonly moduleValues: readonly ModuleValueEntry[];
	readonly memberValues: readonly MemberValueEntry[];
	readonly functionValueFlows: readonly FunctionValueFlowEntry[];
	readonly callValues: readonly CallValueEntry[];
	readonly valueAssignments: readonly ValueAssignmentEntry[];
};

export type LuaSemanticWorkspaceSnapshotInput = {
	path: string;
	source: string;
	parsed?: ParsedLuaChunk;
	chunk?: LuaChunk;
	analysis?: FileSemanticData;
};

export class LuaSemanticWorkspaceSnapshot {
	/** Unique across workspace lifetimes; a dependent cache need not retain this snapshot. */
	public readonly revision = Symbol();
	public readonly version: number;
	public readonly files: readonly FileSemanticData[];
	public readonly symbolResolver: WorkspaceSymbolResolver;
	private globalDecls: readonly Decl[] | undefined;
	private staticReadQuery: LuaStaticSourceReads | undefined;

	constructor(
		version: number,
		files: readonly FileSemanticData[],
		symbolResolver: WorkspaceSymbolResolver,
		public readonly linkExports: LuaModuleLinkExports,
	) {
		this.version = version;
		this.files = files;
		this.symbolResolver = symbolResolver;
	}

	public get staticSourceReads(): LuaStaticSourceReads {
		if (this.staticReadQuery === undefined) this.staticReadQuery = new LuaStaticSourceReads(this);
		return this.staticReadQuery;
	}

	public getFileData(path: string): FileSemanticData | undefined {
		return this.symbolResolver.getFileData(path);
	}

	public resolveModule(referrer: string, specifier: string): string | undefined {
		return this.symbolResolver.resolveModule(referrer, specifier);
	}

	public listGlobalDecls(): readonly Decl[] {
		if (this.globalDecls === undefined) {
			const globals: Decl[] = [];
			for (const file of this.files) {
				for (const decl of file.globalDecls) globals.push(decl);
			}
			this.globalDecls = globals;
		}
		return this.globalDecls;
	}

}

function createWorkspaceSnapshotFromIndex(index: LuaProjectIndex): LuaSemanticWorkspaceSnapshot {
	return new LuaSemanticWorkspaceSnapshot(
		index.getVersion(),
		index.orderedFiles,
		index.symbolResolver,
		index.linkExports,
	);
}

export function buildLuaSemanticWorkspaceSnapshot(
	sources: ReadonlyArray<LuaSemanticWorkspaceSnapshotInput>,
	moduleBindings: LuaProjectModuleBindings,
	linkExports?: LuaModuleLinkExports,
): LuaSemanticWorkspaceSnapshot {
	const workspace = new LuaSemanticWorkspace(moduleBindings);
	if (linkExports !== undefined) workspace.setLinkExports(linkExports);
	const analyses = new Array<FileSemanticData>(sources.length);
	for (let index = 0; index < sources.length; index += 1) {
		const source = sources[index];
		if (source.analysis) {
			analyses[index] = source.analysis;
			continue;
		}
		const chunk = source.chunk ?? source.parsed?.chunk ?? parseLuaChunkWithRecovery(source.source, source.path).chunk;
		if (chunk.syntaxError) {
			throw new Error(`[LuaSemanticWorkspace] Syntax error in ${source.path}: ${chunk.syntaxError.message}`);
		}
		analyses[index] = buildLuaFileSemanticData(
			source.source,
			source.path,
			undefined,
			chunk,
		);
	}
	workspace.updateFiles(analyses);
	return workspace.getSnapshot();
}

type Scope = {
	owner: SemanticBuilder;
	id: ScopeID;
	kind: ScopeKind;
	startInclusive: LuaSyntaxPoint;
	endExclusive: LuaSyntaxPoint;
	parent: Scope;
	bindings: Map<string, InternalBinding>;
	declarations: InternalDecl[];
	implicitSelfValue?: OwnedSemanticValueSource;
	/** The innermost `global [<const>] *` of this block. */
	globalCollective?: 'declared' | 'const';
	/** A global declaration voids the implicit `global *` in this block. */
	declaresGlobals?: true;
};

type InternalDecl = Decl & {
	/** Build-local publication slot; never retained by a published fact. */
	publicationSlot: number;
	scopeRef: Scope;
	active: boolean;
	valueSource: DeclarationSemanticValueSource;
	/** Publication destination, not lexical storage or declaration identity. */
	globalPublication?: SemanticValueSource;
	/** A `global` declaration: the name is the global itself, not storage of its own. */
	globalDeclaration?: true;
};

type ImplicitReceiverBinding = {
	readonly kind: 'receiver';
	readonly name: 'self';
	readonly id: ScopeID;
	readonly scopeRef: Scope;
	readonly valueSource: OwnedSemanticValueSource;
};

type InternalBinding = InternalDecl | ImplicitReceiverBinding;

// lparser.c searchvar/buildvar: the innermost collective declaration decides;
// without one, any global declaration in scope leaves free names undeclared.
function freeNameAccessFrom(start: Scope | null): LuaFreeNameAccess {
	let declared = false;
	for (let scope = start; scope; scope = scope.parent) {
		if (scope.globalCollective !== undefined) return scope.globalCollective;
		if (scope.declaresGlobals) declared = true;
	}
	return declared ? 'undeclared' : 'implicit';
}

/** An implicit global: the model's record of a free name's global, not a declaration in scope. */
function isFreeBinding(binding: InternalBinding): boolean {
	return binding.kind !== 'receiver' && binding.isGlobal && binding.globalDeclaration !== true;
}

type ResolvedNamePath = {
	readonly namePath: string[] | null;
	readonly decl: InternalDecl | null;
	readonly valueSource: SemanticValueSource;
};

const UNKNOWN_EXPRESSION_VALUE: ResolvedNamePath = {
	namePath: null,
	decl: null,
	valueSource: unknownValueSource(),
};

type ExpressionContext = {
	tableBaseDecl: InternalDecl;
	tableBasePath: readonly string[];
	tableOwner?: SemanticValueSource;
};

type FunctionValueFlowState = {
	id: ScopeID;
	expression: LuaFunctionExpression;
	declaration: SymbolID | undefined;
	functionValue: OwnedSemanticValueSource;
	parameters: FunctionSemanticValueSource[];
	receiverProjection?: SemanticValueSource;
	implicitReceiver: boolean;
	completion: LuaCompletion;
	outer?: ReadonlySet<SymbolID>;
	resultCount?: number;
	declarationIds: SymbolID[];
	ownedValues: OwnedSemanticValueSource[];
	members: MemberValueEntry[];
	calls: CallValueEntry[];
	assignments: ValueAssignmentEntry[];
	returns: FunctionReturnValueEntry[];
};

type AssignmentTargetInfo = {
	decl: InternalDecl;
	namePath: readonly string[];
	path: string | null;
	valueTarget?: SemanticValueSource;
	memberBaseDecl?: InternalDecl;
	memberOwner?: SemanticValueSource;
};

export function buildLuaFileSemanticData(
	source: string,
	path: string,
	parsed?: ParsedLuaChunk,
	chunk?: LuaChunk,
): FileSemanticData {
	const retainedChunk = chunk ?? parsed?.chunk ?? parseLuaChunkWithRecovery(source, path).chunk;
	const tokens = retainedChunk.tokens;
	const eof = tokens.get(tokens.length - 1);
	const builder = new SemanticBuilder({
		path,
		chunk: retainedChunk,
		documentEndExclusive: {
			unit: eof.unit,
			offset: eof.end + 1,
		},
	});
	const result = builder.build();
	const decls = result.decls;
	const globalDecls: Decl[] = [];
	const globalStorageDecls: Decl[] = [];
	for (const decl of decls) {
		if (decl.isGlobal) {
			globalDecls.push(decl);
			if (decl.namePath.length === 1) globalStorageDecls.push(decl);
		}
	}
	const scopes = result.scopes;
	const scopesById = new Map<ScopeID, SemanticScope>();
	for (const scope of scopes) scopesById.set(scope.id, scope);
	const scopeParents = result.scopeParents;
	const referencesByName = new Map<string, Ref[]>();
	for (const ref of result.refs) {
		const bucket = referencesByName.get(ref.name);
		if (bucket === undefined) referencesByName.set(ref.name, [ref]);
		else bucket.push(ref);
	}
	const values = composeLuaBuiltinOperations(result.builtinOperations, globalStorageDecls,
		result.declarationValues, result.functionValueFlows, result.valueAssignments);
	const refs = result.refs;
	return {
		file: path,
		bindingWork: builder.work,
		bindingUses: result.bindingUses,
		revision: Symbol(),
		source,
		syntaxError: retainedChunk.syntaxError,
		chunk: retainedChunk,
		annotationFacts: result.annotationFacts,
		decls,
		globalDecls,
		globalStorageDecls,
		scopes,
		scopesById,
		scopeParents,
		refs,
		memberAccesses: result.memberAccesses,
		declarationIdsBySyntax: result.declarationIdsBySyntax,
		referencesBySyntax: result.referencesBySyntax,
		referencesByName,
		moduleReferences: result.moduleReferences,
		callSites: result.callSites,
		declarationValues: values.declarationValues,
		declarationValuesByDeclaration: values.declarationValuesByDeclaration,
		readValuesBySyntax: result.readValuesBySyntax,
		ownedValuesBySyntax: result.ownedValuesBySyntax,
		moduleValues: result.moduleValues,
		memberValues: result.memberValues,
		functionValueFlows: values.functionValueFlows,
		callValues: result.callValues,
		valueAssignments: values.valueAssignments,
	};
}

class LuaProjectIndex {
	private readonly files: Map<string, FileSemanticData> = new Map();
	private readonly symbols = new HashMapBuilder<SymbolID, Decl>(hashText);
	/** Symbol insertion order differs from navigation file precedence after edits. */
	private readonly storageContributions = new Map<string, readonly Decl[]>();
	private readonly globalsByKey: Map<string, SymbolID> = new Map();
	private readonly globalsSources: Map<string, Map<SymbolID, Decl>> = new Map();
	private readonly fileOrder: Map<string, number> = new Map();
	public orderedFiles: readonly FileSemanticData[] = [];
	private resolver: WorkspaceSymbolResolver | undefined;
	private version = 0;
	private nextFileOrder = 1;
	public linkExports: LuaModuleLinkExports = new Map();

	constructor(private moduleBindings: LuaProjectModuleBindings) {}

	public get symbolResolver(): WorkspaceSymbolResolver {
		if (this.resolver === undefined) this.resolver = this.buildWorkspaceSymbolResolver();
		return this.resolver;
	}

	public setModuleBindings(bindings: LuaProjectModuleBindings): boolean {
		if (bindings === this.moduleBindings) return false;
		this.moduleBindings = bindings;
		this.resolver = undefined;
		this.version += 1;
		return true;
	}

	public setLinkExports(exports: LuaModuleLinkExports): boolean {
		if (exports === this.linkExports) return false;
		this.linkExports = exports;
		this.version += 1;
		return true;
	}

	public updateFile(file: string, source: string, input?: ParsedLuaChunk | SourceChangeMap): FileSemanticData {
		const current = this.files.get(file);
		if (current && current.source === source && (input === undefined || input instanceof SourceChangeMap || current.chunk === input.chunk)) {
			return current;
		}
		const parsed = input instanceof SourceChangeMap ? updateLuaChunk(current!.chunk, source, input) : input;
		const data = buildLuaFileSemanticData(source, file, parsed);
		this.replaceIndexedFile(file, data);
		this.commitFileChanges();
		return data;
	}

	public updateFiles(
		files: readonly FileSemanticData[],
		removedFiles: readonly string[] = EMPTY_FILE_PATHS,
	): boolean {
		let changed = false;
		for (let index = 0; index < removedFiles.length; index += 1) {
			const file = removedFiles[index];
			const current = this.files.get(file);
			if (!current) {
				continue;
			}
			this.removeFileData(current);
			this.files.delete(file);
			this.fileOrder.delete(file);
			changed = true;
		}
		for (let index = 0; index < files.length; index += 1) {
			const data = files[index];
			const file = data.file;
			changed = this.replaceIndexedFile(file, data) || changed;
		}
		if (changed) {
			this.commitFileChanges();
		}
		return changed;
	}

	public getVersion(): number {
		return this.version;
	}

	public getFileData(file: string): FileSemanticData | undefined {
		return this.files.get(file);
	}

	private applyFileData(data: FileSemanticData): void {
		for (let i = 0; i < data.decls.length; i += 1) {
			const decl = data.decls[i];
			this.symbols.set(decl.id, decl);
		}
		for (const decl of data.globalDecls) this.addGlobalDecl(decl);
		this.storageContributions.set(data.file, data.globalStorageDecls);
	}

	private removeFileData(data: FileSemanticData): void {
		for (let i = 0; i < data.decls.length; i += 1) {
			const decl = data.decls[i];
			this.symbols.delete(decl.id);
		}
		for (const decl of data.globalDecls) this.removeGlobalDecl(decl);
		this.storageContributions.delete(data.file);
	}

	private addGlobalDecl(decl: Decl): void {
		const key = decl.symbolKey;
		let bucket = this.globalsSources.get(key);
		if (!bucket) {
			bucket = new Map();
			this.globalsSources.set(key, bucket);
		}
		bucket.set(decl.id, decl);
		const current = this.globalsByKey.get(key) ;
		const selected = this.selectGlobalForKey(bucket);
		if (selected !== current) this.globalsByKey.set(key, selected);
	}

	private removeGlobalDecl(decl: Decl): void {
		const key = decl.symbolKey;
		const bucket = this.globalsSources.get(key);
		if (!bucket) {
			if (this.globalsByKey.get(key) === decl.id) {
				this.globalsByKey.delete(key);
			}
			return;
		}
		bucket.delete(decl.id);
		if (bucket.size === 0) {
			this.globalsSources.delete(key);
			if (this.globalsByKey.get(key) === decl.id) {
				this.globalsByKey.delete(key);
			}
			return;
		}
		const current = this.globalsByKey.get(key) ;
		const selected = this.selectGlobalForKey(bucket);
		if (selected !== current) this.globalsByKey.set(key, selected);
	}

	private selectGlobalForKey(bucket: Map<SymbolID, Decl>): SymbolID {
		let selected: Decl | undefined;
		let best = Number.POSITIVE_INFINITY;
		for (const declaration of bucket.values()) {
			const order = this.fileOrder.get(declaration.file)!;
			// Navigation precedence is source-defined, never allocated-ID order.
			if (order < best) {
				best = order;
				selected = declaration;
			} else if (order === best) {
				const locations = this.files.get(declaration.file)!.chunk.locations;
				if (locations.offset(declaration.span.unit, declaration.span.start)
					< locations.offset(selected!.span.unit, selected!.span.start)) selected = declaration;
			}
		}
		return selected!.id;
	}

	private ensureFileOrder(file: string): number {
		const existing = this.fileOrder.get(file);
		if (existing !== undefined) {
			return existing;
		}
		const order = this.nextFileOrder;
		this.fileOrder.set(file, order);
		this.nextFileOrder += 1;
		return order;
	}

	private buildOrderedFiles(): FileSemanticData[] {
		const orderedFiles = Array.from(this.files.values());
		orderedFiles.sort((left, right) => this.fileOrder.get(left.file)! - this.fileOrder.get(right.file)!);
		return orderedFiles;
	}

	private buildWorkspaceSymbolResolver(): WorkspaceSymbolResolver {
		const globals = new Map(this.globalsByKey);
		return new WorkspaceSymbolResolver({
			files: this.orderedFiles,
			declarations: this.symbols.snapshot(),
			globalStorage: Array.from(this.storageContributions.values()),
			globals,
			moduleBindings: this.moduleBindings,
		});
	}

	private replaceIndexedFile(file: string, data: FileSemanticData): boolean {
		const current = this.files.get(file);
		if (current === data) {
			return false;
		}
		if (current) {
			this.removeFileData(current);
		}
		this.files.set(file, data);
		this.ensureFileOrder(file);
		this.applyFileData(data);
		return true;
	}

	private commitFileChanges(): void {
		this.orderedFiles = this.buildOrderedFiles();
		this.resolver = undefined;
		this.version += 1;
	}
}

type CapturedBinding =
	| { readonly kind: 'free'; readonly access: LuaFreeNameAccess }
	| { readonly kind: 'receiver'; readonly value: OwnedSemanticValueSource }
	| { readonly kind: 'declaration'; readonly id: SymbolID; readonly scope: ScopeID; readonly global: boolean; readonly unknownRead: boolean; readonly access: LuaFreeNameAccess | undefined };

type CachedBody = {
	readonly file: string;
	readonly parentScope: ScopeID;
	readonly rootScope: ScopeID;
	readonly declaration: SymbolID | undefined;
	readonly scopeKind: 'function' | 'method';
	readonly receiverKey: string | undefined;
	readonly functionValue: OwnedSemanticValueSource;
	readonly inputs: ReadonlyMap<string, CapturedBinding>;
	readonly contribution: LuaBindingContribution;
};

// Syntax owns lifetime: no file-generation chain or retained traversal environment.
// Contributions retain child edges, not duplicate flattened descendant facts.
const bodyFacts = new WeakMap<LuaFunctionExpression, CachedBody>();

class SemanticBuilder {
	public readonly work: LuaBindingWork = { boundFunctions: 0, reusedFunctions: 0, visitedStatements: 0, visitedExpressions: 0 };
	private readonly parent: SemanticBuilder | undefined;
	private readonly externalInputs: Map<string, CapturedBinding> | undefined;
	private readonly bodyInsertions: LuaBodyInsertion[] = [];
	private readonly chunk: LuaChunk;
	private readonly path: string;
	private readonly documentEndExclusive: LuaSyntaxPoint;
	private readonly annotationFacts: SemanticTokenFact[] = [];
	private readonly scopeStack: Scope[] = [];
	private fileScope: Scope;
	private readonly scopes: Scope[] = [];
	private readonly decls: InternalDecl[] = [];
	private readonly declById: Map<SymbolID, InternalDecl> = new Map();
	private readonly refs: Ref[] = [];
	private readonly memberAccesses: MemberAccessEntry[] = [];
	private readonly declarationIdsBySyntax: Map<LuaIdentifierExpression, SymbolID> = new Map();
	private readonly referencesBySyntax: Map<LuaIdentifierExpression, Ref> = new Map();
	private readonly moduleReferences: { value: string; span: LuaSyntaxSpan }[] = [];
	private readonly callSites: LuaCallSite[] = [];
	private readonly declarationValues: DeclarationValueEntry[] = [];
	private readonly readValuesBySyntax = new Map<LuaExpression, SemanticValueSource>();
	private readonly ownedValuesBySyntax = new Map<LuaExpression, OwnedSemanticValueSource>();
	private readonly builtinOperations: LuaBuiltinOperationSite[] = [];
	private readonly unknownValueDeclarations: Set<SymbolID> = new Set();
	private readonly memberValues: MemberValueEntry[] = [];
	private readonly functionValueFlows: FunctionValueFlowEntry[] = [];
	private readonly completionAnalysis = new LuaCompletionAnalysis();
	private readonly callValues: CallValueEntry[] = [];
	private readonly valueAssignments: ValueAssignmentEntry[] = [];
	private readonly moduleExport: LuaReturnStatement | undefined;
	private readonly bypassingModuleReturns: LuaReturnStatement[] = [];
	private moduleValue: ModuleValueEntry | undefined;
	private readonly functionValueFlowStack: FunctionValueFlowState[] = [];
	private effects?: Map<SymbolID, BindingEffect>;
	private outer?: Set<SymbolID>;
	private forwards?: Map<LuaLocalAssignmentStatement, readonly ForwardFunction[]>;
	private conditionalDepth = 0;
	private moduleContinuation = true;

	constructor(options: {
		parent?: SemanticBuilder;
		chunk: LuaChunk;
		path: string;
		documentEndExclusive: LuaSyntaxPoint;
	}) {
		this.parent = options.parent;
		if (this.parent !== undefined) {
			this.scopeStack.push(this.parent.currentScope());
			this.fileScope = this.parent.fileScope;
			this.externalInputs = new Map();
		}
		this.chunk = options.chunk;
		this.moduleExport = this.parent === undefined ? findLuaModuleExport(this.chunk) : undefined;
		this.path = options.path;
		this.documentEndExclusive = options.documentEndExclusive;
	}

	public build(): LuaBindingFacts & { bindingUses: BindingUses } {
		this.enterScope(
			{ unit: this.chunk.span.unit, offset: 0 },
			this.documentEndExclusive,
			'path',
		);
		this.visitBlock(this.chunk);
		this.leaveScope();
		return composeLuaBindingFacts(this.finish());
	}

	private finish(): LuaBindingContribution {
		const decls = this.decls.map(toDecl);
		const scopeParents = new Map<ScopeID, ScopeID>();
		const scopes = this.scopes.map(scope => {
			if (scope.parent) scopeParents.set(scope.id, scope.parent.id);
			return {
				id: scope.id, kind: scope.kind,
				startInclusive: scope.startInclusive, endExclusive: scope.endExclusive,
				declarations: scope.declarations.map(decl => decls[decl.publicationSlot]),
				implicitSelfValue: scope.implicitSelfValue,
			};
		});
		return finishLuaBindingContribution({
			decls,
			scopeParents,
			scopes,
			refs: this.refs,
			memberAccesses: this.memberAccesses,
			declarationIdsBySyntax: this.declarationIdsBySyntax,
			referencesBySyntax: this.referencesBySyntax,
			annotationFacts: this.annotationFacts,
			callSites: this.callSites,
			declarationValues: this.declarationValues,
			builtinOperations: this.builtinOperations,
			readValuesBySyntax: this.readValuesBySyntax,
			ownedValuesBySyntax: this.ownedValuesBySyntax,
			moduleValues: this.moduleValue === undefined ? [] : [this.moduleValue],
			memberValues: this.memberValues,
			functionValueFlows: this.functionValueFlows,
			callValues: this.callValues,
			valueAssignments: this.valueAssignments,
			moduleReferences: this.moduleReferences,
		}, this.bodyInsertions, { effects: this.effects, forwards: this.forwards });
	}

	private visitStatement(statement: LuaStatement): void {
		this.work.visitedStatements++;
		switch (statement.kind) {
			case LuaSyntaxKind.LocalAssignmentStatement: {
				const localAssignment = statement;
				const pending: InternalDecl[] = [];
				for (let index = 0; index < localAssignment.names.length; index += 1) {
					const name = localAssignment.names[index];
					const kind = localAssignment.attributes[index] !== null ? 'constant' : 'local';
					const decl = this.declareLocal(name, kind, false);
					pending.push(decl);
					const pointerTypeRef = localAssignment.pointerTypeRefs[index];
					if (pointerTypeRef !== null) {
						decl.pointerType = pointerTypeRef;
						for (const lengthExpression of pointerTypeRef.arrayLengths) {
							if (lengthExpression) {
								this.visitExpression(lengthExpression, { tableBaseDecl: null, tableBasePath: null });
							}
						}
					}
				}
				if (isRecursiveConstClosureDeclaration(localAssignment)) {
					this.activateDecl(pending[0], pending[0].visibleFrom);
				}
				const valueLimit = localAssignment.values.length;
				for (let index = 0; index < valueLimit; index += 1) {
					const valueExpression = localAssignment.values[index];
					const targetDecl = pending[index];
					const context: ExpressionContext = {
						tableBaseDecl: targetDecl,
						tableBasePath: targetDecl?.namePath,
					};
					if (targetDecl) {
						context.tableOwner = targetDecl.valueSource;
					}
					const valueInfo = this.visitExpression(valueExpression, context);
					if (targetDecl) {
						this.setDeclarationValue(targetDecl, valueInfo.valueSource, statement, index);
					}
				}
				for (let index = 0; index < pending.length; index += 1) {
					if (index >= localAssignment.values.length) {
						const source = valueLimit > 0 && isMultiReturnExpression(localAssignment.values[valueLimit - 1])
							? unknownValueSource() : NIL_VALUE_SOURCE;
						this.setDeclarationValue(pending[index], source, statement, index);
					}
					this.activateDecl(pending[index], { unit: localAssignment.span.unit, offset: localAssignment.span.end });
				}
				break;
			}
			case LuaSyntaxKind.GlobalDeclarationStatement: {
				const scope = this.currentScope();
				if (statement.collective !== null) {
					scope.globalCollective = statement.collective.attribute === 'const' ? 'const' : 'declared';
					break;
				}
				const pending: InternalDecl[] = [];
				for (let index = 0; index < statement.names.length; index += 1) {
					pending.push(this.declareGlobalName(statement.names[index], statement.attributes[index]));
				}
				// The initialization still sees the scope before these names (lparser.c globalnames).
				for (let index = 0; index < statement.values.length; index += 1) {
					const targetDecl = pending[index];
					const context: ExpressionContext = { tableBaseDecl: targetDecl, tableBasePath: targetDecl?.namePath };
					if (targetDecl) context.tableOwner = targetDecl.valueSource;
					const valueInfo = this.visitExpression(statement.values[index], context);
					if (targetDecl) this.setDeclarationValue(targetDecl, valueInfo.valueSource, statement, index);
				}
				const valueLimit = statement.values.length;
				for (let index = 0; index < pending.length; index += 1) {
					// Without an initialization the global keeps its value.
					if (valueLimit !== 0 && index >= valueLimit) {
						this.setDeclarationValue(pending[index], isMultiReturnExpression(statement.values[valueLimit - 1])
							? unknownValueSource() : NIL_VALUE_SOURCE, statement, index);
					}
					this.activateDecl(pending[index], { unit: statement.span.unit, offset: statement.span.end });
				}
				scope.declaresGlobals = true;
				break;
			}
			case LuaSyntaxKind.GlobalFunctionStatement: {
				// lparser.c globalfunc: the name is in scope in its own body.
				const decl = this.declareGlobalName(statement.name, null);
				this.activateDecl(decl, decl.visibleFrom);
				this.currentScope().declaresGlobals = true;
				const functionValue = this.createExpressionValueSource(statement.functionExpression);
				this.setDeclarationValue(decl, functionValue, statement, 0);
				this.bindRetainedBody(statement.functionExpression, undefined, functionValue, decl.id, 'function');
				break;
			}
			case LuaSyntaxKind.LocalFunctionStatement: {
				const localFunction = statement;
				const decl = this.declareLocal(localFunction.name, 'function', true);
				const functionValue = this.createExpressionValueSource(localFunction.functionExpression);
				this.setDeclarationValue(decl, functionValue, statement, 0);
				this.bindRetainedBody(
					localFunction.functionExpression,
					undefined,
					functionValue,
					decl.id,
					'function',
				);
				break;
			}
			case LuaSyntaxKind.FunctionDeclarationStatement: {
				const functionDeclaration = statement;
				const namePath = buildFunctionNamePath(functionDeclaration.name);
				const functionOwner = this.resolveMemberOwnerSource(namePath);
				const identifierTarget = namePath.length === 1
					? this.handleIdentifierExpression(functionDeclaration.name.path[0], true, false, 'function')
					: undefined;
				const declarationName = functionDeclaration.name.method
					?? functionDeclaration.name.path[functionDeclaration.name.path.length - 1];
				const decl = identifierTarget
					? identifierTarget.decl
					: this.declareMember(namePath, declarationName, undefined, functionOwner!, 'function');
				if (!identifierTarget) {
					this.recordFunctionNameReferences(functionDeclaration);
					this.recordFunctionDeclarationWriteReference(functionDeclaration, decl, functionOwner!);
				}
				const functionPath = functionDeclaration.name.path;
				const baseNames = new Array<string>(functionPath.length);
				for (let pathIndex = 0; pathIndex < functionPath.length; pathIndex += 1) {
					baseNames[pathIndex] = functionPath[pathIndex].name;
				}
				const methodName = functionDeclaration.name.method?.name;
				const methodReceiverClass = methodName ? functionOwner : undefined;
				let methodSelfPath = methodName ? baseNames : undefined;
				if (!methodSelfPath
					&& baseNames.length > 1
					&& functionDeclaration.functionExpression.parameters[0]?.name === 'self') {
					methodSelfPath = baseNames.slice(0, -1);
				}
				const functionValue = this.createExpressionValueSource(functionDeclaration.functionExpression);
				if (decl) this.setDeclarationValue(decl, functionValue, statement, 0);
				else this.recordValueFlow(identifierTarget.valueSource, functionValue, 'value', statement, 0);
				this.bindRetainedBody(
					functionDeclaration.functionExpression,
					methodSelfPath,
					functionValue,
					decl?.id,
					methodName === undefined ? 'function' : 'method',
					methodReceiverClass,
				);
				break;
			}
			case LuaSyntaxKind.AssignmentStatement: {
				const assignment = statement;
				const isAssignment = assignment.operator === LuaAssignmentOperator.Assign;
				const targets: AssignmentTargetInfo[] = [];
				for (let index = 0; index < assignment.left.length; index += 1) {
					targets.push(this.handleAssignmentTarget(assignment.left[index]));
				}
				for (let index = 0; index < assignment.right.length; index += 1) {
					const targetInfo = targets[index];
					const context: ExpressionContext = targetInfo && isAssignment
						? {
							tableBaseDecl: targetInfo.decl,
							tableBasePath: targetInfo.decl ? targetInfo.decl.namePath : targetInfo.namePath,
						}
						: { tableBaseDecl: null, tableBasePath: null };
					if (targetInfo?.decl && isAssignment) {
						context.tableOwner = targetInfo.decl.valueSource;
					}
					const valueExpression = assignment.right[index];
					if (valueExpression.kind === LuaSyntaxKind.FunctionExpression && isAssignment) {
						const targetPath = targetInfo?.namePath;
						let selfPath: readonly string[] | undefined;
						if (targetPath
							&& targetPath.length > 1
							&& valueExpression.parameters[0]?.name === 'self') {
							selfPath = targetPath.slice(0, -1);
						}
						const functionValue = this.createExpressionValueSource(valueExpression);
						this.bindRetainedBody(valueExpression, selfPath, functionValue, targetInfo?.decl?.id, 'function');
						if (targetInfo?.decl) {
							this.setDeclarationValue(targetInfo.decl, functionValue, statement, index);
						}
						if (targetInfo?.valueTarget) {
							this.recordValueFlow(targetInfo.valueTarget, functionValue, 'value', statement, index);
						}
						continue;
					}
					const valueInfo = this.visitExpression(valueExpression, context);
					const source = isAssignment ? valueInfo.valueSource : unknownValueSource();
					if (targetInfo?.decl) {
						this.setDeclarationValue(targetInfo.decl, source, statement, index);
					}
					if (targetInfo?.valueTarget) {
						this.recordValueFlow(targetInfo.valueTarget, source, 'value', statement, index);
					}
				}
				for (let index = 0; index < assignment.left.length; index += 1) {
					if (index >= assignment.right.length) {
						const source = assignment.right.length > 0
							&& isMultiReturnExpression(assignment.right[assignment.right.length - 1])
							? unknownValueSource() : NIL_VALUE_SOURCE;
						const targetInfo = targets[index];
						if (targetInfo.decl) this.setDeclarationValue(targetInfo.decl, source, statement, index);
						if (targetInfo.valueTarget) this.recordValueFlow(targetInfo.valueTarget, source, 'value', statement, index);
					}
				}
				break;
			}
			case LuaSyntaxKind.ReturnStatement: {
				const returnStatement = statement;
				let returnValue: SemanticValueSource = NIL_VALUE_SOURCE;
				for (let index = 0; index < returnStatement.expressions.length; index += 1) {
					const valueInfo = this.visitExpression(
						returnStatement.expressions[index],
						{
							tableBaseDecl: null,
							tableBasePath: null,
						},
					);
					if (index === 0) {
						returnValue = valueInfo.valueSource;
					}
				}
				const flow = this.functionValueFlowStack[this.functionValueFlowStack.length - 1];
				if (flow) {
					const values = returnStatement.expressions;
					const count = values.length;
					if (count > 0 && isMultiReturnExpression(values[count - 1])) flow.resultCount = undefined;
					else if (flow.returns.length === 0 && flow.completion === LuaCompletion.None) flow.resultCount = count;
					else if (flow.resultCount !== count) flow.resultCount = undefined;
					flow.returns.push({
						statement: returnStatement,
						firstValue: returnValue,
					});
				} else if (statement === this.moduleExport) {
					this.moduleValue = {
						file: this.path, source: returnValue,
						statement, bypassingReturns: this.bypassingModuleReturns,
					};
				} else this.bypassingModuleReturns.push(statement);
				this.moduleContinuation = false;
				break;
			}
			case LuaSyntaxKind.IfStatement: {
				const ifStatement = statement;
				for (let index = 0; index < ifStatement.clauses.length; index += 1) {
					const clause = ifStatement.clauses[index];
					if (index > 0) this.conditionalDepth++;
					if (clause.condition) {
						this.visitExpression(clause.condition, { tableBaseDecl: null, tableBasePath: null });
					}
					if (index === 0) this.conditionalDepth++;
					this.enterScope(
						{ unit: clause.block.span.unit, offset: clause.block.startInclusive },
						{ unit: clause.block.span.unit, offset: clause.block.endExclusive },
						'block',
					);
					this.visitBlock(clause.block);
					this.leaveScope();
					this.conditionalDepth--;
				}
				break;
			}
			case LuaSyntaxKind.WhileStatement: {
				const whileStatement = statement;
				this.conditionalDepth++;
				this.visitExpression(whileStatement.condition, { tableBaseDecl: null, tableBasePath: null });
				this.enterScope(
					{ unit: whileStatement.block.span.unit, offset: whileStatement.block.startInclusive },
					{ unit: whileStatement.block.span.unit, offset: whileStatement.block.endExclusive },
					'loop',
				);
				this.visitBlock(whileStatement.block);
				this.leaveScope();
				this.conditionalDepth--;
				break;
			}
			case LuaSyntaxKind.RepeatStatement: {
				const repeatStatement = statement;
				this.conditionalDepth++;
				this.enterScope(
					{ unit: repeatStatement.block.span.unit, offset: repeatStatement.block.startInclusive },
					{ unit: repeatStatement.span.unit, offset: repeatStatement.span.end + 1 },
					'loop',
				);
				this.visitBlock(repeatStatement.block);
				this.visitExpression(repeatStatement.condition, { tableBaseDecl: null, tableBasePath: null });
				this.leaveScope();
				this.conditionalDepth--;
				break;
			}
			case LuaSyntaxKind.ForNumericStatement: {
				const forNumeric = statement;
				this.visitExpression(forNumeric.start, { tableBaseDecl: null, tableBasePath: null });
				this.visitExpression(forNumeric.limit, { tableBaseDecl: null, tableBasePath: null });
				if (forNumeric.step) {
					this.visitExpression(forNumeric.step, { tableBaseDecl: null, tableBasePath: null });
				}
				this.conditionalDepth++;
				this.enterScope(
					{ unit: forNumeric.block.span.unit, offset: forNumeric.block.startInclusive },
					{ unit: forNumeric.block.span.unit, offset: forNumeric.block.endExclusive },
					'loop',
				);
				const variable = this.declareLocal(forNumeric.variable, 'constant', true);
				this.unknownValueDeclarations.add(variable.id);
				this.setDeclarationValue(variable, unknownValueSource(), statement, 0);
				this.visitBlock(forNumeric.block);
				this.leaveScope();
				this.conditionalDepth--;
				break;
			}
			case LuaSyntaxKind.ForGenericStatement: {
				const forGeneric = statement;
				for (let index = 0; index < forGeneric.iterators.length; index += 1) {
					this.visitExpression(forGeneric.iterators[index], { tableBaseDecl: null, tableBasePath: null });
				}
				const iterator = this.resolveGenericForTableSource(forGeneric);
				this.conditionalDepth++;
				this.enterScope(
					{ unit: forGeneric.block.span.unit, offset: forGeneric.block.startInclusive },
					{ unit: forGeneric.block.span.unit, offset: forGeneric.block.endExclusive },
					'loop',
				);
				for (let index = 0; index < forGeneric.variables.length; index += 1) {
					const variable = this.declareLocal(forGeneric.variables[index], index === 0 ? 'constant' : 'local', true);
					if (index === 0) {
						this.unknownValueDeclarations.add(variable.id);
					}
					const declaration = this.setDeclarationValue(variable, unknownValueSource(), statement, index);
					if (iterator !== undefined && index === 1) {
						this.builtinOperations.push({ kind: 'iterator', name: iterator.name, table: iterator.table, declaration });
					}
				}
				this.visitBlock(forGeneric.block);
				this.leaveScope();
				this.conditionalDepth--;
				break;
			}
			case LuaSyntaxKind.DoStatement: {
				const doStatement = statement;
				this.enterScope(
					{ unit: doStatement.block.span.unit, offset: doStatement.block.startInclusive },
					{ unit: doStatement.block.span.unit, offset: doStatement.block.endExclusive },
					'block',
				);
				this.visitBlock(doStatement.block);
				this.leaveScope();
				break;
			}
			case LuaSyntaxKind.CallStatement: {
				const callStatement = statement;
				this.visitExpression(callStatement.expression, { tableBaseDecl: null, tableBasePath: null });
				break;
			}
			case LuaSyntaxKind.StructDeclarationStatement: {
				const structDeclaration = statement as LuaStructDeclarationStatement;
				this.declareType(structDeclaration.name);
				for (const field of structDeclaration.fields) {
					for (const lengthExpression of field.typeRef.arrayLengths) {
						if (lengthExpression) {
							this.visitExpression(lengthExpression, { tableBaseDecl: null, tableBasePath: null });
						}
					}
				}
				break;
			}
			case LuaSyntaxKind.BssDeclarationStatement: {
				const bssDeclaration = statement as LuaBssDeclarationStatement;
				this.declareBss(bssDeclaration.name);
				for (const lengthExpression of bssDeclaration.typeRef.arrayLengths) {
					if (lengthExpression) {
						this.visitExpression(lengthExpression, { tableBaseDecl: null, tableBasePath: null });
					}
				}
				break;
			}
			case LuaSyntaxKind.DataDeclarationStatement: {
				const dataDeclaration = statement as LuaDataDeclarationStatement;
				this.declareData(dataDeclaration.name);
				for (const lengthExpression of dataDeclaration.typeRef.arrayLengths) {
					if (lengthExpression) {
						this.visitExpression(lengthExpression, { tableBaseDecl: null, tableBasePath: null });
					}
				}
				this.visitExpression(dataDeclaration.initializer, { tableBaseDecl: null, tableBasePath: null });
				break;
			}
			case LuaSyntaxKind.RodataDeclarationStatement: {
				const rodataDeclaration = statement as LuaRodataDeclarationStatement;
				this.declareRodata(rodataDeclaration.name);
				for (const lengthExpression of rodataDeclaration.typeRef.arrayLengths) {
					if (lengthExpression) {
						this.visitExpression(lengthExpression, { tableBaseDecl: null, tableBasePath: null });
					}
				}
				this.visitExpression(rodataDeclaration.initializer, { tableBaseDecl: null, tableBasePath: null });
				break;
			}
			case LuaSyntaxKind.ErrorStatement:
				this.visitExpression(statement.expression, { tableBaseDecl: null, tableBasePath: null });
				break;
			default: {
				this.visitGenericStatement(statement);
				break;
			}
		}
	}

	private visitGenericStatement(statement: LuaStatement): void {
		switch (statement.kind) {
			case LuaSyntaxKind.GotoStatement:
				this.moduleContinuation = false;
				return;
			case LuaSyntaxKind.LabelStatement:
			case LuaSyntaxKind.BreakStatement:
				return;
			default:
				return;
		}
	}

	private visitBlock(block: LuaBlock | LuaChunk): void {
		let local: LuaLocalAssignmentStatement | undefined;
		let group: ForwardFunction[] | undefined;
		for (const cursor = block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			const statement = cursor.statement;
			this.visitStatement(statement);
			if (local) {
				const id = this.declarationIdsBySyntax.get(local.names[group?.length ?? 0])!;
				const fn = matchForwardFunction(id, statement, this.referencesBySyntax);
				if (fn) {
					(group ??= []).push(fn);
					if (group.length < local.names.length) continue;
					// No intervening code can run. Only these direct writes initialize
					// the group. Writes inside the functions belong to their own bodies.
					(this.forwards ??= new Map()).set(local, group);
					for (const member of group) this.effects!.delete(member.symbolHandle);
				}
				local = undefined;
				group = undefined;
			}
			if (statement.kind === LuaSyntaxKind.LocalAssignmentStatement && statement.values.length === 0
				&& statement.attributes.every(attribute => attribute === null)) local = statement;
		}
	}

	private visitExpression(expression: LuaExpression, context: ExpressionContext, entryRead = false): ResolvedNamePath {
		this.work.visitedExpressions++;
		switch (expression.kind) {
			case LuaSyntaxKind.IdentifierExpression:
				return this.handleIdentifierExpression(expression, false, false, 'global', entryRead);
			case LuaSyntaxKind.MemberExpression:
				return this.handleMemberExpression(expression, context, false);
			case LuaSyntaxKind.IndexExpression: {
				const value = this.handleIndexExpression(expression, context);
				this.readValuesBySyntax.set(expression, value.valueSource);
				return value;
			}
			case LuaSyntaxKind.CallExpression: {
				const callExpression = expression;
				const methodName = callExpression.method?.name;
				const callResult = this.createExpressionValueSource(callExpression);
				const calleeInfo = methodName
					? this.visitExpression(callExpression.callee, context)
					: this.visitCallTarget(callExpression.callee, context);
				const requireArgument = resolveBuiltinRequireArgument(
					callExpression,
					calleeInfo.valueSource.root.kind === 'global',
				);
				if (requireArgument) {
					this.moduleReferences.push({ value: requireArgument.value, span: requireArgument.span });
				}
				let callReference: Ref | undefined;
				if (methodName) {
					callReference = this.recordMethodReference(callExpression, calleeInfo);
				} else if (callExpression.callee.kind === LuaSyntaxKind.IdentifierExpression) {
					callReference = this.referencesBySyntax.get(callExpression.callee);
				} else if (callExpression.callee.kind === LuaSyntaxKind.MemberExpression
					&& callExpression.callee.member.kind === LuaSyntaxKind.IdentifierExpression) {
					callReference = this.referencesBySyntax.get(callExpression.callee.member);
				}
				const calledValue = methodName
					? appendValueMember(calleeInfo.valueSource, methodName)
					: calleeInfo.valueSource;
				const argumentOffset = methodName ? 1 : 0;
				const argumentValues = new Array<SemanticValueSource>(
					callExpression.arguments.length + argumentOffset,
				);
				if (methodName) {
					argumentValues[0] = calleeInfo.valueSource;
				}
				for (let index = 0; index < callExpression.arguments.length; index += 1) {
					const argumentInfo = this.visitExpression(
						callExpression.arguments[index],
						{ tableBaseDecl: null, tableBasePath: null },
					);
					argumentValues[index + argumentOffset] = argumentInfo.valueSource;
				}
				const call: CallValueEntry = {
					module: requireArgument?.value,
					file: this.path,
					expression: callExpression,
					callee: calledValue,
					arguments: argumentValues,
					result: callResult,
				};
				this.recordCallValue(call, callReference);
				this.callSites.push({
					expression: callExpression,
					call,
					calleeValue: calledValue,
					reference: callReference,
					directTarget: callReference === undefined
						&& calleeInfo.namePath !== null
						? calleeInfo.decl?.id
						: undefined,
				});
				if (!callExpression.method && calleeInfo.valueSource.root.kind === 'global'
					&& calleeInfo.valueSource.steps.length === 0) {
					const name = resolveDirectCallName(callExpression.callee);
					if ((name === 'setmetatable' && call.arguments.length === 2)
						|| (name === 'getmetatable' && call.arguments.length === 1)) {
						this.builtinOperations.push({ kind: name, call,
							flow: this.functionValueFlowStack[this.functionValueFlowStack.length - 1]?.id,
							unconditional: this.parent === undefined && this.conditionalDepth === 0 && this.moduleContinuation });
					}
				}
				const valueSource = requireArgument ? moduleImportValueSource(this.path, requireArgument.value) : callResult;
				this.readValuesBySyntax.set(expression, valueSource);
				return { namePath: null, decl: null, valueSource };
			}
			case LuaSyntaxKind.FunctionExpression: {
				const functionValue = this.createExpressionValueSource(expression);
				this.bindRetainedBody(expression, undefined, functionValue, context.tableBaseDecl?.id, 'function');
				return { namePath: null, decl: context.tableBaseDecl, valueSource: functionValue };
			}
			case LuaSyntaxKind.TableConstructorExpression: {
				const tableOwner = this.createExpressionValueSource(expression);
				this.visitTableConstructorExpression(expression, {
					...context,
					tableOwner,
				});
				return context.tableBasePath
					? {
						namePath: context.tableBasePath.slice(),
						decl: context.tableBaseDecl,
						valueSource: tableOwner,
					}
					: { namePath: null, decl: null, valueSource: tableOwner };
			}
			case LuaSyntaxKind.BinaryExpression: {
				const left = this.visitExpression(expression.left, context);
				const conditional = expression.operator === LuaBinaryOperator.And || expression.operator === LuaBinaryOperator.Or;
				if (conditional) this.conditionalDepth++;
				const right = this.visitExpression(expression.right, context);
				if (conditional) {
					this.conditionalDepth--;
					const valueSource = this.createExpressionValueSource(expression);
					this.recordValueFlow(valueSource, left.valueSource, 'value', expression, 0);
					this.recordValueFlow(valueSource, right.valueSource, 'value', expression, 1);
					return { namePath: null, decl: null, valueSource };
				}
				return UNKNOWN_EXPRESSION_VALUE;
			}
			case LuaSyntaxKind.UnaryExpression: {
				this.visitExpression(expression.operand, context, expression.operator === LuaUnaryOperator.Length);
				return UNKNOWN_EXPRESSION_VALUE;
			}
			case LuaSyntaxKind.SizeOfExpression: {
				for (const lengthExpression of expression.typeRef.arrayLengths) {
					if (lengthExpression) {
						this.visitExpression(lengthExpression, { tableBaseDecl: null, tableBasePath: null });
					}
				}
				return UNKNOWN_EXPRESSION_VALUE;
			}
			case LuaSyntaxKind.OffsetOfExpression:
				return UNKNOWN_EXPRESSION_VALUE;
			case LuaSyntaxKind.VarargExpression:
				return UNKNOWN_EXPRESSION_VALUE;
			case LuaSyntaxKind.NilLiteralExpression:
			case LuaSyntaxKind.StringLiteralExpression:
			case LuaSyntaxKind.NumericLiteralExpression:
			case LuaSyntaxKind.BooleanLiteralExpression:
				return { namePath: null, decl: null, valueSource: literalExpressionValueSource(expression) };
			default:
				return UNKNOWN_EXPRESSION_VALUE;
		}
	}

	private visitCallTarget(expression: LuaExpression, context: ExpressionContext): ResolvedNamePath {
		if (expression.kind === LuaSyntaxKind.IdentifierExpression) {
			return this.handleIdentifierExpression(expression, false, true);
		}
		if (expression.kind === LuaSyntaxKind.MemberExpression) {
			return this.handleMemberExpression(expression, context, false, true);
		}
		return this.visitExpression(expression, context);
	}

	private visitTableConstructorExpression(expression: LuaTableConstructorExpression, context: ExpressionContext): void {
		for (let index = 0; index < expression.fields.length; index += 1) {
			const field = expression.fields[index];
			switch (field.kind) {
				case LuaTableFieldKind.Array: {
					const valueInfo = this.visitExpression(field.value, { tableBaseDecl: null, tableBasePath: null });
					if (context.tableOwner) {
						this.recordValueFlow(
							appendValueElement(context.tableOwner),
							valueInfo.valueSource,
							'value',
							expression,
							index,
						);
					}
					break;
				}
				case LuaTableFieldKind.IdentifierKey: {
					const baseDecl = context.tableBaseDecl;
					const basePath = context.tableBasePath;
					const namePath = basePath ? appendToNamePath(basePath, field.name) : [field.name];
					const decl = this.declareMember(
						namePath,
						field,
						baseDecl,
						context.tableOwner,
					);
					const valueContext: ExpressionContext = {
						tableBaseDecl: decl,
						tableBasePath: decl.namePath,
						tableOwner: decl.valueSource,
					};
					const valueInfo = this.visitExpression(field.value, valueContext);
					this.setDeclarationValue(decl, valueInfo.valueSource, expression, index);
					break;
				}
				case LuaTableFieldKind.ExpressionKey: {
					const keyInfo = this.visitExpression(
						field.key,
						{ tableBaseDecl: null, tableBasePath: null },
					);
					if (field.key.kind === LuaSyntaxKind.StringLiteralExpression) {
						const basePath = context.tableBasePath;
						const namePath = basePath
							? appendToNamePath(basePath, field.key.value)
							: [field.key.value];
						const decl = this.declareMember(
							namePath,
							field.key,
							context.tableBaseDecl,
							context.tableOwner,
						);
						const valueInfo = this.visitExpression(field.value, {
							tableBaseDecl: decl,
							tableBasePath: decl.namePath,
							tableOwner: decl.valueSource,
						});
						this.setDeclarationValue(decl, valueInfo.valueSource, expression, index);
						break;
					}
					const valueInfo = this.visitExpression(field.value, { tableBaseDecl: null, tableBasePath: null });
					if (context.tableOwner) {
						this.recordValueFlow(
							appendValueIndex(context.tableOwner, keyInfo.valueSource),
							valueInfo.valueSource,
							'value',
							expression,
							index,
						);
					}
					break;
				}
				default:
					break;
			}
		}
	}

	private bindFunctionBody(
		expression: LuaFunctionExpression,
		methodSelfPath: readonly string[] | undefined,
		functionValue: OwnedSemanticValueSource,
		declaration: SymbolID | undefined,
		scopeKind: 'function' | 'method',
		methodReceiverClass?: SemanticValueSource,
	): void {
		this.work.boundFunctions++;
		const explicitReceiverClass = !methodReceiverClass && methodSelfPath
			? this.resolveValueSourceFromNamePath(methodSelfPath)
			: undefined;
		const receiverProjection = methodReceiverClass
			? appendValueInstance(methodReceiverClass)
			: explicitReceiverClass
				? appendValueInstance(explicitReceiverClass)
				: undefined;
		const parameters = new Array<FunctionSemanticValueSource>(
			expression.parameters.length + (methodReceiverClass ? 1 : 0),
		);
		const receiver = methodReceiverClass
			? ownedValueSource(this.path, expression, 'receiver')
			: undefined;
		if (receiver) {
			parameters[0] = receiver;
		}
		const block = expression.body;
		const scope = this.enterScope(
			{ unit: block.span.unit, offset: block.startInclusive },
			{ unit: block.span.unit, offset: block.endExclusive },
			scopeKind,
		);
		const completion = this.completionAnalysis.analyze(expression.body.body);
		const valueFlow: FunctionValueFlowState = {
			id: scope.id,
			expression,
			declaration,
			functionValue,
			parameters,
			receiverProjection,
			implicitReceiver: methodReceiverClass !== undefined,
			completion,
			resultCount: completion === LuaCompletion.Fallthrough ? 0 : undefined,
			declarationIds: [],
			ownedValues: [],
			members: [],
			calls: [],
			assignments: [],
			returns: [],
		};
		this.functionValueFlowStack.push(valueFlow);
		if (receiver) {
			this.retainOwnedValueSource(receiver);
			this.currentScope().bindings.set('self', { kind: 'receiver', name: 'self', valueSource: receiver, id: scope.id, scopeRef: scope });
			this.currentScope().implicitSelfValue = receiver;
		}
		for (let index = 0; index < expression.parameters.length; index += 1) {
			const parameter = this.declareParameter(expression.parameters[index]);
			parameters[index + (receiver ? 1 : 0)] = parameter.valueSource;
		}
		this.visitBlock(block);
		this.leaveScope();
		this.functionValueFlowStack.pop();
		valueFlow.outer = this.outer;
		this.functionValueFlows.push(valueFlow);
	}

	private bindRetainedBody(
		expression: LuaFunctionExpression,
		methodSelfPath: readonly string[] | undefined,
		functionValue: OwnedSemanticValueSource,
		declaration: SymbolID | undefined,
		scopeKind: 'function' | 'method',
		methodReceiverClass?: SemanticValueSource,
	): void {
		const receiver = methodReceiverClass ?? (methodSelfPath === undefined ? undefined : this.resolveValueSourceFromNamePath(methodSelfPath));
		const receiverKey = receiver === undefined ? undefined : semanticValueSourceKey(receiver);
		const previous = bodyFacts.get(expression);
		let contribution: LuaBindingContribution;
		let fileScope = this.fileScope.id;
		let parentScope = this.currentScope().id;
		if (previous !== undefined && previous.file === this.path
			&& previous.declaration === declaration && previous.scopeKind === scopeKind
			&& previous.receiverKey === receiverKey && this.matchesInputs(previous.inputs, previous.rootScope)) {
			contribution = previous.contribution;
			parentScope = previous.parentScope;
			fileScope = previous.rootScope;
			this.work.reusedFunctions += contribution.counts.functionValueFlows;
		} else {
			const builder = new SemanticBuilder({ parent: this, path: this.path, chunk: this.chunk, documentEndExclusive: this.documentEndExclusive });
			builder.bindFunctionBody(expression, methodSelfPath, functionValue, declaration, scopeKind, methodReceiverClass);
			contribution = builder.finish();
			bodyFacts.set(expression, {
				file: this.path, parentScope: this.currentScope().id, rootScope: this.fileScope.id,
				declaration, scopeKind, receiverKey, functionValue, inputs: builder.externalInputs!, contribution,
			});
			this.work.boundFunctions += builder.work.boundFunctions;
			this.work.reusedFunctions += builder.work.reusedFunctions;
			this.work.visitedStatements += builder.work.visitedStatements;
			this.work.visitedExpressions += builder.work.visitedExpressions;
		}
		// A parent also captures values used only by a child's closure.
		const outer = contribution.own.functionValueFlows[0].outer;
		if (this.parent && outer) {
			for (const id of outer) {
				if (id !== this.scopes[0].id && !this.declById.has(id)) (this.outer ??= new Set()).add(id);
			}
		}
		this.bodyInsertions.push({ contribution, fileScope, parentScope, attachedParent: this.currentScope().id, offsets: {
			decls: this.decls.length, scopes: this.scopes.length, refs: this.refs.length,
			memberAccesses: this.memberAccesses.length, annotationFacts: this.annotationFacts.length,
			callSites: this.callSites.length, declarationValues: this.declarationValues.length,
			builtinOperations: this.builtinOperations.length, moduleValues: this.moduleValue === undefined ? 0 : 1,
			memberValues: this.memberValues.length, functionValueFlows: this.functionValueFlows.length,
			callValues: this.callValues.length, valueAssignments: this.valueAssignments.length,
			moduleReferences: this.moduleReferences.length,
		} });
	}

	private matchesInputs(inputs: ReadonlyMap<string, CapturedBinding>, previousFileScope: ScopeID): boolean {
		for (const [name, expected] of inputs) {
			const binding = this.resolveName(name);
			if (expected.kind === 'free') {
				if (binding || freeNameAccessFrom(this.currentScope()) !== expected.access) return false;
			} else if (expected.kind === 'receiver') {
				if (binding?.kind !== 'receiver' || binding.valueSource.root.id !== expected.value.root.id) return false;
			} else {
				if (!binding || binding.kind === 'receiver' || binding.id !== expected.id
					|| binding.scope !== (expected.scope === previousFileScope ? this.fileScope.id : expected.scope)
					|| binding.isGlobal !== expected.global
					|| this.hasUnknownRead(binding.id) !== expected.unknownRead
					|| (expected.access !== undefined && freeNameAccessFrom(this.currentScope()) !== expected.access)) return false;
			}
		}
		return true;
	}

	private captureInput(name: string, binding: InternalBinding | undefined): void {
		if (this.externalInputs === undefined || this.externalInputs.has(name)) return;
		// A free name depends on the global declarations around this body.
		this.externalInputs.set(name, !binding ? { kind: 'free', access: freeNameAccessFrom(this.scopeStack[0]) } : binding.kind === 'receiver'
			? { kind: 'receiver', value: binding.valueSource }
			: { kind: 'declaration', id: binding.id, scope: binding.scope, global: binding.isGlobal, unknownRead: this.hasUnknownRead(binding.id),
				access: isFreeBinding(binding) ? freeNameAccessFrom(this.scopeStack[0]) : undefined });
	}

	private findDeclaration(id: SymbolID): InternalDecl | undefined {
		return this.declById.get(id) ?? this.parent?.findDeclaration(id);
	}

	private hasUnknownRead(id: SymbolID): boolean {
		return this.unknownValueDeclarations.has(id) || (this.parent !== undefined && this.parent.hasUnknownRead(id));
	}

	private handleAssignmentTarget(target: LuaAssignableExpression): AssignmentTargetInfo {
		switch (target.kind) {
			case LuaSyntaxKind.IdentifierExpression: {
				const binding = this.handleIdentifierExpression(target, true);
				return {
					decl: binding.decl,
					namePath: binding.namePath,
					path: target.name,
					valueTarget: binding.decl ? undefined : binding.valueSource,
				};
			}
			case LuaSyntaxKind.MemberExpression:
				return this.assignMember(target);
			case LuaSyntaxKind.IndexExpression:
				return this.assignIndex(target);
			case LuaSyntaxKind.UnaryExpression:
				if (target.operator === LuaUnaryOperator.Dereference) {
					this.visitExpression(target.operand, { tableBaseDecl: null, tableBasePath: null });
					return { decl: null, namePath: null, path: null };
				}
				throw new Error('[LuaSemanticBuilder] Unsupported unary assignment target.');
			default:
				return { decl: null, namePath: null, path: null };
		}
	}

	private assignMember(member: LuaMemberExpression): AssignmentTargetInfo {
		const baseInfo = this.visitExpression(member.base, { tableBaseDecl: null, tableBasePath: null });
		this.recordMemberAccess(
			member.member.span,
			baseInfo.valueSource,
			member.operator,
			baseInfo.namePath,
		);
		if (member.member.kind === LuaSyntaxKind.MissingIdentifier) {
			return { decl: null, namePath: null, path: null };
		}
		const basePath = resolveReferencedBasePath(baseInfo, member.base);
		const baseDecl = baseInfo.decl;
		const memberName = member.member.name;
		const namePath = basePath ? appendToNamePath(basePath, memberName) : [memberName];
		const decl = this.declareMember(
			namePath,
			member.member,
			baseDecl,
			baseInfo.valueSource,
		);
		this.recordReference({
			syntax: member.member,
			namePath,
			name: memberName,
			target: decl.id,
			isWrite: true,
			referenceKind: 'member',
			staticExpressionPath: resolveStaticLuaExpressionPath(member),
			receiverSymbolKey: baseDecl?.symbolKey || (baseInfo.namePath && joinNamePath(baseInfo.namePath)),
			receiverValue: baseInfo.valueSource,
		});
		return {
			decl,
			namePath,
			path: joinNamePath(namePath),
			memberBaseDecl: baseDecl,
			memberOwner: baseInfo.valueSource,
		};
	}

	private assignIndex(indexExpression: LuaIndexExpression): AssignmentTargetInfo {
		const baseInfo = this.visitExpression(indexExpression.base, { tableBaseDecl: null, tableBasePath: null });
		const indexInfo = this.visitExpression(indexExpression.index, { tableBaseDecl: null, tableBasePath: null });
		const namePath = resolveReferencedBasePath(baseInfo, indexExpression.base);
		if (indexExpression.index.kind === LuaSyntaxKind.StringLiteralExpression) {
			const fieldName = indexExpression.index.value;
			const fieldPath = namePath ? appendToNamePath(namePath, fieldName) : [fieldName];
			const decl = this.declareMember(
				fieldPath,
				indexExpression.index,
				baseInfo.decl,
				baseInfo.valueSource,
			);
			this.recordReference({
				syntax: indexExpression.index,
				namePath: fieldPath,
				name: fieldName,
				target: decl.id,
				isWrite: true,
				referenceKind: 'member',
				staticExpressionPath: resolveStaticLuaExpressionPath(indexExpression),
				receiverSymbolKey: baseInfo.decl?.symbolKey || (baseInfo.namePath && joinNamePath(baseInfo.namePath)),
				receiverValue: baseInfo.valueSource,
			});
			return {
				decl,
				namePath: fieldPath,
				path: joinNamePath(fieldPath),
				memberBaseDecl: baseInfo.decl,
				memberOwner: baseInfo.valueSource,
			};
		}
		return {
			decl: null,
			namePath,
			path: namePath && joinNamePath(namePath),
			valueTarget: appendValueIndex(baseInfo.valueSource, indexInfo.valueSource),
		};
	}

	private recordMethodReference(callExpression: LuaCallExpression, calleeInfo: ResolvedNamePath): Ref {
		const basePath = resolveReferencedBasePath(calleeInfo, callExpression.callee);
		const receiverSymbolKey = calleeInfo.decl?.symbolKey || (calleeInfo.namePath && joinNamePath(calleeInfo.namePath));
		const method = callExpression.method;
		this.recordMemberAccess(
			method.span,
			calleeInfo.valueSource,
			LuaMemberOperator.Colon,
			calleeInfo.namePath,
		);
		const methodName = method.name;
		const namePath = basePath ? appendToNamePath(basePath, methodName) : [methodName];
		const receiverExpressionPath = resolveStaticLuaExpressionPath(callExpression.callee);
		const reference = this.recordReference({
			syntax: method,
			namePath,
			name: methodName,
			isWrite: false,
			referenceKind: 'method',
			staticExpressionPath: receiverExpressionPath === null
				? null
				: `${receiverExpressionPath}.${methodName}`,
			receiverSymbolKey,
			receiverValue: calleeInfo.valueSource,
			isCall: true,
		});
		return reference;
	}

	private handleIdentifierExpression(
		identifier: LuaIdentifierExpression,
		isWrite: boolean,
		isCall = false,
		declarationKind: 'global' | 'function' = 'global',
		entryRead = false,
	): ResolvedNamePath {
		const binding = this.resolveName(identifier.name);
		const decl = binding?.kind === 'receiver' ? undefined
			: binding ?? (isWrite ? this.declareGlobal(identifier, declarationKind) : undefined);
		// A declared global names the global variable, not storage of its own.
		const storage = binding?.kind === 'receiver' || !binding?.globalDeclaration ? binding : null;
		const namePath = [identifier.name];
		const reference = this.recordReference({
			syntax: identifier,
			namePath,
			name: identifier.name,
			target: decl?.id,
			isWrite,
			referenceKind: binding?.kind === 'receiver' ? 'self' : 'identifier',
			binding: storage?.valueSource,
			staticExpressionPath: identifier.name,
			isCall,
		});
		if (binding && (binding.kind === 'receiver' || !binding.isGlobal)) {
			if (binding.kind === 'receiver') reference.receiverScope = binding.id;
			const nested = binding.scopeRef.owner !== this;
			if (nested) (this.outer ??= new Set()).add(binding.id);
			if (isWrite || !entryRead) {
				const effect = !isWrite ? BindingEffect.Exposed
					: nested ? BindingEffect.Written | BindingEffect.NestedWrite : BindingEffect.Written;
				const effects = this.effects ??= new Map();
				effects.set(binding.id, effects.get(binding.id) | effect);
			}
		}
		if ((!binding || isFreeBinding(binding)) && !isLanguageFormName(identifier.name)) {
			reference.freeAccess = freeNameAccessFrom(this.currentScope());
		}
		return {
			namePath,
			decl,
			valueSource: !isWrite && decl && this.hasUnknownRead(decl.id)
				? unknownValueSource()
				: storage ? storage.valueSource : globalValueSource(identifier.name),
		};
	}

	private handleMemberExpression(member: LuaMemberExpression, context: ExpressionContext, isWrite: boolean, isCall = false): ResolvedNamePath {
		const baseInfo = this.visitExpression(member.base, context, true);
		this.recordMemberAccess(
			member.member.span,
			baseInfo.valueSource,
			member.operator,
			baseInfo.namePath,
		);
		if (member.member.kind === LuaSyntaxKind.MissingIdentifier) {
			return UNKNOWN_EXPRESSION_VALUE;
		}
		const basePath = resolveReferencedBasePath(baseInfo, member.base);
		const memberName = member.member.name;
		const namePath = basePath ? appendToNamePath(basePath, memberName) : [memberName];
		this.recordReference({
			syntax: member.member,
			namePath,
			name: memberName,
			isWrite,
			referenceKind: 'member',
			staticExpressionPath: resolveStaticLuaExpressionPath(member),
			receiverSymbolKey: baseInfo.decl?.symbolKey || (baseInfo.namePath && joinNamePath(baseInfo.namePath)),
			receiverValue: baseInfo.valueSource,
			isCall,
		});
		return {
			namePath,
			decl: undefined,
			valueSource: appendValueMember(baseInfo.valueSource, memberName),
		};
	}

	private recordMemberAccess(
		span: LuaSyntaxSpan,
		receiver: SemanticValueSource,
		operator: LuaMemberOperator,
		namePath: readonly string[] | null | undefined,
	): void {
		if (namePath != null) {
			this.memberAccesses.push({ span, receiver, operator, namePath });
			return;
		}
		this.memberAccesses.push({ span, receiver, operator });
	}

	private handleIndexExpression(indexExpression: LuaIndexExpression, context: ExpressionContext): ResolvedNamePath {
		const baseInfo = this.visitExpression(indexExpression.base, context, true);
		const indexInfo = this.visitExpression(indexExpression.index, { tableBaseDecl: null, tableBasePath: null });
		if (indexExpression.index.kind === LuaSyntaxKind.StringLiteralExpression) {
			const name = indexExpression.index.value;
			const basePath = resolveReferencedBasePath(baseInfo, indexExpression.base);
			const namePath = basePath ? appendToNamePath(basePath, name) : [name];
			return {
				namePath,
				decl: undefined,
				valueSource: appendValueMember(baseInfo.valueSource, name),
			};
		}
		return {
			namePath: null,
			decl: null,
			valueSource: appendValueIndex(baseInfo.valueSource, indexInfo.valueSource),
		};
	}

	private declareLocal(name: LuaIdentifierExpression, kind: SemanticSymbolKind, activate: boolean): InternalDecl {
		const scope = this.currentScope();
		const decl = this.createDecl({
			syntax: name,
			namePath: [name.name],
			name: name.name,
			kind,
			scopeRef: scope,
			isGlobal: false,
			active: activate,
			lexical: true,
		});
		if (activate) {
			scope.bindings.set(decl.name, decl);
		}
		this.recordDefinitionAnnotation(decl);
		return decl;
	}

	private declareParameter(name: LuaIdentifierExpression): InternalDecl {
		const scope = this.currentScope();
		const decl = this.createDecl({
			syntax: name,
			namePath: [name.name],
			name: name.name,
			kind: 'parameter',
			scopeRef: scope,
			isGlobal: false,
			active: true,
			lexical: true,
		});
		scope.bindings.set(decl.name, decl);
		this.recordDefinitionAnnotation(decl);
		return decl;
	}

	private declareType(name: LuaIdentifierExpression): InternalDecl {
		const scope = this.currentScope();
		const decl = this.createDecl({
			syntax: name,
			namePath: [name.name],
			name: name.name,
			kind: 'type',
			scopeRef: scope,
			isGlobal: scope.kind === 'path',
			active: true,
			lexical: true,
		});
		scope.bindings.set(decl.name, decl);
		this.recordDefinitionAnnotation(decl);
		return decl;
	}

	private declareBss(name: LuaIdentifierExpression): InternalDecl {
		const scope = this.currentScope();
		const decl = this.createDecl({
			syntax: name,
			namePath: [name.name],
			name: name.name,
			kind: 'bss',
			scopeRef: scope,
			isGlobal: scope.kind === 'path',
			active: true,
			lexical: true,
		});
		scope.bindings.set(decl.name, decl);
		this.recordDefinitionAnnotation(decl);
		return decl;
	}

	private declareData(name: LuaIdentifierExpression): InternalDecl {
		const scope = this.currentScope();
		const decl = this.createDecl({
			syntax: name,
			namePath: [name.name],
			name: name.name,
			kind: 'data',
			scopeRef: scope,
			isGlobal: scope.kind === 'path',
			active: true,
			lexical: true,
		});
		scope.bindings.set(decl.name, decl);
		this.recordDefinitionAnnotation(decl);
		return decl;
	}

	private declareRodata(name: LuaIdentifierExpression): InternalDecl {
		const scope = this.currentScope();
		const decl = this.createDecl({
			syntax: name,
			namePath: [name.name],
			name: name.name,
			kind: 'rodata',
			scopeRef: scope,
			isGlobal: scope.kind === 'path',
			active: true,
			lexical: true,
		});
		scope.bindings.set(decl.name, decl);
		this.recordDefinitionAnnotation(decl);
		return decl;
	}

	private declareGlobalName(name: LuaIdentifierExpression, attribute: LuaGlobalAttribute | null): InternalDecl {
		const decl = this.createDecl({
			syntax: name,
			namePath: [name.name],
			name: name.name,
			kind: 'global',
			scopeRef: this.currentScope(),
			isGlobal: true,
			active: false,
			lexical: true,
		});
		decl.globalDeclaration = true;
		if (attribute === 'const') decl.readOnly = true;
		this.recordDefinitionAnnotation(decl);
		return decl;
	}

	private declareGlobal(identifier: LuaIdentifierExpression, kind: 'global' | 'function' = 'global'): InternalDecl {
		const scope = this.fileScope;
		const namePath = [identifier.name];
		const decl = this.createDecl({
			syntax: identifier,
			namePath,
			name: identifier.name,
			kind,
			scopeRef: scope,
			isGlobal: true,
			active: true,
			lexical: false,
		});
		return decl;
	}

	private declareMember(
		namePath: readonly string[],
		syntax: LuaIdentifierExpression | LuaStringLiteralExpression | LuaTableIdentifierField,
		baseDecl: InternalDecl | undefined,
		owner: SemanticValueSource,
		kind: 'property' | 'function' = 'property',
	): InternalDecl {
		// Written occurrences own declarations. A lexical root can supply scope
		// and visibility, but an earlier field definition is never storage.
		const binding = owner.root.kind === 'declaration' ? this.findDeclaration(owner.root.declId)! : undefined;
		const scope = baseDecl?.scopeRef ?? binding?.scopeRef ?? this.currentScope();
		const isGlobal = baseDecl ? baseDecl.isGlobal : binding ? binding.isGlobal : owner.root.kind === 'global';
		const decl = this.createDecl({
			syntax,
			namePath,
			name: namePath[namePath.length - 1],
			kind,
			scopeRef: scope,
			isGlobal,
			active: true,
			lexical: false,
		});
		// Constructor keys have no separate reference. Identifier writes are
		// annotated by recordReference; quoted keys remain string tokens.
		if (syntax.kind === LuaTableFieldKind.IdentifierKey) this.recordDefinitionAnnotation(decl);
		this.recordMemberValue({ declId: decl.id, name: decl.name, owner });
		return decl;
	}

	private recordMemberValue(entry: MemberValueEntry): void {
		const flow = this.functionValueFlowStack[this.functionValueFlowStack.length - 1];
		if (flow) flow.members.push(entry);
		else this.memberValues.push(entry);
	}

	private createDecl(options: {
		syntax: LuaIdentifierExpression | LuaStringLiteralExpression | LuaTableIdentifierField;
		namePath: readonly string[];
		name: string;
		kind: SemanticSymbolKind;
		scopeRef: Scope;
		isGlobal: boolean;
		active: boolean;
		lexical: boolean;
	}): InternalDecl {
		const { syntax, namePath, name, kind, scopeRef, isGlobal, active } = options;
		const id = createSymbolId(this.path, syntax.span, kind, namePath);
		const span = syntax.kind === LuaTableFieldKind.IdentifierKey
			? { unit: syntax.span.unit, start: syntax.span.start, end: syntax.span.start + name.length - 1 }
			: syntax.span;
		const decl: InternalDecl = {
			id,
			file: this.path,
			name,
			namePath: namePath.slice(),
			symbolKey: joinNamePath(namePath),
			kind,
			span,
			scope: scopeRef.id,
			publicationSlot: this.decls.length,
			visibleFrom: { unit: span.unit, offset: span.end },
			isGlobal,
			scopeRef,
			active,
			valueSource: declarationValueSource(id),
			globalPublication: isGlobal && namePath.length === 1 ? globalValueSource(name) : undefined,
		};
		if (options.lexical) {
			scopeRef.declarations.push(decl);
		}
		this.decls.push(decl);
		this.declById.set(id, decl);
		if (syntax.kind === LuaSyntaxKind.IdentifierExpression) {
			this.declarationIdsBySyntax.set(syntax, id);
		}
		const flow = this.functionValueFlowStack[this.functionValueFlowStack.length - 1];
		if (flow) {
			flow.declarationIds.push(id);
		}
		return decl;
	}

	private recordDefinitionAnnotation(decl: InternalDecl): void {
		this.annotate(decl.span, decl.name.length, decl.kind, 'definition');
	}

	private recordReference(options: {
		syntax: LuaIdentifierExpression | LuaStringLiteralExpression;
		namePath: readonly string[];
		name: string;
		target?: SymbolID;
		isWrite: boolean;
		referenceKind: 'identifier' | 'self' | 'member' | 'method';
		binding?: FunctionSemanticValueSource;
		staticExpressionPath: string | null;
		receiverSymbolKey?: string;
		receiverValue?: SemanticValueSource;
		isCall?: boolean;
	}): Ref {
		const ref: Ref = {
			file: this.path,
			name: options.name,
			namePath: options.namePath.slice(),
			symbolKey: joinNamePath(options.namePath),
			span: options.syntax.span,
			isWrite: options.isWrite,
			isCall: !!options.isCall,
			referenceKind: options.referenceKind,
			binding: options.binding,
			staticExpressionPath: options.staticExpressionPath,
			receiverSymbolKey: options.receiverSymbolKey,
			receiverValue: options.receiverValue,
		};
		if (options.target) {
			ref.target = options.target;
		}
		this.refs.push(ref);
		if (options.syntax.kind === LuaSyntaxKind.IdentifierExpression) {
			this.referencesBySyntax.set(options.syntax, ref);
			const targetDecl = options.target ? this.findDeclaration(options.target) : null;
			const kind = targetDecl ? targetDecl.kind : inferReferenceKind(ref);
			const role = ref.isWrite && (ref.referenceKind === 'member' || ref.referenceKind === 'method'
				|| (ref.referenceKind === 'identifier' && options.binding === undefined && options.target !== undefined))
				? 'definition' : 'usage';
			this.annotate(ref.span, options.syntax.name.length, kind, role);
		}
		return ref;
	}

	private recordFunctionNameReferences(statement: LuaFunctionDeclarationStatement): void {
		const path = statement.name.path;
		const referenceCount = statement.name.method ? path.length : path.length - 1;
		if (referenceCount === 0) {
			return;
		}
		const namePath: string[] = [];
		for (let index = 0; index < referenceCount; index += 1) {
			const identifier = path[index];
			const name = identifier.name;
			namePath.push(name);
			if (namePath.length === 1) {
				this.handleIdentifierExpression(identifier, false);
				continue;
			}
			const owner = this.resolveValueSourceFromNamePath(namePath.slice(0, -1))!;
			this.recordReference({
				syntax: identifier,
				namePath,
				name,
				receiverValue: owner,
				isWrite: false,
				referenceKind: 'member',
				staticExpressionPath: resolveStaticLuaNamePath(namePath),
			});
		}
	}

	private recordFunctionDeclarationWriteReference(statement: LuaFunctionDeclarationStatement, decl: InternalDecl, owner: SemanticValueSource): void {
		const path = statement.name.path;
		const method = statement.name.method;
		const declarationName = method ?? path[path.length - 1];
		this.recordReference({
			syntax: declarationName,
			namePath: decl.namePath,
			name: decl.name,
			target: decl.id,
			receiverValue: owner,
			isWrite: true,
			referenceKind: method ? 'method' : 'member',
			staticExpressionPath: resolveStaticLuaNamePath(decl.namePath),
		});
	}

	private setDeclarationValue(
		decl: InternalDecl,
		source: SemanticValueSource,
		syntax: DeclarationValueEntry['syntax'],
		index: number,
		relation: DeclarationValueEntry['relation'] = decl.kind === 'constant' && source.root.kind !== 'unknown'
			? 'identity' : 'value',
	): DeclarationValueEntry {
		const flow = this.functionValueFlowStack[this.functionValueFlowStack.length - 1];
		const entry: DeclarationValueEntry = { file: this.path, declId: decl.id, source, relation, syntax, index, flow: flow?.id,
			unconditional: this.parent === undefined && this.conditionalDepth === 0 && this.moduleContinuation };
		this.declarationValues.push(entry);
		if (decl.globalPublication !== undefined) {
			this.recordValueFlow(decl.globalPublication, decl.valueSource, 'value', syntax, index);
		}
		return entry;
	}

	private recordValueFlow(
		target: SemanticValueSource,
		source: SemanticValueSource,
		relation: ValueAssignmentEntry['relation'],
		syntax: ValueAssignmentEntry['syntax'],
		index: number,
	): void {
		const assignment: ValueAssignmentEntry = { target, source, relation, syntax, index,
			unconditional: this.parent === undefined && this.conditionalDepth === 0 && this.moduleContinuation };
		const flow = this.functionValueFlowStack[this.functionValueFlowStack.length - 1];
		if (flow) {
			flow.assignments.push(assignment);
		} else {
			this.valueAssignments.push(assignment);
		}
	}

	private recordCallValue(call: CallValueEntry, reference: Ref | undefined): void {
		if (reference) {
			reference.call = call;
		}
		const flow = this.functionValueFlowStack[this.functionValueFlowStack.length - 1];
		if (flow) {
			flow.calls.push(call);
		} else {
			this.callValues.push(call);
		}
	}

	private resolveValueSourceFromNamePath(namePath: readonly string[]): SemanticValueSource | undefined {
		if (namePath.length === 0) {
			return undefined;
		}
		const binding = this.resolveName(namePath[0]);
		let source = binding
			? binding.valueSource
			: globalValueSource(namePath[0]);
		for (let index = 1; index < namePath.length; index += 1) {
			source = appendValueMember(source, namePath[index]);
		}
		return source;
	}

	private resolveMemberOwnerSource(namePath: readonly string[]): SemanticValueSource | undefined {
		return namePath.length > 1
			? this.resolveValueSourceFromNamePath(namePath.slice(0, -1))
			: undefined;
	}

	private resolveGenericForTableSource(
		statement: LuaForGenericStatement,
	): { readonly name: string; readonly table: SemanticValueSource } | undefined {
		const iterator = statement.iterators[0];
		if (statement.iterators.length !== 1 || !isMultiReturnExpression(iterator)
			|| iterator.kind !== LuaSyntaxKind.CallExpression || iterator.method
			|| iterator.callee.kind !== LuaSyntaxKind.IdentifierExpression) return undefined;
		const call = this.referencesBySyntax.get(iterator.callee)!.call!;
		if (call.callee.root.kind !== 'global' || call.callee.steps.length !== 0) return undefined;
		const name = iterator.callee.name;
		const tableArgument = LUA_BUILTIN_TABLE_ITERATOR_ARGUMENTS[name];
		if (tableArgument === undefined) return undefined;
		const table = call.arguments[tableArgument];
		return table === undefined ? undefined : { name, table };
	}


	private createExpressionValueSource(expression: LuaExpression): OwnedSemanticValueSource {
		const retained = this.ownedValuesBySyntax.get(expression);
		if (retained !== undefined) return retained;
		const cached = expression.kind === LuaSyntaxKind.FunctionExpression ? bodyFacts.get(expression) : undefined;
		const source = cached !== undefined && cached.file === this.path
			? cached.functionValue : ownedValueSource(this.path, expression, 'expression');
		this.ownedValuesBySyntax.set(expression, source);
		this.retainOwnedValueSource(source);
		return source;
	}

	private retainOwnedValueSource(source: OwnedSemanticValueSource): void {
		const flow = this.functionValueFlowStack[this.functionValueFlowStack.length - 1];
		if (flow) {
			flow.ownedValues.push(source);
		}
	}


	private annotate(span: LuaSyntaxSpan, length: number, kind: SemanticSymbolKind, role: SemanticRole): void {
		this.annotationFacts.push({ span, width: Math.max(length, 1), kind, role });
	}

	private activateDecl(decl: InternalDecl, visibleFrom: LuaSyntaxPoint): void {
		if (decl.active) {
			return;
		}
		decl.visibleFrom = visibleFrom;
		decl.scopeRef.bindings.set(decl.name, decl);
		decl.active = true;
	}

	private resolveName(name: string): InternalBinding {
		let scope: Scope = this.currentScope();
		while (scope) {
			const binding = scope.bindings.get(name);
			if (binding) {
				for (let builder: SemanticBuilder = this; builder !== scope.owner; builder = builder.parent!) builder.captureInput(name, binding);
				return binding;
			}
			scope = scope.parent;
		}
		for (let builder: SemanticBuilder | undefined = this; builder !== undefined; builder = builder.parent) builder.captureInput(name, undefined);
		return null;
	}

	private currentScope(): Scope {
		return this.scopeStack[this.scopeStack.length - 1];
	}

	private enterScope(
		startInclusive: LuaSyntaxPoint,
		endExclusive: LuaSyntaxPoint,
		kind: ScopeKind,
	): Scope {
		const scope: Scope = {
			owner: this,
			id: createScopeId(this.path, startInclusive, kind),
			kind,
			startInclusive,
			endExclusive,
			parent: this.scopeStack.length > 0 ? this.scopeStack[this.scopeStack.length - 1] : null,
			bindings: new Map(),
			declarations: [],
		};
		if (this.parent === undefined && this.scopeStack.length === 0) this.fileScope = scope;
		this.scopes.push(scope);
		this.scopeStack.push(scope);
		return scope;
	}

	private leaveScope(): void {
		this.scopeStack.pop();
	}
}

function inferReferenceKind(ref: Ref): SemanticSymbolKind {
	if (ref.symbolKey.includes('.')) {
		return 'property';
	}
	return 'global';
}

function joinNamePath(namePath: readonly string[]): string {
	if (namePath.length === 0) {
		return '';
	}
	return namePath.join('.');
}


function appendToNamePath(base: readonly string[], segment: string): string[] {
	const result = base.slice();
	result.push(segment);
	return result;
}

function toDecl(internal: InternalDecl): Decl {
	return {
		id: internal.id,
		file: internal.file,
		name: internal.name,
		namePath: internal.namePath,
		symbolKey: internal.symbolKey,
		kind: internal.kind,
		span: internal.span,
		scope: internal.scope,
		visibleFrom: internal.visibleFrom,
		isGlobal: internal.isGlobal,
		readOnly: internal.readOnly,
		pointerType: internal.pointerType,
	};
}


function extractNamePath(expression: LuaExpression): string[] {
	switch (expression.kind) {
		case LuaSyntaxKind.IdentifierExpression:
			return [expression.name];
		case LuaSyntaxKind.MemberExpression: {
			const base = extractNamePath(expression.base);
			if (!base) {
				return null;
			}
			return appendToNamePath(base, expression.member.name);
		}
		case LuaSyntaxKind.IndexExpression:
			return extractNamePath(expression.base);
		default:
			return null;
	}
}

function resolveReferencedBasePath(baseInfo: ResolvedNamePath, expression: LuaExpression): string[] {
	if (baseInfo) {
		return baseInfo.namePath;
	}
	return extractNamePath(expression);
}

function resolveDirectCallName(expression: LuaExpression): string {
	if (expression.kind !== LuaSyntaxKind.IdentifierExpression) {
		return null;
	}
	return expression.name;
}


function buildFunctionNamePath(name: LuaFunctionName): string[] {
	const identifiers = new Array<string>(name.path.length + (name.method ? 1 : 0));
	for (let index = 0; index < name.path.length; index += 1) {
		identifiers[index] = name.path[index].name;
	}
	if (name.method) {
		identifiers[identifiers.length - 1] = name.method.name;
	}
	return identifiers;
}

export class LuaSemanticWorkspace {
	private readonly index: LuaProjectIndex;
	private snapshot: LuaSemanticWorkspaceSnapshot = null;

	constructor(moduleBindings: LuaProjectModuleBindings) {
		this.index = new LuaProjectIndex(moduleBindings);
	}

	public setModuleBindings(bindings: LuaProjectModuleBindings): boolean {
		if (!this.index.setModuleBindings(bindings)) return false;
		this.snapshot = null;
		return true;
	}

	public setLinkExports(exports: LuaModuleLinkExports): boolean {
		if (!this.index.setLinkExports(exports)) return false;
		this.snapshot = null;
		return true;
	}

	public get version(): number {
		return this.index.getVersion();
	}

	/** Omitted input replaces source; edit maps describe the current file generation. */
	public updateFile(file: string, source: string, input?: ParsedLuaChunk | SourceChangeMap): FileSemanticData {
		const previousVersion = this.index.getVersion();
		const data = this.index.updateFile(file, source, input);
		if (this.index.getVersion() !== previousVersion) {
			this.snapshot = null;
		}
		return data;
	}

	public updateFiles(
		files: readonly FileSemanticData[],
		removedFiles: readonly string[] = EMPTY_FILE_PATHS,
	): void {
		if (files.length === 0 && removedFiles.length === 0) {
			return;
		}
		if (this.index.updateFiles(files, removedFiles)) {
			this.snapshot = null;
		}
	}

	public getFileData(file: string): FileSemanticData | undefined {
		return this.index.getFileData(file);
	}

	public getSnapshot(): LuaSemanticWorkspaceSnapshot {
		if (this.snapshot && this.snapshot.version === this.index.getVersion()) {
			return this.snapshot;
		}
		this.snapshot = createWorkspaceSnapshotFromIndex(this.index);
		return this.snapshot;
	}

}

export function symbolPriority(kind: LuaSymbolEntry['kind']): number {
	switch (kind) {
		case 'module':
			return 7;
		case 'table_field':
			return 6;
		case 'function':
			return 5;
		case 'constant':
			return 4;
		case 'parameter':
			return 3;
		case 'variable':
			return 2;
		case 'assignment':
		default:
			return 1;
	}
}

export function symbolKindLabel(kind: LuaSymbolEntry['kind']): string {
	switch (kind) {
		case 'module':
			return 'MODULE';
		case 'function':
			return 'FUNC';
		case 'table_field':
			return 'FIELD';
		case 'parameter':
			return 'PARAM';
		case 'constant':
			return 'CONST';
		case 'variable':
			return 'VAR';
		case 'assignment':
		default:
			return 'SET';
	}
}
