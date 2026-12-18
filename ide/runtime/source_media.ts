import { utf8FatalDecoder } from '../../machine/ts/common/serializer/binencoder';
import type { RomAsset } from '../../cartlib/tools/assets';
import type { RomLuaSourceChanges } from '../../cartlib/tools/blua32_tail';
import type { RomSourceLayer } from '../../cartlib/tools/source';
import type { ProgramSourceModule } from './program_sources';
import { readWorkspaceLuaSourceText } from '../workspace/files';
import type { LuaSourceRegistry } from './source_registry';

const sourceEncoder = new TextEncoder();

/** Publish canonical text and module membership alongside the executable revision. */
export function buildLuaSourceAssetChanges(
	layer: RomSourceLayer,
	registry: LuaSourceRegistry,
	installedSources: ReadonlyMap<string, string>,
	parsed: ReadonlyMap<string, ProgramSourceModule>,
): RomLuaSourceChanges {
	const packedLua = new Map<string, RomAsset>();
	for (const asset of layer.index.entries) {
		if (asset.type === 'lua') packedLua.set(asset.resid, asset);
	}
	const replacements = new Map<string, RomAsset>();
	const additions: RomAsset[] = [];
	for (const record of registry.records) {
		if (record.generated) continue;
		const programModule = parsed.has(record.module_path);
		const packed = packedLua.get(record.resid);
		if (record.sourceKind === 'library' && !programModule && packed === undefined) continue;
		const source = readWorkspaceLuaSourceText(registry, record);
		const compiledSource = installedSources.get(record.module_path);
		const installed = compiledSource !== undefined ? compiledSource
			: packed === undefined ? undefined : utf8FatalDecoder.decode(packed.buffer!);
		if (source === installed && packed?.program_module === programModule) continue;
		const asset: RomAsset = {
			resid: record.resid, type: 'lua',
			source_path: record.source_path, normalized_source_path: record.normalized_source_path,
			update_timestamp: record.update_timestamp,
			buffer: sourceEncoder.encode(source),
			program_module: programModule,
		};
		if (packed !== undefined) replacements.set(record.resid, asset);
		else additions.push(asset);
	}
	return { replacements, additions };
}
