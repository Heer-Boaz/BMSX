import test from 'node:test';
import assert from 'node:assert/strict';
import { objectOutcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';
import type { ProgramDataObject, ProgramStorageReloc } from '../../toolchain/ts/lua/compiler/program_object';

// Data objects: what a converter hands the linker beside the program. Their rodata stays
// in ROM; their data runs in RAM behind the program's own, and the startup gives the whole
// of it its initial contents before any program code reads it. A case is a program, the
// objects it is linked with, and the values it returns. Every case runs as a system image
// and as a cart on the BIOS library, at O0 and O3, on the TypeScript and on the C++
// machine, and must agree.

const words = (...values: number[]) => new Uint8Array(new Uint32Array(values).buffer);
const NONE = { bytes: new Uint8Array(0), symbols: [] };
const symbol = (name: string, offset: number, byteCount: number, alignment = 4) => ({ name, offset, byteCount, alignment });
const object = (data: ProgramDataObject['data'], rodata: ProgramDataObject['rodata'] = NONE, storageRelocs: ProgramStorageReloc[] = []): ProgramDataObject =>
	({ rodata, data, storageRelocs });
/** The module through which a program names the symbols of its objects. */
const externs = (...names: string[]) => ({
	objects: `module<const>\n${names.map(name => `local ${name}<extern>`).join('\n')}\nreturn { ${names.map(name => `${name} = ${name}`).join(', ')} }`,
});

type Case = readonly [name: string, source: string, modules: Readonly<Record<string, string>>, objects: readonly ProgramDataObject[], values: readonly ProgramValue[]];

const range = { path: 'objects', start: { line: 1, column: 1 }, end: { line: 1, column: 1 } };

const CASES: readonly Case[] = [
	['an object\'s data holds its initial contents', `local objects<const> = require('objects')
local page<const>: *word = objects.page
return page[0], page[1]`, externs('page'), [object({ bytes: words(0x12345678, 0x00010001), symbols: [symbol('page', 0, 8)] })],
	[0x12345678, 0x00010001]],

	['object data follows the program\'s own, each object at its alignment, and bss follows all of it', `local objects<const> = require('objects')
data own: word[2] = { 7, 8 }
bss scratch: word[2]
local first<const>: *word = own
local one<const>: *word = objects.one
local wide<const>: *word = objects.wide
local tail<const>: *word = objects.tail
local zero<const>: *word = scratch
return first[0], first[1], one[0], wide[0], wide[1], tail[0], objects.wide & 15, objects.one >= own + 8,
	objects.wide >= objects.one + 4, objects.tail >= objects.wide + 8, scratch >= objects.tail + 4, zero[0], zero[1]`,
	externs('one', 'wide', 'tail'), [
		object({ bytes: words(0x11111111), symbols: [symbol('one', 0, 4)] }),
		object({ bytes: words(0x22222222, 0x33333333), symbols: [symbol('wide', 0, 8, 16)] }),
		object({ bytes: words(0x44444444), symbols: [symbol('tail', 0, 4)] }),
	], [7, 8, 0x11111111, 0x22222222, 0x33333333, 0x44444444, 0, true, true, true, true, 0, 0]],

	['a program changes object data, and its own, after the startup', `local objects<const> = require('objects')
data own: word[1] = { 7 }
local first<const>: *word = own
local page<const>: *word = objects.page
page[1] = page[0] + first[0]
first[0] = page[1]
return page[0], page[1], first[0]`, externs('page'), [object({ bytes: words(100, 0), symbols: [symbol('page', 0, 8)] })],
	[100, 107, 107]],

	['a word in object data that points at data, at rodata or at another object\'s symbol holds the address', `local objects<const> = require('objects')
local links<const>: *word = objects.links
local cell<const>: *word = links[0]
local entry<const>: *word = links[1]
local other<const>: *word = links[2]
return links[0] == objects.cell, cell[0], links[1] == objects.table + 4, entry[0], links[2] == objects.other, other[0]`,
	externs('links', 'cell', 'table', 'other'), [
		object({ bytes: words(0, 0, 0, 0x66666666), symbols: [symbol('links', 0, 12), symbol('cell', 12, 4)] },
			{ bytes: words(0xa0000001, 0xa0000002), symbols: [symbol('table', 0, 8)] }, [
				{ kind: 'data_addr', section: '.data', byteOffset: 0, symbolIndex: 1, addend: 0 },
				{ kind: 'rodata_addr', section: '.data', byteOffset: 4, symbolIndex: 0, addend: 4 },
				{ kind: 'word', section: '.data', byteOffset: 8, modulePath: 'objects',
					expression: { kind: 'export', exportPath: 'other', value: { kind: 'integer', word: 0 }, range }, range },
			]),
		object({ bytes: words(0x77777777), symbols: [symbol('other', 0, 4)] }),
	], [true, 0x66666666, true, 0xa0000002 | 0, true, 0x77777777]],

	['a word in object rodata that points at object data holds the address in RAM', `local objects<const> = require('objects')
local record<const>: *word = objects.record
local page<const>: *word = record[0]
page[0] = page[0] + 1
return record[0] == objects.page, page[0]`, externs('record', 'page'), [
		object({ bytes: words(41), symbols: [symbol('page', 0, 4)] }, { bytes: words(0), symbols: [symbol('record', 0, 4)] },
			[{ kind: 'data_addr', section: '.rodata', byteOffset: 0, symbolIndex: 0, addend: 0 }]),
	], [true, 42]],

	['a program without initial data starts, with bss at zero', `local objects<const> = require('objects')
bss scratch: word[2]
local zero<const>: *word = scratch
local table<const>: *word = objects.table
return zero[0], zero[1], table[0]`, externs('table'), [object(NONE, { bytes: words(9), symbols: [symbol('table', 0, 4)] })],
	[0, 0, 9]],
];

for (const domain of ['system', 'cart'] as const) test(`data objects in a ${domain} program`, async t => {
	for (const [name, source, modules, objects, values] of CASES) await t.test(name, () => {
		assert.deepEqual(objectOutcome(`${name}, ${domain}`, source, modules, objects, domain), { values });
	});
});

sameOnNativeMachine();
