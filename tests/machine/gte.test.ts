import test from 'node:test';
import assert from 'node:assert/strict';
import { outcome, sameOnNativeMachine } from '../helpers/machine_program';

// Contract 5, GTE: every command by its arithmetic, and the registers by what they read
// back (docs/book1, "GTE"). A case is a list of steps; a step loads registers, writes one
// command and reads registers. The steps of a case run in one system program, which
// returns everything it read. Every case runs at O0 and O3, interpreted and as generated
// code, on the TypeScript and on the C++ machine, and must agree.

/** Register stores as `d0=0x200040 c26=256`; reads as `d14 c31`. d = data, c = control, p = GTE PLUS. */
type Step = readonly [stores: string, command: number | undefined, reads: string, values: readonly number[]];
type Case = readonly [name: string, steps: readonly Step[]];

const SETUP = `local d<const>: *word = 0x08010244
local c<const>: *word = 0x080102c4
local p<const>: *word = 0x08010384
local command<const>: *word = 0x08010344
local cycles<const>: *word = 0x08010348
`;
const register = (name: string) => name === 'command' || name === 'cycles' ? `*${name}` : `${name[0]}[${name.slice(1)}]`;

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, steps] of cases) await t.test(name, () => {
		const lines: string[] = [], results: string[] = [], values: number[] = [];
		for (const [stores, command, reads, expected] of steps) {
			for (const store of stores.split(' ').filter(Boolean)) {
				const [target, value] = store.split('=');
				lines.push(`${register(target)} = ${value}`);
			}
			if (command !== undefined) lines.push(`*command = ${command}`);
			for (const read of reads.split(' ').filter(Boolean)) {
				// GTE PLUS results appear when its command has finished; the program polls the busy bit.
				if (read[0] === 'p' && command === undefined) lines.push('while (p[9] & 0x80000000) ~= 0 do end');
				lines.push(`local r${results.length}<const> = ${register(read)}`);
				results.push(`r${results.length}`);
			}
			for (const value of expected) values.push(value | 0);
		}
		assert.deepEqual(outcome(name, `${SETUP}${lines.join('\n')}\nreturn ${results.join(', ')}`), { values });
	});
});

const IDENTITY = 'c0=0x1000 c1=0 c2=0x1000 c3=0 c4=0x1000';
/** Rows (0, −1, 0), (1, 0, 0), (0, 0, 1); TR = (12, −8, 300); offset (128.25, 96.5); H = 333; DQA = −256, DQB = 8388608. */
const VIEW = 'c0=0xf0000000 c1=0x10000000 c2=0 c3=0 c4=0x1000 c5=12 c6=-8 c7=300 c24=0x00804000 c25=0x00608000 c26=333 c27=-256 c28=0x00800000';
/** Light rows (¾, 0, ½), (−½, 0, ¾), (0, 0, −1); colour rows (1, ¼, 0), (½, 1, 0), (¼, ½, 1); BK = (256, 512, 128). */
const LIGHTS = 'c8=0x0c00 c9=0xf8000800 c10=0x0c000000 c11=0 c12=0xfffff000 c13=256 c14=512 c15=128 c16=0x04001000 c17=0x08000000 c18=0x1000 c19=0x08000400 c20=0x1000';
const NORMAL = 'd0=0x099a d1=0x0ccd', MATERIAL = 'd6=0x34c060a0', FAR = 'c21=0x500 c22=0x600 c23=0xa00';
const IR = 'd9 d10 d11', MAC = 'd25 d26 d27', RGB = 'd20 d21 d22', FLAG = 'c31';

