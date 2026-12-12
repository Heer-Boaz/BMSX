import type { LuaSemanticFrontend } from '../semantic/frontend';
import type { SymbolID } from '../semantic/model';
import { isLuaStaticDeclaration, type LuaStaticDeclaration } from '../semantic/static_declarations';
import type { SourceRange } from '../source_range';
import { StaticDeclarationKind } from './declaration_kind';

export type StaticDeclarationDebug = {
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
	bss: ReadonlyMap<SymbolID, { symbolIndex: number }>, data: ReadonlyMap<SymbolID, { symbolIndex: number }>,
	rodata: ReadonlyMap<SymbolID, { symbolIndex: number }>): ProgramStaticScopes {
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
		switch (declaration.kind) {
			case 'type': record = { ...common, kind: StaticDeclarationKind.Type }; break;
			case 'bss': record = { ...common, kind: StaticDeclarationKind.Bss, symbolIndex: bss.get(declaration.id)!.symbolIndex }; break;
			case 'data': record = { ...common, kind: StaticDeclarationKind.Data, symbolIndex: data.get(declaration.id)!.symbolIndex }; break;
			case 'rodata': record = { ...common, kind: StaticDeclarationKind.Rodata, symbolIndex: rodata.get(declaration.id)!.symbolIndex }; break;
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
