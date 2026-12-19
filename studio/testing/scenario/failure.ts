import { LuaCompileError, LuaError } from '../../../toolchain/ts/lua/errors';
import type { WorkspaceSourceCatalog } from '../../workspace/source_catalog';
import type { ScenarioRunFailure } from './result_service';

/** Project preparation errors into immutable run diagnostics. */
export function scenarioFailureFromError(
	catalog: WorkspaceSourceCatalog,
	contextId: string,
	phase: string,
	error: unknown,
): ScenarioRunFailure {
	const failure: ScenarioRunFailure = {
		message: error instanceof Error ? error.message : String(error),
		stackTrace: error instanceof Error ? error.stack : undefined,
		phase,
	};
	if (error instanceof LuaCompileError) {
		// A refusal is the author's error and has no stack; an internal fault that followed it keeps its own.
		const { path, start } = error.diagnostics[0].range;
		const resource = catalog.resolveModule(contextId, path)!;
		return { ...failure, stackTrace: error.internalFault?.stack,
			location: { resource: { contextId: resource.contextId, path: resource.path }, line: start.line, column: start.column } };
	}
	if (!(error instanceof LuaError)) return failure;
	const path = error.path.startsWith('@') ? error.path.slice(1) : error.path;
	const resource = catalog.resolveResource({ contextId, path }) ?? catalog.resolveModule(contextId, path)!;
	return {
		...failure,
		location: {
			resource: { contextId: resource.contextId, path: resource.path },
			line: error.line,
			column: error.column,
		},
	};
}
