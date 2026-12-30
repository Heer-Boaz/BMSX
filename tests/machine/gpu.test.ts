import test from 'node:test';
import assert from 'node:assert/strict';
import { outcome, sameOnNativeMachine } from '../helpers/machine_program';

// Contract 5, GPU: what a command stream leaves in VRAM and in the status ports
// (docs/book1, "GPU"). A case is a system program that sends words to GP0 and GP1 and
// returns the VRAM words it reads back through GPUREAD, with the port values it read.
// Every case runs at O0 and O3 on the TypeScript and
// on the C++ machine, and must agree.

const SETUP = `local gp0<const>: *word = 0x0801023c
local gp1<const>: *word = 0x08010240
local irq_flags<const>: *word = 0x08000000
local irq_ack<const>: *word = 0x08000004
-- One VRAM word, written with a 1 x 1 upload.
local function poke(x, y, word)
	*gp0 = 0xa0000000
	*gp0 = x | (y << 16)
	*gp0 = 0x00010001
	*gp0 = word
end
-- One VRAM word, read with a 1 x 1 readback.
local function peek(x, y)
	*gp0 = 0xc0000000
	*gp0 = x | (y << 16)
	*gp0 = 0x00010001
	while (*gp1 & 0x08000000) == 0 do end
	return *gp0 & 0xffff
end
local function ready()
	while (*gp1 & 0x08000000) == 0 do end
end
local function idle()
	while (*gp1 & 0x04000000) == 0 do end
end
`;

/** Builds one program: the lines it runs, and the values it returns in the order they were read. */
class Stream {
	readonly lines: string[] = [];
	private count = 0;
	lua(line: string) { this.lines.push(line); return this; }
	gp0(...words: number[]) { for (const word of words) this.lines.push(`*gp0 = 0x${(word >>> 0).toString(16)}`); return this; }
	gp1(word: number) { return this.lua(`*gp1 = 0x${(word >>> 0).toString(16)}`); }
	poke(x: number, y: number, word: number) { return this.lua(`poke(${x}, ${y}, ${word})`); }
	/** Fill takes X and the width in steps of 16. */
	fill(red: number, green: number, blue: number, x: number, y: number, width: number, height: number) {
		return this.gp0(0x02000000 | red | green << 8 | blue << 16, x | y << 16, width | height << 16);
	}
	area(left: number, top: number, right: number, bottom: number) { return this.gp0(0xe3000000 | left | top << 10, 0xe4000000 | right | bottom << 10); }
	read(expression: string) { return this.lua(`local r${this.count++}<const> = ${expression}`); }
	peek(...points: (readonly [number, number])[]) { for (const [x, y] of points) this.read(`peek(${x}, ${y})`); return this; }
	/** GPUSTAT without the displayed-line bit, which follows the beam. */
	status(mask = 0x7fffffff) { return this.read(`*gp1 & ${mask}`); }
	source() { return `${SETUP}${this.lines.join('\n')}\nreturn ${Array.from({ length: this.count }, (_, index) => `r${index}`).join(', ')}`; }
}

type Case = readonly [name: string, build: (s: Stream) => unknown, values: readonly number[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, build, values] of cases) await t.test(name, () => {
		const stream = new Stream();
		build(stream);
		assert.deepEqual(outcome(name, stream.source()), { values: values.map(value => value | 0) });
	});
});

const at = (x: number, y: number) => x | y << 16;
const row = (y: number, ...xs: number[]) => xs.map(x => [x, y] as const);
const QUAD = [at(40, 24), at(46, 24), at(40, 26), at(46, 26)];

/** The textured triangle of the manual: an 8-bit texture at the edge of VRAM, its palette wrapping in X. */
const texturedTriangle = (s: Stream, command: number) => {
	s.gp1(0x09000001).fill(8, 16, 24, 32, 16, 32, 16);
	for (let y = 773; y <= 776; y++) s.poke(61, y, 0x1514).poke(62, y, 0x1716);
	s.poke(61, 772, 0x1415).poke(4, 500, 0x6208).poke(5, 500, 0xe208).poke(6, 500, 0x0000).poke(7, 500, 0x8000);
	return s.gp0(0xe1003742).area(0, 0, 63, 31).gp0(command << 24 | 0xc08040, at(40, 24), 0x7d3f05fa, at(44, 24), 0x08bf05fe, at(40, 28), 0xe10009fa);
};

/** The Gouraud textured triangle of the manual, over a background with the mask bit set. */
const shadedTexturedTriangle = (s: Stream) => s.gp0(0xe1003709).area(0, 0, 255, 191)
	.lua('for y = 5, 23 do for x = 192, 200 do poke(x, y, 0x2525) end end').poke(229, 100, 0xf194);
const SHADED = [at(40, 24), 0x190c0503, 0xe18040c0, at(47, 24), 0x00a30711, 0xe240c080, at(40, 30), 0xbeef1709];

