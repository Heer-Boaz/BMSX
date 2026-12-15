import test from 'node:test';
import assert from 'node:assert/strict';
import { cartOutcome, float, linkCart, sameOnNativeMachine, type ProgramValue } from '../helpers/machine_program';
import { Bc } from '../../machine/ts/spec/blua32/bytecode';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';

// Contract 4, math and os: as Lua 5.5 defines them, with 32-bit Integers and
// single-precision Floats. A case is a cart program on the BIOS library and the values it
// returns. A result that is not exact in single precision is compared in the program,
// within a tolerance. Every case runs at O0 and O3
// on the TypeScript and on the C++ machine, and must agree.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(cartOutcome(name, source), { values }));
});

const NEAR = 'local function near(a, b) return math.abs(a - b) <= 1e-5 * math.max(1, math.abs(b)) end\n';

test('a linked two-operand clamp and unary math need no call windows', () => {
	const { cartImage, cartSymbols } = linkCart(`
local low<const> = math.min
local function adjust(x) return math.max(0, low(11, math.round(math.abs(x)))) end
return adjust(-3.5)`, 3, []);
	const index = cartSymbols.metadata.functionIds.findIndex(id => id.endsWith('local:adjust'));
	const fn = cartImage.functions[index];
	const start = fn.codeAddress - cartImage.header.textAddress;
	for (let i = start; i < start + fn.codeByteCount; i += INSTRUCTION_BYTES) {
		assert.notEqual(cartImage.textBytes[i], Bc.CALL);
		assert.notEqual(cartImage.textBytes[i], Bc.CALLT);
	}
});

check('integers and rounding', [
	['numeric results survive indirect calls, coercion and integer overflow', `local function apply(f, x) return f(x) end
		local fake = setmetatable({}, { __lt = function() return false end })
		return math.abs(math.mininteger), 1 / math.abs(-0.0), math.floor('3.7'), math.ceil('-3.7'),
			apply(math.round, -1.5), apply(math.abs, -3.0), math.round(2147483648.0),
			(pcall(math.abs, fake)), (pcall(function() return math.abs(fake) end))`,
		[-2147483648, float(Infinity), 3, -3, -2, float(3), float(2147483648), false, false]],
	['selection snapshots operands before __lt, preserves ties and expands only the final argument', `
		local a, b = {}, {}
		local original = b
		setmetatable(b, { __lt = function(x, y) b = nil; return x == original and y == a end })
		local min<const> = math.min
		local chosen = min(a, b)
		local function values() return 5, 1 end
		local math = { min = function(x, y) return x + y end }
		return chosen == original, b == nil, min(2.0, 2), min(4, values()), min(4, (values())), math.min(4, 5)`,
		[true, true, float(2), 1, 4, 9]],
	['rounding at half units and numeric limits', `return math.round(-0.5), math.round(0.5), math.round(-0.49999997),
		math.ceil(math.mininteger), math.round(math.maxinteger), math.round(1e20),
		1 / math.fmod(-0.0, 2), 1 / math.fmod(-4.0, -2), math.fmod(math.mininteger, -3.0)`,
		[-1, 1, 0, -2147483648, 2147483647, float(1e20), float(-Infinity), float(-Infinity), float(-2)]],
	['floor and ceil give an Integer when it fits', `return math.floor(3.7), math.floor(-3.7), math.ceil(3.2), math.ceil(-3.2), math.floor(5), math.floor(1e20), math.ceil(-0.5) == 0`,
		[3, -4, 4, -3, 5, float(1e20), true]],
	['abs, max and min keep the type of their result', `return math.abs(-5), math.abs(-2.5), math.abs(3),
		math.max(1, 5, 3), math.max(1, 2.5), math.min(4, -1, 2), math.min(1.5, 2),
		math.max(2, 2.0), math.min(2.0, 2), math.min(3), (pcall(math.max)), (pcall(math.min, 3, nil))`,
		[5, float(2.5), 3, 5, float(2.5), -1, float(1.5), 2, float(2), 3, false, false]],
	['fmod rounds toward zero, unlike %', `return math.fmod(7, 3), math.fmod(-7, 3), math.fmod(7, -3), -7 % 3, math.fmod(5.5, 2), math.fmod(-5.5, 2), (pcall(math.fmod, 1, 0)), math.fmod(1, 0.0) ~= math.fmod(1, 0.0)`,
		[1, -1, 1, 2, float(1.5), float(-1.5), false, true]],
	['frexp and ldexp round-trip normal and subnormal floats', `local f, e = math.frexp(-12)
local tiny = math.ldexp(1, -149)
return f, e, math.ldexp(f, e), (pcall(math.ldexp, 1, 0.5)), math.frexp(tiny)`,
		[float(-0.75), 4, float(-12), false, float(0.5), -148]],
	['modf splits a number into its whole part and its fraction', `local whole, fraction = math.modf(3.75)
local negative, negative_fraction = math.modf(-3.75)
local infinite, rest = math.modf(math.huge)
local large = math.modf(3e9)
return whole, fraction, negative, negative_fraction, infinite, rest, math.type(large), math.modf(5)`, [3, float(0.75), -3, float(-0.75), float(Infinity), float(0), 'float', 5, float(0)]],
	['tointeger, type and ult', `return math.tointeger(3.0), math.tointeger(3.5), math.tointeger(7), math.tointeger(1e20), math.tointeger({}), math.type(1), math.type(1.0), math.type('1'), math.ult(1, -1), math.ult(-1, 1), math.type(nil), (pcall(math.type))`,
		[3, null, 7, null, null, 'integer', 'float', null, true, false, null, false]],
	['the limits', `return math.maxinteger, math.mininteger, math.maxinteger + 1 == math.mininteger, math.huge, -math.huge < math.mininteger, math.pi > 3.14159 and math.pi < 3.1416`,
		[2147483647, -2147483648, true, float(Infinity), true, true]],
]);

