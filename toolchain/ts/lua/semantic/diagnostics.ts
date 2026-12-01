import type { LuaStatementSequence } from '../syntax/statement_sequence';
import { walkLuaAst } from '../syntax/ast/traversal';
import type { LuaSourceLocations } from '../syntax/source_locations';
import {
	LuaSyntaxKind,
	LuaTableFieldKind,
	isMultiReturnExpression,
	type LuaCallExpression,
	type LuaChunk,
	type LuaExpression,
	type LuaLocalAssignmentStatement,
	type LuaSourceRange,
	type LuaStatement,
} from '../syntax/ast';
import {
	DEFAULT_LUA_BUILTIN_FUNCTIONS,
	getLuaBuiltinDescriptorLookup,
} from '../builtin_descriptors';
import type { LuaBuiltinDescriptor, LuaSymbolEntry } from '../semantic_contracts';
import {
	buildLuaSemanticWorkspaceSnapshot,
	type Decl,
	type FileSemanticData,
	type LuaSemanticWorkspaceSnapshotInput,
	type SymbolID,
} from './model';
import type { WorkspaceSymbolResolver } from './workspace_symbol_resolver';
import { getLuaJumpBindings } from '../analysis/jumps';
import { parseLuaChunkWithRecovery } from '../analysis/parse';
import { buildLuaKnownNameSet, isReservedMemoryMapName, semanticSymbolKindToLuaSymbolKind } from './common';
import {
	formatLuaCallReferencePath,
	getLuaBuiltinMinimumArgumentCount,
	getLuaCallMinimumArgumentCount,
	getLuaCallStyle,
} from './call_signature';
import { resolveStaticLuaExpressionPath } from './expression_path';
import { getLuaWrittenDeclarations } from './written_declarations';
import type { LuaProjectModuleBindings } from './module_resolution';

export type LuaStaticDiagnostic = {
	row: number;
	startColumn: number;
	endColumn: number;
	message: string;
	severity: LuaStaticDiagnosticSeverity;
};

export type LuaStaticDiagnosticSeverity = 'error' | 'warning';

export type LuaAnalysisDiagnosticOptions = {
	analysis: FileSemanticData;
	chunk: LuaChunk;
	globalSymbols: readonly LuaSymbolEntry[];
	builtinDescriptors: readonly LuaBuiltinDescriptor[];
	extraGlobalNames?: readonly string[];
	symbolResolver: WorkspaceSymbolResolver;
};

export type LuaProjectSource = {
	path: string;
	source: string;
};

export type LuaProjectDiagnosticOptions = {
	builtinDescriptors?: readonly LuaBuiltinDescriptor[];
	extraGlobalNames?: readonly string[];
};

type CallSignatureMetadata = {
	required: number;
	label: string;
};

function walkLuaStatementTree(statements: LuaStatementSequence, visitStatement: (statement: LuaStatement) => void): void {
	for (const cursor = statements.cursor(); cursor.statement !== undefined; cursor.advance()) {
		const statement = cursor.statement;
		visitStatement(statement);
		walkLuaStatementChildren(statement, visitStatement);
	}
}