check('projection', [
	['RTPS projects one vertex', [
		[`${IDENTITY} c24=0x00800000 c25=0x00600000 c26=256 d0=0x00200040 d1=512`, 0x00080001, `${FLAG} d14 d19`, [0, 0x007000a0, 512]],
		[`${VIEW} d0=0xffd3001e d1=700`, 0x00080001, `${IR} d19 d14 d8 d24 ${FLAG}`, [57, 22, 1000, 1000, 0x00670093, 684, 0x002ac000, 0]],
	]],
	['RTPS reports a divide overflow, and limits IR and the screen position', [
		[`${IDENTITY} c26=128 d0=0x0001ffff d1=64`, 0x00080001, `${IR} d14 ${FLAG}`, [-1, 1, 64, 0x0001fffe, 0x80020000]],
		['', 0x00080401, `${IR} d14 ${FLAG}`, [0, 1, 64, 0x00010000, 0x81020000]],
		['', 0x00000001, `${IR} d14 ${FLAG}`, [-4096, 4096, 32767, 0x03fffc00, 0x80026000]],
		['', 0x00000401, `${IR} d14 ${FLAG}`, [0, 4096, 32767, 0x03ff0000, 0x81022000]],
	]],
	['RTPT projects three vertices into the screen and depth FIFOs', [
		[`${VIEW} d19=77 d0=0xffd3001e d1=100 d2=0xff88ff74 d3=300 d4=0x00500096 d5=1200`, 0x00080030,
			`d12 d13 d14 d16 d17 d18 d19 ${IR} d8 ${FLAG}`, [0x007200af, 0x000e00c9, 0x00800071, 77, 400, 600, 1500, -68, 142, 1500, 1138, 0]],
		['', 0x00080430, `d13 d14 ${FLAG}`, [0x006000c9, 0x00800080, 0x81800000]],
		['d1=-200', 0x00080030, `${IR} ${FLAG}`, [-68, 142, 1500, 0x80020000]],
	]],
	['NCLIP gives twice the signed area of the screen triangle', [
		['d12=0x0014000a d13=0x001e0064 d14=0x00500028', 6, 'd24', [5100]],
		['d13=0x00500028 d14=0x001e0064', 6, 'd24', [-5100]],
		['d13=0x001e0064 d14=0x00190037', 6, `d24 ${FLAG}`, [0, 0]],
	]],
	['AVSZ3 and AVSZ4 scale the sum of the depths', [
		['d17=1000 d18=2000 d19=3000 c29=1365', 0x2d, `d24 d7 ${FLAG}`, [0x007cf830, 1999, 0]],
		['d17=65535 d18=4 d19=0 c29=32767', 0x2d, `d24 d7 ${FLAG}`, [0x80007ffd, 65535, 0x80050000]],
		['d17=1 d18=0 c29=-1', 0x2d, `d24 d7 ${FLAG}`, [-1, 0, 0x80040000]],
		['d16=301 d17=702 d18=1103 d19=1504 c30=1024', 0x2e, `d24 d7 ${FLAG}`, [0x00386800, 902, 0]],
		['d16=65535 d17=65535 d18=65535 d19=65535 c30=32767', 0x2e, `d24 d7 ${FLAG}`, [0xfffa0004, 65535, 0x80050000]],
		['c30=-32768', 0x2e, `d24 d7 ${FLAG}`, [0x00020000, 0, 0x80048000]],
	]],
]);

check('matrix and vector arithmetic', [
	['MVMVA multiplies the selected matrix and vector', [
		['c0=0x08001000 c1=0xf800fc00 c2=0x04001000 c3=0xfc000400 c4=0x1000 c5=3 c6=-2 c7=10 d2=0xfff9000c d3=5', 0x00088012, `${MAC} ${IR} ${FLAG}`, [10, -14, 19, 10, -14, 19, 0]],
		['', 0x00088412, `${MAC} ${IR} ${FLAG}`, [10, -14, 19, 10, 0, 19, 0x80800000]],
		['', 0x00008012, `${MAC} ${IR} ${FLAG}`, [41984, -56320, 80896, 32767, -32768, 32767, 0x81c00000]],
	]],
	['OP is the cross product of the matrix diagonal and IR', [
		['c0=12 c2=0xfff8 c4=4 d9=-4 d10=20 d11=8', 0x0c, `${MAC} ${IR} ${FLAG}`, [-144, -112, 208, -144, -112, 208, 0]],
		['d9=-4 d10=20 d11=8', 0x040c, `${MAC} ${IR} ${FLAG}`, [-144, -112, 208, 0, 0, 208, 0x81800000]],
		['d9=-4 d10=20 d11=8', 0x0008000c, `${MAC} ${IR} ${FLAG}`, [-1, -1, 0, -1, -1, 0, 0]],
	]],
	['SQR squares IR', [
		['d9=181 d10=182 d11=-32768', 0x28, `${MAC} ${IR} ${FLAG}`, [32761, 33124, 1073741824, 32761, 32767, 32767, 0x80c00000]],
		['d9=181 d10=182 d11=-32768', 0x00080028, `${MAC} ${IR} ${FLAG}`, [7, 8, 262144, 7, 8, 32767, 0x00400000]],
	]],
	['GPF multiplies IR by IR0, and GPL adds MAC', [
		['d8=0x0c00 d9=4096 d10=-2048 d11=1024 d6=0x5a7f2040', 0x0008003d, `${MAC} ${IR} d22 ${FLAG}`, [3072, -1536, 768, 3072, -1536, 768, 0x5a3000c0, 0x00100000]],
		['d9=4096 d10=-2048 d11=1024', 0x0008043d, `${IR} d22 ${FLAG}`, [3072, 0, 768, 0x5a3000c0, 0x80900000]],
		['d8=0x0800 d9=320 d10=-160 d11=96 d25=800 d26=640 d27=1120 d6=0x7fabcdef', 0x0008003e, `${MAC} ${IR} d22 ${FLAG}`, [960, 560, 1168, 960, 560, 1168, 0x7f49233c, 0]],
	]],
]);

