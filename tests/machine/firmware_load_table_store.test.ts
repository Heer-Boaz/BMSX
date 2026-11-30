import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import assert from 'node:assert/strict';
import test from 'node:test';

import { valueBool, valueFloat, valueFloatBits, valueInteger, valueNil } from '../../machine/ts/machine/cpu/value';
import { createCartlibCaseRom, createCartlibProgramHarness, readCartlibCaseResults } from '../helpers/cartlib_cpu';
import { runGuestToHalt } from '../helpers/cpu_test_harness';
import { nativeHeapReference } from '../helpers/native_heap/reference';

const rom = createCartlibCaseRom('', { optLevel: 3 });

const loadedPower = rom.add(`
local chunk<const> = assert(load('local x = 2; local zero = 0.0; local minimum = -2147483647 - 1; return x ^ 3 ^ 2, -x ^ 2, x ^ -2, x ^ -149, x ^ -150, x ^ 128, -zero, -minimum'))
return chunk()
`);

test('loaded exponentiation uses the BIOS and respects right associativity and unary precedence', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(loadedPower)), [valueFloat(512), valueFloat(-4), valueFloat(0.25), valueFloatBits(1), valueFloatBits(0), valueFloatBits(0x7f800000), valueFloatBits(0x80000000), valueInteger(-2147483648)]);
});

const loadedLength = rom.add(`
local size<const> = assert(load('return function(x) return #x end'))()
local calls = 0
local subject = {}
setmetatable(subject, { __len = function(a, b)
	if a == subject and b == subject then calls = calls + 1 end
	return 17, 91
end })
local n, extra = size(subject)
return n, extra, calls, size('abc'), size({ 7, false })
`);

const loadedIndexChain = rom.add(`
local lookup<const> = assert(load('return function(t, key) return t[key] end'))()
local inherited = { present = false }
local child = setmetatable({}, { __index = inherited })
setmetatable(inherited, { __index = function(receiver, key)
	return receiver == inherited and key == 'absent' and 27 or 0
end })
return lookup(child, 'present'), lookup(child, 'absent'), rawget(child, 'absent')
`);

test('loaded reads carry a pair through table-valued __index links and preserve the method receiver', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(loadedIndexChain)),
		[valueBool(false), valueInteger(27), valueNil()]);
});

test('AOT and loaded table conditions consume the software tag and evaluate __index once', () => {
	const condition = `return function(t, key)
		if t[1] or t[key] or t.absent or not t.zero or not t.inherited then return false end
		return true
	end`;
	const index = rom.add(`
local authored = (function() ${condition} end)()
local loaded = assert(load(${JSON.stringify(condition)}))()
local probes = 0
local t = setmetatable({ false, zero = 0, flag = false }, { __index = function(_, key)
	probes = probes + 1
	if key == 'inherited' then return '' end
end })
return authored(t, 'flag'), loaded(t, 'flag'), probes
`);
	assert.deepEqual(readCartlibCaseResults(rom.run(index)), [valueBool(true), valueBool(true), valueInteger(4)]);
});

test('loaded length passes a word pair and preserves the metamethod receiver', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(loadedLength)),
		[valueInteger(17), valueNil(), valueInteger(1), valueInteger(3), valueInteger(2)]);
});

const loadedArithmetic = rom.add(`
local chunk<const> = assert(load([=[
	local a = -5; local b = 2; local f = 2.5
	local t = { k = 4.5 }
	word_operand = 3
	local from_capture = function()
		return f * word_operand
	end
	return a + b, a - b, a * b, a / b, a // b, a % b, a + f, a - f, a * f,
		t.k + word_operand, from_capture()
]=]))
local authored = function(a, b)
	local sum = a
	sum += b
	return sum, a - b, a * b
end
local ai, bi, ci = authored(-5, 2)
local af, bf, cf = authored(-5.0, 2.5)
local am, bm, cm = authored(-5, 2.5)
local ok = pcall(authored, false, 2)
return ai, bi, ci, af, bf, cf, am, bm, cm, ok, chunk()
`);