check('powers and logarithms', [
	['sqrt, exp and log', `${NEAR}return math.sqrt(16), near(math.sqrt(2), 1.41421356), math.sqrt(-1) ~= math.sqrt(-1), math.exp(0), near(math.exp(1), 2.71828183), math.log(1), near(math.log(10), 2.30258509), math.log(0), near(math.log(8, 2), 3), near(math.log(100, 10), 2)`,
		[float(4), true, true, float(1), true, float(0), true, float(-Infinity), true, true]],
]);

check('trigonometry', [
	['sin, cos and tan take radians', `${NEAR}return math.sin(0), math.cos(0), near(math.sin(math.pi / 2), 1), near(math.cos(math.pi), -1), near(math.sin(1), 0.84147098), near(math.cos(1), 0.54030231), near(math.tan(1), 1.55740772), near(math.sin(-100), 0.50636564), near(math.cos(1000), 0.56237908)`,
		[float(0), float(1), true, true, true, true, true, true, true]],
	['atan with two arguments picks the quadrant', `${NEAR}return near(math.atan(1, -1), 3 * math.pi / 4), near(math.atan(-1, -1), -3 * math.pi / 4), math.atan(0, 1), near(math.atan(0, -1), math.pi), math.asin(2) ~= math.asin(2)`,
		[true, true, float(0), true, true]],
	['deg and rad', `${NEAR}return near(math.deg(math.pi), 180), near(math.rad(180), math.pi), math.deg(0)`, [true, true, float(0)]],
]);