function walkLuaStatementChildren(statement: LuaStatement, visitStatement: (statement: LuaStatement) => void): void {
	switch (statement.kind) {
		case LuaSyntaxKind.LocalFunctionStatement:
			walkLuaStatementTree(statement.functionExpression.body.body, visitStatement);
			return;
		case LuaSyntaxKind.FunctionDeclarationStatement:
			walkLuaStatementTree(statement.functionExpression.body.body, visitStatement);
			return;
		case LuaSyntaxKind.IfStatement:
			for (let index = 0; index < statement.clauses.length; index += 1) {
				walkLuaStatementTree(statement.clauses[index].block.body, visitStatement);
			}
			return;
		case LuaSyntaxKind.WhileStatement:
			walkLuaStatementTree(statement.block.body, visitStatement);
			return;
		case LuaSyntaxKind.RepeatStatement:
			walkLuaStatementTree(statement.block.body, visitStatement);
			return;
		case LuaSyntaxKind.ForNumericStatement:
			walkLuaStatementTree(statement.block.body, visitStatement);
			return;
		case LuaSyntaxKind.ForGenericStatement:
			walkLuaStatementTree(statement.block.body, visitStatement);
			return;
		case LuaSyntaxKind.DoStatement:
			walkLuaStatementTree(statement.block.body, visitStatement);
			return;
		case LuaSyntaxKind.StructDeclarationStatement:
		case LuaSyntaxKind.RecordDeclarationStatement:
		case LuaSyntaxKind.TypeImportStatement:
		case LuaSyntaxKind.BssDeclarationStatement:
		case LuaSyntaxKind.DataDeclarationStatement:
		case LuaSyntaxKind.RodataDeclarationStatement:
			return;
		default:
			return;
	}
}

const DEFAULT_LUA_BUILTIN_DESCRIPTORS = DEFAULT_LUA_BUILTIN_FUNCTIONS as readonly LuaBuiltinDescriptor[];

export function getDefaultLuaBuiltinDescriptors(): readonly LuaBuiltinDescriptor[] {
	return DEFAULT_LUA_BUILTIN_DESCRIPTORS;
}

export function computeLuaDiagnosticsFromAnalysis(options: LuaAnalysisDiagnosticOptions): LuaStaticDiagnostic[] {
	const diagnostics: LuaStaticDiagnostic[] = [];
	addJumpDiagnostics(diagnostics, options.analysis);
	addTypeNamespaceDiagnostics(diagnostics, options.chunk);
	const globalKnownNames = buildLuaKnownNameSet(
		options.globalSymbols,
		options.builtinDescriptors,
		options.extraGlobalNames,
	);
	const builtinLookup = getLuaBuiltinDescriptorLookup(options.builtinDescriptors);
	addIdentifierDiagnosticsFromSemantic(diagnostics, options.analysis, globalKnownNames, options.symbolResolver);
	addConstLocalWriteDiagnosticsFromSemantic(diagnostics, options.analysis, options.symbolResolver);
	addConstLocalInitializerDiagnostics(diagnostics, options.chunk);
	addCallDiagnosticsFromSemantic(diagnostics, options.analysis, builtinLookup, options.symbolResolver);
	addReservedMemoryDiagnosticsFromSemantic(diagnostics, options.analysis, options.chunk);
	return diagnostics;
}

function addTypeNamespaceDiagnostics(diagnostics: LuaStaticDiagnostic[], chunk: LuaChunk): void {
	if (!chunk.body.hasNominalTypes) return;
	const topLevel = new Set<LuaStatement>();
	for (const cursor = chunk.body.cursor(); cursor.statement !== undefined; cursor.advance()) topLevel.add(cursor.statement);
	walkLuaAst(chunk, node => {
		if (node.kind !== LuaSyntaxKind.RecordDeclarationStatement && node.kind !== LuaSyntaxKind.TypeImportStatement
			&& !(node.kind === LuaSyntaxKind.StructDeclarationStatement && node.exported)) return;
		if (!topLevel.has(node)) {
			pushRangeDiagnostic(diagnostics, chunk.locations.range(node.span), 'Managed type declarations and type imports must be at module scope.', 'error');
		}
	});
}

function addJumpDiagnostics(diagnostics: LuaStaticDiagnostic[], file: FileSemanticData): void {
	const addBody = (body: LuaStatementSequence): void => {
		for (const problem of getLuaJumpBindings(body).problems) {
			const span = problem.statement.span;
			const start = file.chunk.locations.position(span.unit, span.start);
			diagnostics.push(toSyntaxDiagnostic(problem.message, start.line, start.column));
		}
	};
	addBody(file.chunk.body);
	for (const fn of file.functionValueFlows) addBody(fn.expression.body.body);
}