check('polygons', [
	['a clipped Gouraud quad blends a full row only once across the diagonal, including the last word of VRAM', s => s
		.fill(0, 0, 0, 0, 508, 512, 4).fill(0, 0, 0, 512, 508, 512, 4)
		.poke(0, 0, 0x8001).poke(511, 510, 0x8041).poke(1023, 511, 1)
		.area(1, 508, 1023, 511).gp0(0xe5000001, 0xe6000002, 0x3e808080,
			at(0, 508), 0, 0x808080, at(1023, 508), 0x01200000,
			0x808080, at(0, 512), 0, 0x808080, at(1023, 512), 0)
		.peek(...row(508, 0, 1, 511, 512, 1023), ...row(510, 511, 512, 513), [1023, 511], [0, 0]),
		[0, 0x8001, 0x8001, 0x8001, 0x8001, 0x8041, 0x8001, 0x8001, 0x8002, 0x8001]],
	['successive quads sample their own palette and modulation between both clipped edges', s => s
		.fill(0, 0, 0, 1008, 40, 16, 3)
		.poke(0, 0, 0x1111).poke(1, 300, 0x7fff).poke(17, 300, 0x03e0)
		.area(1017, 40, 1021, 42).gp0(0xe5000001,
			0x2c000080, at(1015, 40), 0x4b000000, at(1023, 40), 0, at(1015, 41), 0, at(1023, 41), 0,
			0x2c808080, at(1015, 41), 0x4b000000, at(1023, 41), 0, at(1015, 42), 0, at(1023, 42), 0,
			0x2c808080, at(1015, 42), 0x4b010000, at(1023, 42), 0, at(1015, 43), 0, at(1023, 43), 0)
		.peek(...row(40, 1016, 1017, 1021, 1022), ...row(41, 1017, 1021), ...row(42, 1017, 1021, 1022, 1023)),
		[0, 0x001f, 0x001f, 0, 0x7fff, 0x7fff, 0x03e0, 0x03e0, 0, 0]],
	['a right-to-left 1:1 quad keeps its first CLUT, ignores E1 flips and clips before applying E2', s => s
		.fill(0, 0, 0, 16, 20, 16, 4).poke(23, 21, 0x8002)
		.poke(64, 5, 0x0321).poke(64, 6, 0x0123).poke(1, 300, 31).poke(2, 300, 0x3e0).poke(3, 300, 0x7c00)
		// After E5 the left vertex is X=21, U=7. X=22 samples U=8 with bit 3 cleared.
		.area(22, 21, 24, 22).gp0(0xe1003400, 0xe2000001, 0xe5000001, 0xe6000002,
			0x2d000000, at(24, 20), 0x4b00040b, at(20, 20), 0x00010407, at(24, 23), 0x070b, at(20, 23), 0x0707)
		.peek(...row(21, 21, 22, 23, 24, 25), ...row(22, 22, 23, 24), [22, 20]),
		[0, 31, 0x8002, 0x7c00, 0, 0x7c00, 0x3e0, 31, 0]],
	['1:1 textured quads keep full Gouraud gain precision and polygon dither', s => s
		.fill(255, 0, 0, 512, 0, 16, 2).area(0, 0, 7, 7).gp0(0xe1000400,
			0x3c000040, at(0, 0), 0, 0x47, at(4, 0), 0x01080004, 0x40, at(0, 2), 0x0200, 0x47, at(4, 2), 0x0204,
			0x3c000040, at(0, 2), 0, 0x40, at(4, 2), 0x01080004, 0x40, at(0, 4), 0x0200, 0x40, at(4, 4), 0x0204,
			0xe1000600, 0x2c000040, at(0, 4), 0, at(4, 4), 0x01080004, at(0, 6), 0x0200, at(4, 6), 0x0204)
		.peek(...row(1, 0, 1, 2, 3), ...row(3, 0, 1, 2, 3), ...row(4, 0, 1, 2, 3)),
		[15, 15, 16, 16, 15, 15, 15, 15, 15, 16, 15, 16]],
	['the second triangle of a 1:1 quad reads the first triangle’s texture and palette writes', s => s
		.lua('for y = 32, 33 do for x = 0, 3 do poke(x, y, x + 1) end end')
		.poke(64, 0, 0x3212).poke(64, 1, 0x1111).poke(1, 80, 0x1111).poke(2, 80, 0x2222).poke(3, 80, 0x3333)
		.area(0, 0, 31, 95).gp0(0xe1000400,
			0x2d000000, at(1, 32), 0x2000, at(5, 32), 0x01002004, at(1, 34), 0x2200, at(5, 34), 0x2204,
			0x2d000000, at(1, 80), 0x14000000, at(5, 80), 0x00010004, at(1, 82), 0x0200, at(5, 82), 0x0204)
		.peek(...row(32, 1, 2, 3, 4), ...row(33, 1, 2, 3, 4), ...row(81, 1, 2, 3, 4)),
		[1, 2, 3, 4, 1, 2, 2, 4, 0x1111, 0x1111, 0x2222, 0x2222]],
	['near-unit quads preserve the separate Q12 row anchors on either side of the diagonal', s => s
		.poke(614, 0, 1).poke(615, 0, 2)
		.poke(512, 102, 3).poke(512, 111, 4).poke(512, 112, 5)
		.poke(721, 102, 6).poke(721, 103, 7).poke(721, 112, 8)
		// 211 × 215 with UV extent 210 × 214. Both Q12 steps are 4076.
		// The U correction is at column 103; V changes at rows 103 and 113.
		.area(32, 32, 242, 246).gp0(0xe1000400, 0x2d000000,
			at(32, 32), 0, at(243, 32), 0x010800d2, at(32, 247), 0xd600, at(243, 247), 0xd6d2)
		.peek(...row(32, 134, 135, 136), ...row(134, 32, 242), ...row(135, 32, 242), ...row(144, 32, 242), ...row(145, 32, 242)),
		[1, 1, 2, 3, 6, 3, 7, 4, 8, 5, 8]],
	['a clipped reflected quad rounds opposite half-texel ties toward increasing UV', s => s
		.poke(519, 11, 1).poke(518, 11, 2).poke(516, 11, 3).poke(519, 10, 4).poke(518, 10, 5).poke(516, 10, 6)
		// Left to right U=8..3; top to bottom V=12..9. Clip away the first column and row.
		.area(17, 17, 19, 19).gp0(0xe1000400, 0x2d000000,
			at(20, 16), 0x0c03, at(16, 16), 0x01080c08, at(20, 20), 0x0903, at(16, 20), 0x0908)
		.peek(...row(17, 17, 18, 19), ...row(18, 17, 18, 19), ...row(19, 17, 18, 19)),
		[1, 2, 3, 1, 2, 3, 4, 5, 6]],
	['near-unit quads preserve feedback into the second triangle before repeating texels', s => s
		.lua('for y = 32, 35 do for x = 0, 3 do poke(x, y, x + 1) end end')
		.area(0, 32, 4, 35).gp0(0xe1000400, 0x2d000000,
			at(1, 32), 0x2000, at(5, 32), 0x01002003, at(1, 36), 0x2300, at(5, 36), 0x2303)
		.peek(...row(32, 1, 2, 3, 4), ...row(33, 1, 2, 3, 4), ...row(34, 1, 2, 3, 4), ...row(35, 1, 2, 3, 4)),
		[1, 2, 3, 3, 1, 2, 3, 2, 1, 2, 2, 2, 1, 1, 2, 2]],
	['a quadrilateral of one colour covers its pixels without the right and bottom edge', s => s
		.fill(16, 32, 48, 32, 16, 16, 16).gp0(0xe1000420).area(0, 0, 63, 31).gp0(0xe5000000, 0xe6000000, 0x28a0647c, ...QUAD)
		.peek([40, 24], [45, 25], [46, 24], [40, 26], [39, 25])
		.fill(16, 32, 48, 32, 16, 16, 16).gp0(0x2aa0647c, ...QUAD).peek([40, 24], [46, 24])
		.gp0(0xe6000001, 0x28a0647c, ...QUAD).peek([45, 25]),
		[0x518f, 0x518f, 0x1882, 0x1882, 0x1882, 0x6a11, 0x1882, 0xd18f]],
	['flat quads ignore dither, keep both clip edges and blend each colour over the preceding one', s => s
		.fill(16, 0, 0, 0, 8, 32, 3).poke(8, 9, 0x8002).area(5, 8, 19, 10)
		// (15, 11, 9) always truncates to (1, 1, 1), including at dither phases 1..7.
		.gp0(0xe1000620, 0xe6000001, 0x28090b0f, at(2, 8), at(24, 8), at(2, 9), at(24, 9),
			0xe6000002, 0x2a090b0f, at(2, 9), at(24, 9), at(2, 11), at(24, 11),
			0x2a000017, at(6, 9), at(11, 9), at(6, 10), at(11, 10))
		.peek(...row(8, 4, 5, 6, 15, 19, 20), ...row(9, 4, 5, 6, 8, 10, 11, 19, 20), [8, 10]),
		[2, 0x8421, 0x8421, 0x8421, 0x8421, 2, 2, 0x423, 0x425, 0x8002, 0x425, 0x423, 0x423, 2, 0x423]],
	['opaque flat triangles keep exact unaligned spans and test masks left by a queued blend at the end of VRAM', s => s
		.fill(16, 0, 0, 992, 508, 32, 4).poke(0, 0, 0xbeef).poke(1001, 508, 0x8002)
		.poke(1017, 510, 0x8001).poke(1022, 510, 0x8005).poke(1003, 511, 0x8004).poke(1021, 511, 0x8006)
		.area(1001, 508, 1023, 511).gp0(0xe1000620, 0xe5000001,
			// A clipped 23-pixel span; overwrite the old MSB and ignore dither.
			0xe6000001, 0x20090b0f, at(996, 508), at(1023, 508), at(996, 509),
			0xe6000002, 0x200000ff, at(1016, 510), at(1023, 510), at(1016, 511),
			// The additive draw protects two previously unmasked words from green.
			0xe6000003, 0x22000008, at(1006, 511), at(1008, 511), at(1006, 512),
			0x2000ff00, at(996, 511), at(1023, 511), at(996, 512))
		.peek(...row(508, 1000, 1001, 1016, 1017, 1020, 1021, 1022, 1023), [1023, 509],
			...row(510, 1016, 1017, 1018, 1022, 1023), ...row(511, 1000, 1001, 1003, 1007, 1008, 1009, 1021, 1023), [0, 0]),
		[2, 0x8421, 0x8421, 0x8421, 0x8421, 0x8421, 0x8421, 0x8421, 2,
			2, 0x8001, 0x1f, 0x8005, 0x1f, 2, 0x83e0, 0x8004, 0x8003, 0x8003, 0x83e0, 0x8006, 0x83e0, 0xbeef]],
	['neutral flat modulation leaves every dither phase unchanged; a gain one lower can still dither', s => s
		.poke(0, 64, 0x0421).area(0, 0, 31, 15).gp0(0xe1000600,
			0x2c808080, at(0, 0), 0x4000, at(8, 0), 0x01004000, at(0, 4), 0x4000, at(8, 4), 0x4000,
			0x2c7f7f7f, at(0, 4), 0x4000, at(8, 4), 0x01004000, at(0, 8), 0x4000, at(8, 8), 0x4000)
		.peek(...row(0, 0, 1, 2, 3), ...row(1, 0, 1, 2, 3), ...row(4, 0, 1, 2, 3)),
		[0x421, 0x421, 0x421, 0x421, 0x421, 0x421, 0x421, 0x421, 0, 0x421, 0x421, 0x421]],
	['neutral flat gain keeps zero and STP distinct and a neutral first vertex does not cancel Gouraud', s => s
		.fill(8, 0, 0, 16, 0, 16, 2).poke(0, 64, 0x8003).poke(1, 64, 0).poke(2, 64, 7).poke(0, 65, 16)
		.area(0, 0, 31, 23).gp0(0xe1000620, 0xe6000001,
			0x2e808080, at(16, 0), 0x4000, at(24, 0), 0x01204008, at(16, 2), 0x4000, at(24, 2), 0x4008,
			0xe6000000, 0x34808080, at(0, 16), 0x4100, 0, at(8, 16), 0x01004100, 0x808080, at(0, 20), 0x4100)
		.peek(...row(0, 16, 17, 18), ...row(16, 0, 4, 7)),
		[0x8004, 1, 0x8007, 16, 8, 2]],
	['a Gouraud triangle interpolates its corner colours; a colour word is not a command', s => s
		.gp0(0xe1000400).area(40, 24, 44, 28).gp0(0x30c8280a, at(40, 24), 0xe12878fa, at(44, 24), 0xe250c832, at(40, 28)).peek([41, 25]).status(0x7ff),
		[0x418a, 0x400]],
	['E6 protects both sides of a block boundary in a clipped opaque Gouraud span', s => s
		.fill(0, 8, 0, 16, 20, 16, 1).poke(23, 20, 0x8421).poke(24, 20, 0x8000)
		.area(19, 20, 28, 20).gp0(0xe1000600, 0xe6000003, 0x30000000, at(16, 20), 128, at(32, 20), 0, at(16, 36))
		.peek(...row(20, 18, 19, 22, 23, 24, 25, 28, 29)),
		[0x20, 0x8003, 0x8006, 0x8421, 0x8000, 0x8009, 0x800c, 0x20]],
	['Gouraud RGB and texel addresses use the same truncated plane at a half-pixel tie', s => s
		// 255/114 truncates to 9162/4096. At x=65 the rising channels
		// and U reach 127, while the descending blue channel reaches 128.
		.area(0, 0, 127, 127).gp0(0xe1000400)
		.gp0(0x30ff0000, at(8, 8), 0x00ffff, at(122, 8), 0xff0000, at(8, 50))
		.poke(127, 256, 0x4210).poke(128, 256, 0x001f)
		.gp0(0x34ff0000, at(8, 64), 0, 0x00ffff, at(122, 64), 0x011000ff, 0xff0000, at(8, 106), 0)
		.peek(...row(8, 64, 65, 66), [65, 64]), [0x41ef, 0x41ef, 0x3e10, 0x41ef]],
	['clipping a narrow triangle at row 512 preserves every pixel on its inclusive edge', s => s
		.fill(0, 0, 0, 672, 480, 128, 32).area(672, 480, 799, 511)
		.gp0(0xe10006a8, 0x3062a2c7, at(677, 483), 0x9fcf3d, at(785, 608), 0x6fefc6, at(731, 546))
		.peek(...row(490, 682, 683, 684), [689, 497], [695, 504], [701, 511]),
		[0, 0x32b9, 0, 0x32d9, 0x3719, 0x3719]],
	['a textured triangle looks its texels up through the palette and blends where they ask for it', s => texturedTriangle(s, 0x26)
		.peek(...row(24, 40, 41, 42, 43), ...row(25, 40, 41, 42), ...row(26, 40, 41), [40, 27]).status(0x87ff)
		// A textured rectangle sent next uses the page the triangle selected, and the flips of E1.
		.gp0(0x66c08040, at(48, 24), 0x7d3f05fb, at(2, 2)).peek([48, 24], [49, 24], [48, 25], [49, 25]),
		[0x7e04, 0xfe45, 0x0c41, 0x8c41, 0x7e04, 0xfe45, 0x0c41, 0x7e04, 0xfe45, 0x7e04, 0x86bf, 0xfe45, 0x7e04, 0x7e04, 0xfe45]],
	['a raw texture is not modulated by the command colour', s => texturedTriangle(s, 0x27).peek([40, 24], [41, 24]), [0x6208, 0xee49]],
	['an opaque raw texture writes its texels unchanged, and sets bit 15 when asked', s => texturedTriangle(s, 0x25).peek([40, 24], [41, 24], [42, 24], [40, 26])
		.gp0(0xe6000001, 0x25c08040, at(40, 24), 0x7d3f05fa, at(44, 24), 0x08bf05fe, at(40, 28), 0xe10009fa).peek([40, 24], [42, 24]), [0x6208, 0xe208, 0x0c41, 0x6208, 0xe208, 0x0c41]],
	['a mirrored quad draws four stripes in reverse order at double width', s => s
		// Red, green, blue, white at the right edge of the texture page.
		.poke(1022, 10, 0xfdfc).poke(1023, 10, 0xfffe)
		.poke(1020, 500, 0x001f).poke(1021, 500, 0x03e0).poke(1022, 500, 0x7c00).poke(1023, 500, 0x7fff)
		.area(0, 0, 63, 31).gp0(0x2d000000, at(40, 24), 0x7d300aff, at(48, 24), 0x008e0afb, at(40, 28), 0x0aff, at(48, 28), 0x0afb)
		.peek(...row(26, 40, 41, 42, 43, 44, 45, 46, 47)),
		[0x7fff, 0x7fff, 0x7c00, 0x7c00, 0x03e0, 0x03e0, 0x001f, 0x001f]],
	['the two halves of a quad interpolate their shared texture edge independently', s => s
		.poke(0, 0, 0x4210).poke(1, 0, 0x001f).poke(2, 0, 0x7c00)
		.area(0, 0, 160, 80).gp0(0x200000ff, at(8, 8), at(12, 8), at(8, 12))
		// The first triangle steps U by 71/4096 in X. The other steps
		// by -167/4096 in Y: sharing the first slope would miss texel 2.
		.gp0(0x2d000000, at(16, 20), 0, at(130, 20), 0x01000002, at(16, 69), 0, at(130, 69), 0)
		// A degenerate first triangle does not take the second one with it.
		.gp0(0x2800ff00, at(140, 20), at(140, 20), at(148, 20), at(140, 28))
		.peek([9, 9], ...row(32, 101, 103, 116), [116, 33], [141, 21]),
		[0x001f, 0x001f, 0x7c00, 0x7c00, 0x001f, 0x03e0]],
	['the two halves of a sprite quad keep their own Q12 texel origins', s => s
		// 5/6 advances by 3413. Three steps leave the first half one Q12
		// unit below the rounding edge, the second one unit above it.
		.poke(2, 258, 0x1111).poke(3, 258, 0x2222).poke(2, 259, 0x3333).poke(3, 259, 0x4444)
		.area(32, 32, 47, 37)
		.gp0(0x2d000000, at(32, 32), 0, at(38, 32), 0x01100005, at(32, 38), 0x0500, at(38, 38), 0x0505)
		.gp0(0x2d000000, at(40, 32), 0x0505, at(46, 32), 0x01100500, at(40, 38), 5, at(46, 38), 0)
		.peek(...row(35, 34, 36, 42, 44), [35, 34], [35, 36], [43, 34], [43, 36]),
		[0x1111, 0x4444, 0x4444, 0x1111, 0x1111, 0x3333, 0x4444, 0x2222]],
	['the texture window fixes U and V bits before a slanted row wraps at the VRAM edge', s => s
		// U = 56..71 with bit 3 set, V = 0..15 with bit 4 set. Page (960, 256).
		.poke(1016, 272, 0x1111).poke(1023, 279, 0x2222).poke(8, 280, 0x3333).poke(15, 287, 0x4444)
		.area(0, 0, 63, 31).gp0(0xe1000400, 0xe2010441, 0x25000000, at(8, 8), 0x0038, at(24, 8), 0x011f1048, at(8, 12), 0x0438)
		.peek(...row(8, 8, 15, 16, 23)), [0x1111, 0x2222, 0x3333, 0x4444]],
	['a Gouraud textured triangle modulates, dithers and blends', s => shadedTexturedTriangle(s)
		.poke(42, 26, 0xa505).poke(43, 26, 0xa505).gp0(0x36c08040, ...SHADED).peek([42, 26], [43, 26]).status(0x87ff)
		.poke(42, 26, 0xa505).gp0(0x34c08040, ...SHADED).peek([42, 26])
		.poke(42, 26, 0xa505).gp0(0x37c08040, ...SHADED).peek([42, 26])
		.poke(42, 26, 0xa505).poke(229, 100, 0x7194).gp0(0x36c08040, ...SHADED).peek([42, 26]),
		[0xfe98, 0xfe7b, 0x06a3, 0xf193, 0xfe99, 0x7193]],
	['maximum-size triangles truncate positive and negative Q12 slopes before sampling a clipped span', s => s
		.poke(127, 8, 0x1234).poke(128, 8, 0x2345).poke(2, 127, 0x3456).poke(2, 128, 0x4567)
		.poke(128, 247, 0x5678).poke(127, 247, 0x6789)
		// From (-1,-1) to (1022,510): U advances 1020/4096 and V 2043/4096.
		.area(510, 15, 511, 15).gp0(0x25000000, at(2047, 2047), 0, at(1022, 2047), 0x010000ff, at(2047, 510), 0xff00)
		.area(7, 254, 7, 255).gp0(0x25000000, at(2047, 2047), 0, at(2047, 510), 0x0100ff00, at(1022, 2047), 0xff)
		.peek([510, 15], [511, 15], [7, 254], [7, 255])
		.area(511, 15, 512, 15).gp0(0x25000000, at(2047, 2047), 0xffff, at(1022, 2047), 0x0100ff00, at(2047, 510), 0xff)
		.peek([511, 15], [512, 15]),
		[0x1234, 0x2345, 0x3456, 0x4567, 0x5678, 0x6789]],
	['a triangle wider than 1024 pixels is not drawn', s => s
		.fill(0, 0, 0, 0, 0, 16, 16).gp0(0xe1000400).area(0, 0, 1023, 511).gp0(0x20ffffff, 0x000007ff & -1024, at(1023, 0), at(0, 10)).peek([0, 3])
		.gp0(0x20ffffff, at(0, 0), at(8, 0), at(0, 10)).peek([0, 3]),
		[0, 0x7fff]],
]);

