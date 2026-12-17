import test from 'node:test';
import assert from 'node:assert/strict';
import { outcome, sameOnNativeMachine } from '../helpers/machine_program';

// Contract 5, GEO: what XFORM2, SAT2 and OVERLAP2D write to memory and report in
// their registers (docs/book1/geo.md). The cases are the manual's worked examples
// and the rules of its fault tables. A case is a system program and the words it
// returns. Every case runs at O0 and O3 on the TypeScript and on the C++ machine,
// and must agree. Timing is not checked; only the order a program can observe.

const SETUP = `local geo<const>: *word = 0x08000024
local irq_flags<const>: *word = 0x08000000
local irq_ack<const>: *word = 0x08000004
local fault_ack<const>: *word = 0x08010224
local function run(command)
	geo[6] = command
	while (geo[8] & 1) ~= 0 do end
end
`;
// Register word indices: SRC0..2 = 0..2, DST0..1 = 3..4, COUNT 5, CMD 6, CTRL 7, STATUS 8,
// PARAM0..1 = 9..10, STRIDE0..2 = 11..13, PROCESSED 14, FAULT 15.

const fx = (value: number) => Math.round(value * 65536) | 0;
const f32 = new DataView(new ArrayBuffer(4));
/** The bits of a 32-bit float, as the program writes it in a word table. */
const fw = (value: number) => { f32.setFloat32(0, value, true); return f32.getUint32(0, true); };
/** A float read back from its bits; -0 counts as 0. */
const fv = (bits: number) => { f32.setUint32(0, bits >>> 0, true); return f32.getFloat32(0, true) + 0; };
const words = (values: readonly number[]) => values.map(value => `0x${(value >>> 0).toString(16)}`).join(', ');

type Case = readonly [name: string, source: string, values: readonly number[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () =>
		assert.deepEqual(outcome(name, SETUP + source), { values: values.map(value => value | 0) }));
});

/** Words of a program whose results are floats, read back as numbers. */
const checkFloats = (title: string, cases: readonly (readonly [name: string, source: string, values: readonly number[], floats: readonly boolean[]])[]) => test(title, async t => {
	for (const [name, source, values, floats] of cases) await t.test(name, () => {
		const got = outcome(name, SETUP + source);
		assert.ok('values' in got, `the program returns: ${JSON.stringify(got)}`);
		assert.deepEqual(got.values.map((value, index) => floats[index] ? fv(value as number) : value), values.map((value, index) => floats[index] ? value : value | 0));
	});
});

// XFORM2: the square of the manual's worked transformation, with matrix 0 (no change)
// and matrix 1 (moved by (1, 1)).
const SQUARE = `rodata square: word[8] = { ${words([0, 0, fx(4), 0, fx(4), fx(4), 0, fx(4)])} }
rodata matrices: word[12] = { ${words([fx(1), 0, 0, 0, fx(1), 0, fx(1), 0, fx(1), 0, fx(1), fx(1)])} }
local function xform(records, count, vertices, boxes)
	geo[0] = records geo[1] = square geo[2] = matrices geo[3] = vertices geo[4] = boxes geo[5] = count
	geo[11] = 24 geo[12] = 8 geo[13] = 24
	run(0x20)
end
`;