export function computeLuaProjectDiagnostics(
	sources: ReadonlyArray<LuaProjectSource>,
	moduleBindings: LuaProjectModuleBindings,
	options: LuaProjectDiagnosticOptions = {},
): Map<string, LuaStaticDiagnostic[]> {
	const results = new Map<string, LuaStaticDiagnostic[]>();
	if (sources.length === 0) {
		return results;
	}
	const builtinDescriptors = options.builtinDescriptors ?? getDefaultLuaBuiltinDescriptors();
	const snapshotInputs: LuaSemanticWorkspaceSnapshotInput[] = [];
	for (let index = 0; index < sources.length; index += 1) {
		const source = sources[index];
		const parsed = parseLuaChunkWithRecovery(source.source, source.path);
		if (parsed.syntaxError) {
			results.set(source.path, [toSyntaxDiagnostic(parsed.syntaxError.message, parsed.syntaxError.line, parsed.syntaxError.column)]);
			continue;
		}
		snapshotInputs.push({
			path: source.path,
			source: source.source,
			parsed,
		});
	}
	if (snapshotInputs.length === 0) {
		return results;
	}
	const snapshot = buildLuaSemanticWorkspaceSnapshot(snapshotInputs, moduleBindings);
	const globalSymbols = buildGlobalSymbols(snapshot.listGlobalDecls(), snapshot.symbolResolver);
	for (let index = 0; index < snapshot.files.length; index += 1) {
		const file = snapshot.files[index];
		results.set(file.file, computeLuaDiagnosticsFromAnalysis({
			analysis: file,
			chunk: file.chunk,
			globalSymbols,
			builtinDescriptors,
			extraGlobalNames: options.extraGlobalNames,
			symbolResolver: snapshot.symbolResolver,
		}));
	}
	return results;
}