check('lines and rectangles', [
	['long, steep and zero-length lines cover both endpoints with the packet colour', s => s
		.fill(0, 0, 0, 240, 210, 768, 102).gp0(0xe1000400).area(0, 0, 1023, 511)
		.gp0(0x40568793, at(990, 211), at(250, 211), 0x40568793, at(270, 310), at(250, 230), 0x40568793, at(250, 221), at(250, 221))
		.peek(...row(211, 249, 250, 620, 990, 991), [250, 230], ...row(270, 259, 260, 261), [270, 310], ...row(221, 249, 250, 251)),
		[0, 0x2a12, 0x2a12, 0x2a12, 0, 0x2a12, 0, 0x2a12, 0, 0x2a12, 0, 0x2a12, 0]],
	['Gouraud lines interpolate between pixel centres and blend each endpoint once', s => s
		.fill(0, 0, 0, 192, 300, 16, 8).gp0(0xe1000420).area(0, 0, 1023, 511)
		.gp0(0x50000000, at(200, 302), 0x00ffffff, at(201, 302), 0x50000000, at(200, 303), 0x00ffffff, at(204, 303))
		.gp0(0x52000040, at(207, 304), 0x000000a8, at(207, 303))
		.peek(...row(302, 200, 201), ...row(303, 200, 201, 202, 203, 204), [207, 304], [207, 303]),
		[0, 0x7fff, 0, 0x2108, 0x4210, 0x5ef7, 0x7fff, 8, 21]],
	['on a half-pixel tie Y advances and X holds, in either direction', s => s
		.fill(0, 0, 0, 32, 24, 16, 8).gp0(0xe1000400).area(0, 0, 63, 31)
		.gp0(0x400000ff, at(36, 24), at(32, 26), 0x400000ff, at(40, 24), at(42, 28), 0x400000ff, at(46, 24), at(44, 28))
		.peek([33, 26], [33, 25], [35, 25], [35, 24], ...row(25, 40, 41, 45, 46), ...row(27, 41, 42, 44, 45)),
		[0, 31, 0, 31, 31, 0, 31, 0, 31, 0, 31, 0]],
	['clipping and E6 mask rejection advance Gouraud colour without restarting a segment', s => s
		.fill(8, 0, 0, 16, 20, 16, 4).poke(18, 21, 0x8432).gp0(0xe1000420, 0xe6000003).area(0, 21, 63, 22)
		.gp0(0x52000000, at(16, 20), 0xc0, at(22, 23))
		.peek([16, 20], ...row(21, 17, 18), ...row(22, 19, 20), ...row(23, 21, 22)),
		[1, 0x8005, 0x8432, 0x800d, 0x8011, 1, 1]],
	['a signed-11 offset wraps both line coordinates before clipping', s => s
		.fill(0, 0, 0, 0, 0, 16, 16).gp0(0xe1000400, 0xe5200400).area(2, 1, 7, 5)
		.gp0(0x4000ff00, at(0x400, 0x400), at(0x408, 0x408))
		.peek([1, 1], [2, 2], [4, 4], [5, 5], [6, 6]),
		[0, 0x3e0, 0x3e0, 0x3e0, 0]],
	['interlacing suppresses writes, not colour steps, across the extended VRAM boundary', s => s
		.gp1(0x09000001).gp0(0xe1000400).fill(0, 0, 0, 0, 510, 16, 5).lua('idle()')
		.gp1(0x08000024).gp0(0xe1000000).area(0, 0, 1023, 1023)
		.gp0(0x50000020, at(7, 510), 0xa0, at(7, 514))
		.peek([7, 510], [7, 511], [7, 512], [7, 513], [7, 514]),
		[0, 8, 0, 16, 0]],
	['an oversized segment does not discard the next segment of a polyline', s => s
		.fill(0, 0, 0, 1008, 508, 16, 4).gp0(0xe1000400).area(0, 0, 1023, 511)
		.gp0(0x480000ff, at(0x7ff, 511), at(1023, 511), at(1022, 511), 0x50005000)
		.gp0(0x4800ff00, at(1020, 0x7ff), at(1020, 511), at(1020, 510), 0x50005000)
		.peek(...row(511, 1020, 1021, 1022, 1023), [1020, 509], [1020, 510]),
		[0x3e0, 0, 31, 31, 0, 0x3e0]],
	['vertical gradients start from the second vertex; a point uses the first', s => s
		// 47 / 6 truncates in Q12. The midpoint rounds up when stepping from 47, down from 0.
		.fill(0, 0, 0, 16, 20, 16, 8).gp0(0xe1000400).area(0, 0, 63, 31)
		.gp0(0x50000000, at(16, 20), 47, at(16, 26), 0x5000002f, at(17, 26), 0, at(17, 20), 0x500000ff, at(18, 23), 0, at(18, 23))
		.peek(...row(23, 16, 17, 18)),
		[3, 2, 31]],
	['a line of one colour is dithered when dithering is on', s => s
		// Colour (15, 11, 9): red goes up a level from dither value 1, green from 5, blue at 7.
		.gp0(0xe1000600).area(0, 0, 63, 31)
		.gp0(0x45090b0f, at(16, 20), at(19, 20), 0x45090b0f, at(16, 21), at(19, 21), 0x45090b0f, at(16, 22), at(19, 22), 0x45090b0f, at(16, 23), at(19, 23))
		.peek(...row(20, 16, 17, 18, 19), ...row(21, 16, 17, 18, 19), ...row(22, 16, 17, 18, 19), ...row(23, 16, 17, 18, 19)),
		[0x0421, 0x0422, 0x0422, 0x0442,
			0x0442, 0x0422, 0x0842, 0x0422,
			0x0422, 0x0442, 0x0421, 0x0422,
			0x0842, 0x0422, 0x0442, 0x0422]],
	['a polyline draws the point two lines share twice', s => s
		.fill(0, 0, 0, 32, 16, 16, 16).gp0(0xe1000420).area(0, 0, 63, 31).gp0(0x4a000020, at(40, 30), at(43, 30), at(46, 30), 0x5abc5def)
		.peek(...row(30, 40, 41, 42, 43, 44, 45, 46)),
		[4, 4, 4, 8, 4, 4, 4]],
	['a Gouraud polyline ends at a terminator in the place of a colour', s => s
		.fill(0, 0, 0, 32, 16, 16, 16).gp0(0xe1000420).area(0, 0, 63, 31)
		.gp0(0x58000020, at(40, 24), 0xe10000ff, at(46, 24), 0x0000ff00, at(46, 26), 0x5abc5def, 0xe1000000).peek([40, 24]).status(0x7ff),
		[4, 0]],
	['field selection and dither follow VRAM rows when the drawing area starts on an odd line', s => s
		.poke(0, 2, 0x1234).poke(0, 4, 0x2345).lua('idle()')
		.gp1(0x08000024).area(0, 1, 31, 8)
		.gp0(0xe1000000, 0x600000ff, at(0, 1), at(1, 4))
		// Draw both fields. At X=4 the dither raises 13 to level 2 only on odd lines.
		.gp0(0xe1000600, 0x300d0d0d, at(4, 1), 0x0d0d0d, at(8, 1), 0x0d0d0d, at(4, 5))
		.peek([0, 1], [0, 2], [0, 3], [0, 4], [4, 1], [4, 2], [4, 3], [4, 4]),
		[31, 0x1234, 31, 0x2345, 0x842, 0x421, 0x842, 0x421]],
	['a rectangle is cut to the drawing area, which includes its right and bottom edge', s => s
		.fill(208, 208, 208, 0, 16, 32, 16).gp0(0xe1000400).area(13, 22, 17, 25).gp0(0x70a0647c, at(10, 20))
		.peek([13, 22], [17, 25], [12, 22], [18, 25], [13, 21], [13, 26]),
		[0x518f, 0x518f, 0x6b5a, 0x6b5a, 0x6b5a, 0x6b5a]],
	['rectangle sizes come from the opcode or the low 10 and 9 bits of the final word, including zero', s => s
		.fill(0, 0, 0, 0, 32, 64, 17).poke(64, 32, 0x4567).area(0, 0, 63, 63)
		.gp0(0xe1000500, 0x60000008, at(1, 32), 0xfe01fc01,
			0x60000010, at(3, 32), 0xfe01fc00, 0x60000018, at(4, 32), 0xfe00fc01,
			0x68000020, at(5, 32), 0x70000028, at(8, 32), 0x78000030, at(17, 32),
			0x60000038, at(34, 32), 0xfe02fc03, 0x65000000, at(40, 32), 0x2040, 0xfe01fc01)
		.peek(...row(32, 1, 2, 3, 4, 5, 6, 8, 15, 16, 17, 32, 33, 40, 41),
			...row(33, 1, 5, 34, 36, 37, 40), [34, 34], [15, 39], [15, 40], [32, 47], [32, 48]),
		[1, 0, 0, 0, 4, 0, 5, 5, 0, 6, 6, 0, 0x4567, 0, 0, 0, 7, 7, 0, 0, 0, 5, 0, 6, 0]],
	['a textured rectangle follows the flips, the texture window and the palette', s => s
		.fill(208, 208, 208, 0, 16, 32, 16).poke(187, 495, 0xa512).poke(187, 493, 0x3612).poke(133, 300, 0x25ab).poke(22, 300, 0x8000).poke(1010, 300, 0)
		.gp0(0xe1003491, 0xe2008061).area(13, 22, 17, 25).gp0(0x64808080, at(10, 20), 0x4b3e0102, at(8, 6)).peek([13, 22], [14, 22], [13, 24]),
		[0x25ab, 0x6b5a, 0x8000]],
	['a raw textured rectangle writes its texels unchanged in every texture mode, and sets bit 15 when asked', s => {
		s.poke(187, 495, 0xa512).poke(187, 493, 0x3612).poke(133, 300, 0x25ab).poke(22, 300, 0x8000).poke(1010, 300, 0)
			.poke(5, 300, 0x1234).poke(2, 300, 0x4321).gp0(0xe2008061).area(13, 22, 17, 25);
		// 8-bit, 4-bit and 16-bit texels, then 8-bit with the mask bit set.
		for (const [mode, mask] of [[0x3491, 0], [0x3411, 0], [0x3511, 0], [0x3491, 1]]) {
			s.fill(208, 208, 208, 0, 16, 32, 16).gp0(0xe1000000 | mode, 0xe6000000 | mask, 0x65000000, at(10, 20), 0x4b3e0102, at(8, 6))
				.peek([13, 22], [14, 22], [13, 24], [17, 25]);
		}
	}, [0x25ab, 0x6b5a, 0x8000, 0x7795, 0x6f5b, 0x5d45, 0x9d67, 0x8d6a, 0x2f92, 0x096b, 0x0e4e, 0x558b, 0xa5ab, 0x6b5a, 0x8000, 0xf795]],
	['a textured dot reads a preceding indexed sprite and replaces its source for the next sprite', s => s
		.area(0, 0, 767, 63).poke(0, 0, 0x1111).poke(1, 0, 0x1111).poke(1, 300, 0x2222).poke(2, 300, 0x3333)
		.gp0(0xe1000400, 0x65000000, at(512, 8), 0x4b000000, at(8, 1),
			0xe1000508, 0x6d000000, at(0, 0), 0x0800,
			0xe1000400, 0x65000000, at(640, 8), 0x4b000000, at(8, 1))
		.peek([0, 0], ...row(8, 512, 640, 643, 644, 647)),
		[0x2222, 0x2222, 0x3333, 0x3333, 0x2222, 0x2222]],
	['clipping to a single texel still flips both axes and applies the window, wrapped palette and STP', s => s
		.poke(187, 495, 0xa512).poke(133, 300, 0x8007).poke(13, 22, 9)
		.area(13, 22, 13, 22).gp0(0xe1003491, 0xe2008061, 0x66000040, at(10, 20), 0x4b3e0102, at(8, 6),
			0xe6000002, 0x68ffffff, at(13, 22)).peek([13, 22]),
		[0x8006]],
	['a mirrored direct sprite reads its original row through a wrap, a partial run and a repeated window', s => s
		.lua('for x = 0, 10 do poke(x, 32, x + 1) end').lua('for x = 992, 1007 do poke(x, 32, x - 900) end')
		.poke(33, 32, 0x55).area(0, 0, 1023, 63)
		// With U bit 4 forced low, U=74..44 on page 15 reads X=10..0, 1007..992, 1007..1004.
		.gp0(0xe100150f, 0xe2000002, 0x65000000, at(2, 32), 0x204a, at(31, 1))
		.peek(...row(32, 1, 2, 9, 10, 12, 13, 28, 29, 32, 33)),
		[2, 11, 4, 3, 1, 107, 92, 107, 104, 0x55]],
	['short direct sprites at opposite row ends preserve alignment, STP and masks in both directions', s => s
		.fill(8, 0, 0, 0, 0, 16, 2).fill(8, 0, 0, 1008, 511, 16, 1)
		.poke(1021, 511, 0x8002).poke(1022, 511, 0).poke(1023, 511, 0x8004).poke(1, 1, 0x8010)
		.area(0, 0, 1023, 511).gp0(0xe100053f, 0x67808080, at(0, 0), 0xff3d, at(3, 1),
			0xe1000520, 0x66000040, at(1021, 511), 0, at(3, 1),
			0xe1001520, 0xe6000003, 0x67808080, at(0, 1), 2, at(3, 1))
		.peek(...row(0, 0, 1, 2, 3), ...row(511, 1020, 1021, 1022, 1023), ...row(1, 0, 1, 2, 3)),
		[0x8003, 1, 0x8005, 1, 1, 0x8003, 0, 0x8006, 0x8006, 0x8010, 0x8004, 1]],
	['a reversed direct field uses the latched source pitch for every E2 row, including repeated rows', s => s
		.poke(2, 1, 1).poke(2, 3, 3).poke(2, 5, 5).poke(2, 7, 7).poke(2, 17, 17).poke(2, 19, 19)
		.poke(0, 5, 0x105).poke(0, 7, 0x107).poke(3, 19, 0x333).lua('idle()')
		// X and Y decrease from (2,20). Bit 3 of V is cleared after stepping by -2.
		.gp1(0x08000024).area(0, 0, 31, 31).gp0(0xe1003500, 0xe2000020, 0x65000000, at(0, 4), 0x1402, at(3, 16))
		.peek([0, 5], [0, 7], [0, 9], [0, 11], [0, 13], [0, 15], [0, 17], [0, 19], [2, 17], [2, 19], [3, 19]),
		[19, 17, 7, 5, 3, 1, 7, 5, 0x107, 0x105, 0x333]],
	['partial final blocks blend each word once, for solid and mirrored direct sprites', s => s
		.fill(8, 0, 0, 1008, 510, 16, 2).poke(1018, 511, 0x8008)
		.lua('for x = 0, 12 do poke(x, 0, 0x8002 + x) end')
		.area(0, 0, 1023, 511).gp0(0xe1000420, 0xe6000002, 0x62000010, at(1011, 511), at(13, 1),
			0xe1001520, 0x67808080, at(1011, 510), 12, at(13, 1))
		.peek(...row(511, 1010, 1011, 1016, 1017, 1018, 1019, 1023), ...row(510, 1010, 1011, 1016, 1017, 1018, 1019, 1023)),
		[1, 3, 3, 3, 0x8008, 3, 3, 1, 0x800f, 0x800a, 0x8009, 0x8008, 0x8007, 0x8003]],
	['a wide direct sprite repeats its texture through both VRAM edges without touching the next word', s => s
		.fill(8, 0, 0, 1008, 511, 16, 1)
		.poke(967, 200, 1).poke(968, 200, 2).poke(1023, 200, 3).poke(0, 200, 4)
		.poke(191, 200, 5).poke(960, 200, 6).poke(965, 200, 7)
		.area(0, 0, 1023, 511).gp0(0xe100050f,
			0x65000000, at(0, 0), 0xc807, at(1023, 1), 0x65000000, at(0, 511), 0xc807, at(1023, 1))
		.peek(...row(0, 0, 1, 56, 57, 248, 249), ...row(511, 0, 256, 512, 768, 1022, 1023)),
		[1, 2, 3, 4, 5, 6, 1, 1, 1, 1, 7, 1]],
	['a mirrored 8-bit sprite follows both axes of a non-contiguous texture window across tiles', s => s
		.lua('for i = 1, 10 do poke(i, 300, i) end')
		.poke(268, 17, 0x0102).poke(263, 17, 0x0304).poke(260, 17, 0x0405).poke(367, 17, 0x0607)
		.poke(268, 7, 0x0808).poke(268, 0, 0x0909).poke(268, 247, 0x0a0a)
		// U counts down from 17 with bit 3 set and bit 5 clear. V counts down with bit 3 clear.
		.area(0, 0, 63, 31).gp0(0xe1003484, 0xe2000425, 0x64808080, at(0, 0), 0x4b001111, at(26, 19))
		.peek(...row(0, 0, 1, 2, 3, 9, 10, 17, 18, 19), [0, 2], [0, 10], [0, 17], [0, 18]),
		[1, 2, 3, 4, 5, 3, 5, 6, 7, 8, 8, 9, 10]],
	['a 4-bit sprite blends partial and full tiles up to the last VRAM word and respects both masks', s => s
		.fill(8, 0, 0, 992, 511, 32, 1).poke(1003, 511, 0x8010)
		.poke(67, 120, 0x1000).poke(68, 120, 0x4321).poke(71, 120, 0x5000).poke(72, 120, 0x4321).poke(73, 120, 0x0600)
		.poke(1, 300, 0x8002).poke(2, 300, 0).poke(3, 300, 0x8003).poke(4, 300, 4).poke(5, 300, 5).poke(6, 300, 0x8006)
		.area(0, 0, 1023, 511).gp0(0xe1000421, 0xe6000002, 0x67808080, at(1000, 511), 0x4b00780f, at(24, 1))
		.peek(...row(511, 999, 1000, 1001, 1002, 1003, 1004, 1016, 1017, 1023)),
		[1, 0x8003, 0x8003, 1, 0x8010, 4, 5, 0x8003, 0x8007]],
	['lighting a 4-bit palette to black preserves the original zero and STP through both partial blocks', s => s
		.fill(8, 16, 24, 0, 40, 16, 1).poke(4, 40, 0x9234)
		.poke(64, 32, 0x3210).poke(65, 32, 0x0123).poke(66, 32, 0x3210)
		.poke(0, 300, 0).poke(1, 300, 0x001f).poke(2, 300, 0x83e0).poke(3, 300, 0x8000)
		.area(0, 0, 15, 63).gp0(0xe1000421, 0xe6000002, 0x66000000, at(0, 40), 0x4b002001, at(10, 1))
		.peek(...row(40, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10)),
		[0, 0x8c41, 0x8c41, 0x8c41, 0x9234, 0, 0x0c41, 0x0c41, 0, 0x8c41, 0x0c41]],
	['an 8-bit sprite retains the palette it overwrites before row 512, with E6 and transparent lanes', s => s
		.gp1(0x09000001).fill(8, 0, 0, 0, 512, 16, 1)
		.lua('for i = 0, 7 do poke(i, 511, i) end').poke(2, 511, 0x8002).poke(3, 512, 0x8700)
		.poke(64, 15, 0x0201).poke(65, 15, 0x0403).poke(66, 15, 0x0605).poke(67, 15, 0x0007)
		.poke(64, 16, 0x0700).poke(65, 16, 0x0506).poke(66, 16, 0x0304).poke(67, 16, 0x0102)
		.area(0, 511, 15, 512).gp0(0xe1000481, 0xe6000002, 0x65000000, at(0, 511), 0x7fc00f00, at(8, 2))
		.peek(...row(511, 0, 1, 2, 3, 4, 5, 6, 7), ...row(512, 0, 1, 2, 3, 4, 5, 6, 7)),
		[1, 0x8002, 0x8002, 4, 5, 6, 7, 7, 1, 7, 6, 0x8700, 4, 3, 0x8002, 1]],
	['an interlaced 8-bit sprite steps over the tile boundary in both directions before applying E2', s => s
		.fill(0, 0, 0, 0, 40, 16, 8).fill(0, 0, 0, 1008, 40, 16, 8)
		.poke(64, 5, 0x8181).poke(64, 7, 0x8282).poke(64, 17, 0x8383).poke(64, 19, 0x8484)
		.poke(129, 300, 1).poke(130, 300, 2).poke(131, 300, 3).poke(132, 300, 4).lua('idle()')
		// Odd lines sample V=13,15,17,19 or the reverse. E2 clears V bit 3.
		.gp1(0x08000024).area(0, 0, 1023, 63).gp0(0xe1000081, 0xe2000020, 0x65000000, at(0, 40), 0x4b000c00, at(3, 8),
			0xe1002081, 0x65000000, at(1021, 40), 0x4b001400, at(3, 8))
		.peek([0, 40], [0, 41], [0, 43], [0, 45], [0, 47], [1021, 41], [1021, 43], [1021, 44], [1021, 45], [1021, 47]),
		[0, 1, 2, 3, 4, 4, 3, 0, 2, 1]],
	['a full-width sprite keeps its texel centres through four page wraps in both directions', s => s
		.poke(159, 256, 0x1234).poke(160, 256, 0x2345).poke(191, 256, 0x3456).poke(960, 256, 0x4567)
		.poke(187, 256, 0x5678).poke(987, 256, 0x6789).poke(986, 256, 0x789a)
		.area(0, 0, 1023, 31).gp0(0xe100051f, 0x65000000, at(0, 0), 253, at(1023, 8))
		.gp0(0xe100151f, 0x65000000, at(0, 8), 253, at(1023, 8))
		.peek(...row(0, 738, 739, 770, 771, 1022), ...row(8, 738, 739, 1022)),
		[0x1234, 0x2345, 0x3456, 0x4567, 0x5678, 0x6789, 0x789a, 0x3456]],
	['non-contiguous window bits and zero gain preserve texel transparency, not the modulated colour', s => s
		.fill(32, 64, 96, 0, 0, 16, 2).poke(0, 256, 0).poke(1, 256, 1).poke(2, 256, 0x8001).poke(3, 256, 0x8000)
		// Clear U bits 3 and 5, so both sprites fetch texels 0 through 3.
		.area(0, 0, 15, 1).gp0(0xe1000510, 0xe2000005, 0x64808080, at(0, 0), 40, at(4, 1), 0x64000000, at(0, 1), 40, at(4, 1))
		.peek(...row(0, 0, 1, 2, 3), ...row(1, 0, 1, 2, 3)),
		[0x3104, 1, 0x8001, 0x8000, 0x3104, 0, 0x8000, 0x8000]],
	['the drawing offset moves a position; the settings read back through the status query', s => s
		.fill(0, 0, 0, 0, 16, 32, 16).gp0(0xe1000400, 0xe2f08061, 0xe3f8580d, 0xe4f86411, 0xe5ffeffe, 0xe6ffff03, 0x68ffffff, at(16, 27)).peek([14, 24]).status(0x1800)
		.gp1(0x10000002).read('*gp0').gp1(0x10000003).read('*gp0').gp1(0x10000004).read('*gp0').gp1(0x10000005).read('*gp0')
		.gp1(0x10000007).read('*gp0').gp1(0x10000008).read('*gp0'),
		[0xffff, 0x1800, 0x00008061, 0x0008580d, 0x00086411, 0x003feffe, 2, 0]],
	['commands without a function are skipped', s => s
		.fill(0, 0, 0, 0, 0, 16, 16).gp0(0xe1000400).area(0, 0, 63, 31).gp0(0x00ffffff, 0x01ffffff, 0x03ffffff, 0x04ffffff, 0x1effffff, 0xe0ffffff, 0xe7ffffff, 0xffffffff, 0x68ffffff, at(3, 3))
		.peek([3, 3]),
		[0x7fff]],
]);