const authoredDivision = rom.add(`
local function divide(a, b)
	a /= b
	return a
end
local function divmod(a, b)
	local q = a // b
	a %= b
	return q, a
end
local qi, ri = divmod(-7, 3)
local qf, rf = divmod(-7.0, 3)
local ok_left = pcall(divide, false, 2)
local ok_right = pcall(divide, 2, false)
return divide(-7, 2), divide(-7, 2.0), divide(-7.0, 2), divide(-7.0, 2.0), ok_left, ok_right, qi, ri, qf, rf
`);

const authoredBitwise = rom.add(`
local function invert(value)
	return ~value
end
local function combine(a, b)
	return a & b, a | b, a ~ b, a << b, a >> b
end
local loaded<const> = assert(load('local a = 13.0; local b = 3; return a & b'))
local fraction = pcall(invert, 0.5)
local nonnumber = pcall(combine, false, 2)
local x, y, z, l, r = combine(13.0, 3)
local _, _, _, reverse, saturated = combine(13, -32.0)
return invert(5), invert(5.0), invert(-2147483648.0), fraction, nonnumber, x, y, z, l, r, reverse, saturated, loaded()
`);

test('AOT and loaded bitwise operations coerce exact floats in guest code', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(authoredBitwise)), [
		valueInteger(-6), valueInteger(-6), valueInteger(2147483647), valueBool(false), valueBool(false),
		valueInteger(1), valueInteger(15), valueInteger(14), valueInteger(104), valueInteger(1),
		valueInteger(0), valueInteger(0), valueInteger(1),
	]);
});

test('AOT division and remainder distinguish integer and float operands', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(authoredDivision)), [
		valueFloat(-3.5), valueFloat(-3.5), valueFloat(-3.5), valueFloat(-3.5), valueBool(false), valueBool(false),
		valueInteger(-3), valueInteger(2), valueFloat(-3), valueFloat(2),
	]);
});

test('AOT and loaded arithmetic preserve integer, float and mixed representations', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(loadedArithmetic)), [
		valueInteger(-3), valueInteger(-7), valueInteger(-10),
		valueFloat(-2.5), valueFloat(-7.5), valueFloat(-12.5),
		valueFloat(-2.5), valueFloat(-7.5), valueFloat(-12.5), valueBool(false),
		valueInteger(-3), valueInteger(-7), valueInteger(-10), valueFloat(-2.5), valueInteger(-3), valueInteger(1),
		valueFloat(-2.5), valueFloat(-7.5), valueFloat(-12.5), valueFloat(7.5), valueFloat(7.5),
	]);
});

const loadedEquality = rom.add(`
local chunk<const> = assert(load([=[
  local i = 16777217
  local rounded = 16777216.0
  local exact = 16777216
  local negative_zero = -0.0
  local zero = 0.0
  local nan = zero / zero
  local distinct = false
  if i ~= rounded then distinct = true end
  return distinct, i == rounded, rounded == exact, negative_zero == zero, nan == nan, false == nil
]=]))
local both = function(a, b)
	if a ~= b then return 1 end
	return 0
end
local is_nil = function(a) return a == nil end
return both(16777217, 16777216.0), both(0, -0.0), both(false, nil), is_nil(false), is_nil(nil), chunk()
`);

test('AOT and loaded equality use exact mixed numeric comparison and Lua tag identity', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(loadedEquality)),
		[valueInteger(1), valueInteger(0), valueInteger(1), ...[false, true, true, false, true, true, false, false].map(valueBool)]);
});

const loadedOrdering = rom.add(`
local chunk<const> = assert(load([=[
  local i = 16777217
  local rounded = 16777216.0
  local zero = 0.0
  local nan = zero / zero
  local prefix = 'abc'
  local longer = 'abcd'
  local branch = false
  if i > 16777216 then branch = true end
  local visits = 0
  for value = i, rounded do visits = visits + 10 end
  local step = -0.5
  for value = 1.5, 0.5, step do visits = visits + 1 end
  return branch, rounded < i, i <= rounded, nan >= i, i < nan, prefix < longer, longer <= prefix, visits
]=]))
local aot = function(left, right)
	if left >= right then return false end
	return left < right
end
return aot('abc', 'abcd'), aot('abcd', 'abc'), chunk()
`);

