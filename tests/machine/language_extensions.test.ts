import test from 'node:test';
import assert from 'node:assert/strict';
import { compileProgram, float, outcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 1, the BLua extensions: static storage, typed views, memory access, the
// intrinsics, the extra operators and modules, as the language manual describes them
// (docs/book1, "BLua programs"). A case is a program and the values it returns. Every
// case runs at O0 and O3 on the TypeScript and on
// the C++ machine, and must agree.

/** The values a program returns, or 'exception' for a program the CPU stops with an exception nothing handles. */
type Case = readonly [name: string, source: string, values: readonly ProgramValue[] | 'exception', modules?: Readonly<Record<string, string>>];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values, modules] of cases) await t.test(name, () => {
		const result = outcome(name, source, modules);
		if (values === 'exception') assert.ok('fault' in result, 'the program does not complete');
		else assert.deepEqual(result, { values });
	});
});

const SAMPLE = `struct sample
	tag: u8
	value: u32
	weight: f64
end
`;

check('static storage', [
	['bss starts at zero, data and rodata at their initial value', `bss scratch: u8[4]
bss total: word
data counter: word = 3
rodata levels: u16[] = { 10, 20, 30 }
local bytes<const>: *u8 = scratch
local level<const>: *u16 = levels
*total = *counter
local previous = *counter
*counter = previous + 1
return bytes[0], bytes[3], previous, *total, *counter, level[0], level[2], #levels`, [0, 0, 3, 3, 4, 10, 30, 3]],
	['a storage name is its address, and each declaration is padded to 4 bytes', `bss first: u8
bss second: u8
bss words: word[3]
return second - first, first % 4, sizeof(word[3]), #words`, [4, 0, 12, 3]],
	['a rodata string is a String constant', `rodata title: string = 'ready'
rodata names: string[] = { 'a', 'bc' }
local name<const>: *string = names
return *title, name[1], #names`, ['ready', 'bc', 2]],
	['records are copied field by field', `struct memory_sample
	tag: u8
	value: word
	samples: u16[2]
end
rodata inputs: memory_sample[2] = {
	{ tag = 0x11, value = 0x12345678, samples = { 0x1122, 0x3344 } },
	{ tag = 0x22, value = 0x1abcdef0, samples = { 0x5566, 0x7788 } },
}
data counter: word = 0x12345678
bss output: memory_sample[2]
local source<const>: *memory_sample = inputs
local destination<const>: *memory_sample = output
for index = 0, #inputs - 1 do
	destination[index].tag = source[index].tag
	destination[index].value = source[index].value
	destination[index].samples[0] = source[index].samples[0]
	destination[index].samples[1] = source[index].samples[1]
end
*counter = *counter + #inputs
local word<const>: *word = output
return word[0], word[1], word[2], word[3], word[4], word[5], *counter, &source[1] - inputs, &source[0].value - inputs, &source[1].samples[1] - inputs`,
		[0x11, 0x12345678, 0x33441122, 0x22, 0x1abcdef0, 0x77885566, 0x1234567a, 12, 4, 22]],
	['nested initial values fill arrays of records and arrays of arrays', `struct settings
	enabled: u8
	period: u16
end
data presets: settings[2] = {
	{ enabled = 1, period = 60 },
	{ enabled = 0, period = 120 },
}
data matrix: u8[2][3] = {
	{ 1, 2, 3 },
	{ 4, 5, 6 },
}
local preset<const>: *settings = presets
local cell<const>: *u8 = matrix
local grid<const>: *u8[2][3] = matrix
return preset[0].enabled, preset[0].period, preset[1].enabled, preset[1].period, cell[5], grid[1][2], #matrix, sizeof(settings)`, [1, 60, 0, 120, 6, 6, 2, 4]],
]);

