import { utf8FatalDecoder, encodeBinary } from '../../../machine/ts/common/serializer/binencoder';
import type { RomLinkOptions } from '../../../toolchain/ts/rompack/rom_build';
import type { RomLuaSource } from '../../../toolchain/ts/rompack/rom_index';
import type { RomPrefixLayout } from '../../../toolchain/ts/rompack/rom_prefix_layout';
import { linkLuaRom, writeLuaRom } from '../../../tests/helpers/lua_rom';
import { buildRomAssetEntries } from '../../tools/asset_entries';
import { buildRomAssetSymbolModule, DATA_SOURCE_PATH } from '../../tools/asset_symbols';
import { buildRomDataObjects } from '../../tools/data_objects';
import type { RomAsset } from '../../tools/assets';
import type { CartResources } from '../../tools/resources';

type AssetRomOptions = (RomLinkOptions extends infer Options ? Options extends RomLinkOptions ? Omit<Options, 'dataObjects'> : never : never) & { debug: boolean };

function romSource(asset: RomAsset): RomLuaSource {
	return { source_path: asset.source_path!, normalized_source_path: asset.normalized_source_path ?? asset.source_path!,
		update_timestamp: asset.update_timestamp ?? 0, program_module: asset.program_module === true, src: utf8FatalDecoder.decode(asset.buffer!) };
}

/** Assets linked the way cartlib's build and BMSX's link make a ROM of them: the converted assets are
 * data objects and, with a program, the asset module among its sources; the link places them. */
export function linkAssetRom(assets: readonly RomAsset[], options: AssetRomOptions) {
	const entries = buildRomAssetEntries(assets, true);
	const resources = entries.filter(entry => entry.type !== 'lua');
	const sources = entries.filter(entry => entry.type === 'lua').map(romSource);
	if (sources.some(source => source.program_module)) sources.push({ source_path: DATA_SOURCE_PATH, normalized_source_path: DATA_SOURCE_PATH,
		update_timestamp: 0, program_module: true, src: buildRomAssetSymbolModule(entries) });
	return { ...linkLuaRom(sources, { ...options, dataObjects: buildRomDataObjects(entries) } as RomLinkOptions & { debug: boolean }), resources };
}

export type LinkedAssetRom = ReturnType<typeof linkAssetRom>;

/** The linked assets written as a build writes them: the ROM, its index and cartlib's `resources.bin`. */
export async function writeAssetRom(name: string, built: LinkedAssetRom, options: {
	outputDirectory: string; projectRootPath?: string; debug: boolean; prefix?: RomPrefixLayout;
}) {
	const { rom, index } = await writeLuaRom(name, built, options);
	const resources: CartResources = { resources: built.resources.map(({ buffer: _payload, collision_bin_buffer: _collision,
		model_texture_buffer: _images, ...entry }) => entry) };
	return { rom, index, resources: encodeBinary(resources) };
}
