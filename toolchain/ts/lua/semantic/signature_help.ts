import type { LuaSourceLocations } from '../syntax/source_locations';
import {
	LuaSyntaxKind,
	type LuaCallArgumentList,
	type LuaCallExpression,
	type LuaFunctionExpression,
	type LuaSourceRange,
} from '../syntax/ast';
import type { LuaBuiltinDescriptor } from '../semantic_contracts';
import type { FileSemanticData, LuaCallSite, Ref } from './model';
import type { WorkspaceSymbolResolver } from './workspace_symbol_resolver';
import { compareSourcePosition } from './source_range';
import { resolveStaticLuaExpressionPath } from './expression_path';

export type LuaSignatureParameterInformation = {
	readonly start: number;
	readonly end: number;
	readonly documentation?: string;
};

export type LuaSignatureInformation = {
	readonly label: string;
	readonly parameters: readonly LuaSignatureParameterInformation[];
	readonly documentation?: string;
};

export type LuaSignatureHelp = {
	readonly signatures: readonly LuaSignatureInformation[];
	readonly activeSignature: number;
	readonly activeParameter: number;
	readonly applicableRange: LuaSourceRange;
};

type SignatureCandidate = {
	readonly information: LuaSignatureInformation;
	readonly hasVararg: boolean;
};

type ParenthesizedLuaCall = LuaCallExpression & {
	readonly argumentList: LuaCallArgumentList;
};

type ParenthesizedLuaCallSite = LuaCallSite & {
	readonly expression: ParenthesizedLuaCall;
};

export function provideLuaSignatureHelp(
	analysis: FileSemanticData,
	symbolResolver: WorkspaceSymbolResolver,
	builtinLookup: ReadonlyMap<string, LuaBuiltinDescriptor>,
	line: number,
	column: number,
): LuaSignatureHelp | null {
	const callSite = findContainingCall(analysis.chunk.locations, analysis.callSites, line, column);
	if (callSite === null) {
		return null;
	}
	const call = callSite.expression;
	const argumentIndex = findActiveArgument(analysis.chunk.locations, call, line, column);
	const argumentCount = authoredArgumentCount(call);
	const candidates: SignatureCandidate[] = [];
	const method = call.method !== null;
	const staticPath = resolveStaticLuaExpressionPath(call.callee);
	const name = callSite.reference
		? formatLuaCallReferencePath(callSite.reference, method)
		: staticPath;
	const targets = symbolResolver.resolveCallableTargets(callSite);
	for (let targetIndex = 0; targetIndex < targets.length; targetIndex += 1) {
		const declaration = symbolResolver.getDeclaration(targets[targetIndex]);
		for (const definition of symbolResolver.getDeclaredFunctions(declaration.id)) {
			candidates.push(buildFunctionCandidate(
				name ?? declaration.namePath.join('.'),
				definition.expression, definition.implicitReceiver, method,
			));
		}
	}
	const hasBoundDeclaration = callSite.directTarget !== undefined
		|| (callSite.reference !== undefined
			&& symbolResolver.resolveReferenceTargets(callSite.reference).length > 0);
	if ((targets.length > 0 || hasBoundDeclaration) && candidates.length === 0) {
		return null;
	}
	if (candidates.length === 0 && call.callee.kind === LuaSyntaxKind.FunctionExpression) {
		candidates.push(buildFunctionCandidate('function', call.callee, false, false));
	}
	if (candidates.length === 0 && call.method === null) {
		const builtin = staticPath === null ? undefined : builtinLookup.get(staticPath);
		if (builtin) {
			candidates.push(buildBuiltinCandidate(builtin));
		}
	}
	if (candidates.length === 0) {
		return null;
	}
	let activeSignature = 0;
	for (let index = 0; index < candidates.length; index += 1) {
		const candidate = candidates[index];
		const parameterCount = candidate.information.parameters.length;
		if (candidate.hasVararg || argumentCount <= parameterCount) {
			activeSignature = index;
			break;
		}
	}
	const signatures = new Array<LuaSignatureInformation>(candidates.length);
	for (let index = 0; index < candidates.length; index += 1) {
		signatures[index] = candidates[index].information;
	}
	const activeParameterCount = signatures[activeSignature].parameters.length;
	return {
		signatures,
		activeSignature,
		activeParameter: activeParameterCount === 0
			? -1
			: Math.min(argumentIndex, activeParameterCount - 1),
		applicableRange: analysis.chunk.locations.range(call.argumentList.span),
	};
}