check('texture sources between primitives', [
	['a 4-bit texel sees uploads, fills, drawn pixels, copies and palette changes', s => {
		s.area(0, 0, 511, 255).gp0(0xe1000402)
			.poke(1, 96, 0x1111).poke(2, 96, 0x2222).poke(3, 96, 0x3333)
			.poke(132, 16, 1).poke(440, 0, 1);
		// U=16, V=16 selects word (132,16). The CLUT starts at (0,96).
		const sample = (x: number) => s.gp0(0x6d000000, at(x, 0), 0x18001010);
		sample(0).poke(132, 16, 2);
		sample(1).fill(24, 0, 0, 128, 16, 16, 1);
		sample(2).gp0(0x40000008, at(132, 16), at(133, 16));
		sample(3).gp0(0x68000010, at(132, 16));
		sample(4).gp0(0x20000018, at(132, 16), at(136, 16), at(132, 20));
		sample(5).gp0(0x80000000, at(440, 0), at(132, 16), at(1, 1));
		sample(6).poke(1, 96, 0x4444);
		sample(7).peek(...row(0, 0, 1, 2, 3, 4, 5, 6, 7));
	}, [0x1111, 0x2222, 0x3333, 0x1111, 0x2222, 0x3333, 0x1111, 0x4444]],
	['masked upload and copy refresh cached 4-bit texels without replacing protected words', s => {
		s.area(0, 0, 511, 255).gp0(0xe1000402).fill(0, 0, 0, 128, 16, 32, 1)
			.poke(1, 96, 0x1111).poke(2, 96, 0x2222).poke(3, 96, 0x3333)
			.poke(132, 16, 1).poke(136, 16, 0x8002).poke(148, 16, 0x8001);
		const sample = (x: number, u: number) => s.gp0(0x6d000000, at(x, 0), 0x18001000 | u);
		sample(0, 16).gp0(0xe6000003, 0xa0000000, at(132, 16), at(9, 1),
			0x00030003, 0x00030003, 0x00030003, 0x00030003, 0xffff0003, 0xe6000000);
		sample(1, 16);
		sample(2, 32);
		sample(3, 48).gp0(0xe6000002, 0x80000000, at(132, 16), at(144, 16), at(9, 1), 0xe6000000);
		sample(4, 64);
		sample(5, 80);
		sample(6, 96).peek(...row(0, 0, 1, 2, 3, 4, 5, 6), [141, 16]);
	}, [0x1111, 0x3333, 0x2222, 0x3333, 0x3333, 0x1111, 0x3333, 0]],
	['8-bit pages on both sides of the X seam share a slice, independently of the wrapping CLUT', s => s
		.gp1(0x09000001).area(0, 0, 511, 255)
		.poke(0, 785, 0x1211).poke(1, 80, 0x1111).poke(2, 80, 0x2222)
		// Both pairs at U=0 in page 0 and U=128 in page 15 read X=0, Y=785.
		.gp0(0xe1000c90, 0x65000000, at(300, 0), 0x143f1100, at(2, 1),
			0xe1000c9f, 0x65000000, at(302, 0), 0x143f1180, at(2, 1),
			0xa0000000, at(1023, 785), at(2, 1), 0x11121211,
			0x65000000, at(304, 0), 0x143f1180, at(2, 1),
			0xe1000c90, 0x65000000, at(306, 0), 0x143f1100, at(2, 1))
		.poke(2, 80, 0x3333).gp0(0x6d000000, at(308, 0), 0x143f1100)
		.peek(...row(0, 300, 301, 302, 303, 304, 305, 306, 307, 308)),
		[0x1111, 0x2222, 0x1111, 0x2222, 0x2222, 0x1111, 0x2222, 0x1111, 0x3333]],
	['wrapped window cells and a wrapping palette independently see writes between sprites', s => {
		s.area(0, 0, 319, 255).gp0(0xe100048f, 0xe2024094, 0x60000000, at(0, 0), at(320, 256))
			.poke(47, 255, 0x1211).poke(0, 255, 0x1413).poke(47, 32, 0x1413).poke(0, 32, 0x1211)
			.poke(1, 80, 0x1111).poke(2, 80, 0x2222).poke(3, 80, 0x3333).poke(4, 80, 0x4444);
		// E2 maps U=254..257 to 222,223,128,129 on page 15, and V=255,0 to 255,32.
		// Indices 17..20 in the palette at (1008,80) reach X=1..4.
		const sample = (x: number) => s.gp0(0x65000000, at(x, 0), 0x143ffffe, at(4, 2));
		sample(300).gp0(0x68204090, at(47, 255), 0x68280098, at(0, 32));
		sample(304).gp0(0x680000f8, at(3, 80));
		sample(308).peek(...row(0, 300, 301, 302, 304, 305, 306, 310), ...row(1, 302, 303, 306, 307, 308, 310));
	}, [0x1111, 0x2222, 0x3333, 0x2222, 0x1111, 0x3333, 31, 0x1111, 0x2222, 0x3333, 0x4444, 31, 31]],
	['a primitive sees its original texture and palette even as it overwrites them', s => s
		.area(0, 0, 255, 127).gp0(0xe1000400)
		.poke(1, 64, 0x1111).poke(2, 64, 0x2222).poke(3, 64, 0x3333).poke(4, 64, 0x4444)
		.poke(0, 16, 0x4321).gp0(0x65000000, at(0, 16), 0x10001000, at(4, 1))
		.peek(...row(16, 0, 1, 2, 3))
		.poke(0, 16, 0x1112).gp0(0x65000000, at(1, 64), 0x10001000, at(2, 1), 0x6d000000, at(8, 64), 0x10001001)
		.peek(...row(64, 1, 2, 8))
		.poke(0, 32, 0x1234).poke(1, 32, 0x2345).poke(2, 32, 0x3456).poke(3, 32, 0x4567)
		.gp0(0xe1000500, 0x65000000, at(1, 32), 0x2000, at(4, 1)).peek(...row(32, 1, 2, 3, 4)),
		[0x1111, 0x2222, 0x3333, 0x4444, 0x2222, 0x1111, 0x2222, 0x1234, 0x2345, 0x3456, 0x4567]],
]);

