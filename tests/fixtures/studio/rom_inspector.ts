import type { ResourceDomain } from '../../../ide/common/resource';
import type { RomInspectorSnapshot } from '../../../ide/workbench/contrib/rom_inspector/model';
import { CART_ROM_HEADER_SIZE } from '../../../machine/ts/spec/bmsx/rom_package';
import { finalizePackedRomAssets, type RomAsset } from '../../../toolchain/ts/rompack/assets';
import { encodeCollisionShapeVariants, type CollisionShapeVariant } from '../../../toolchain/ts/rompack/collision_shape_codec';
import { encodeDirect16GxUpload } from '../../../toolchain/ts/rompack/gp0_encode';
import { encodeDirect16GxTexture } from '../../../toolchain/ts/rompack/gx_texture_codec';
import { GX_SYSTEM_TEXTURE_ASSET_ID } from '../../../toolchain/ts/rompack/system_texture';

/** Real atlas upload, optional encoded collision and independent data entry for native ROM readers. */
export function createRomInspectorImageSnapshot(domain: ResourceDomain, sourceContextId: string,
	shape?: CollisionShapeVariant): RomInspectorSnapshot {
	const texture = encodeDirect16GxTexture(2, 2, Uint8ClampedArray.of(255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255));
	const upload = encodeDirect16GxUpload(texture, 0, 0), end = CART_ROM_HEADER_SIZE + upload.length;
	const collision = shape === undefined ? undefined : encodeCollisionShapeVariants({ original: shape, fliph: shape, flipv: shape, fliphv: shape });
	const collisionStart = end + 1024, romSize = collisionStart + (collision === undefined ? 0 : collision.length);
	const rom = new Uint8Array(romSize); rom.set(upload, CART_ROM_HEADER_SIZE);
	for (let index = end; index < collisionStart; index++) rom[index] = index & 255;
	if (collision !== undefined) rom.set(collision, collisionStart);
	const image: RomAsset = { resid: 'a-image', type: 'image', source_path: 'a.lua',
		imgmeta: { width: 2, height: 2, texture_u: 0, texture_v: 0 } };
	if (collision !== undefined) { image.collision_bin_start = collisionStart; image.collision_bin_end = romSize; }
	const assets: RomAsset[] = [
		{ resid: GX_SYSTEM_TEXTURE_ASSET_ID, type: 'bin', start: CART_ROM_HEADER_SIZE, end }, image,
		{ resid: 'b-data', type: 'bin', source_path: 'b.lua', start: end, end: collisionStart },
	];
	finalizePackedRomAssets(assets);
	return { domain, sourceContextId, label: 'Captured cartridge', rom, assets, header: {
		headerSize: CART_ROM_HEADER_SIZE, manifestOffset: CART_ROM_HEADER_SIZE, manifestLength: 0, dataOffset: CART_ROM_HEADER_SIZE, dataLength: romSize - CART_ROM_HEADER_SIZE,
		blua32ImageOffset: 0, blua32ImageByteCount: 0, blua32StartupFunctionAddress: 0, blua32IrqFunctionAddress: 0,
		blua32ExceptionFunctionAddress: 0, blua32DiagnosticDirectoryOffset: 0,
	}, code: null };
}
