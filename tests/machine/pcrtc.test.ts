import test from 'node:test';
import assert from 'node:assert/strict';
import { outcome, pictureOutcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 5, PCRTC: the registers, events and timing as a program sees them, and the
// picture the screen receives (docs/book1, "PCRTC Display Controller"). A case is a
// system program with the values it returns; a picture case also looks at the picture the
// host has when the program has ended. Every case runs at O0 and O3 on the TypeScript and on the C++ machine, and must agree.

const SETUP = `local irq_flags<const>: *word = 0x08000000
local irq_ack<const>: *word = 0x08000004
local irq_mask<const>: *word = 0x08000008
local time_ms<const>: *word = 0x08010228
local gp0<const>: *word = 0x0801023c
local gp1<const>: *word = 0x08010240
local pmode<const>: *word = 0x08010354
local dispfb1<const>: *word = 0x0801035c
local display1<const>: *word = 0x08010364
local dispfb2<const>: *word = 0x0801036c
local display2<const>: *word = 0x08010374
local bgcolor<const>: *word = 0x0801037c
local smode1<const>: *word = 0x080103ac
local smode2<const>: *word = 0x080103b4
local synch1<const>: *word = 0x080103bc
local synch2<const>: *word = 0x080103c4
local syncv<const>: *word = 0x080103cc
local csr<const>: *word = 0x080103d4
local imr<const>: *word = 0x080103dc
bss vblanks: word
bss pcrtc_requests: word
function irq(flags)
	if (flags & 4) ~= 0 then *vblanks = *vblanks + 1 end
	if (flags & 2) ~= 0 then *pcrtc_requests = *pcrtc_requests + 1 end
	*irq_ack = flags
end
local function wait_vblanks(count)
	local target<const> = *vblanks + count
	*irq_mask = *irq_mask | 4
	while *vblanks < target do await interrupt end
end
local function poke(x, y, word)
	*gp0 = 0xa0000000
	*gp0 = x | (y << 16)
	*gp0 = 0x00010001
	*gp0 = word
end
local function peek(x, y)
	*gp0 = 0xc0000000
	*gp0 = x | (y << 16)
	*gp0 = 0x00010001
	while (*gp1 & 0x08000000) == 0 do end
	return *gp0 & 0xffff
end
`;

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];
const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(outcome(name, SETUP + source), { values: values.map(value => typeof value === 'number' ? value | 0 : value) }));
});

check('registers', [
	['the values after reset: both circuits off, circuit 1 at VRAM word 0, all events masked', `
return *pmode, dispfb1[0], dispfb1[1], display1[0], *csr & ~0x1f, csr[1], imr[0], imr[1]`,
		[0, 0, 0, 0x018252a8, 0x551b4000, 0, 0x00007f00, 0]],
	['a display register reads back at once, also its bits without a function', `
pmode[0] = 0xffffffff
pmode[1] = 0x12345678
dispfb1[1] = 0xffffffff
bgcolor[0] = 0x00abcdef
return pmode[0], pmode[1], dispfb1[1], bgcolor[0]`,
		[0xffffffff, 0x12345678, 0xffffffff, 0x00abcdef]],
	['IMR keeps only its five masks; the high words of CSR and IMR are zero', `
imr[0] = 0xffffffff
local all<const> = imr[0]
imr[0] = 0
csr[1] = 0xffffffff
imr[1] = 0xffffffff
return all, imr[0], csr[1], imr[1]`,
		[0x00007f00, 0x00006000, 0, 0]],
]);

check('events and interrupts', [
	['HSINT and VSINT are set in CSR; a masked event requests no interrupt; writing 1 clears an event', `
wait_vblanks(2)
local events<const> = *csr & 0x0c
*csr = 0x08
return events, *csr & 0x0c, *pcrtc_requests, *irq_flags & 2`,
		[0x0c, 0x04, 0, 0]],
	['FIELD is 0 at reset and 1 after the first VSync', `
local before<const> = *csr & 0x2000
wait_vblanks(2)
return before, *csr & 0x2000`,
		[0, 0x2000]],
	['an event that is still pending requests nothing more; once cleared it requests again', `
*irq_mask = 2
*csr = 0x1f
*imr = 0x7700
wait_vblanks(4)
local pending<const> = *pcrtc_requests
*csr = 0x08
wait_vblanks(2)
local again<const> = *pcrtc_requests
return pending, again`,
		[1, 2]],
	['enabling the mask of a pending event requests the interrupt at once', `
wait_vblanks(2)
*irq_mask = 0
local before<const> = *irq_flags & 2
*imr = 0x7700
return before, *irq_flags & 2`,
		[0, 2]],
]);

