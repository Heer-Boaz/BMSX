import { LuaSyntaxKind, LuaTableFieldKind } from '../../../../toolchain/ts/lua/syntax/ast';
import type { FileSemanticData } from '../../../../toolchain/ts/lua/semantic/model';
import type { LuaWrittenExpression } from '../../../../toolchain/ts/lua/semantic/written_sources';
import { romAssetSymbolName } from '../../../../toolchain/ts/rompack/asset_symbols';
import { ROM_ASSET_SYMBOL_MODULE_PATH, SYSTEM_ASSET_SYMBOL_MODULE_PATH } from '../../../../toolchain/ts/rompack/generated_modules';
import { resourceIdentityKeyFromParts } from '../../../common/resource';
import type { LuaSourceReader } from '../../../language/lua/source_reader';
import type { WorkspaceSourceContext } from '../../../workspace/source_catalog';

/** Bind preview identities to this snapshot's generated declarations.
 * The installed ROM's addresses need not be the same as the preview's. */
export class SceneAssetSources {
	private readonly images = new Map<FileSemanticData, Map<string, string>>();
	private readonly models = new Map<LuaWrittenExpression, string>();

	public constructor(private readonly reader: LuaSourceReader, contexts: readonly WorkspaceSourceContext[]) {
		for (const context of contexts) {
			const path = context.programDomain === 'system' ? SYSTEM_ASSET_SYMBOL_MODULE_PATH : ROM_ASSET_SYMBOL_MODULE_PATH;
			const record = context.luaSources.module2lua[path];
			if (!record?.generated) continue;
			const file = reader.snapshot.getFileData(resourceIdentityKeyFromParts(context.id, record.source_path));
			if (file?.source !== record.src) continue;
			const images = new Map<string, string>();
			for (const id of Object.keys(context.previewPackage.img)) images.set(romAssetSymbolName('image', id), id);
			this.images.set(file, images);
			const exports = reader.module(file, path);
			if (exports === undefined) continue;
			for (const id of Object.keys(context.previewPackage.model)) {
				const model = reader.member(file, exports.expression, romAssetSymbolName('model', id) + '_addr');
				if (model !== undefined) this.models.set(model, id);
			}
		}
	}

	public model(source: LuaWrittenExpression): string | undefined { return this.models.get(source); }

	public image(source: LuaWrittenExpression | undefined): string | undefined {
		if (source?.expression.kind !== LuaSyntaxKind.IdentifierExpression) return;
		return this.images.get(source.file)?.get(source.expression.name);
	}

	public imageArray(source: LuaWrittenExpression) {
		const snapshot = this.reader.snapshot;
		const read = snapshot.staticSourceReads.read(source.file, source.expression);
		if (read?.kind !== 'typed' || read.storage?.kind !== 'rodata') return;
		const declaration = snapshot.symbolResolver.staticDeclarations.storage(read.storage);
		if (declaration.kind !== LuaSyntaxKind.RodataDeclarationStatement
			|| declaration.initializer.kind !== LuaSyntaxKind.TableConstructorExpression) return;
		return declaration.initializer.fields;
	}

	public firstFrame(source: LuaWrittenExpression): string | undefined {
		const first = this.imageArray(source)?.[0];
		if (first?.kind === LuaTableFieldKind.Array) return this.image(this.reader.expression(source.file, first.value));
	}
}
