import type { LuaStatementSequence } from '../syntax/statement_sequence';
import {
	LuaSyntaxKind,
	LuaTableFieldKind,
	isMultiReturnExpression,
	type LuaChunk,
	type LuaExpression,
	type LuaLocalAssignmentStatement,
	type LuaSourceRange,
	type LuaStatement,
} from '../syntax/ast';
import { DEFAULT_LUA_BUILTIN_FUNCTIONS } from '../builtin_descriptors';
import type { LuaBuiltinDescriptor, LuaSymbolEntry } from '../semantic_contracts';
import {
	buildLuaSemanticWorkspaceSnapshot,
	type Decl,
	type FileSemanticData,
	type LuaSemanticWorkspaceSnapshotInput,
} from './model';
import type { WorkspaceSymbolResolver } from './workspace_symbol_resolver';
import { getLuaJumpBindings } from '../analysis/jumps';
import { parseLuaChunkWithRecovery } from '../analysis/parse';
import { buildLuaKnownNameSet, isReservedMemoryMapName, semanticSymbolKindToLuaSymbolKind } from './common';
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
		case LuaSyntaxKind.GlobalFunctionStatement:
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
	const globalKnownNames = buildLuaKnownNameSet(
		options.globalSymbols,
		options.builtinDescriptors,
		options.extraGlobalNames,
	);
	addIdentifierDiagnosticsFromSemantic(diagnostics, options.analysis, globalKnownNames, options.symbolResolver);
	addConstLocalWriteDiagnosticsFromSemantic(diagnostics, options.analysis, options.symbolResolver);
	addConstLocalInitializerDiagnostics(diagnostics, options.chunk);
	addReservedMemoryDiagnosticsFromSemantic(diagnostics, options.analysis, options.chunk);
	return diagnostics;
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
		const start = analysis.chunk.locations.position(ref.span.unit, ref.span.start);
		const row = start.line - 1;
		const startColumn = start.column - 1;
		const endColumn = startColumn + ref.name.length;
		// Inside a global declaration, a free name needs a collective one (Lua 5.5 §2.2).
		if (ref.freeAccess === 'undeclared') {
			pushDiagnostic(diagnostics, row, startColumn, endColumn, `variable '${ref.name}' not declared`, 'error');
			continue;
		}
		const target = symbolResolver.resolveReference(ref);
		const isType = target !== undefined && symbolResolver.getDeclaration(target).kind === 'type';
		if (!isType && (ref.isWrite || target !== undefined || globalKnownNames.has(ref.name)
			|| ref.freeAccess === 'declared' || ref.freeAccess === 'const')) {
			continue;
		}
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
		const global = ref.freeAccess === 'const' || decl.readOnly === true;
		if (decl.kind !== 'constant' && !global) {
			continue;
		}
		const start = analysis.chunk.locations.position(ref.span.unit, ref.span.start);
		const row = start.line - 1;
		const startColumn = start.column - 1;
		const endColumn = startColumn + ref.name.length;
		pushDiagnostic(diagnostics, row, startColumn, endColumn, global
			? `attempt to assign to const variable '${ref.name}'`
			: `Cannot assign to constant local '${ref.name}'.`, 'error');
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