function buildGlobalSymbols(decls: readonly Decl[], resolver: WorkspaceSymbolResolver): LuaSymbolEntry[] {
	const symbols: LuaSymbolEntry[] = [];
	for (let index = 0; index < decls.length; index += 1) {
		const decl = decls[index];
		const range = resolver.getFileData(decl.file)!.chunk.locations.range(decl.span);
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
	return symbols;
}

function toSyntaxDiagnostic(message: string, line: number, column: number): LuaStaticDiagnostic {
	const row = line - 1;
	const startColumn = column - 1;
	return {
		row,
		startColumn,
		endColumn: startColumn + 1,
		message,
		severity: 'error',
	};
}

function pushDiagnostic(
	diagnostics: LuaStaticDiagnostic[],
	row: number,
	startColumn: number,
	endColumn: number,
	message: string,
	severity: LuaStaticDiagnosticSeverity,
): void {
	diagnostics.push({
		row,
		startColumn,
		endColumn: endColumn > startColumn ? endColumn : startColumn + 1,
		message,
		severity,
	});
}

function pushRangeDiagnostic(
	diagnostics: LuaStaticDiagnostic[],
	range: LuaSourceRange,
	message: string,
	severity: LuaStaticDiagnosticSeverity,
): void {
	const row = range.start.line - 1;
	const startColumn = range.start.column - 1;
	const endColumn = range.end.column > range.start.column ? range.end.column : startColumn + 1;
	pushDiagnostic(diagnostics, row, startColumn, endColumn, message, severity);
}

function addIdentifierDiagnosticsFromSemantic(
	diagnostics: LuaStaticDiagnostic[],
	analysis: FileSemanticData,
	globalKnownNames: ReadonlySet<string>,
	symbolResolver: WorkspaceSymbolResolver,
): void {
	const refs = analysis.refs;
	for (let index = 0; index < refs.length; index += 1) {
		const ref = refs[index];
		if (ref.referenceKind !== 'identifier' || ref.namePath.length !== 1) {
			continue;
		}
		const target = symbolResolver.resolveReference(ref);
		const isType = target !== undefined && symbolResolver.getDeclaration(target).kind === 'type';
		if (!isType && (ref.isWrite || target !== undefined || globalKnownNames.has(ref.name))) {
			continue;
		}
		const start = analysis.chunk.locations.position(ref.span.unit, ref.span.start);
		const row = start.line - 1;
		const startColumn = start.column - 1;
		const endColumn = startColumn + ref.name.length;
		const message = isType
			? `Struct type '${ref.name}' is not a runtime value.`
			: `'${ref.name}' is not defined.`;
		pushDiagnostic(diagnostics, row, startColumn, endColumn, message, 'error');
	}
}

function addConstLocalWriteDiagnosticsFromSemantic(
	diagnostics: LuaStaticDiagnostic[],
	analysis: FileSemanticData,
	symbolResolver: WorkspaceSymbolResolver,
): void {
	for (let index = 0; index < analysis.refs.length; index += 1) {
		const ref = analysis.refs[index];
		if (!ref.isWrite || !ref.target) {
			continue;
		}
		const decl = symbolResolver.getDeclaration(ref.target);
		if (decl.kind !== 'constant') {
			continue;
		}
		const start = analysis.chunk.locations.position(ref.span.unit, ref.span.start);
		const row = start.line - 1;
		const startColumn = start.column - 1;
		const endColumn = startColumn + ref.name.length;
		pushDiagnostic(diagnostics, row, startColumn, endColumn, `Cannot assign to constant local '${ref.name}'.`, 'error');
	}
}

function addConstLocalInitializerDiagnostics(diagnostics: LuaStaticDiagnostic[], chunk: LuaChunk): void {
	const isExplicitInitializer = (statement: LuaLocalAssignmentStatement, nameIndex: number): boolean => {
		if (statement.values.length === 0) {
			return false;
		}
		if (nameIndex < statement.values.length - 1) {
			return true;
		}
		if (nameIndex === statement.values.length - 1) {
			return true;
		}
		return isMultiReturnExpression(statement.values[statement.values.length - 1]);
	};
	const checkStatement = (statement: LuaStatement): void => {
		if (statement.kind !== LuaSyntaxKind.LocalAssignmentStatement) {
			return;
		}
		const localAssignment = statement as LuaLocalAssignmentStatement;
		for (let index = 0; index < localAssignment.names.length; index += 1) {
			if (localAssignment.attributes[index] !== 'const') {
				continue;
			}
			if (isExplicitInitializer(localAssignment, index)) {
				continue;
			}
			const identifier = localAssignment.names[index];
			pushRangeDiagnostic(diagnostics, chunk.locations.range(identifier.span), `Constant local '${identifier.name}' must have an initializer.`, 'error');
		}
	};
	walkLuaStatementTree(chunk.body, checkStatement);
}

function addCallDiagnosticsFromSemantic(
	diagnostics: LuaStaticDiagnostic[],
	analysis: FileSemanticData,
	builtinLookup: ReadonlyMap<string, LuaBuiltinDescriptor>,
	symbolResolver: WorkspaceSymbolResolver,
): void {
	const callSites = analysis.callSites;
	if (callSites.length === 0) {
		return;
	}
	for (let index = 0; index < callSites.length; index += 1) {
		const callSite = callSites[index];
		const call = callSite.expression;
		const targets = getLuaWrittenDeclarations(analysis, callSite.call.callee);
		if (targets.length > 0) {
			const label = callSite.reference
				? formatLuaCallReferencePath(callSite.reference, getLuaCallStyle(call))
				: resolveStaticLuaExpressionPath(call.callee)!;
			const userMetadata = resolveUserFunctionSignature(call, label, targets, symbolResolver);
			if (userMetadata) validateCallArity(diagnostics, analysis.chunk.locations, call, userMetadata);
			continue;
		}
		const metadata = resolveCallSignature(call, builtinLookup);
		if (metadata) {
			validateCallArity(diagnostics, analysis.chunk.locations, call, metadata);
		}
	}
}

function resolveCallSignature(
	call: LuaCallExpression,
	builtinLookup: ReadonlyMap<string, LuaBuiltinDescriptor>,
): CallSignatureMetadata | null {
	if (call.method !== null) {
		return null;
	}
	const path = resolveStaticLuaExpressionPath(call.callee);
	if (path === null) {
		return null;
	}
	const builtin = builtinLookup.get(path);
	if (builtin) {
		return {
			required: getLuaBuiltinMinimumArgumentCount(builtin),
			label: builtin.name,
		};
	}
	return null;
}

function resolveUserFunctionSignature(
	call: LuaCallExpression,
	label: string,
	targets: readonly SymbolID[],
	symbolResolver: WorkspaceSymbolResolver,
): CallSignatureMetadata | null {
	const callStyle = getLuaCallStyle(call);
	let required: number | undefined;
	for (const target of targets) {
		for (const signature of symbolResolver.getFunctionSignatures(target)) {
			const count = getLuaCallMinimumArgumentCount(signature, callStyle);
			required = required === undefined ? count : Math.min(required, count);
		}
	}
	return required === undefined ? null : { required, label };
}

function validateCallArity(diagnostics: LuaStaticDiagnostic[], locations: LuaSourceLocations, call: LuaCallExpression, metadata: CallSignatureMetadata): void {
	const required = metadata.required;
	const actualCount = call.arguments.length;
	if (actualCount >= required) {
		return;
	}
	// An open final call/vararg can supply more than one argument. Exact typed
	// tuples are checked by their concrete type owner, not their written arity.
	const last = call.arguments[actualCount - 1];
	if (last !== undefined && isMultiReturnExpression(last)) return;
	const range = locations.range(call.span);
	const row = range.start.line - 1;
	const startColumn = range.start.column - 1;
	const endColumnCandidate = range.end.column;
	const endColumn = endColumnCandidate > startColumn ? endColumnCandidate : startColumn + 1;
	const expectedLabel = required === 1 ? 'argument' : 'arguments';
	const providedLabel = actualCount === 1 ? 'was' : 'were';
	pushDiagnostic(
		diagnostics,
		row,
		startColumn,
		endColumn,
		`${metadata.label} expects ${required} ${expectedLabel}, but ${actualCount} ${providedLabel} provided.`,
		'error',
	);
}

function collectAllowedReservedMemoryOffsets(chunk: LuaChunk): Set<number> {
	const allowed = new Set<number>();
	const collectStatement = (statement: LuaStatement): void => {
		switch (statement.kind) {
			case LuaSyntaxKind.LocalAssignmentStatement:
				for (let index = 0; index < statement.values.length; index += 1) {
					visitExpression(statement.values[index]);
				}
				return;
			case LuaSyntaxKind.AssignmentStatement:
				for (let index = 0; index < statement.left.length; index += 1) {
					visitExpression(statement.left[index]);
				}
				for (let index = 0; index < statement.right.length; index += 1) {
					visitExpression(statement.right[index]);
				}
				return;
			case LuaSyntaxKind.ReturnStatement:
				for (let index = 0; index < statement.expressions.length; index += 1) {
					visitExpression(statement.expressions[index]);
				}
				return;
			case LuaSyntaxKind.IfStatement:
				for (let index = 0; index < statement.clauses.length; index += 1) {
					const clause = statement.clauses[index];
					if (clause.condition) {
						visitExpression(clause.condition);
					}
				}
				return;
			case LuaSyntaxKind.WhileStatement:
				visitExpression(statement.condition);
				return;
			case LuaSyntaxKind.RepeatStatement:
				visitExpression(statement.condition);
				return;
			case LuaSyntaxKind.ForNumericStatement:
				visitExpression(statement.start);
				visitExpression(statement.limit);
				if (statement.step) {
					visitExpression(statement.step);
				}
				return;
			case LuaSyntaxKind.ForGenericStatement:
				for (let index = 0; index < statement.iterators.length; index += 1) {
					visitExpression(statement.iterators[index]);
				}
				return;
			case LuaSyntaxKind.CallStatement:
				visitExpression(statement.expression);
				return;
			default:
				return;
		}
	};
	const visitExpression = (expression: LuaExpression): void => {
		switch (expression.kind) {
			case LuaSyntaxKind.IndexExpression:
				if (expression.base.kind === LuaSyntaxKind.IdentifierExpression && isReservedMemoryMapName(expression.base.name)) {
					allowed.add(chunk.locations.offset(expression.base.span.unit, expression.base.span.start));
				}
				visitExpression(expression.base);
				visitExpression(expression.index);
				return;
			case LuaSyntaxKind.MemberExpression:
				visitExpression(expression.base);
				return;
			case LuaSyntaxKind.CallExpression:
				visitExpression(expression.callee);
				for (let index = 0; index < expression.arguments.length; index += 1) {
					visitExpression(expression.arguments[index]);
					}
					return;
				case LuaSyntaxKind.FunctionExpression:
					walkLuaStatementTree(expression.body.body, collectStatement);
					return;
			case LuaSyntaxKind.TableConstructorExpression:
				for (let index = 0; index < expression.fields.length; index += 1) {
					const field = expression.fields[index];
					if (field.kind === LuaTableFieldKind.Array) {
						visitExpression(field.value);
						continue;
					}
					if (field.kind === LuaTableFieldKind.IdentifierKey) {
						visitExpression(field.value);
						continue;
					}
					visitExpression(field.key);
					visitExpression(field.value);
				}
				return;
			case LuaSyntaxKind.BinaryExpression:
				visitExpression(expression.left);
				visitExpression(expression.right);
				return;
			case LuaSyntaxKind.UnaryExpression:
				visitExpression(expression.operand);
				return;
			default:
				return;
		}
	};
	walkLuaStatementTree(chunk.body, collectStatement);
	return allowed;
}

function addReservedMemoryDiagnosticsFromSemantic(
	diagnostics: LuaStaticDiagnostic[],
	analysis: FileSemanticData,
	chunk: LuaChunk,
): void {
	const allowedReservedOffsets = collectAllowedReservedMemoryOffsets(chunk);
	for (let index = 0; index < analysis.decls.length; index += 1) {
		const decl = analysis.decls[index];
		if (!isReservedMemoryMapName(decl.name)) {
			continue;
		}
		switch (decl.kind) {
			case 'local':
			case 'constant':
			case 'parameter':
				pushRangeDiagnostic(diagnostics, analysis.chunk.locations.range(decl.span), `'${decl.name}' is a reserved memory map name and cannot be used as a local, constant, or parameter.`, 'error');
				continue;
			case 'function':
			case 'global':
				pushRangeDiagnostic(diagnostics, analysis.chunk.locations.range(decl.span), `'${decl.name}' is a reserved memory map. Use direct indexing syntax like ${decl.name}[addr].`, 'error');
				continue;
		}
	}
	for (let index = 0; index < analysis.refs.length; index += 1) {
		const ref = analysis.refs[index];
		if (!isReservedMemoryMapName(ref.name) || ref.referenceKind !== 'identifier' || ref.namePath.length !== 1) {
			continue;
		}
		if (allowedReservedOffsets.has(analysis.chunk.locations.offset(ref.span.unit, ref.span.start))) {
			continue;
		}
		pushRangeDiagnostic(diagnostics, analysis.chunk.locations.range(ref.span), `'${ref.name}' is a reserved memory map. Use direct indexing syntax like ${ref.name}[addr].`, 'error');
	}
}