check('XFORM2_BATCH', [
	['the worked example: both vertex lists and their bounding boxes', `${SQUARE}rodata records: word[12] = { 0, 0, 0, 0, 4, 0, 0, 0, 4, 1, 4, 1 }
bss out: word[16]
bss boxes: word[8]
xform(records, 2, out, boxes)
return geo[8], geo[14], geo[15], out[0], out[1], out[4], out[5], out[8], out[9], out[10], out[11], out[12], out[13], out[14], out[15],
	boxes[0], boxes[1], boxes[2], boxes[3], boxes[4], boxes[5], boxes[6], boxes[7]`,
	[2, 2, 0, 0, 0, fx(4), fx(4), fx(1), fx(1), fx(5), fx(1), fx(5), fx(5), fx(1), fx(5),
		0, 0, fx(4), fx(4), fx(1), fx(1), fx(5), fx(5)]],
	['products round towards minus infinity, and results too large are limited, not wrapped', `rodata point: word[4] = { 0xffffffff, 0, 0x7fffffff, 0x80000000 }
rodata halves: word[12] = { 0x8000, 0, 0, 0, 0x8000, 0, 0x20000, 0, 0, 0, 0x20000, 0 }
rodata records: word[12] = { 0, 0, 0, 0, 1, 0xffffffff, 0, 1, 1, 1, 1, 0xffffffff }
bss out: word[4]
geo[0] = records geo[1] = point geo[2] = halves geo[3] = out geo[5] = 2
geo[11] = 24 geo[12] = 8 geo[13] = 24
run(0x20)
return geo[8], out[0], out[1], out[2], out[3]`, [2, 0xffffffff, 0, 0x7fffffff, 0x80000000]],
	['the whole source list is read before output is written, and a later record reads an earlier output', `${SQUARE}bss line: word[4]
rodata records: word[12] = { 0, 0, 0, 1, 2, 0xffffffff, 0, 0, 0, 1, 2, 0xffffffff }
line[0] = 0x10000 line[1] = 0x20000 line[2] = 0x30000 line[3] = 0x40000
geo[0] = records geo[1] = line geo[2] = matrices geo[3] = line geo[5] = 2
geo[11] = 24 geo[12] = 8 geo[13] = 24
run(0x20)
return geo[8], line[0], line[1], line[2], line[3]`, [2, fx(3), fx(4), fx(5), fx(6)]],
	['a record of zero vertices writes nothing, not even its bounding box', `${SQUARE}rodata records: word[6] = { 0, 0, 0, 0, 0, 0 }
bss out: word[2]
bss boxes: word[4]
out[0] = 0x55 boxes[0] = 0x66 boxes[2] = 0x77
xform(records, 1, out, boxes)
return geo[8], geo[14], out[0], boxes[0], boxes[2]`, [2, 1, 0x55, 0x66, 0x77]],
	['COUNT 0 finishes at once', `${SQUARE}geo[5] = 0
geo[6] = 0x20
return geo[8], geo[14], geo[15]`, [2, 0, 0]],
]);

check('XFORM2 faults', [
	['flags not 0: DONE and ERROR, nothing processed; FAULT_ACK keeps DONE', `${SQUARE}rodata records: word[6] = { 1, 0, 0, 0, 4, 0 }
bss out: word[8]
bss boxes: word[4]
out[0] = 0x55
xform(records, 1, out, boxes)
local status, processed, fault = geo[8], geo[14], geo[15]
*fault_ack = 1
return status, processed, fault, out[0], geo[8], geo[14], geo[15]`, [6, 0, 0x00080000, 0x55, 2, 0, 0]],
	['a fault in the second record keeps the first record\'s results and gives its number', `${SQUARE}rodata records: word[12] = { 0, 0, 0, 1, 4, 0xffffffff, 0, 0, 4, 0, 65, 0xffffffff }
bss out: word[16]
xform(records, 2, out, 0)
return geo[8], geo[14], geo[15], out[0], out[7]`, [6, 1, 0x00030001, fx(1), fx(5)]],
	['fault priority: flags before vertex_count before the output range', `${SQUARE}rodata flagged: word[6] = { 1, 0, 0, 0, 65, 0 }
rodata counted: word[6] = { 0, 0, 0, 0, 65, 0 }
rodata into_rom: word[6] = { 0, 0, 0, 0, 4, 0xffffffff }
local function fault(records, destination)
	xform(records, 1, destination, destination)
	local code = geo[15] >> 16
	*fault_ack = 1
	return code
end
bss out: word[8]
return fault(flagged, square), fault(counted, square), fault(into_rom, square), fault(into_rom, out)`, [8, 3, 5, 0]],
	['vertices outside readable memory are SRC_RANGE', `${SQUARE}rodata records: word[6] = { 0, 0, 0, 0, 4, 0xffffffff }
bss out: word[8]
xform(records, 1, out, 0)
local inside = geo[15]
geo[1] = 0x0a000000
run(0x20)
return inside, geo[8], geo[15]`, [0, 6, 0x00040000]],
]);