check('timing', [
	['the reset timing gives fields of 20.096 ms', `
wait_vblanks(1)
local start<const> = *time_ms
wait_vblanks(10)
local elapsed<const> = *time_ms - start
return elapsed >= 200 and elapsed <= 202`,
		[true]],
	['new timing registers take effect at once: the 60 Hz interlaced setting gives fields of 16.683 ms, and FIELD alternates', `
smode1[0] = 0x40834504
smode1[1] = 0x00000007
synch1[0] = 0x1f06f040
synch1[1] = 0x0007f5b6
synch2[0] = 0x0033a4d8
synch2[1] = 0
syncv[0] = 0x01a01801
syncv[1] = 0x00c78006
smode2[0] = 1
smode2[1] = 0
smode1[0] = 0x40804504
wait_vblanks(2)
local start<const> = *time_ms
local first<const> = *csr & 0x2000
wait_vblanks(1)
local second<const> = *csr & 0x2000
wait_vblanks(1)
local third<const> = *csr & 0x2000
wait_vblanks(10)
local elapsed<const> = *time_ms - start
return elapsed >= 199 and elapsed <= 202, first ~= second, first == third`,
		[true, true, true]],
]);

check('RESET and FLUSH', [
	['RESET restores the PCRTC registers and the GPU drawing settings, and keeps the VRAM Y extension', `
*gp1 = 0x09000001
*gp0 = 0xe3012345
*pmode = 0x0000ff21
dispfb1[0] = 0x00008020
*imr = 0x7700
*csr = 0x200
*gp1 = 0x10000003
local area<const> = *gp0
poke(0, 600, 0x1234)
poke(0, 88, 0x4321)
return *pmode, dispfb1[0], *imr, area, peek(0, 600), *csr & 0x2000`,
		[0, 0, 0x7f00, 0, 0x1234, 0]],
	['FLUSH ends an upload with the pixels received so far, and changes no settings', `
poke(60, 60, 0)
poke(61, 60, 0)
poke(60, 61, 0)
*gp0 = 0xe3012345
*pmode = 0x0000ff21
*gp0 = 0xa0000000
*gp0 = 60 | (60 << 16)
*gp0 = 2 | (2 << 16)
*gp0 = 0x22221111
*csr = 0x100
local first<const>, second<const>, third<const> = peek(60, 60), peek(61, 60), peek(60, 61)
*gp1 = 0x10000003
return first, second, third, *gp0, *pmode`,
		[0x1111, 0x2222, 0, 0x00012345, 0x0000ff21]],
]);

/** Show what was set up: the display registers are taken over at the next VBlank. */
const SHOW = `
*irq_ack = 4
wait_vblanks(1)
return 0`;
const picture = (name: string, source: string) => {
	const { outcome: ended, picture: shown } = pictureOutcome(name, SETUP + source + SHOW);
	assert.deepEqual(ended, { values: [0] });
	return { size: [shown.width, shown.height], at: (x: number, y: number) => shown.pixels[y * shown.width + x] };
};
/** A pixel as the screen receives it. */
const rgba = (red: number, green: number, blue: number, alpha: number) => (red | green << 8 | blue << 16 | alpha << 24) >>> 0;