test('AOT and loaded ordering consume the BIOS predicate word', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(loadedOrdering)),
		[...[true, false, true, true, false, false, false, true, false].map(valueBool), valueInteger(3)]);
});

const logicalNot = rom.add(`
local loaded<const> = assert(load('return function(x) x = not x; return x end'))()
local short_circuit<const> = assert(load(
	'return function(zero, disabled, probe) return zero or probe(), disabled and probe(), zero and probe(), disabled or probe() end'))()
local hits = 0
local function probe() hits = hits + 1; return 12 end
local first, second, third, fourth = short_circuit(0, false, probe)
local authored<const> = function(x) x = not x; return x end
return loaded(false), loaded(0), loaded(''), authored(false), authored(0), authored(''), first, second, third, fourth, hits
`);

test('authored and loaded logical operations preserve values and short-circuit', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(logicalNot)),
		[...[true, false, false, true, false, false].map(valueBool),
			valueInteger(0), valueBool(false), valueInteger(12), valueInteger(12), valueInteger(2)]);
});

const closedCapture = rom.add(`
local function authored()
	local captured = 3
	return function() return captured end, function(value) captured = value end
end
local make<const> = assert(load([=[
	return function()
		local captured = 3
		return function() return captured end, function(value) captured = value end
	end
]=]))()
local read<const>, write<const> = make()
local first<const> = read()
write(-0.0)
local second<const> = read()
write(true)
local read_authored<const>, write_authored<const> = authored()
write_authored(-0.0)
local authored_float<const> = read_authored()
write_authored(true)
return first, second, read(), authored_float, read_authored()
`);

test('closed capture pairs preserve payload and tag in AOT and loaded code', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(closedCapture)),
		[valueInteger(3), valueFloat(-0.0), valueBool(true), valueFloat(-0.0), valueBool(true)]);
});

const openCapture = rom.add(`
local function authored()
	local captured = -0.0
	local calls = { function() return captured end, function(value) captured = value end }
	local before = calls[1]()
	calls[2](false)
	return before, calls[1]()
end
local loaded = assert(load([=[
	local captured = -0.0
	local calls = { function() return captured end, function(value) captured = value end }
	local before = calls[1]()
	calls[2](false)
	return before, calls[1]()
]=]))
local before, after = authored()
return before, after, loaded()
`);

test('open capture reads and writes preserve payload and tag before the defining frame returns', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(openCapture)),
		[valueFloat(-0.0), valueBool(false), valueFloat(-0.0), valueBool(false)]);
});

const direct = rom.add(`
local chunk<const> = assert(load([=[
  local t = { 11, name = 22, [3] = 33 }
  t.name = 9
  t[4] = 5
  t[1] = nil
  return t
]=]))
local t = chunk()
return t.name, t[4], t[1], t[3]
`);

test('loaded constructors and assignments preserve table values and erasure', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(direct)), [valueInteger(9), valueInteger(5), valueNil(), valueInteger(33)]);
});

const scalarTags = rom.add(`
local chunk = assert(load([=[
  local t = {7, name = 1}
  t.name = false
  t[1] = true
  local a = t.name
  local b = t[1]
  t[1] = -1.5
  t.name = 1.5
  return a, b, t[1], t.name
]=]))
return chunk()
`);

test('loaded array and hash hits preserve literal Boolean tags and Float payloads', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(scalarTags)), [valueBool(false), valueBool(true), valueFloat(-1.5), valueFloat(1.5)]);
});