check('commands, refusal and interrupts', [
	['an unknown command is refused; CMD reads back what was written', `geo[6] = 0x23
return geo[8], geo[15], geo[6]`, [8, 0x8002ffff, 0x23]],
	['after a refusal nothing starts until FAULT_ACK; DONE stays clear', `${SQUARE}rodata records: word[6] = { 0, 0, 0, 0, 4, 0xffffffff }
bss out: word[8]
geo[6] = 0x23
xform(records, 1, out, 0)
local ignored, written = geo[8], out[2]
*fault_ack = 1
local cleared = geo[8]
xform(records, 1, out, 0)
return ignored, written, cleared, geo[8], out[2]`, [8, 0, 0, 2, fx(4)]],
	['CMD written while BUSY stops the command and refuses the new one', `rodata record: word[6] = { 0, 0, 0, 0, 64, 0xffffffff }
rodata identity: word[6] = { 0x10000, 0, 0, 0, 0x10000, 0 }
bss vertices: word[128]
geo[0] = record geo[1] = vertices geo[2] = identity geo[3] = vertices geo[5] = 1000
geo[11] = 0 geo[12] = 0 geo[13] = 0
geo[6] = 0x20
local busy = geo[8]
geo[6] = 0x20
return busy, geo[8], geo[15], geo[14] < 1000 and 1 or 0`, [1, 8, 0x8001ffff, 1]],
	['ABORT stops a running command with ABORTED at the record it reached', `rodata record: word[6] = { 0, 0, 0, 0, 64, 0xffffffff }
rodata identity: word[6] = { 0x10000, 0, 0, 0, 0x10000, 0 }
bss vertices: word[128]
geo[0] = record geo[1] = vertices geo[2] = identity geo[3] = vertices geo[5] = 1000
geo[11] = 0 geo[12] = 0 geo[13] = 0
geo[6] = 0x20
geo[7] = 1
while (geo[8] & 1) ~= 0 do end
return geo[8], geo[15] >> 16, (geo[15] & 0xffff) == geo[14] and 1 or 0, geo[14] < 1000 and 1 or 0`, [6, 1, 1, 1]],
	['completion raises IRQ_GEO_DONE, a fault or refusal IRQ_GEO_ERROR', `${SQUARE}rodata good: word[6] = { 0, 0, 0, 0, 4, 0xffffffff }
rodata bad: word[6] = { 1, 0, 0, 0, 4, 0xffffffff }
bss out: word[8]
*irq_ack = 0x18
xform(good, 1, out, 0)
local done = *irq_flags & 0x18
*irq_ack = 0x18
xform(bad, 1, out, 0)
local failed = *irq_flags & 0x18
*fault_ack = 1
*irq_ack = 0x18
geo[6] = 0x23
local refused = *irq_flags & 0x18
*fault_ack = 1
*irq_ack = 0x18
return done, failed, refused`, [8, 0x10, 0x10]],
]);

// SAT2: the squares of the XFORM2 example, and the drones of the chapter's example.
const SAT = `local function sat(pair, shapes, vertices, result)
	geo[0] = pair geo[1] = shapes geo[2] = vertices geo[3] = result geo[5] = 1
	geo[11] = 20 geo[12] = 16
	run(0x21)
end
local function filled(address)
	local result<const>: *word = address
	for index = 0, 4 do result[index] = 0x55555555 end
end
rodata one_pair: word[5] = { 0, 0, 0, 1, 0 }
`;
const squares = (dx: number, dy: number) => `rodata vertices: word[16] = { ${words([0, 0, 4, 0, 4, 4, 0, 4, dx, dy, 4 + dx, dy, 4 + dx, 4 + dy, dx, 4 + dy].map(fx))} }
rodata shapes: word[8] = { 1, 4, 0, 0, 1, 4, 32, 0 }
`;
const OCTAGON = [4, 0, 12, 0, 16, 4, 16, 12, 12, 16, 4, 16, 0, 12, 0, 4];
const drones = (bx: number) => `rodata vertices: word[32] = { ${words([...OCTAGON, ...OCTAGON.map((value, index) => index % 2 === 0 ? value + bx : value)].map(fx))} }
rodata shapes: word[8] = { 1, 8, 0, 0, 1, 8, 64, 0 }
`;
const satCase = (name: string, vertices: string, result: readonly number[]): Case => [name, `${SAT}${vertices}bss result: word[5]
filled(result)
sat(one_pair, shapes, vertices, result)
return geo[8], geo[14], result[0], result[1], result[2], result[3], result[4]`, [2, 1, ...result]];