// The same source colour over two different backgrounds and over a masked
// copy of the first background. With mask checking off, bit 15 is not colour.
const blend = (s: Stream, selection: number) => s.poke(8, 8, 0x7445).poke(13, 8, 0x87ff).poke(16, 8, 0xf445)
	.gp0(0xe1000400 | selection << 5, 0x62383818, at(8, 8), at(9, 1)).peek([8, 8], [13, 8], [16, 8]);
/** A 1 x 1 rectangle with a raw 16-bit texel, over 7445H. */
const texel = (s: Stream, word: number, command: number, setMask = 0) => s.gp0(0xe6000000).poke(8, 8, 0x7445).poke(0, 64, word).gp0(0xe6000000 | setMask, command << 24, at(8, 8), 64 << 8).peek([8, 8]);

check('blending and mask bits', [
	['overlapping opaque and STP texels keep command order with every blend and mask selection', s => {
		s.area(0, 0, 63, 31).fill(96, 0, 0, 32, 8, 16, 4)
			.poke(0, 64, 0x8007).poke(1, 64, 0x0013).poke(2, 64, 0x8007);
		for (let mode = 0; mode < 4; ++mode) {
			s.gp0(0xe1000500 | mode << 5);
			for (let mask = 0; mask < 4; ++mask) {
				const xy = at(32 + mask * 2, 8 + mode);
				// Blend then overwrite in the left pixel, overwrite then blend in the right.
				s.gp0(0xe6000000 | mask, 0x67000000, xy, 0x4000, at(2, 1),
					0x67000000, xy, 0x4001, at(2, 1));
			}
		}
		for (let y = 8; y < 12; ++y) s.peek(...row(y, 32, 33, 34, 35, 36, 37, 38, 39));
	}, [
		0x0013, 0x800d, 0x8013, 0x800d, 0x8009, 0x800d, 0x8009, 0x8013,
		0x0013, 0x801a, 0x8013, 0x801a, 0x8013, 0x801a, 0x8013, 0x8013,
		0x0013, 0x800c, 0x8013, 0x800c, 0x8005, 0x800c, 0x8005, 0x8013,
		0x0013, 0x8014, 0x8013, 0x8014, 0x800d, 0x8014, 0x800d, 0x8013,
	]],
	['odd five-bit sums round down before the next blend', s => s
		.area(0, 0, 63, 31).gp0(0xe1000400).poke(8, 8, 8).poke(9, 8, 8)
		.gp0(0x620000c8, at(8, 8), at(2, 1), 0x6a000090, at(9, 8)).peek([8, 8], [9, 8]),
		[16, 17]],
	['the four blending selections', s => { s.area(0, 0, 63, 31); for (let selection = 0; selection < 4; selection++) blend(s, selection); },
		[0x4884, 0x1271, 0x4884, 0x7d28, 0x23ff, 0x7d28, 0x5802, 0x031c, 0x5802, 0x7865, 0x0bff, 0x7865]],
	['a texel is blended only where its bit 15 is set, and 0000H is not drawn', s => {
		s.area(0, 0, 63, 31).gp0(0xe1000500);
		texel(s, 0x8000, 0x6f); texel(s, 0x8000, 0x6d); texel(s, 0x1ce3, 0x6f); texel(s, 0x9ce3, 0x6d); texel(s, 0x9ce3, 0x6f);
		texel(s, 0x0000, 0x6f, 1); texel(s, 0x1ce3, 0x6f, 1);
	}, [0xb822, 0x8000, 0x1ce3, 0x9ce3, 0xc884, 0x7445, 0x9ce3]],
	['one raw textured row mixes transparent, opaque, blended and protected pixels', s => {
		s.area(0, 0, 63, 31).gp0(0xe1000500).fill(40, 16, 232, 0, 8, 32, 1).poke(11, 8, 0x8585);
		[0x0000, 0x8000, 0x1ce3, 0xffff, 0x9ce3, 0x001f, 0x83e0, 0xfc00, 0x9ce3].forEach((word, x) => s.poke(x, 64, word));
		s.gp0(0xe6000002, 0x67000000, at(8, 8), 64 << 8, at(9, 1)).peek(...row(8, 8, 9, 10, 11, 12, 13, 14, 15, 16));
	}, [0x7445, 0xb822, 0x1ce3, 0x8585, 0xc884, 0x001f, 0xba02, 0xf822, 0xc884]],
	['quarter-add discards the low bits of each modulated channel independently through a mirrored sprite', s => {
		s.area(0, 0, 63, 31).fill(8, 16, 24, 0, 8, 32, 1).poke(12, 8, 0x9234).poke(17, 8, 0x7bde);
		[0x8c60, 0xffff, 0x7fff, 0, 0xffff, 0xfc00, 0x83e0, 0x801f, 0x8c60, 0xffff, 0x1042].forEach((word, i) => s.poke(10 - i, 64, word));
		s.gp0(0xe1001560, 0xe6000003, 0x664080ff, at(8, 8), 0x400a, at(11, 1)).peek(...row(8, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19));
	}, [0x8c41, 0x9928, 0xbfff, 0x0c41, 0x9234, 0x9841, 0x8d21, 0x8c48, 0x8c41, 0xffff, 0x8843, 0x0c41]],
	['check mask protects a pixel with bit 15 set; set mask sets bit 15 in what is written', s => s
		.area(0, 0, 63, 31).gp0(0xe1000400).poke(8, 8, 0xf445).poke(9, 8, 0x7445)
		.gp0(0xe6000002, 0x68383818, at(8, 8), 0x68383818, at(9, 8)).peek([8, 8], [9, 8]).gp0(0xe6000001, 0x68383818, at(9, 8)).peek([9, 8]),
		[0xf445, 0x1ce3, 0x9ce3]],
]);