test('the picture', async t => {
	await t.test('a 256 x 192 window shows the image from its start position', () => {
		const shown = picture('window', `
poke(32, 16, 0x801f)
poke(33, 16, 0x0000)
poke(287, 207, 0x83e0)
dispfb1[0] = 0x00008020
display1[1] = 0x000bf3ff
*pmode = 0x0000ff21`);
		assert.deepEqual(shown.size, [256, 192]);
		assert.deepEqual([shown.at(0, 0), shown.at(1, 0), shown.at(255, 191)], [rgba(255, 0, 0, 128), rgba(0, 0, 0, 0), rgba(0, 255, 0, 128)]);
	});

	await t.test('an upload shows its complete lines while it is still being received', () => {
		// A 3 x 3 upload with four of its five data words: two lines, and two pixels of the third.
		// The first one receives its last word after a VBlank; the second one never does.
		const shown = picture('upload lines', `
local function upload(x)
	*gp0 = 0xa0000000
	*gp0 = x | (16 << 16)
	*gp0 = 0x00030003
	*gp0 = 0x83e0801f
	*gp0 = 0x83e0fc00
	*gp0 = 0x801ffc00
	*gp0 = 0x801f83e0
end
for x = 40, 42 do poke(x, 18, 0) end
upload(32)
wait_vblanks(1)
*gp0 = 0x0000fc00
upload(40)
dispfb1[0] = 0x00008020
display1[1] = 0x000bf3ff
*pmode = 0x0000ff21`);
		const red = rgba(255, 0, 0, 128), green = rgba(0, 255, 0, 128), blue = rgba(0, 0, 255, 128);
		const lines = (x: number) => [0, 1, 2].map(y => [shown.at(x, y), shown.at(x + 1, y), shown.at(x + 2, y)]);
		assert.deepEqual(lines(0), [[red, green, blue], [green, blue, red], [green, red, blue]]);
		assert.deepEqual(lines(8), [[red, green, blue], [green, blue, red], [0, 0, 0]]);
	});

	await t.test('with a pixel step other than the magnification, image pixels are skipped', () => {
		const shown = picture('strip', `
for index = 0, 15 do poke(32 + index, 16, 0x8000 + index) end
dispfb1[0] = 0x00008020
display1[0] = 0x010252aa
display1[1] = 0x0000001f
*pmode = 0x0000ff21`);
		assert.deepEqual(shown.size, [8, 1]);
		assert.deepEqual(Array.from({ length: 8 }, (_, x) => shown.at(x, 0)), [0, 16, 24, 33, 49, 57, 66, 82].map(red => rgba(red, 0, 0, 128)));
	});

	// Circuit 1 shows red, its left half with alpha 0 and its right half with alpha 128;
	// circuit 2 shows blue with alpha 128; the background is green.
	const MIX = `
*gp1 = 0x09000000
*gp0 = 0xe1000400
*gp0 = 0xe2000000
*gp0 = 0xe3000000
*gp0 = 0xe402fcff
*gp0 = 0xe5000000
*gp0 = 0xe6000000
*gp0 = 0x600000ff
*gp0 = 0
*gp0 = 128 | (192 << 16)
*gp0 = 0xe6000001
*gp0 = 0x600000ff
*gp0 = 128
*gp0 = 128 | (192 << 16)
*gp0 = 0xe3040000
*gp0 = 0xe406fcff
*gp0 = 0xe5080000
*gp0 = 0x60ff0000
*gp0 = 0
*gp0 = 256 | (192 << 16)
dispfb1[0] = 0
display1[0] = 0x018252a8
display1[1] = 0x000bf3ff
dispfb2[0] = 0x00080000
display2[0] = 0x018252a8
display2[1] = 0x000bf3ff
bgcolor[0] = 0x0000ff00
`;
	for (const [name, word, left, right] of [
		['MMOD = 1 mixes with ALP whatever the pixel alpha', 0x8023, rgba(128, 0, 127, 0), rgba(128, 0, 127, 128)],
		['MMOD = 0 mixes with the pixel alpha of circuit 1', 0x8003, rgba(0, 0, 255, 0), rgba(255, 0, 0, 128)],
		['SLBG puts the background in the place of circuit 2', 0x8083, rgba(0, 255, 0, 0), rgba(255, 0, 0, 128)],
		['AMOD takes the output alpha from circuit 2', 0x8043, rgba(0, 0, 255, 128), rgba(255, 0, 0, 128)],
	] as const) await t.test(name, () => {
		const shown = picture(name, `${MIX}*pmode = ${word}`);
		assert.deepEqual([shown.size, shown.at(0, 0), shown.at(127, 191), shown.at(128, 0), shown.at(255, 191)], [[256, 192], left, left, right, right]);
	});

	await t.test('a one-line window contributes only to the even field; the odd field shows the background', () => {
		const strip = `
poke(0, 0, 0x801f)
display1[0] = 0x01800000
display1[1] = 3
*bgcolor = 0x00123456
*syncv = 0x02101401
*smode2 = 1
*pmode = 0x0000ff21
`;
		const even = picture('single line, even field', strip);
		const odd = picture('single line, odd field', strip + 'wait_vblanks(1)');
		const next = picture('single line, next even field', strip + 'wait_vblanks(2)');
		assert.deepEqual([even.size, odd.size, next.size], [[1, 1], [1, 1], [1, 1]]);
		assert.deepEqual([even.at(0, 0), odd.at(0, 0), next.at(0, 0)], [
			rgba(255, 0, 0, 128), rgba(0x56, 0x34, 0x12, 0), rgba(255, 0, 0, 128),
		]);
	});

	await t.test('a start position past the end of a line continues on the next line', () => {
		const shown = picture('next line', `
poke(0, 17, 0x801f)
dispfb1[0] = 1024 | (16 << 11)
display1[1] = 0x00000003
*pmode = 0x0000ff21`);
		assert.deepEqual([shown.size, shown.at(0, 0)], [[1, 1], rgba(255, 0, 0, 128)]);
	});
});

sameOnNativeMachine();
