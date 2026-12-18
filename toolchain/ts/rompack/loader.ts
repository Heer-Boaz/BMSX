import { decodeBinary } from '../../../machine/ts/common/serializer/binencoder';
import { parseCartridgePackage, type CartridgePackage, type RomImage, type RomImageDomain } from '../../../machine/ts/rompack/image';
import { decodeBlua32SymbolsImage } from './blua32_symbols';
import { RomSourceStack, type RawRomSource } from './source';
import type { RomAsset, PackedRomAsset, RomToolingPackage, CartridgeIndex, PackedCartridgeIndex } from '../../../cartlib/tools/assets';
import { loadModelFromBuffer } from '../../../cartlib/tools/model_asset';

/** Only the tooling host admits a build index. Never pair a working copy or
 * another build's symbols with the installed instruction addresses. */
export async function loadRomAssetList(rom: Uint8Array, domain: RomImageDomain, tooling: Uint8Array) {
	const { entries, projectRootPath, symbols, digest } = decodeBinary(tooling) as {
		entries: PackedRomAsset[]; projectRootPath: string; symbols?: Uint8Array; digest: string;
	};
	const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', rom as Uint8Array<ArrayBuffer>));
	if (Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') !== digest) {
		throw new Error('Studio build index does not match the installed ' + domain + ' ROM.');
	}
	for (const entry of entries) entry.payload_id = domain;
	return { entries, projectRootPath, symbols: symbols === undefined ? undefined : decodeBlua32SymbolsImage(symbols) };
}

export async function parseCartridgeIndex(payload: Uint8Array, tooling: Uint8Array): Promise<PackedCartridgeIndex> {
	const image = parseCartridgePackage(payload);
	return { ...await loadRomAssetList(payload, 'cart', tooling), cart_manifest: image.manifest };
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