check('fill, upload, readback and copy', [
	['fill rounds X and the width to 16, wraps at both edges and ignores the mask bits', s => s
		.poke(1007, 0, 0x1111).poke(16, 0, 0x2222).poke(0, 3, 0x3333).poke(1008, 510, 0x4444).poke(5, 1, 0xffff)
		.gp0(0xe6000002, 0x024964f1, 0x03ff03ff, 0x00040011).peek([1008, 511], [1023, 0], [5, 1], [15, 2], [1007, 0], [16, 0], [0, 3], [1008, 510]),
		[0x259e, 0x259e, 0x259e, 0x259e, 0x1111, 0x2222, 0x3333, 0x4444]],
	['a copy across two fills preserves the uploaded rows between and after them', s => s
		.fill(248, 0, 0, 16, 417, 16, 5).poke(19, 422, 0x9234)
		.fill(0, 248, 0, 16, 423, 16, 2).poke(19, 425, 0x4567)
		.gp0(0x80000000, at(19, 421), at(130, 20), at(1, 5))
		.peek([130, 20], [130, 21], [130, 22], [130, 23], [130, 24]),
		[0x001f, 0x9234, 0x03e0, 0x03e0, 0x4567]],
	['an upload wraps at both edges and follows the mask bits', s => {
		const before = [0x001f, 0x03e0, 0x8001, 0x1111, 0x2222, 0x8333, 0x4444, 0x8555, 0x6666];
		const points = [...row(511, 1022, 1023, 0), ...row(0, 1022, 1023, 0), ...row(1, 1022, 1023, 0)];
		points.forEach(([x, y], index) => s.poke(x, y, before[index]));
		s.gp0(0xe6000003, 0xbf123456, 0x01ff03fe, 0x00030003, 0xe1800000, 0x5abc5def, 0x00008000, 0xa0007c00, 0xe1001234).peek(...points);
	}, [0x8000, 0xe180, 0x8001, 0xdabc, 0x8000, 0x8333, 0xfc00, 0x8555, 0x9234]],
	['odd upload rows consume every halfword across both VRAM seams and protected pixels', s => s
		.gp1(0x09000001).fill(0, 0, 0, 1008, 1023, 32, 3)
		.poke(1022, 1023, 0x8abc).poke(0, 0, 0x8bcd).poke(9, 1, 0x8cde).poke(10, 1, 0x1234)
		.gp0(0xe6000003, 0xa0000000, at(1015, 1023), at(19, 3))
		.lua('for i = 0, 28 do *gp0 = (0x100 + 2*i) | ((0x101 + 2*i) << 16) end')
		.peek(...row(1023, 1015, 1022, 1023, 0, 9), ...row(0, 1015, 1023, 0, 1, 9), ...row(1, 1015, 0, 8, 9, 10)),
		[0x8100, 0x8abc, 0x8108, 0x8109, 0x8112, 0x8113, 0x811b, 0x8bcd, 0x811d, 0x8125, 0x8126, 0x812f, 0x8137, 0x8cde, 0x1234]],
	['ending a masked upload mid-row leaves the remaining destinations untouched', s => s
		.fill(0, 0, 0, 32, 100, 32, 2).poke(36, 100, 0x8abc)
		.gp0(0xe6000003, 0xa0000000, at(33, 100), at(9, 2))
		.lua('for i = 0, 6 do *gp0 = (1 + 2*i) | ((2 + 2*i) << 16) end')
		.gp1(0x01000000).peek(...row(100, 33, 36, 40, 41), ...row(101, 33, 37, 38, 41)),
		[0x8001, 0x8abc, 0x8008, 0x8009, 0x800a, 0x800e, 0, 0]],
	['a readback returns two pixels per word, and its last word again afterwards', s => {
		[0x0011, 0x8022, 0x0033].forEach((word, index) => s.poke((1023 + index) & 1023, 511, word));
		[0x0044, 0x8055, 0x0066].forEach((word, index) => s.poke((1023 + index) & 1023, 0, word));
		[0x0077, 0x8088, 0x0099].forEach((word, index) => s.poke((1023 + index) & 1023, 1, word));
		s.poke(2, 1, 0xface).gp0(0xd9abcdef, 0x03ff03ff, 0x00030003).lua('ready()');
		for (let word = 0; word < 5; word++) s.read('*gp0').status(0x08000000);
		s.read('*gp0');
	}, [0x80220011, 0x08000000, 0x00440033, 0x08000000, 0x00668055, 0x08000000, 0x80880077, 0x08000000, 0xface0099, 0, 0xface0099]],
	['the extra halfword wraps X on the latched line, not at the start of the next row', s => s
		.gp1(0x09000001).poke(0, 0, 0x7411).poke(0, 511, 0x2511)
		.poke(1023, 1023, 0x69ac).poke(0, 1023, 0xbeef)
		.gp0(0xc0000000, at(1023, 1023), at(1, 1)).lua('ready()').gp1(0x09000000)
		.read('*gp0').status(0x08000000).read('*gp0'),
		[0xbeef69ac, 0, 0xbeef69ac]],
	['an odd transfer spanning the physical line reads its last pair at the X seam', s => s
		.poke(1023, 75, 0x5678).poke(0, 75, 0x1234)
		.gp0(0xc0000000, at(1, 75), at(1023, 1)).lua('ready()')
		.lua('for i = 1, 511 do local word = *gp0 end').read('*gp0').status(0x08000000),
		[0x12345678, 0]],
	// The first 16 FIFO slots end inside the Gouraud quad. NOP, IRQ and
	// readback opcodes also occur as colours, a position and image data.
	['a DMA stream keeps the quad across a FIFO wrap and holds the last draw until GPUREAD completes', s => s
		.gp1(0x04000002)
		.lua(`data commands: word[35] = {
	0x02000000, 0, 0x00800200, 0x1f000000, 0xe3000000, 0xe400fc3f, 0xe1000000, 0xe6000000,
	0x04abcdef, 0xe5000000,
	0x380000f8, 0x00070004, 0xc00000f8, 0x00070008, 0xe70000f8, 0x000a0004, 0x040000f8, 0x000a0008,
	0xbf000000, 0x000b000e, 0x00010004, 0x50005000, 0x1f000000,
	0x5800f800, 0x000a0009, 0xa000f800, 0x000a000b, 0xe700f800, 0x000a000d, 0x50005000,
	0xdf000000, 0x000b000e, 0x00010004, 0x680000f8, 0x000b000f
}
local dma<const>: *word = 0x0800000c
dma[0] = commands dma[2] = 35 dma[3] = 1 dma[5] = 1
while (dma[4] & 2) == 0 do end
ready()`)
		.read('dma[0] - commands').read('dma[2]').read('*gp0').read('*gp0')
		.peek([4, 7], [7, 9], [8, 9], [9, 10], [12, 10], [15, 11]),
		[140, 0, 0x50005000, 0x1f000000, 31, 31, 0, 0x03e0, 0x03e0, 31]],
	['the second DMA block waits until the GPU has come to the end of the first one', s => s
		.area(0, 0, 511, 255).gp1(0x04000002)
		.lua(`bss commands: word[384]
local list<const>: *word = commands
for index = 0, 127 do
	list[index*3], list[index*3 + 1], list[index*3 + 2] = 0x60000000 | (index << 3), 0, 0x00100010
end
local dma<const>: *word = 0x0800000c
idle()
-- The first block takes less time than there is left up to the next event of the display.
*irq_ack = 4
while (*irq_flags & 4) == 0 do end
dma[0] = commands dma[2] = 384 dma[3] = 1 dma[5] = 1`)
		.read('dma[2]').status(0x14000000).read('dma[4]')
		.lua('while (dma[4] & 2) == 0 do end').read('dma[2]').status(0x14000000)
		.lua('idle()').status(0x14000000).peek([0, 0], [15, 15]),
		[128, 0, 1, 0, 0, 0x14000000, 0x1f, 0x1f]],
	['DMA reads 81 pixels in 41 words before the queued fill can overwrite them', s => s
		.lua(`bss received: word[42]
local dst<const>: *word = received
local dma<const>: *word = 0x0800000c`)
		.poke(105, 72, 0xdeed)
		.gp0(0xa0000000, at(96, 64), at(9, 9))
		.lua('for i = 0, 40 do *gp0 = (0x100 + 2*i) | ((0x101 + 2*i) << 16) end')
		.gp0(0xc0000000, at(96, 64), at(9, 9)).fill(248, 0, 0, 96, 64, 16, 9)
		.lua('ready()').gp1(0x04000003)
		.lua('dma[1] = received dma[2] = 41 dma[3] = 2 dma[5] = 1 while (dma[4] & 2) == 0 do end')
		.read('dma[1] - received').read('dma[2]').read('dst[0]').read('dst[4]').read('dst[40]').read('dst[41]')
		.read('*gp0').status(0x08000000).peek([96, 64], [104, 72]),
		[164, 0, 0x01010100, 0x01090108, 0xdeed0150, 0, 0xdeed0150, 0, 31, 31]],
	['a status query answers through GPUREAD until readback data is ready', s => s
		.poke(100, 100, 0x001f).poke(101, 100, 0x03e0).poke(102, 100, 0x7c00).poke(103, 100, 0x8108).gp0(0xe2010c62).lua('idle()')
		.gp1(0x1f345672).read('*gp0').gp1(0x10000006).read('*gp0')
		.gp0(0xc0000000, at(100, 100), at(3, 1)).lua('ready()').gp1(0x10000007).read('*gp0').read('*gp0').read('*gp0'),
		[0x00010c62, 0x00010c62, 0x03e0001f, 0x81087c00, 0x81087c00]],
	['a command sent after a readback waits for its last word', s => s
		.poke(100, 100, 0x1234).gp0(0xc0000000, at(100, 100), at(1, 1), 0x1f000000).lua('ready()').status(0x01000000)
		.read('*gp0 & 0xffff').lua('while (*gp1 & 0x01000000) == 0 do end').read('*irq_flags & 0x40')
		// The request is cleared in the GPU and in the interrupt controller separately.
		.gp1(0x02000000).status(0x01000000).read('*irq_flags & 0x40').lua('*irq_ack = 0x40').read('*irq_flags & 0x40'),
		[0, 0x1234, 0x40, 0, 0x40, 0]],
	['drawing in a smaller region keeps the other regions and the words just outside it intact', s => s
		.area(0, 0, 511, 319).poke(64, 256, 0x4567)
		.gp0(0xe1000400, 0x60000008, at(0, 0), at(256, 128),
			0xe6000001, 0x60000800, at(320, 0), at(128, 128),
			0xe6000000, 0x60080000, at(0, 256), at(32, 32),
			0xe6000002, 0x62000010, at(28, 281), at(2, 2))
		.peek([0, 0], [322, 0], [3, 257], [28, 281], [64, 256]), [1, 0x8020, 0x400, 1, 0x4567]],
	['masked uploads, copies and dependent blends observe each other across disjoint drawings', s => {
		s.area(0, 0, 511, 255).gp0(0xa0000000, at(62, 90), at(68, 1), ...Array(34).fill(0),
			0xe1000420, 0x60000010, at(61, 90), at(3, 1),
			0xe6000001, 0x60001800, at(128, 90), at(4, 1),
			0xe6000002, 0xa0000000, at(62, 90), at(68, 1));
		for (let lo = 1; lo <= 68; lo += 2) s.gp0(lo | (lo + 1) << 16);
		s.gp0(0xe6000000, 0x80000000, at(61, 90), at(62, 91), at(70, 1),
			0x62000010, at(63, 91), at(2, 1), 0x60001800, at(84, 91), at(2, 1),
			0x62000018, at(127, 91), at(4, 1), 0x62000008, at(64, 91), at(1, 1))
			.peek(...row(90, 61, 62, 63, 64, 127, 128, 129), ...row(91, 62, 63, 64, 84, 127, 128, 129));
	}, [2, 1, 2, 3, 66, 0x8060, 0x8060, 2, 3, 5, 0x60, 0x44, 0x45, 0x63]],
	['a copy latches its source before writing, even across column 1023', s => s
		.poke(1022, 20, 0x0011).poke(1023, 20, 0x0022).poke(0, 20, 0x0033).poke(1, 20, 0x0044)
		.gp0(0x9f123456, 0x001403fe, 0x001403ff, 0x00010003).peek([1022, 20], [1023, 20], [0, 20], [1, 20]),
		[0x0011, 0x0011, 0x0022, 0x0033]],
	['one copy latches all four corners before writing through both VRAM seams', s => s
		.poke(1022, 511, 1).poke(1023, 511, 2).poke(0, 511, 3)
		.poke(1022, 0, 4).poke(1023, 0, 5).poke(0, 0, 6)
		.gp0(0x80000000, at(1022, 511), at(1023, 511), at(3, 2))
		.peek(...row(511, 1023, 0, 1), ...row(0, 1023, 0, 1)), [1, 2, 3, 4, 5, 6]],
	['each 128-word latch sees earlier writes, including the final one-word latch', s => s
		.fill(0, 0, 0, 0, 20, 272, 1)
		.poke(126, 20, 1).poke(127, 20, 2).poke(128, 20, 3).poke(129, 20, 4)
		.poke(254, 20, 5).poke(255, 20, 6).poke(256, 20, 7)
		.gp0(0x80000000, at(0, 20), at(1, 20), at(257, 1)).peek(...row(20, 127, 128, 129, 130, 255, 256, 257)),
		[1, 2, 2, 4, 5, 6, 6]],
	['a 127-word shift propagates through successive latches after source wrap', s => s
		.poke(901, 20, 1).poke(902, 20, 2).poke(903, 20, 3)
		.poke(3, 20, 4).poke(131, 20, 5).poke(259, 20, 6)
		.gp0(0xe6000001, 0x80000000, at(900, 20), at(3, 20), at(385, 1))
		.peek(...row(20, 131, 257, 258, 259, 384, 385, 386, 387)),
		[0x8001, 0x8004, 0x8005, 0x8002, 0x8004, 0x8005, 0x8006, 0x8003]],
	['a shift longer than one latch repeats at the shift distance', s => s
		.fill(0, 0, 0, 32, 20, 400, 1)
		.poke(32, 20, 1).poke(33, 20, 2).poke(160, 20, 3).poke(161, 20, 4)
		.gp0(0x80000000, at(32, 20), at(161, 20), at(260, 1)).peek(...row(20, 161, 289, 290, 291, 418, 419, 420)),
		[1, 3, 1, 2, 3, 1, 2]],
	['a full-width copy sees the opposite edge only when the earlier latch has written it', s => {
		for (const y of [20, 21]) s.fill(0, 0, 0, 0, y, 1023, 1).poke(0, y, 1).poke(1, y, 2).poke(1023, y, 3);
		s.gp0(0x80000000, at(0, 20), at(1, 20), at(1024, 1),
			0x80000000, at(1, 21), at(0, 21), at(1024, 1))
			.peek(...row(20, 0, 1, 2), ...row(21, 0, 1022, 1023));
	}, [3, 1, 2, 2, 3, 2]],
	['a three-word shift latches across both X seams, then reuses masked output in the next piece', s => s
		.gp0(0xa0000000, at(1017, 73), at(148, 1))
		.lua('for i = 0, 73 do *gp0 = (0x10 + 2*i) | ((0x11 + 2*i) << 16) end')
		.poke(119, 73, 0x8abc).gp0(0xe6000002, 0x80000000, at(1017, 73), at(1020, 73), at(145, 1))
		.peek(...row(73, 1020, 1023, 0, 119, 120, 121, 122, 123, 124, 125, 126, 127, 140)),
		[0x10, 0x13, 0x14, 0x8abc, 0x8c, 0x8d, 0x8abc, 0x8f, 0x8d, 0x8abc, 0x8f, 0x93, 0xa0]],
	['a protected destination feeds the next latch without restarting at X wrap', s => s
		.fill(0, 0, 0, 896, 20, 144, 1)
		.poke(1022, 20, 0x11).poke(1023, 20, 0x22).poke(0, 20, 0x33).poke(2, 20, 0x55)
		.poke(3, 20, 0x66).poke(4, 20, 0x8077).poke(5, 20, 0x88).poke(6, 20, 0x99).poke(7, 20, 0xaa)
		.gp0(0xe6000003, 0x80000000, at(900, 20), at(902, 20), at(132, 1))
		.peek(...row(20, 0, 1, 2, 4, 5, 6, 7, 8, 9)),
		[0x8011, 0x8022, 0x8033, 0x8077, 0x8066, 0x8077, 0x8066, 0x8099, 0x80aa]],
	['a copy one line down repeats its first line, and keeps a word the mask protects', s => {
		for (const y of [511, 0, 1]) for (const x of [1023, 0, 1]) s.poke(x, y, 0);
		s.poke(1023, 510, 0x0011).poke(0, 510, 0x0022).poke(1, 510, 0x0033).poke(0, 511, 0x8055)
			.gp0(0xe6000002, 0x80000000, 0x01fe03ff, 0x01ff03ff, 0x00030003).peek(...row(511, 1023, 0, 1), ...row(0, 1023, 0, 1), ...row(1, 1023, 0, 1));
	}, [0x0011, 0x8055, 0x0033, 0x0011, 0x8055, 0x0033, 0x0011, 0x8055, 0x0033]],
]);

