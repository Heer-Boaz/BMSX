import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeConformanceRunner } from '../helpers/native_conformance.mjs';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { Blua32TypeRefKind as Kind } from '../../machine/ts/spec/blua32/type_format';
import { bindBlua32ImageTypes } from '../../toolchain/ts/rompack/blua32_type_metadata';
import { decodeBlua32Image } from '../../toolchain/ts/rompack/blua32_image';
import { relocateBlua32ImageTypeReferences } from '../../machine/ts/rompack/blua32_type_relocation';
import { arraySystemTypes, arrayCartTypes, bufferSystemTypes, bufferCartTypes, managedTypeImage, describeManagedTypeImage, imageOffset, mutateImageWord } from '../helpers/managed_type_images';

test('native array metadata, exact imports and socket relocation match TS bytes and rejections', () => {
	const runner = nativeConformanceRunner('bmsx_managed_record_image_conformance_runner');
	const directory = mkdtempSync(join(tmpdir(), 'bmsx-array-images-'));
	try {
		const system = managedTypeImage(arraySystemTypes, 4096), imports = bindBlua32ImageTypes(system, []);
		const cart = managedTypeImage(arrayCartTypes, CART_ROM_BASE + 4096, imports, ['schema.root']);
		const systemPath = join(directory, 'system.image'), cartPath = join(directory, 'cart.image'), output = join(directory, 'result');
		writeFileSync(systemPath, system.bytes); writeFileSync(cartPath, cart.bytes);
		const run = () => spawnSync(runner, [systemPath, cartPath, output], { encoding: 'utf8' });
		const native = run(); assert.equal(native.status, 0, native.stderr);
		assert.deepEqual(readFileSync(`${output}.system`), describeManagedTypeImage(system, []));
		for (const slot of [0, 1] as const) {
			const bytes = relocateBlua32ImageTypeReferences(cart.bytes, cart.address, slot), mounted = decodeBlua32Image(bytes, cart.address);
			assert.deepEqual(readFileSync(`${output}.slot${slot}`), describeManagedTypeImage(mounted, imports));
			assert.deepEqual(new Uint8Array(readFileSync(`${output}.mounted${slot}`)), bytes);
		}
		const array = cart.types.find(type => type.name === 'array<cart.leaf?>')!, offset = imageOffset(cart, array.address), ref = imageOffset(cart, array.elementTypeRefAddress);
		const mutations: [string, number, number][] = [
			['array body extent', offset + 4, 24], ['element alignment', offset + 8, 8], ['element stride', offset + 12, 8],
			['array fields', offset + 28, 1], ['absent element', offset + 36, 0], ['unaligned element', offset + 36, array.elementTypeRefAddress + 2],
			['array flags', offset + 40, 1], ['reserved word', offset + 44, 1], ['scalar with descriptor', ref, Kind.I32],
			['wrong descriptor kind', ref, Kind.Array], ['foreign owner', ref + 4, imports.find(entry => entry.type.name === 'schema.unrelated')!.address],
			['false edge kind', imageOffset(cart, array.edgeTableAddress) + 4, 14], ['false edge offset', imageOffset(cart, array.edgeTableAddress), 4],
		];
		for (const [label, address, word] of mutations) {
			const bytes = mutateImageWord(cart, address, word); writeFileSync(cartPath, bytes);
			assert.throws(() => bindBlua32ImageTypes(decodeBlua32Image(bytes, cart.address), imports), undefined, label);
			const result = run(); assert.equal(result.status, 1, `${label}: ${result.stderr}`);
		}
	} finally { rmSync(directory, { recursive: true, force: true }); }
});

test('native unsigned array and Buffer descriptors have the same exact contracts and owner identity as TS', () => {
	const runner = nativeConformanceRunner('bmsx_managed_record_image_conformance_runner');
	const directory = mkdtempSync(join(tmpdir(), 'bmsx-buffer-images-'));
	try {
		const system = managedTypeImage(bufferSystemTypes, 4096), imports = bindBlua32ImageTypes(system, []);
		const cart = managedTypeImage(bufferCartTypes, CART_ROM_BASE + 4096, imports, ['buffer<u32>']);
		const systemPath = join(directory, 'system.image'), cartPath = join(directory, 'cart.image'), output = join(directory, 'result');
		writeFileSync(systemPath, system.bytes); writeFileSync(cartPath, cart.bytes);
		const run = () => spawnSync(runner, [systemPath, cartPath, output], { encoding: 'utf8' });
		const native = run(); assert.equal(native.status, 0, native.stderr);
		assert.deepEqual(readFileSync(`${output}.system`), describeManagedTypeImage(system, []));
		for (const slot of [0, 1] as const) {
			const bytes = relocateBlua32ImageTypeReferences(cart.bytes, cart.address, slot), mounted = decodeBlua32Image(bytes, cart.address);
			assert.deepEqual(readFileSync(`${output}.slot${slot}`), describeManagedTypeImage(mounted, imports));
			assert.deepEqual(new Uint8Array(readFileSync(`${output}.mounted${slot}`)), bytes);
		}
		const element = imageOffset(system, system.types[0].elementTypeRefAddress), length = imageOffset(system, system.types[1].fields[1].typeRefAddress);
		for (const [offset, word] of [[element, Kind.I32], [element, 0x80000003], [element + 4, system.types[1].address],
			[length, 0x80000003], [imageOffset(system, system.types[1].edgeTableAddress), 4]]) {
			writeFileSync(systemPath, mutateImageWord(system, offset, word));
			assert.equal(run().status, 1, `invalid unsigned metadata at ${offset}`);
		}
	} finally { rmSync(directory, { recursive: true, force: true }); }
});