check('lighting', [
	['NCS lights one normal, NCT three', [
		[`${LIGHTS} ${NORMAL} ${MATERIAL}`, 0x0008041e, `${MAC} d22 ${FLAG}`, [4045, 3481, 1612, 0x3464d9fc, 0x00400000]],
		['', 0x0008001e, `${MAC} d22 ${FLAG}`, [4045, 3481, -1665, 0x3400d9fc, 0x00080000]],
		// V1 is the opposite normal, V2 = (4096, 0, 0).
		['d2=0x0000f666 d3=0xf333 d4=0x1000 d5=0', 0x00080420, `${RGB} ${FLAG}`, [0x3464d9fc, 0x34d42010, 0x343880d0, 0x81c00000]],
		['', 0x00080020, `d22 ${FLAG}`, [0x340000b0, 0x00380000]],
	]],
	['NCCS and NCCT multiply by the base colour', [
		[`${LIGHTS} ${NORMAL} ${MATERIAL}`, 0x0008041b, `${MAC} d22 ${FLAG}`, [2528, 1305, 1209, 0x344b519e, 0x00400000]],
		['', 0x0008001b, `${MAC} d22 ${FLAG}`, [2528, 1305, -1249, 0x3400519e, 0x00080000]],
		['', 0x0000041b, `${MAC} d22 ${FLAG}`, [83883520, 50330112, 100660224, 0x34ffffff, 0x81f80000]],
		['d2=0x1000 d3=0 d4=0 d5=0', 0x0008043f, `${RGB} ${FLAG}`, [0x344b519e, 0x342a3082, 0x34060c0a, 0x80c00000]],
		['d0=0 d1=0', 0x0008041b, 'd22', [0x34060c0a]],
	]],
	['NCDS and NCDT add the depth cue', [
		[`${LIGHTS} ${NORMAL} ${MATERIAL} ${FAR} d8=2048`, 0x00080413, `${MAC} d22 ${FLAG}`, [1903, 1420, 1884, 0x34755876, 0x00400000]],
		['d8=4096', 0x00080413, 'd22', [0x34a05f4f]],
		// The difference with the far colour is limited also when it is not used.
		['d8=0 c21=65536', 0x00080413, `d22 ${FLAG}`, [0x344b519e, 0x81400000]],
		[`${FAR} d8=2048 d2=0x10000000 d3=0 d4=0 d5=0x1000`, 0x00080416, `${RGB} ${FLAG}`, [0x34755876, 0x3453362d, 0x34836664, 0x00400000]],
		['d8=0', 0x00080416, RGB, [0x344b519e, 0x34060c0a, 0x34666c78]],
		['d8=4096', 0x00080416, RGB, [0x34a05f4f, 0x34a06050, 0x34a06050]],
	]],
	['CC and CDP start from light results in IR', [
		[`${LIGHTS} ${MATERIAL} d9=3482 d10=1228 d11=0`, 0x0008041c, `d22 ${FLAG}`, [0x344b519e, 0]],
		['d9=4045 d10=3481 d11=1612', 0x0008041c, 'd22', [0x34d28cc9]],
		[`${FAR} d8=2048 d9=-1024 d10=2048 d11=4096`, 0x00080414, `d22 ${FLAG}`, [0x34c54828, 0x81000000]],
		['d9=-1024 d10=2048 d11=4096', 0x00080014, `d22 ${FLAG}`, [0x34c54823, 0]],
	]],
]);

