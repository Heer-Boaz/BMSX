import type { LuaChunk, LuaExpression, LuaSourceRange } from '../../syntax/ast';
import { compileError } from '../../errors';
import type { LuaSemanticFrontend } from '../../semantic/frontend';
import { findLuaModuleExport } from '../../semantic/module_bindings';
import { collectStaticStorageDeclarations } from './static_storage';
import { buildModuleSlotName, toLuaModulePath } from '../../module_path';
import { collectLuaModuleDependencies, type LuaModuleDependency } from '../module_graph';
import type { ProgramSystemView, StaticReference, StaticValue } from '../static_value';
import { evaluateConstModule, type ConstModule, type ConstModuleScope } from './const_module';

export type ProgramModule = {
	path: string;
	chunk: LuaChunk;
	source?: string;
	linkValues?: ReadonlyMap<string, number>;
};

export type ModuleCompileInfo = {
	path: string;
	returnExpression: LuaExpression;
	staticStorage: boolean;
	/** The evaluated `module<const>`; null for a module whose body runs. */
	constModule: ConstModule | null;
	/** The global slot that holds the export of a module whose body runs. */
	rootSlot: string;
};

export type ModuleCompileContext = {
	modulePaths: ReadonlySet<string>;
	moduleDependenciesByPath: ReadonlyMap<string, ReadonlyArray<LuaModuleDependency>>;
	modulesByPath: Map<string, ModuleCompileInfo>;
};

/** What a program's const modules may name outside the program's own modules. */
export type ModuleCompileEnvironment = {
	/** A global that holds a known function or ROM table from reset. */
	globalValue(name: string): StaticReference | undefined;
	/** The linked system image supplies public modules and static constructors. */
	system: ProgramSystemView;
};

export const buildModuleRootId = (moduleId: string): string => `module:${moduleId}`;
export const buildModuleProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/module`;

/** A module name as `require` gives it: the program's module of that path, or undefined. */
export function resolveProgramModulePath(modulePaths: ReadonlySet<string>, name: string): string | undefined {
	if (modulePaths.has(name)) return name;
	const canonical = toLuaModulePath(name);
	return modulePaths.has(canonical) ? canonical : undefined;
}

export const buildModuleCompileContext = (
	modules: ReadonlyArray<ProgramModule>,
	frontend: LuaSemanticFrontend,
	environment: ModuleCompileEnvironment,
): ModuleCompileContext => {
	const modulesByPath = new Map<string, ModuleCompileInfo>();
	const modulePaths = new Set<string>();
	const moduleByPath = new Map<string, ProgramModule>();
	for (const module of modules) {
		modulePaths.add(module.path);
		moduleByPath.set(module.path, module);
	}
	const moduleDependenciesByPath = new Map<string, ReadonlyArray<LuaModuleDependency>>();
	const evaluating = new Set<string>();
	// A const module is evaluated before its first importer reads it, so a
	// cycle between const modules has no static value.
	// `at` is the importing require; only a nested evaluation can close a cycle.
	const info = (module: ProgramModule, at?: LuaSourceRange): ModuleCompileInfo | undefined => {
		const known = modulesByPath.get(module.path);
		if (known !== undefined) return known;
		const returnStatement = findLuaModuleExport(module.chunk);
		if (returnStatement === undefined) return undefined;
		const semantics = frontend.getFile(module.path);
		const constant = module.chunk.constModule;
		const staticStorage = constant || collectStaticStorageDeclarations(module.chunk, semantics).length !== 0;
		let constModule: ConstModule | null = null;
		if (constant) {
			if (evaluating.has(module.path)) throw compileError('require', `Const module '${module.path}' requires itself through its imports.`, at!);
			evaluating.add(module.path);
			constModule = evaluateConstModule(module.path, buildModuleProtoId(module.path), module.chunk,
				returnStatement.expressions[0], module.linkValues, semantics, staticStorage, scope);
			evaluating.delete(module.path);
		}
		const result: ModuleCompileInfo = {
			path: module.path,
			returnExpression: returnStatement.expressions[0],
			staticStorage,
			constModule,
			rootSlot: buildModuleSlotName(module.path),
		};
		modulesByPath.set(module.path, result);
		return result;
	};
	const scope: ConstModuleScope = {
		system: environment.system,
		constructors: new Map(),
		moduleValue(name: string, at: LuaSourceRange): StaticValue | undefined {
			const path = resolveProgramModulePath(modulePaths, name);
			if (path === undefined) return environment.system.module(toLuaModulePath(name));
			return info(moduleByPath.get(path)!, at)?.constModule?.value;
		},
		runtimeModule(name: string, at: LuaSourceRange): string | undefined {
			const path = resolveProgramModulePath(modulePaths, name);
			if (path === undefined) return undefined;
			const result = info(moduleByPath.get(path)!, at);
			return result !== undefined && result.constModule === null ? path : undefined;
		},
		globalValue: environment.globalValue,
	};
	for (const module of modules) {
		moduleDependenciesByPath.set(module.path, collectLuaModuleDependencies(module.chunk, modulePaths));
		info(module);
	}
	return { modulePaths, moduleDependenciesByPath, modulesByPath };
};
