import { decodeBinary } from '../../machine/ts/common/serializer/binencoder';
import { parseCartridgePackage, type CartridgePackage, type RomImage, type RomImageDomain } from '../../machine/ts/rompack/image';
import { parseCartHeader } from '../../machine/ts/rompack/format';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { decodeBlua32SymbolsImage } from '../../toolchain/ts/rompack/blua32_symbols';
import { BLUA32_IMAGE_ID } from '../../toolchain/ts/rompack/blua32_image';
import { BLUA32_DIAGNOSTICS_IMAGE_ID } from '../../toolchain/ts/rompack/blua32_diagnostics';
import type { LinkedDataSymbol } from '../../toolchain/ts/rompack/blua32_linker';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import type { RomBuildIndex, RomLuaSource } from '../../toolchain/ts/rompack/rom_index';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import { SCENARIO_TEST_SOURCE_SUFFIX, scenarioTestAssetId } from '../../toolchain/ts/rompack/scenario_test';
import { RomSourceStack, type RawRomSource } from './source';
import { finalizePackedRomAssets, type RomAsset, type PackedRomAsset, type RomToolingPackage, type CartridgeIndex, type PackedCartridgeIndex } from './assets';
import { placeLinkedRomAssets } from './asset_symbols';
import type { CartResources } from './resources';
import { loadModelFromBuffer } from './model_asset';

const sourceEncoder = new TextEncoder();

/** A build index's Lua source as a ROM entry. */
export function romLuaEntry(source: RomLuaSource): RomAsset {
	return {
		resid: source.source_path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX) ? scenarioTestAssetId(source.source_path) : toLuaModulePath(source.source_path),
		type: 'lua', source_path: source.source_path, normalized_source_path: source.normalized_source_path,
		update_timestamp: source.update_timestamp, program_module: source.program_module, buffer: sourceEncoder.encode(source.src),
	};
}

/** A ROM's entries as tooling lists them: its Lua, its assets where the link placed them, and its code. */
export function romBuildEntries(rom: Uint8Array, domain: RomImageDomain, lua: readonly RomAsset[], resources: readonly RomAsset[],
	dataSymbols: readonly LinkedDataSymbol[]): PackedRomAsset[] {
	const header = parseCartHeader(rom);
	const entries = [...lua, ...resources];
	placeLinkedRomAssets(entries, dataSymbols, domain === 'system' ? SYSTEM_ROM_BASE : CART_ROM_BASE);
	if (header.blua32ImageByteCount !== 0) {
		entries.push({ resid: BLUA32_IMAGE_ID, type: 'code', start: header.blua32ImageOffset, end: header.blua32ImageOffset + header.blua32ImageByteCount });
	}
	if (header.blua32DiagnosticDirectoryOffset !== 0) {
		entries.push({ resid: BLUA32_DIAGNOSTICS_IMAGE_ID, type: 'code', start: header.blua32DiagnosticDirectoryOffset, end: header.dataOffset + header.dataLength });
	}
	finalizePackedRomAssets(entries);
	for (const entry of entries) entry.payload_id = domain;
	return entries;
}

/** Only the tooling host admits a build index. Never pair a working copy or
 * another build's symbols with the installed instruction addresses. `resources` is the
 * `resources.bin` cartlib's build attached, when it made the ROM. */
export async function loadRomAssetList(rom: Uint8Array, domain: RomImageDomain, tooling: Uint8Array, resourceFile: Uint8Array | null) {
	const index = decodeBinary(tooling) as RomBuildIndex;
	const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', rom as Uint8Array<ArrayBuffer>));
	if (Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') !== index.digest) {
		throw new Error('Studio build index does not match the installed ' + domain + ' ROM.');
	}
	const resources = resourceFile === null ? [] : (decodeBinary(resourceFile) as CartResources).resources;
	return {
		entries: romBuildEntries(rom, domain, index.sources.map(romLuaEntry), resources, index.dataSymbols),
		resources,
		objects: index.objects.map(bytes => decodeBinary(bytes) as ProgramDataObject),
		projectRootPath: index.projectRootPath,
		symbols: index.symbols === undefined ? undefined : decodeBlua32SymbolsImage(index.symbols),
	};
}

export async function parseCartridgeIndex(payload: Uint8Array, tooling: Uint8Array, resources: Uint8Array | null): Promise<PackedCartridgeIndex> {
	const image = parseCartridgePackage(payload);
	return { ...await loadRomAssetList(payload, 'cart', tooling, resources), cart_manifest: image.manifest };
}

function load(source: RawRomSource, res: RomAsset, romPackage: RomToolingPackage) {
	if (res.op === 'delete') {
		return;
	}
	const assetKey = res.resid;
	switch (res.type) {
		case 'image': {
			romPackage.img[assetKey] = res;
			break;
		}
		case 'texture':
			break;
		case 'audio':
			romPackage.audio[assetKey] = res;
			break;
		case 'model': {
			const texBuf = res.model_texture_start !== undefined
				? source.getBytesView({ ...res, start: res.model_texture_start, end: res.model_texture_end! })
				: undefined;
			romPackage.model[assetKey] = loadModelFromBuffer(res.resid, source.getBytesView(res), texBuf);
			break;
		}
		case 'data':
			if (res.document) romPackage.data[assetKey] = res.document.value;
			else if (res.start !== undefined) romPackage.data[assetKey] = decodeBinary(source.getBytesView(res));
			break;
		case 'bin':
			romPackage.bin[assetKey] = res;
			break;
		case 'collision_shape':
			romPackage.collision_shape[assetKey] = res;
			break;
		case 'lua':
		case 'code':
			break;
		default:
			throw new Error(`Unrecognised resource type in ROM: ${res.type}, while decoding runtime ROM package.`);
	}
}

export type RomToolingLayer<TDomain extends RomImageDomain = RomImageDomain> = RomImage & {
	id: TDomain;
	index: PackedCartridgeIndex;
	package: RomToolingPackage;
};

function loadRomToolingPackageFromSource(source: RawRomSource, index: CartridgeIndex): RomToolingPackage {
	const romPackage: RomToolingPackage = {
		img: {},
		audio: {},
		model: {},
		data: {},
		bin: {},
		collision_shape: {},
		project_root_path: index.projectRootPath,
		cart_manifest: index.cart_manifest,
	};
	for (const entry of source.list()) load(source, entry, romPackage);
	return romPackage;
}

export function buildCartridgeToolingLayer(image: CartridgePackage, index: PackedCartridgeIndex): RomToolingLayer<'cart'> {
	const source = new RomSourceStack([{ id: 'cart', index, bytes: image.bytes }]);
	const toolingPackage = loadRomToolingPackageFromSource(source, index);
	return { ...image, id: 'cart', index, package: toolingPackage };
}

export function buildSystemToolingLayer(image: RomImage, index: PackedCartridgeIndex): RomToolingLayer<'system'> {
	const source = new RomSourceStack([{ id: 'system', index, bytes: image.bytes }]);
	const toolingPackage = loadRomToolingPackageFromSource(source, index);
	return { ...image, id: 'system', index, package: toolingPackage };
}