check('control commands', [
	['rectangle timing clips the signed 11-bit origin after adding E5, in both overflow directions', s => s
		.area(0, 0, 1023, 511).gp0(0xe1000400, 0xe5200400)
		// Start at a millisecond boundary. GP0(1Fh) waits for all drawing to finish.
		.lua(`local time_ms<const>: *word = 0x08010228
local function next_ms()
	local before<const> = *time_ms
	while *time_ms == before do end
	return *time_ms
end
local first<const> = next_ms()`)
		// (-1024,-1024) + (-1024,-1024) wraps to (0,0): 231410 GPU ticks, 3.42 ms.
		.gp0(0x60000008, at(0x400, 0x400), at(960, 480), 0x1f000000)
		.lua('while (*irq_flags & 0x40) == 0 do end').read('*time_ms - first')
		.gp1(0x02000000).lua('*irq_ack = 0x40').gp0(0xe5180a01).lua('local second<const> = next_ms()')
		// (1023,1023) + (513,769) wraps to (-512,-256): twice 448 x 224, 1.50 ms.
		.gp0(0x60000010, at(1023, 1023), at(960, 480), 0x60000010, at(1023, 1023), at(960, 480), 0x1f000000)
		.lua('while (*irq_flags & 0x40) == 0 do end').read('*time_ms - second')
		.peek([0, 0], [447, 223], [448, 223], [447, 224], [959, 479]),
		[3, 1, 2, 2, 1, 1, 1]],
	['GPUREAD sees both sides of successive command drains before the next VBlank', s => s
		.area(0, 0, 1023, 7).lua(`
for y = 0, 7 do
	for x = 0, 1023 do
		*gp0 = 0x68000000 | ((y + 1) << 3) | ((x >> 5) << 11) | ((x & 31) << 19)
		*gp0 = x | (y << 16)
	end
end`)
		.peek(...row(0, 0, 127, 128), ...row(3, 511, 512), [1023, 6], ...row(7, 0, 1023)),
		[1, 0x7c61, 0x0081, 0x7de4, 0x0204, 0x7fe7, 8, 0x7fe8]],
	// The first fill holds back the FIFO. An IRQ, twelve draw modes and the next fill
	// occupy all sixteen slots. The stalled readback store resumes at the first
	// free slot and schedules a barrier behind the second fill.
	['a stalled GP0 readback resumes behind queued drawing', s => s
		.fill(0, 0, 0, 0, 0, 512, 128).gp0(0x1f000000, ...Array(12).fill(0xe1000400))
		.fill(248, 0, 0, 0, 0, 128, 128).peek([0, 0])
		.read('*irq_flags & 0x40'),
		[31, 0x40]],
	['GPUSTAT after reset, and the fields GP1 sets', s => s
		.status().gp1(0x08000045).status(0x007f0000).gp1(0x03000000).status(0x00800000).gp1(0x03000001).status(0x00800000)
		.gp1(0x04000001).status(0x62000000).gp1(0x04000002).status(0x62000000).gp1(0x04000003).status(0x62000000).gp1(0x04000000).status(0x62000000),
		[0x14922000, 0x000b0000, 0, 0x00800000, 0x22000000, 0x42000000, 0x60000000, 0]],
	['the drawing mode shows in GPUSTAT; a texture page word replaces only the page bits', s => s
		.gp0(0xe1abdbdf).lua('idle()').status(0x87ff)
		.area(0, 0, 0, 0).gp0(0x24000000, at(0, 0), 0, at(1, 0), 0xe4a2078c, at(0, 1), 0).lua('idle()').status(0x87ff),
		[0x83df, 0x02a2]],
	['GP1(00h) restores the settings and switches the display off, and keeps GPUREAD', s => s
		.gp0(0xe1000fff, 0xe3012345, 0xe4054321, 0xe5001234, 0xe6000003).lua('idle()').gp1(0x08000077).gp1(0x04000002).gp1(0x03000000).gp1(0x10000007)
		.gp1(0x00000000).status().read('*gp0').gp1(0x10000003).read('*gp0').gp1(0x10000004).read('*gp0').gp1(0x10000005).read('*gp0'),
		[0x14922000, 2, 0, 0, 0]],
	['GP1(01h) ends an upload with the pixels received so far', s => s
		.poke(60, 60, 0).poke(61, 60, 0).poke(60, 61, 0).poke(61, 61, 0).gp0(0xa0000000, at(60, 60), at(2, 2), 0x22221111).gp1(0x01000000)
		.peek([60, 60], [61, 60], [60, 61], [61, 61]),
		[0x1111, 0x2222, 0, 0]],
	['GP1(01h) discards a partly received command and stops a readback', s => s
		.poke(60, 60, 0x1234).gp0(0x28ffffff, at(40, 24)).gp1(0x01000000).lua('idle()')
		.gp0(0xc0000000, at(60, 60), at(4, 4)).lua('ready()').gp1(0x01000000).status(0x0c000000).peek([60, 60]),
		[0x04000000, 0x1234]],
]);

sameOnNativeMachine();
