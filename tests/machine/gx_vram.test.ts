import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { cartOutcome, sameOnNativeMachine } from '../helpers/machine_program';

const modules = {
	'cartlib/gx/vram': readFileSync('cartlib/gx/vram.lua', 'utf8'),
	'cartlib/gx/display': 'return { read_size_word = function() return 320 | (240 << 16) end }',
};

test('aligned textures fill gaps between framebuffers, palette rows and firmware', () => {
	const outcome = cartOutcome('fragmented GX store', `
local vram = require('cartlib/gx/vram')
vram.configure(2)
-- Two 320-wide framebuffers and two uneven neighbours fill the first row.
local low = vram.reserve(640, 0, 180, 99)
vram.reserve(820, 0, 204, 240)
local a = vram.allocate(160, 96, 64, 16)
local x, y = a.x, a.y
-- A wider texture has to move below both buffers.
local b = vram.replace(a, 384, 96, 128, 16)
local refused = vram.replace(b, 1024, 1024, 1, 1)
-- A failed replacement leaves that space occupied.
local band = vram.allocate(1024, 384, 1, 16)
vram.release(low)
local page = vram.allocate(128, 128, 128, 256)
local last = vram.allocate(256, 128, 128, 256)
local full = vram.allocate(1024, 128, 1, 1)
return x, y, b.x, b.y, refused == nil, band.y, page.x, page.y, last.x, last.y, full == nil`, modules);
	assert.deepEqual(outcome, { values: [640, 112, 0, 240, true, 336, 640, 0, 0, 768, true] });
});

test('a CLUT and a cropped texture leave all full page origins usable', () => {
	const outcome = cartOutcome('page-aware GX packing', `
local vram = require('cartlib/gx/vram')
vram.configure(2)
-- The row fits below the framebuffers. The texture fits above the BIOS
-- reservation, which already prevents a full page at that origin.
local row = vram.allocate(256, 1, 16, 1)
local cropped = vram.allocate(128, 193, 128, 256)
local count = 0
while vram.allocate(128, 256, 128, 256) do count = count + 1 end
vram.release(row)
vram.release(cropped)
return count, vram.allocate(128, 256, 128, 256) == nil`, modules);
	// Of 32 pages, the two framebuffers intersect five and firmware intersects six.
	assert.deepEqual(outcome, { values: [21, true] });
});

sameOnNativeMachine();
