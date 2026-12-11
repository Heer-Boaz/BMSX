import type { LuaSemanticWorkspaceSnapshot, FileSemanticData } from '../semantic/model';
import { getLuaModuleAliasTarget } from '../semantic/module_bindings';
import { readLuaExpressionSource } from '../semantic/value_graph';
import type { StaticBindings } from '../static/constants';
import type { LuaExpression } from '../syntax/ast';
import type { ModuleCompileContext } from './passes/module_contract';
import { staticValueAtPath, type StaticConstant } from './static_value';

/** Compiler layouts admit external values only from the evaluated const modules. */
export function createCompilerStaticBindings(snapshot: LuaSemanticWorkspaceSnapshot, modules: ModuleCompileContext): StaticBindings {
	const value = (file: FileSemanticData, expression: LuaExpression): StaticConstant | undefined => {
		const target = getLuaModuleAliasTarget(file, readLuaExpressionSource(file, expression));
		if (target === null || target.memberPath.length === 0) return undefined;
		const path = snapshot.resolveModule(target.referrer, target.module);
		if (path === undefined) return undefined;
		const module = modules.modulesByPath.get(path)?.constModule;
		if (!module) return undefined;
		const entry = staticValueAtPath(module.value, target.memberPath);
		return entry === undefined || entry.kind === 'function' || entry.kind === 'table' ? undefined : entry;
	};
	return {
		value,
		storage(file, expression) {
			const constant = value(file, expression);
			return constant?.kind === 'bss_addr' || constant?.kind === 'data_addr' || constant?.kind === 'rodata_addr'
				? snapshot.symbolResolver.getDeclaration(constant.symbolHandle) : undefined;
		},
	};
}