const forwarded = rom.add(`
local seen = 0
local count = 0
local payload<const> = {}
local replacement<const> = {}
local resolved<const> = {}
local original<const> = setmetatable({}, { __newindex = resolved })
setmetatable(resolved, { __newindex = function(receiver, key, value)
  assert(receiver == resolved and key == 2 and math.type(key) == 'float' and value == payload)
  count = count + 1
  return false, 99
end })
local env<const> = {
  original = original, replacement = replacement, payload = payload,
  mark = function(digit, value) seen = 10 * seen + digit; return value end,
}
setmetatable(env, { __newindex = function(receiver, key, value)
  assert(receiver == env and key == 'created' and value == payload)
  count = count + 10
end })
local chunk<const> = assert(load([=[
  local receiver = original
  local key = 2.0
  local index = function() return mark(1, key) end
  local update = function()
    receiver = replacement
    key = 9
    return mark(2, payload)
  end
  receiver[index()] = update()
  receiver[4] = 13
  original[2.0] = payload
  created = payload
  return replacement[4], original[2], created
]=], '=table-metatable', 't', env))
local status, value, unseen, absent = pcall(chunk)
return status, value, unseen, absent, seen, count
`);

test('loaded assignment samples the lvalue before the RHS and forwards the original tagged key to the resolved method', () => {
	const cpu = rom.run(forwarded);
	assert.deepEqual(readCartlibCaseResults(cpu), [
		valueBool(true), valueInteger(13), valueNil(), valueNil(), valueInteger(12), valueInteger(12),
	]);
});

test('ordinary table stores leave loaded lexical values and open vararg returns intact', () => {
	const { cpu } = createCartlibProgramHarness(`
local make<const> = assert(load([=[
  return function(t, ...)
    t[1] = (...)
    t[2] = 8
    return t[1], t[2], ...
  end
]=]))
local values<const> = table.pack(pcall(make(), { 7 }, nil, false, 9, nil))
assert(values.n == 7 and values[1] == true and values[2] == nil and values[3] == 8)
assert(values[4] == nil and values[5] == false and values[6] == 9 and values[7] == nil)
local first<const> = assert(load('return function(...) local v = ...; return v end'))()
assert(first() == nil and first(false, 9) == false and first(37) == 37)
vararg_verified = 1
`);
	runGuestToHalt(cpu, 20_000_000);
	assert.equal(readStockGlobalValue(cpu.memory, nativeHeapReference(cpu).stringPool.find('vararg_verified')!), valueInteger(1));
});

const publication = rom.add(`
local chunk<const> = assert(load([=[
  local old = {}
  local t = old
  local observe = function() return t end
  t = { before = observe(), after = observe() }
  return t.before == old, t.after == old, t == old
]=]))
return chunk()
`);

test('a captured destination still names its old table throughout loaded constructor field evaluation', () => {
	const cpu = rom.run(publication);
	assert.deepEqual(readCartlibCaseResults(cpu), [valueBool(true), valueBool(true), valueBool(false)]);
});

const redirected = rom.add(`
local write = assert(load('return function(t,v) t[-255] = v end'))()
local calls = 0
local target = setmetatable({[-255]=9}, {__newindex=function() calls=calls+1 end})
local source = setmetatable({}, {__newindex=target})
write(source,17)
return calls, rawget(source,-255), rawget(target,-255)
`);

test('loaded assignment overwrites an existing key after __newindex redirection', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(redirected)), [valueInteger(0), valueNil(), valueInteger(17)]);
});

const retained = rom.add(`
local write = assert(load('return function(t,v) t.name=v end'))()
local t = {name=12}
write(t,nil)
local calls = 0
setmetatable(t, {__newindex=function(receiver,key,value)
  assert(receiver == t and key == 'name' and value == false)
  calls = calls + 1
end})
write(t,false)
setmetatable(t,nil)
write(t,19)
return calls,t.name
`);

test('a loaded field store deletes the mapping and honors __newindex on the next write', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(retained)), [valueInteger(1), valueInteger(19)]);
});

const mixedKeys = rom.add(`
local write = assert(load('return function(t,k,v) t[k]=v end'))()
local t = {3, edge=7}
write(t,1.0,11)
write(t,false,22)
write(t,'edge',false)
write(t,'edge',nil)
return t[1],t[false],t.edge,#t
`);

test('one loaded store preserves integral Float aliases, Boolean keys, and dynamic String deletion', () => {
	assert.deepEqual(readCartlibCaseResults(rom.run(mixedKeys)), [valueInteger(11), valueInteger(22), valueNil(), valueInteger(1)]);
});