check('SAT2_BATCH', [
	satCase('squares overlapping by (1, 1): normal (0, 1), depth 3, edge 0 of A', squares(1, 1), [1, 0, fx(1), fx(3), 0]),
	satCase('squares touching at (4, 0): a hit of depth 0 on edge 1 of A', squares(4, 0), [1, fx(1), 0, 0, 1]),
	satCase('squares apart at (5, 0): five zero words', squares(5, 0), [0, 0, 0, 0, 0]),
	satCase('drones apart', drones(20), [0, 0, 0, 0, 0]),
	satCase('drones touching: normal (1, 0) from A to B, depth 0, edge 2', drones(16), [1, fx(1), 0, 0, 2]),
	satCase('drones overlapping: depth 4', drones(12), [1, fx(1), 0, fx(4), 2]),
	['XFORM2 output feeds SAT2 directly', `${SQUARE}${SAT}rodata records: word[12] = { 0, 0, 0, 0, 4, 0xffffffff, 0, 0, 4, 1, 4, 0xffffffff }
rodata shapes: word[8] = { 1, 4, 0, 0, 1, 4, 32, 0 }
bss world: word[16]
bss result: word[5]
xform(records, 2, world, 0)
sat(one_pair, shapes, world, result)
return result[0], result[1], result[2], result[3], result[4]`, [1, 0, fx(1), fx(3), 0]],
]);

const satFault = (name: string, pair: readonly number[], shapes: readonly number[], vertices: string, code: number): Case => [name, `${SAT}${vertices}rodata faulty_pair: word[5] = { ${words(pair)} }
rodata faulty_shapes: word[8] = { ${words(shapes)} }
bss result: word[5]
filled(result)
sat(faulty_pair, faulty_shapes, vertices, result)
return geo[8], geo[15], result[0]`, [6, code << 16, 0x55555555]];
const PAIR = [0, 0, 0, 1, 0], SHAPES = [1, 4, 0, 0, 1, 4, 32, 0];

check('SAT2 faults write no result', [
	satFault('pair flags not 0', [1, 0, 0, 1, 0], SHAPES, squares(1, 1), 8),
	satFault('flags2 not 0', [0, 0, 0, 1, 1], SHAPES, squares(1, 1), 8),
	satFault('descriptor flags not 1', PAIR, [0, 4, 0, 0, 1, 4, 32, 0], squares(1, 1), 6),
	satFault('descriptor word +12 not 0', PAIR, [1, 4, 0, 1, 1, 4, 32, 0], squares(1, 1), 6),
	satFault('fewer than 3 vertices', PAIR, [1, 2, 0, 0, 1, 4, 32, 0], squares(1, 1), 3),
	satFault('more than 64 vertices', PAIR, [1, 4, 0, 0, 1, 65, 32, 0], squares(1, 1), 3),
	satFault('a vertex offset that is not a multiple of 4', PAIR, [1, 4, 0, 0, 1, 4, 34, 0], squares(1, 1), 2),
	satFault('two polygons that have no edge of non-zero length between them', PAIR, SHAPES, `rodata vertices: word[16] = { ${words([0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1].map(fx))} }
`, 6),
	satCase('one polygon without edge length is tested on the axes of the other', `rodata vertices: word[16] = { ${words([0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 5, 1, 5, 5, 1, 5].map(fx))} }
rodata shapes: word[8] = { 1, 4, 0, 0, 1, 4, 32, 0 }
`, [0, 0, 0, 0, 0]),
	['a result outside main RAM is DST_RANGE', `${SAT}${squares(1, 1)}sat(one_pair, shapes, vertices, shapes)
return geo[8], geo[15]`, [6, 0x00050000]],
]);