check('depth cue', [
	['DPCS moves the colour of RGBC towards the far colour', [
		['d6=0x56604020 c21=0xa00 c22=0x800 c23=0x400 d8=2048', 0x00080410, `d22 ${FLAG}`, [0x56506060, 0]],
		['d8=0', 0x00080410, `d22 ${FLAG}`, [0x56604020, 0]],
		['d8=4096', 0x00080410, `d22 ${FLAG}`, [0x564080a0, 0]],
		['d8=8192', 0x00080410, `d22 ${FLAG}`, [0x5620c0ff, 0x00200000]],
		['d8=-4096', 0x00080010, `d22 ${FLAG}`, [0x56800000, 0x00200000]],
	]],
	['DPCT does the same for the three colours of the FIFO, with the CODE of RGBC', [
		[`d20=0x11604020 d21=0x224080a0 d22=0x338010f0 d6=0x7fabcdef d8=2048 ${FAR}`, 0x0008042a, RGB, [0x7f805038, 0x7f707078, 0x7f9038a0]],
		['d8=4096', 0x0008042a, RGB, [0x7fa06050, 0x7fa06050, 0x7fa06050]],
	]],
	['INTPL interpolates IR towards the far vector', [
		['d9=5 d10=-3 d11=2 c21=9 c22=1 c23=-2 d8=1024', 0x00080011, `${MAC} ${IR} ${FLAG}`, [6, -2, 1, 6, -2, 1, 0x00100000]],
		['d9=5 d10=-3 d11=2', 0x00080411, `${MAC} ${IR} ${FLAG}`, [6, -2, 1, 6, 0, 1, 0x80900000]],
	]],
	['DCPL multiplies the base colour by the gains in IR first', [
		['d6=0x3480a060 c21=0x200 c22=0x400 c23=0xc00 d8=1024 d9=0x2000 d10=0x0800 d11=-1024', 0x00080429, `${MAC} d22 ${FLAG}`, [2432, 1216, 384, 0x34184c98, 0]],
		['d8=0 d9=0x2000 d10=0x0800 d11=-1024', 0x00080429, `d22 ${FLAG}`, [0x340050c0, 0x00480000]],
		['d8=4096 d9=0x2000 d10=0x0800 d11=-1024', 0x00080429, 'd22', [0x34c04020]],
	]],
]);

check('registers', [
	['16-bit registers read back sign-extended or zero-extended', [
		['d1=0x12348000 d7=0x1234ffff d9=0x0001ffff d16=0x00018000 c4=0x00018000 c26=0x8000', undefined, 'd1 d7 d9 d16 c4 c26', [0xffff8000, 0xffff, -1, 0x8000, 0xffff8000, 0xffff8000]],
	]],
	['a write to SXYP moves the screen FIFO on; a write to a FIFO register changes only that register', [
		['d12=1 d13=2 d14=3 d15=4', undefined, 'd12 d13 d14 d15', [2, 3, 4, 4]],
		['d13=9', undefined, 'd12 d13 d14', [2, 9, 4]],
	]],
	['IRGB and ORGB convert between IR and a 5-bit colour', [
		['d28=0x7c1f', undefined, IR, [3968, 0, 3968]],
		['d9=-128 d10=2176 d11=4096 d29=0', undefined, 'd29 d28', [0x7e20, 0x7e20]],
	]],
	['LZCR counts the leading bits equal to the sign of LZCS', [
		['d30=0 d31=5', undefined, 'd31', [32]],
		['d30=0xffffffff', undefined, 'd31', [32]],
		['d30=0x0f00', undefined, 'd31', [20]],
		['d30=0xfff00000', undefined, 'd31', [12]],
		['d30=0x80000000', undefined, 'd31', [1]],
		['d30=0x7fffffff', undefined, 'd31 d30', [1, 0x7fffffff]],
	]],
	['a write to FLAG stores bits 30–12 and sets ERROR from them', [
		['c31=0xffffffff', undefined, FLAG, [0xfffff000]],
		['c31=0x00781fff', undefined, FLAG, [0x00781000]],
	]],
	['COMMAND reads the last command, CYCLES its duration; an unknown command does nothing', [
		[`${IDENTITY} c26=128 d0=0x0001ffff d1=64 cycles=99`, 0x00080001, 'command cycles', [0x00080001, 15]],
		['', 0x00080030, `cycles ${FLAG}`, [23, 0x80020000]],
		['', 0x02, `command cycles ${FLAG}`, [0x02, 0, 0x80020000]],
	]],
]);

check('GTE PLUS', [
	['VMAD3 adds a scaled vector, rounding towards −∞', [
		['p0=0xffec000a p1=30 p2=0x0005fffd p3=0xfff9 p4=0x0800 p8=1', undefined, 'p5 p6 p7 p9', [0xffee0008, 26, 0, 5]],
	]],
	['a result outside 16 bits is limited and flagged', [
		['p0=0x80007fff p1=0 p2=0xffff0001 p3=0xffff p4=0x0800 p8=1', undefined, 'p5 p6 p7', [0x80007fff, 0xffff, 0x84000000]],
	]],
	['an invalid command keeps the results and sets INVALID; the result registers are read-only', [
		['p0=0xffec000a p1=30 p2=0x0005fffd p3=0xfff9 p4=0x0800 p8=1', undefined, 'p5', [0xffee0008]],
		['p5=1 p6=2 p7=3 p9=4 p8=2', undefined, 'p5 p6 p7 p9', [0xffee0008, 26, 0x81000000, 1]],
	]],
	['GTE PLUS leaves the registers of the main unit alone', [
		['d9=7 d25=8 c31=0x00400000 p0=0x00010001 p4=0x1000 p2=0x00010001 p8=1', undefined, `p5 d9 d25 ${FLAG}`, [0x00020002, 7, 8, 0x00400000]],
	]],
]);

sameOnNativeMachine();