check('types', [
	['a store writes the low bits; only i8 and i16 load with sign', `bss byte: i8
bss half: u16
bss full: u32
*byte = -3
*half = 0x12345
*full = -1
local raw<const>: *u8 = byte
return *byte, *raw, *half, *full`, [-3, 253, 0x2345, -1]],
	['i16 fields and initializers keep their sign', `struct point
	tag: u16
	x: i16
	y: i16
end
rodata origins: point[1] = { { tag = 1, x = -208, y = 32767 } }
bss moves: point[2]
local origin<const>: *point = origins
local moved<const>: *point = moves
moved[1].x = origin[0].x * 2
moved[1].y = 0x18000
local halves<const>: *u16 = &moved[1].x
return origin[0].x, origin[0].y, moved[1].x, moved[1].y, halves[0]`, [-208, 32767, -416, -32768, 0xfe60]],
	['values are little-endian', `bss full: word
*full = 0x11223344
local bytes<const>: *u8 = full
local halves<const>: *u16 = full
return bytes[0], bytes[3], halves[0], halves[1]`, [0x44, 0x11, 0x3344, 0x1122]],
	['f32 keeps a Float; f64 is two words and loads rounded to a Float', `bss single: f32
bss double: f64
data third: f64 = 0.1
*single = 1.5
*double = 2.25
local words<const>: *word = double
return *single, *double, words[0], words[1], *third, sizeof(f64)`, [float(1.5), float(2.25), 0, 0x40020000, float(0.1), 8]],
	['struct layout, sizeof and offsetof', `${SAMPLE}bss samples: sample[2]
local current<const>: *sample = samples
current[0].tag = 3
current[0].value = 7
current[0].weight = 1.5
return current[0].tag, current[0].value, current[0].weight, &current[1].weight - samples, sizeof(sample), sizeof(sample[2]), offsetof(sample.weight), offsetof(sample.value), #samples`,
		[3, 7, float(1.5), 24, 16, 32, 8, 4, 2]],
]);

check('views', [
	['a view gives a type to any address, and can be moved', `bss words: word[3]
local cursor: *word = words
*cursor = 5
cursor = cursor + 4
*cursor = 6
cursor[1] = 7
local first<const>: *word = words
return first[0], first[1], first[2], cursor - words, &cursor[1] - words`, [5, 6, 7, 4, 8]],
	['an address is passed as a number and viewed again by the function', `bss written: word[2]
local write_pair = function(address, first, second)
	local destination<const>: *word = address
	destination[0] = first
	destination[1] = second
	return first + second, 2
end
local sum, count = write_pair(written, 17, 25)
local stored<const>: *word = written
return sum, count, stored[0], stored[1]`, [42, 2, 17, 25]],
	['an addr field holds an address', `bss target_address: addr
bss payload: u8[4]
*target_address = payload
local target: *u8 = *target_address
target[0] = 65
local bytes<const>: *u8 = payload
return bytes[0], *target_address == payload`, [65, true]],
	['-> is the same as the dot, and * and & bind like unary minus', `${SAMPLE}bss one: sample
bss count: word
local record<const>: *sample = one
local counter<const>: *word = count
record->value = 9
*counter = 6
return record.value, record->value, *counter + 4, &record->value - one, -*counter`, [9, 9, 10, 4, -6]],
	['a line that starts with * is a store', `bss count: word
local counter<const>: *word = count
local a = 3
*counter = a
*counter = *counter * 2
return *counter`, [6]],
]);

check('memory access', [
	['mem forms read and write at a byte address', `bss area: word[4]
mem[area] = 0x11223344
mem8[area + 4] = 0x17f
mem16le[area + 6] = 0x1abcd
memf32le[area + 8] = 1.5
memf64le[area + 12 - 4 + 4] = 0.5
return mem[area], mem32le[area], mem8[area], mem8[area + 3], mem16le[area + 2], mem8[area + 4], mem16le[area + 6], memf32le[area + 8], mem[area + 8]`,
		[0x11223344, 0x11223344, 0x44, 0x11, 0x1122, 0x7f, 0xabcd, float(1.5), 0x3fc00000]],
	['memf64le reads a Double as a Float', `bss wide: f64
memf64le[wide] = 0.25
return memf64le[wide], mem[wide], mem[wide + 4]`, [float(0.25), 0, 0x3fd00000]],
	['augmented assignment works on memory and on a view', `bss count: word
bss bytes: u8[2]
local counter<const>: *word = count
local byte<const>: *u8 = bytes
mem[count] = 5
mem[count] += 2
*counter *= 3
byte[1] = 250
byte[1] += 10
return mem[count], byte[1]`, [21, 4]],
	['an access that is not aligned raises an exception', `bss area: word[2]
return mem[area + 1]`, 'exception'],
	['a 16-bit access at an odd address raises an exception', `bss area: word[2]
return mem16le[area + 1]`, 'exception'],
]);

