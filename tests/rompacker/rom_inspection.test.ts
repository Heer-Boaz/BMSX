import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CART_ROM_HEADER_SIZE } from '../../machine/ts/spec/bmsx/rom_package';
import type { CartRomHeader } from '../../machine/ts/rompack/format';
import { inspectRom, romDataSymbolEntries, romEntryByteLength, romEntryIntersectsRange, romHeaderEntries, type RomEntry } from '../../toolchain/ts/rompack/rom_inspection';

const header: CartRomHeader = {
	headerSize: CART_ROM_HEADER_SIZE,
	manifestOffset: 144, manifestLength: 12,
	dataOffset: 72, dataLength: 128,
	blua32ImageOffset: 160, blua32ImageByteCount: 32,
	blua32StartupFunctionAddress: 0,
	blua32IrqFunctionAddress: 0,
	blua32ExceptionFunctionAddress: 0,
	blua32DiagnosticDirectoryOffset: 0,
};

const model: RomEntry = { id: 'model', type: 'model', path: undefined, ranges: [
	{ kind: 'data', start: 72, end: 80 }, { kind: 'model-texture', start: 80, end: 96 }, { kind: 'collision', start: 96, end: 108 },
] };

test('ROM sections partition the bytes: the header, every range of every entry and the gaps between them', () => {
	const rom = new Uint8Array(224);
	const report = inspectRom(rom, header, [...romHeaderEntries(header), model]);
	let end = 0;
	for (const section of report.sections) {
		assert.equal(section.start, end);
		end = section.end;
	}
	assert.equal(end, rom.length);
	assert.equal(report.sections.filter(section => section.entry === model).length, 3);
	assert.deepEqual(report.sections.filter(section => section.kind === 'unreferenced').map(({ start, end }) => [start, end]), [
		[CART_ROM_HEADER_SIZE, 72], [108, 144], [156, 160], [192, 224],
	]);
	assert.deepEqual(report.entryTypes, [
		{ type: 'manifest', count: 1, byteLength: 12 },
		{ type: 'code', count: 1, byteLength: 32 },
		{ type: 'model', count: 1, byteLength: 36 },
	]);
});

test('an entry counts and intersects all its ranges, half-open', () => {
	assert.equal(romEntryByteLength(model), 36);
	for (const range of model.ranges) assert.equal(romEntryIntersectsRange(model, range.start, range.end), true);
	assert.equal(romEntryIntersectsRange(model, 108, 128), false);
});

test('the linker map places each data symbol at its ROM offset', () => {
	assert.deepEqual(romDataSymbolEntries([{ name: 'payload', address: 0x10000040, byteCount: 3 }], 0x10000000),
		[{ id: 'payload', type: 'data', path: undefined, ranges: [{ kind: 'data', start: 0x40, end: 0x43 }] }]);
});

test('a data-only ROM has no code entry', () => {
	assert.deepEqual(romHeaderEntries({ ...header, blua32ImageOffset: 0, blua32ImageByteCount: 0 }).map(entry => entry.type), ['manifest']);
});
