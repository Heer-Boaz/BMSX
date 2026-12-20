import type { LuaSemanticFrontend } from '../semantic/frontend';
import type { StructResolvedType } from '../static/struct_types';
import type { SymbolID } from '../semantic/model';
import { isLuaStaticDeclaration, type LuaStaticDeclaration } from '../semantic/static_declarations';
import type { SourceRange } from '../source_range';
import { StaticDeclarationKind } from './declaration_kind';

type StorageBinding = { symbolIndex: number; type: StructResolvedType };

export type StaticDeclarationDebug = {
	pointerType?: string;
	name: string;
	definition: SourceRange;
	/** Where the name is visible: a type in its whole block, storage from after its declaration. */
	scope: SourceRange;
} & (
	| { kind: StaticDeclarationKind.Type }
	| { kind: StaticDeclarationKind.Bss | StaticDeclarationKind.Data | StaticDeclarationKind.Rodata; symbolIndex: number }
);

export type ProgramStaticScopes = {
	declarations: readonly StaticDeclarationDebug[];
	globals: readonly number[];
};

/** Every static declaration with an image location, once; a debugger tests its scope where it stops. */
export function buildStaticDebugScopes(frontend: LuaSemanticFrontend,
	bss: ReadonlyMap<SymbolID, StorageBinding>, data: ReadonlyMap<SymbolID, StorageBinding>,
	rodata: ReadonlyMap<SymbolID, StorageBinding>): ProgramStaticScopes {
	const declarations: StaticDeclarationDebug[] = [];
	const indices = new Map<SymbolID, number>();
	const publish = (declaration: LuaStaticDeclaration): number => {
		const retained = indices.get(declaration.id);
		if (retained !== undefined) return retained;
		const file = frontend.snapshot.getFileData(declaration.file)!;
		const locations = file.chunk.locations;
		const block = file.scopesById.get(declaration.scope)!;
		const start = declaration.kind === 'type'
			? locations.position(block.startInclusive.unit, block.startInclusive.offset)
			: locations.position(declaration.visibleFrom.unit, declaration.visibleFrom.offset + 1);
		const common = { name: declaration.name, definition: locations.range(declaration.span),
			scope: { path: locations.path, start, end: locations.position(block.endExclusive.unit, block.endExclusive.offset) } };
		let record: StaticDeclarationDebug;
		if (declaration.kind === 'type') record = { ...common, kind: StaticDeclarationKind.Type };
		else {
			const kind = declaration.kind === 'bss' ? StaticDeclarationKind.Bss
				: declaration.kind === 'data' ? StaticDeclarationKind.Data : StaticDeclarationKind.Rodata;
			const bindings = declaration.kind === 'bss' ? bss : declaration.kind === 'data' ? data : rodata;
			const { symbolIndex, type } = bindings.get(declaration.id)!;
			record = { ...common, kind, symbolIndex };
			if (type.dimensions.length <= 1 && type.baseAccess?.kind === 'memory') record.pointerType = type.name;
		}
		const index = declarations.length;
		indices.set(declaration.id, index);
		declarations.push(record);
		return index;
	};
	const globals = frontend.snapshot.symbolResolver.staticDeclarations.valueGlobals.map(publish);
	// Storage has image lifetime, including declarations without an executable source word.
	// Erased trace/function bodies have syntax but no allocated section symbol.
	for (const file of frontend.snapshot.files) for (const declaration of file.decls) {
		if (isLuaStaticDeclaration(declaration) && (declaration.kind === 'type'
			|| bss.has(declaration.id) || data.has(declaration.id) || rodata.has(declaration.id))) publish(declaration);
	}
	return { declarations, globals };
}