check('intrinsics and operators', [
	['arithmetic shifts keep the sign and reverse for a negative count', `local function f(x, n) return x >>> n, x <<< n end
local function k(x) return x >>> 0, x >>> 4, x >>> 31, x <<< 4, x <<< 31 end
local a, b = f(-8, 1) local c, d = f(-8, -1) local e, g = f(-8, 32) local h, i = f(8, 40) local j, l = f(-8, -40)
local m, n, o, p, q = k(-99) local r, s = f(8.0, 1)
return a, b, c, d, e, g, h, i, j, l, m, n, o, p, q, r, s, -8 >>> 1, 1 <<< 31, 1 + 6 >>> 1`,
		[-4, -16, -16, -4, -1, 0, 0, 0, 0, -1, -99, -7, -1, -1584, -2147483648, 4, 16, -4, -2147483648, 3]],
	['arithmetic shifts take a Float with a fraction as an error and a table by __sar and __sal', `local t = setmetatable({}, {
	__sar = function(_, n) return n + 100 end, __sal = function(_, n) return n + 200 end, __shl = function(_, n) return n + 300 end })
local function f(x, n) return x >>> n, x <<< n end
local function k(x) return x >>> 3, x <<< 3, x << 3 end
local h = 1.5 local a, b = f(t, -2)
return (pcall(function() return h >>> 1 end)), (pcall(function() return h <<< 1 end)), a, b, k(t)`,
		[false, false, 98, 198, 103, 203, 303]],
	['float_bits and float_from_bits keep every bit', `local minus_zero = blua32.float_from_bits(0x80000000)
return blua32.float_bits(minus_zero), blua32.float_bits(1.5), blua32.float_from_bits(0x3fc00000), 1 / minus_zero < 0`, [-2147483648, 0x3fc00000, float(1.5), true]],
	['a wrong argument type is an error', 'local text = "x" return (pcall(function() return blua32.float_bits(text) end)), (pcall(function() return blua32.float_from_bits(1.5) end))', [false, false]],
	['a build without traces evaluates no trace argument', `local calls = 0
local function value() calls = calls + 1 return calls end
local subject, sink = {}, {}
function sink:record(v) self.last = v end
blua32.trace_sink(subject, 'probe.step', sink)
blua32.trace(subject, 'probe.step', value())
return calls, sink.last`, [0, null]],
]);

const COUNTER = `local counter = { value = 10 }
function counter.advance(amount)
	counter.value += amount
	return counter.value
end
return counter
`;
const SETTINGS = `module<const>
return {
	step = 8,
	label = 'fast',
	limits = { low = 1, high = 9 },
	scale = function(value)
		return value * 8
	end,
}
`;

check('modules', [
	['every require of a module gives the same value, initialised once', `local first = require('counter')
local second = require('counter')
local before = first.advance(2)
local after = second.advance(3)
return before, after, first == second, loads`, [12, 15, true, 1], { counter: `loads = (loads or 0) + 1\n${COUNTER}` }],
	['a module without a return has the value true', `local value = require('lib/quiet') return value, quiet_ran`, [true, 1], { 'lib/quiet': 'quiet_ran = 1\n' }],
	['a module is initialised before the module that uses it', `local outer = require('outer') return outer, order`, ['outer', 'inner outer '],
		{ outer: "local inner<const> = require('inner')\norder = order .. 'outer '\nreturn 'outer'\n", inner: "order = 'inner '\nreturn 'inner'\n" }],
	['the fields of a module<const> are constants and direct calls', `local settings<const> = require('lib/settings')
local step = settings.step
return step, settings.scale(step), settings.label, settings.limits.high`, [8, 64, 'fast', 9], { 'lib/settings': SETTINGS }],
	['a module<const> may be one static function', `local double<const> = require('double') return double(21)`, [42], { double: 'module<const>\nreturn function(value)\n\treturn value * 2\nend\n' }],
]);

test('& on a value that is not typed storage does not compile', () => {
	for (const source of ["return &'lit'", 'return &123', "local text = 'abc' return &text", 'local t = { x = 1 } return &t.x',
		'local function f() return 1 end return &f()']) {
		for (const level of [0, 3] as const) assert.throws(() => compileProgram(source, level), /& requires typed storage/, source);
	}
});

sameOnNativeMachine();
