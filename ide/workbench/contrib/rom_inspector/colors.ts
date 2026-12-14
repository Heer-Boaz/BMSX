import type { AssetType } from '../../../../toolchain/ts/rompack/asset_entry';
import type { RomAsset } from '../../../../toolchain/ts/rompack/assets';
import type { RomInspectionSection } from '../../../../toolchain/ts/rompack/inspection';
import * as palette from '../../../theme/tokens';

export type RomInspectionCategoryId = AssetType | Exclude<RomInspectionSection['kind'], 'asset'>;
export type RomInspectionCategory = {
	readonly id: RomInspectionCategoryId;
	readonly label: string;
	readonly color: number;
};

/** Shared retained identities for the physical map, table and byte-accounting key. */
export const ROM_CATEGORIES: Readonly<Record<RomInspectionCategoryId, RomInspectionCategory>> = {
	image: { id: 'image', label: 'Image', color: palette.THEME_TOKEN_ASSET_IMAGE },
	texture: { id: 'texture', label: 'Texture', color: palette.THEME_TOKEN_ASSET_TEXTURE },
	audio: { id: 'audio', label: 'Audio', color: palette.THEME_TOKEN_ASSET_AUDIO },
	data: { id: 'data', label: 'Data', color: palette.THEME_TOKEN_ASSET_DATA },
	bin: { id: 'bin', label: 'Binary', color: palette.THEME_TOKEN_ASSET_BINARY },
	collision_shape: { id: 'collision_shape', label: 'Collision', color: palette.THEME_TOKEN_ASSET_COLLISION },
	model: { id: 'model', label: 'Model', color: palette.THEME_TOKEN_ASSET_MODEL },
	lua: { id: 'lua', label: 'Lua', color: palette.THEME_TOKEN_ASSET_LUA },
	code: { id: 'code', label: 'Code', color: palette.THEME_TOKEN_ASSET_CODE },
	header: { id: 'header', label: 'Header', color: palette.THEME_TOKEN_ROM_HEADER },
	manifest: { id: 'manifest', label: 'Manifest', color: palette.THEME_TOKEN_ROM_MANIFEST },
	blua32: { id: 'blua32', label: 'BLua32', color: palette.THEME_TOKEN_ROM_BLUA32 },
	unreferenced: { id: 'unreferenced', label: 'Unreferenced', color: palette.THEME_TOKEN_ROM_UNREFERENCED },
};

export function romAssetCategory(asset: RomAsset): RomInspectionCategory {
	return ROM_CATEGORIES[asset.type];
}

/** Physical buffer roles take precedence over the owning asset's logical type. */
export function romInspectionSectionCategory(section: RomInspectionSection): RomInspectionCategory {
	if (section.kind !== 'asset') return ROM_CATEGORIES[section.kind];
	if (section.buffer === 'model-texture') return ROM_CATEGORIES.texture;
	if (section.buffer === 'collision') return ROM_CATEGORIES.collision_shape;
	return romAssetCategory(section.asset!);
}
