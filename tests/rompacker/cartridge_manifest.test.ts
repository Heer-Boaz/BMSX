import { test } from 'node:test';
import assert from 'node:assert/strict';

import { decodeCartManifest, type CartManifest } from 'bmsx-spec/rompack/manifest';
import { parseCartHeader, type CartRomHeader } from 'bmsx-spec/rompack/format';
import { CART_RAM_SIZE } from 'bmsx-spec/bmsx/memory_map';
import { CART_ROM_HEADER_SIZE } from 'bmsx-spec/bmsx/rom_package';
import { cartButtonNames, encodeCartManifest, parseCartManifest } from '../../toolchain/ts/rompack/cart_manifest';
import { writeCartRomHeader } from '../../toolchain/ts/rompack/header_encode';

const EMPTY_HEADER: CartRomHeader = {
	headerSize: CART_ROM_HEADER_SIZE,
	manifestOffset: 0,
	manifestLength: 0,
	dataOffset: 0,
	dataLength: 0,
	blua32ImageOffset: 0,
	blua32ImageByteCount: 0,
	blua32StartupFunctionAddress: 0,
	blua32IrqFunctionAddress: 0,
	blua32ExceptionFunctionAddress: 0,
	blua32DiagnosticDirectoryOffset: 0,
};

const ROM = [{ type: 'rom' }];

/** What a host reads from a ROM with this manifest. */
function throughRom(manifest: CartManifest): CartManifest {
	const payload = encodeCartManifest(manifest);
	const rom = new Uint8Array(CART_ROM_HEADER_SIZE + payload.byteLength);
	rom.set(payload, CART_ROM_HEADER_SIZE);
	writeCartRomHeader(rom, { ...EMPTY_HEADER, manifestOffset: CART_ROM_HEADER_SIZE, manifestLength: payload.byteLength });
	return decodeCartManifest(rom, parseCartHeader(rom));
}

test('a ROM carries the title, buttons and devices its author wrote', () => {
	const expansion = parseCartManifest({
		title: "Sintercup '26", buttons: ['a', 'start', 'left', 'touch'],
		hardware: [{ type: 'rom' }, { type: 'ram', bytes: 0x20000 }, { type: 'mailbox' }],
	}, 'manifest');
	assert.deepEqual(expansion, { title: "Sintercup '26", buttons: 0x24201, romPresent: true, ramByteCount: 0x20000, mailboxPresent: true });
	assert.deepEqual(throughRom(expansion), expansion);
	assert.deepEqual(cartButtonNames(expansion.buttons), ['a', 'start', 'left', 'touch']);
	const plain = parseCartManifest({ title: 'Plain', buttons: [], hardware: ROM }, 'manifest');
	assert.deepEqual(throughRom(plain), { title: 'Plain', buttons: 0, romPresent: true, ramByteCount: null, mailboxPresent: false });
});

test('a manifest names its title, buttons and hardware, and nothing else', () => {
	const complete = { title: 'Complete', buttons: [], hardware: ROM };
	for (const key of ['title', 'buttons', 'hardware']) {
		const { [key as keyof typeof complete]: _, ...rest } = complete;
		assert.throws(() => parseCartManifest(rest, 'manifest'), new RegExp(`manifest\\.${key}.*required`));
	}
	assert.throws(() => parseCartManifest({ ...complete, cartridge: {} }, 'manifest'), /manifest\.cartridge is not part/);
	assert.throws(() => parseCartManifest({ ...complete, buttons: ['a', 'jump'] }, 'manifest'), /"jump"/);
	assert.throws(() => parseCartManifest({ ...complete, buttons: 'a' }, 'manifest'), /must be an array/);
});

test('a title fits the line on which the BIOS shows it', () => {
	const titled = (title: string) => parseCartManifest({ title, buttons: [], hardware: ROM }, 'manifest');
	assert.equal(titled('x'.repeat(40)).title.length, 40);
	for (const title of ['', 'x'.repeat(41), 'Café', 'Two\nlines']) assert.throws(() => titled(title), /printable ASCII/);
});

test('a manifest rejects invalid device declarations', () => {
	for (const hardware of [
		[{ type: 'rom' }, { type: 'rom' }],
		[{ type: 'rom', bytes: 1 }],
		[{ type: 'ram' }],
		[{ type: 'ram', bytes: 0 }],
		[{ type: 'ram', bytes: 256.5 }],
		[{ type: 'ram', bytes: CART_RAM_SIZE + 1 }],
		[{ type: 'ram', bytes: 1 }, { type: 'ram', bytes: 2 }],
		[{ type: 'mailbox' }, { type: 'mailbox' }],
		[{ type: 'mailbox', bytes: 1 }],
		[{ type: 'math' }],
	]) {
		assert.throws(() => parseCartManifest({ title: 'Devices', buttons: [], hardware }, 'manifest'), /hardware/);
	}
});

test('a ROM without a manifest is no cartridge', () => {
	assert.throws(() => decodeCartManifest(new Uint8Array(CART_ROM_HEADER_SIZE), EMPTY_HEADER), /no manifest/);
});