// OVERLAP2D: the manual's 32-byte AABB at (0, 0) and (1, 1), and the drone octagon.
const BOX = `rodata box: word[8] = { 1, 4, 16, 16, ${words([0, 0, 4, 4].map(fw))} }
`;
// Objects are written from the program so that they can name their shape: they are in RAM.
const objectsRam = (bx: number, by: number, maskA = 1, maskB = 1, shape = 'box') => `bss objects: word[10]
objects[0] = ${shape} objects[1] = 0 objects[2] = 0 objects[3] = 1 objects[4] = ${maskA}
objects[5] = ${shape} objects[6] = ${fw(bx)} objects[7] = ${fw(by)} objects[8] = 1 objects[9] = ${maskB}
`;
const OVERLAP = `bss contacts: word[18]
bss summary: word[4]
local function candidates(list, count, limit)
	geo[0] = objects geo[1] = list geo[3] = contacts geo[4] = summary geo[5] = count
	geo[9] = 1 geo[10] = limit geo[11] = 20 geo[12] = 12 geo[13] = 2
	run(0x22)
end
local function full(mode, work)
	geo[0] = objects geo[1] = work geo[3] = contacts geo[4] = summary geo[5] = 2
	geo[9] = mode geo[10] = 1 geo[11] = 20 geo[12] = 0 geo[13] = 0
	run(0x22)
end
`;
const CONTACT = 'contacts[0], contacts[1], contacts[2], contacts[3], contacts[4], contacts[5], contacts[6], contacts[7], contacts[8]';
const CONTACT_FLOATS = [true, true, true, true, true, false, false, false, false];
const SUMMARY = 'summary[0], summary[1], summary[2], summary[3]';
const summaryCase = (name: string, setup: string, summary: readonly number[]) => [name, `${BOX}${setup}${OVERLAP}rodata candidate: word[3] = { 0, 1, 0x12345678 }
candidates(candidate, 1, 1)
return geo[8], ${SUMMARY}`, [2, ...summary], [false, false, false, false, false]] as const;