// Each function over a spread of arguments, against the host's double-precision result
// rounded to single precision; two units in the sixth digit are allowed.
const ACCURACY: readonly [name: string, host: (x: number) => number, at: readonly number[]][] = [
	['sin', Math.sin, [-3, -1.5, -0.5, 0.1, 0.5, 1, 2, 3, 6, 10]],
	['cos', Math.cos, [-3, -1.5, -0.5, 0.1, 0.5, 1, 2, 3, 6, 10]],
	['tan', Math.tan, [-1.2, -0.5, 0.1, 0.5, 1, 1.4]],
	['asin', Math.asin, [-1, -0.9, -0.5, -0.1, 0.1, 0.25, 0.5, 0.75, 0.9, 1]],
	['acos', Math.acos, [-1, -0.9, -0.5, -0.1, 0.1, 0.25, 0.5, 0.75, 0.9, 1]],
	['atan', Math.atan, [-100, -2, -1, -0.5, 0.1, 0.5, 1, 2, 10, 100]],
	['exp', Math.exp, [-10, -1, -0.5, 0.1, 0.5, 1, 2, 5, 10]],
	['log', Math.log, [0.001, 0.1, 0.5, 0.9, 1.1, 2, 10, 1000, 1e10]],
	['sqrt', Math.sqrt, [0.001, 0.5, 2, 3, 10, 12345, 1e10]],
];
const accurate = (names: readonly string[]) => test(`accuracy of ${names.join(', ')}`, async t => {
	for (const [name, host, at] of ACCURACY.filter(([name]) => names.includes(name))) await t.test(name, () => {
		const result = cartOutcome(`accuracy of ${name}`, `return ${at.map(x => `math.${name}(${x})`).join(', ')}`);
		assert.ok('values' in result);
		at.forEach((x, index) => {
			const got = (result.values[index] as { float: number }).float, want = host(x);
			assert.ok(Math.abs(got - want) <= 2e-6 * Math.max(1, Math.abs(want)), `math.${name}(${x}) is ${got}, expected ${want}`);
		});
	});
});
accurate(['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'exp', 'log', 'sqrt']);

test('atan with two arguments gives the angle in the right quadrant', () => {
	const at: readonly [number, number][] = [[1, 1], [1, -1], [-1, -1], [-1, 1], [0.5, -2], [3, 0.25], [1e-9, -1]];
	const result = cartOutcome('atan with two arguments', `return ${at.map(([y, x]) => `math.atan(${y}, ${x})`).join(', ')}, math.atan(0, -1), math.atan(-0.0, -1), math.atan(1, 0), math.atan(-1, 0)`);
	assert.ok('values' in result);
	const want = [...at.map(([y, x]) => Math.atan2(y, x)), Math.PI, -Math.PI, Math.PI / 2, -Math.PI / 2];
	want.forEach((value, index) => {
		const got = (result.values[index] as { float: number }).float;
		assert.ok(Math.abs(got - value) <= 2e-6 * Math.max(1, Math.abs(value)), `case ${index} is ${got}, expected ${value}`);
	});
});

check('random', [
	['random gives a Float in [0, 1), or an Integer in the given range', `local ok = true
for _ = 1, 200 do
	local f, a, b = math.random(), math.random(6), math.random(-2, 2)
	ok = ok and f >= 0 and f < 1 and math.type(f) == 'float' and a >= 1 and a <= 6 and math.type(a) == 'integer' and b >= -2 and b <= 2
end
local seen = {} for _ = 1, 200 do seen[math.random(3)] = true end
return ok, seen[1] and seen[2] and seen[3], math.random(5, 5), math.type(math.random(0)), (pcall(math.random, 2, 1)), (pcall(math.random, 1, 2, 3))`, [true, true, 5, 'integer', false, false]],
	['the same seed gives the same sequence', `math.randomseed(42) local a, b = math.random(1000), math.random()
math.randomseed(42) local c, d = math.random(1000), math.random()
math.randomseed(43) local e, f = math.random(1000000), math.random(1000000)
math.randomseed(42)
return a == c, b == d, e ~= math.random(1000000) or f ~= math.random(1000000)`, [true, true, true]],
]);

check('os', [
	['time makes a time from a date table, noon when no hour is given', `return os.time({ year = 2026, month = 12, day = 11 }), os.time({ year = 2026, month = 12, day = 11, hour = 8, min = 30, sec = 15 }), (pcall(os.time, { year = 2026 }))`,
		[1796990400, 1796977815, false]],
	['time normalises fields that are out of range', `return os.time({ year = 2026, month = 13, day = 31 }), os.time({ year = 2026, month = 12, day = 11, hour = 36 }) - os.time({ year = 2026, month = 12, day = 12, hour = 12 })`, [1801396800, 0]],
	['date formats a time, in UTC with !', `local at = 1796977815
return os.date('!%Y-%m-%d %H:%M:%S', at), os.date('!%y %j %%', at), os.date('!%d/%m', 0)`, ['2026-12-11 08:30:15', '26 345 %', '01/01']],
	['date gives a table for *t', `local t = os.date('!*t', 1796977815)
return t.year, t.month, t.day, t.hour, t.min, t.sec, t.wday, t.yday, t.isdst`, [2026, 12, 11, 8, 30, 15, 6, 345, false]],
	['time without arguments, clock and difftime', `local now, clock = os.time(), os.clock()
return math.type(now), type(clock), clock >= 0, os.difftime(10, 4), (pcall(os.date, '%Ez'))`, ['integer', 'number', true, float(6), false]],
]);

sameOnNativeMachine();
