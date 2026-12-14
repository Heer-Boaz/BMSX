import { valueInteger } from '../../machine/ts/machine/cpu/values/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runCompiledLua } from '../helpers/cpu_test_harness';

test('a packed struct-array in ROM-mapped memory is read field-wise via a typed pointer (the .bin consumer pattern)', () => {
	// Three records of { id: word, flags: word } — stride 8 bytes.
	const result = runCompiledLua(`
rodata packed: word[6] = { 10, 256, 20, 512, 30, 768 }
struct tile
	id: word
	flags: word
end
local tiles<const>: *tile[3] = packed
return tiles[0].id, tiles[0].flags, tiles[1].id, tiles[2].flags, sizeof(tile)
`);
	assert.deepEqual(result, [10, 256, 20, 768, 8].map(valueInteger));
});

test('struct records with array fields read packed rows at the right offsets', () => {
	// One record of { header: word, cells: word[3] } — stride 16 bytes.
	const result = runCompiledLua(`
rodata packed: word[4] = { 0x11, 100, 200, 300 }
struct row
	header: word
	cells: word[3]
end
local rows<const>: *row[1] = packed
return rows[0].header, rows[0].cells[0], rows[0].cells[2], sizeof(row), offsetof(row.cells)
`);
	assert.deepEqual(result, [0x11, 100, 300, 16, 4].map(valueInteger));
});
