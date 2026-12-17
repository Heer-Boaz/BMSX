import { getMemoryAccessKindForName } from '../memory_access_syntax';
import type { LuaSymbolKind } from '../semantic_contracts';
import type { SemanticSymbolKind } from './symbols';

export const RESERVED_LUA_INTRINSIC_NAMES = ['blua32', 'cop0'] as const;

const RESERVED_LUA_INTRINSIC_NAME_SET = new Set<string>(RESERVED_LUA_INTRINSIC_NAMES);

export function semanticSymbolKindToLuaSymbolKind(kind: SemanticSymbolKind): LuaSymbolKind {
	switch (kind) {
		case 'property':
		case 'field':
			return 'table_field';
		case 'function':
			return 'function';
		case 'parameter':
			return 'parameter';
		case 'constant':
			return 'constant';
		case 'type':
			return 'type';
		default:
			return 'variable';
	}
}

export function isReservedMemoryMapName(name: string): boolean {
	return getMemoryAccessKindForName(name) !== null;
}

export function isReservedIntrinsicName(name: string): boolean {
	return RESERVED_LUA_INTRINSIC_NAME_SET.has(name);
}

/** A name the language gives meaning, not a global: global declarations do not govern it. */
export function isLanguageFormName(name: string): boolean {
	return name === 'require' || isReservedMemoryMapName(name) || isReservedIntrinsicName(name);
}

export function methodPathToPropertyPath(path: string): string | null {
	const index = path.lastIndexOf(':');
	if (index === -1) {
		return null;
	}
	const prefix = path.slice(0, index);
	const suffix = path.slice(index + 1);
	return prefix.length > 0 ? `${prefix}.${suffix}` : suffix;
}

type LuaKnownSymbolName = {
	name: string;
	path: string;
};

type LuaKnownBuiltinName = {
	name: string;
};

export function addLuaKnownName(names: Set<string>, value: string): void {
	names.add(value);
	const dotIndex = value.indexOf('.');
	if (dotIndex !== -1) {
		names.add(value.slice(0, dotIndex));
	}
	const colonIndex = value.indexOf(':');
	if (colonIndex !== -1) {
		names.add(value.slice(0, colonIndex));
	}
}

export function buildLuaKnownNameSet(
	globalSymbols: readonly LuaKnownSymbolName[],
	builtinDescriptors: readonly LuaKnownBuiltinName[],
	extraGlobalNames: readonly string[] | undefined,
): Set<string> {
	const names = new Set<string>();
	for (const name of RESERVED_LUA_INTRINSIC_NAMES) {
		addLuaKnownName(names, name);
	}
	if (extraGlobalNames) {
		for (let index = 0; index < extraGlobalNames.length; index += 1) {
			addLuaKnownName(names, extraGlobalNames[index]);
		}
	}
	for (let index = 0; index < globalSymbols.length; index += 1) {
		const symbol = globalSymbols[index];
		addLuaKnownName(names, symbol.name);
		addLuaKnownName(names, symbol.path);
	}
	for (let index = 0; index < builtinDescriptors.length; index += 1) {
		addLuaKnownName(names, builtinDescriptors[index].name);
	}
	return names;
}