checkFloats('OVERLAP2D_PASS', [
	['the worked AABB example in candidate mode: normal (0, -1), depth 3, point (2.5, 2.5)', `${BOX}${objectsRam(1, 1)}${OVERLAP}rodata candidate: word[3] = { 0, 1, 0x12345678 }
candidates(candidate, 1, 1)
return geo[8], geo[14], ${SUMMARY}, ${CONTACT}`,
	[2, 1, 1, 1, 1, 0, 0, -1, 3, 2.5, 2.5, 0, 0, 0, 0x12345678],
	[false, false, false, false, false, false, ...CONTACT_FLOATS]],
	['a full pass gives the same contact with pair value (0 << 16) | 1', `${BOX}${objectsRam(1, 1)}${OVERLAP}full(2, 0)
return geo[8], geo[14], ${SUMMARY}, ${CONTACT}`,
	[2, 2, 1, 1, 1, 0, 0, -1, 3, 2.5, 2.5, 0, 0, 0, 1],
	[false, false, false, false, false, false, ...CONTACT_FLOATS]],
	['the indexed full pass agrees with the full pass', `${BOX}${objectsRam(1, 1)}${OVERLAP}bss work: word[64]
full(3, work)
return geo[8], geo[14], ${SUMMARY}, ${CONTACT}`,
	[2, 2, 1, 1, 1, 0, 0, -1, 3, 2.5, 2.5, 0, 0, 0, 1],
	[false, false, false, false, false, false, ...CONTACT_FLOATS]],
	summaryCase('touching boxes are tested exactly but give no contact', objectsRam(4, 0), [0, 1, 1, 0]),
	summaryCase('separate boxes are not tested exactly', objectsRam(5, 0), [0, 0, 1, 0]),
	summaryCase('a mask that excludes the other layer skips the pair', objectsRam(1, 1, 0, 1), [0, 0, 0, 0]),
	summaryCase('either mask is enough to skip it', objectsRam(1, 1, 1, 0), [0, 0, 0, 0]),
	['the drones: normal (-1, 0) from B to A, depth 4, point (14, 8); touching gives none', `rodata octagon: word[24] = { 3, 8, 32, 16, ${words([0, 0, 16, 16, ...OCTAGON].map(fw))} }
${objectsRam(12, 0, 1, 1, 'octagon')}${OVERLAP}rodata candidate: word[3] = { 0, 1, 0x44524f4e }
candidates(candidate, 1, 1)
local overlapping = summary[0]
local nx, ny, depth, px, py, value = contacts[0], contacts[1], contacts[2], contacts[3], contacts[4], contacts[8]
objects[6] = ${fw(16)}
candidates(candidate, 1, 1)
local touching, touching_exact = summary[0], summary[1]
objects[6] = ${fw(20)}
candidates(candidate, 1, 1)
return overlapping, nx, ny, depth, px, py, value, touching, touching_exact, summary[0], summary[1], summary[2], contacts[2]`,
	[1, -1, 0, 4, 14, 8, 0x44524f4e, 0, 1, 0, 0, 1, 4],
	[false, true, true, true, true, true, false, false, false, false, false, false, true]],
	['a compound reports which of its parts made the contact', `rodata pieces: word[24] = { 4, 2, 32, 16, ${words([0, 0, 12, 12].map(fw))},
	1, 4, 32, 32, 1, 4, 32, 32,
	${words([10, 10, 12, 12, 0, 0, 4, 4].map(fw))} }
${BOX}${objectsRam(1, 1)}objects[0] = pieces
${OVERLAP}rodata candidate: word[3] = { 0, 1, 7 }
candidates(candidate, 1, 1)
return summary[0], contacts[2], contacts[5], contacts[6]`, [1, 3, 1, 0], [false, true, false, false]],
	['COUNT 0 still clears the summary', `${BOX}${objectsRam(1, 1)}${OVERLAP}summary[0] = 9 summary[1] = 9 summary[2] = 9 summary[3] = 9
candidates(0, 0, 1)
return geo[8], ${SUMMARY}`, [2, 0, 0, 0, 0], [false, false, false, false, false]],
]);

const overlapFault = (name: string, setup: string, candidate: readonly number[], expected: readonly number[]): Case => [name, `${BOX}${setup}${OVERLAP}rodata candidate: word[${candidate.length}] = { ${words(candidate)} }
candidates(candidate, ${candidate.length / 3}, 1)
return geo[8], geo[15], geo[14], ${SUMMARY}`, expected];

check('OVERLAP2D faults and capacity', [
	overlapFault('more contacts than PARAM1: RESULT_CAPACITY at the second, flag set, the first kept', objectsRam(1, 1), [0, 1, 5, 0, 1, 6],
		[6, 0x00090001, 1, 1, 2, 2, 1]),
	overlapFault('a candidate pair of one object with itself', objectsRam(1, 1), [0, 0, 5], [6, 0x00080000, 0, 0, 0, 0, 0]),
	overlapFault('an object number at or past STRIDE2', objectsRam(1, 1), [0, 2, 5], [6, 0x00040000, 0, 0, 0, 0, 0]),
	overlapFault('an AABB with a data count other than 4, found before the pair counts as box-tested', `rodata bad_box: word[8] = { 1, 3, 16, 16, ${words([0, 0, 4, 4].map(fw))} }
${objectsRam(1, 1, 1, 1, 'bad_box')}`, [0, 1, 5], [6, 0x00030000, 0, 0, 0, 0, 0]),
	overlapFault('an unknown shape kind', `rodata bad_box: word[8] = { 2, 4, 16, 16, ${words([0, 0, 4, 4].map(fw))} }
${objectsRam(1, 1, 1, 1, 'bad_box')}`, [0, 1, 5], [6, 0x00060000, 0, 0, 0, 0, 0]),
	['contacts outside main RAM are DST_RANGE', `${BOX}${objectsRam(1, 1)}${OVERLAP}rodata candidate: word[3] = { 0, 1, 5 }
candidates(candidate, 1, 1)
geo[3] = box
run(0x22)
return geo[8], geo[15]`, [6, 0x00050000]],
]);

sameOnNativeMachine();