function findContainingCall(
	locations: LuaSourceLocations,
	calls: readonly LuaCallSite[],
	line: number,
	column: number,
): ParenthesizedLuaCallSite | null {
	let containing: ParenthesizedLuaCallSite | null = null;
	for (let index = 0; index < calls.length; index += 1) {
		const callSite = calls[index];
		const call = callSite.expression;
		const argumentList = call.argumentList;
		if (argumentList === null) {
			continue;
		}
		if (compareSourcePosition(line, column, locations.range(argumentList.span).start.line, locations.range(argumentList.span).start.column) <= 0
			|| compareSourcePosition(line, column, locations.range(argumentList.span).end.line, locations.range(argumentList.span).end.column) > 0) {
			continue;
		}
		if (containing === null
			|| compareSourcePosition(
				locations.range(argumentList.span).start.line,
				locations.range(argumentList.span).start.column,
				locations.range(containing.expression.argumentList.span).start.line,
				locations.range(containing.expression.argumentList.span).start.column,
			) > 0) {
			containing = callSite as ParenthesizedLuaCallSite;
		}
	}
	return containing;
}

function findActiveArgument(locations: LuaSourceLocations, call: ParenthesizedLuaCall, line: number, column: number): number {
	const separators = call.argumentList.separators;
	let argumentIndex = 0;
	while (argumentIndex < separators.length) {
		const separator = locations.position(call.argumentList.span.unit, separators[argumentIndex]);
		if (compareSourcePosition(separator.line, separator.column, line, column) >= 0) {
			break;
		}
		argumentIndex += 1;
	}
	return argumentIndex;
}

function authoredArgumentCount(call: ParenthesizedLuaCall): number {
	const separatorCount = call.argumentList.separators.length;
	return separatorCount === 0
		? call.arguments.length
		: Math.max(call.arguments.length, separatorCount + 1);
}

function buildFunctionCandidate(
	name: string,
	expression: LuaFunctionExpression,
	implicitReceiver: boolean,
	methodCall: boolean,
): SignatureCandidate {
	const labels = expression.parameters.map(parameter => parameter.name);
	if (implicitReceiver && !methodCall) labels.unshift('self');
	else if (methodCall && !implicitReceiver) labels.shift();
	if (expression.hasVararg) labels.push('...');
	return { information: buildSignatureInformation(name, labels), hasVararg: expression.hasVararg };
}

function buildBuiltinCandidate(descriptor: LuaBuiltinDescriptor): SignatureCandidate {
	const hasVararg = descriptor.params.length > 0
		&& isVarargParameter(descriptor.params[descriptor.params.length - 1]);
	return {
		information: buildSignatureInformation(
			descriptor.name,
			descriptor.params,
			descriptor.parameterDescriptions,
			descriptor.description,
		),
		hasVararg,
	};
}

function buildSignatureInformation(
	name: string,
	labels: readonly string[],
	documentationByParameter?: readonly (string | undefined)[],
	documentation?: string,
): LuaSignatureInformation {
	let label = `${name}(`;
	const parameters = new Array<LuaSignatureParameterInformation>(labels.length);
	for (let index = 0; index < labels.length; index += 1) {
		if (index > 0) {
			label += ', ';
		}
		const start = label.length;
		label += labels[index];
		const parameterDocumentation = documentationByParameter?.[index];
		parameters[index] = parameterDocumentation === undefined
			? { start, end: label.length }
			: { start, end: label.length, documentation: parameterDocumentation };
	}
	label += ')';
	return documentation === undefined
		? { label, parameters }
		: { label, parameters, documentation };
}

function isVarargParameter(parameter: string): boolean {
	return parameter === '...' || parameter.endsWith('...');
}

function formatLuaCallReferencePath(reference: Ref, method: boolean): string {
	if (!method || reference.namePath.length < 2) {
		return reference.namePath.join('.');
	}
	let receiver = reference.namePath[0];
	for (let index = 1; index < reference.namePath.length - 1; index += 1) {
		receiver += `.${reference.namePath[index]}`;
	}
	return `${receiver}:${reference.name}`;
}
