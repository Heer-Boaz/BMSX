import { valueBool, valueInteger } from '../../machine/ts/machine/cpu/value';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCartlibCaseRom, readCartlibCaseResults } from '../helpers/cartlib_cpu';

for (const optLevel of [3] as const) test(`firmware load binds ordinary globals, not caller-image ordinals, at O${optLevel}`, () => {
	const rom = createCartlibCaseRom('', { optLevel });
	const index = rom.add(`
return pcall(function()
local loader<const> = load
score = 7
shared = { value = 12, method = function(self, n) return self.value + n end }
local chunk<const> = assert(loader([=[
	score = score + 2
	local score = score * 3
	shared.value = shared.value + score
	return score, shared.value, shared:method(2), absent, false
]=]))
local a, b, c, d, e = chunk()
assert(a == 27 and b == 39 and c == 41 and d == nil and e == false)
assert(score == 9 and shared.value == 39)
-- Neither public access-function mutation nor changing the caller's image
-- changes the boot primitives captured by the compiler.
local get<const>, set<const> = getglobal, setglobal
getglobal = false
setglobal = false
local changed<const> = assert(loader('score = score + 3; return score'))
assert(changed() == 12 and score == 12)
getglobal = get
setglobal = set
local closure<const> = assert(loader([=[
	local offset = 1
	return function(n)
		offset = offset + n
		score = score + offset
		return score
	end
]=]))()
assert(closure(2) == 15)
score = 100
assert(closure(3) == 106)
local env = { score = 40, shared = shared }
local isolated<const> = assert(loader('score = score + 2; return score, shared', nil, 't', env))
local isolated_score, object = isolated()
assert(isolated_score == 42 and env.score == 42 and score == 106 and object == shared)
local projected<const> = assert(loader([=[
	local captured<const> = ...
	return function(test, value)
		if test then return blua32.tag(captured), blua32.payload(value) end
		return blua32.tag(value), blua32.payload(captured)
	end
]=]))(27)
local t, p = projected(true, 91)
assert(t == blua32.tag(27) and p == 91)
t, p = projected(false, false)
assert(t == blua32.tag(false) and p == 27)
local tuple<const> = assert(loader('return score, nil, false, score + 1'))
local first, second, third, fourth = tuple()
assert(first == 106 and second == nil and third == false and fourth == 107)
local loop<const> = assert(loader([=[
	local i = 0
	while i < 3 do score = score + 1; i = i + 1 end
	for j = 1, 3 do score = score + j end
	return score
]=]))
assert(loop() == 115)
local failure<const> = assert(loader('score = 116; error("retained")'))
local ok, message = pcall(failure)
assert(not ok and message == 'retained' and score == 116)
local nested<const> = assert(loader('return load("return score + 1")()'))
assert(nested() == 117)
local unset<const> = assert(loader('fresh = false; fresh = nil; return fresh'))
assert(unset() == nil and get('fresh') == nil)
-- Loading does not reserve or snapshot globals. A declaration introduced later
-- must be visible to an already compiled RAM closure.
local later<const> = assert(loader('return introduced_later'))
set('introduced_later', 19)
assert(later() == 19)
local banks<const> = assert(loader('irq = 25; return irq, __bmsx_next'))
local ordinary_irq, ordinary_primitive = banks()
assert(ordinary_irq == 25 and ordinary_primitive == nil and get('irq') == 25)
return score, shared.value, closure(0)
end)
`);
	const cpu = rom.run(index, 30_000_000);
	assert.deepEqual(readCartlibCaseResults(cpu), [valueBool(true), valueInteger(116), valueInteger(39), valueInteger(122)]);
});

test('generated syntax retains lexical symbol identity and shares global lowering', () => {
	const rom = createCartlibCaseRom('', { optLevel: 3 });
	const index = rom.add(`
return pcall(function()
local f<const> = lua_compiler.syntax_factory
score = 17
local source<const> = f.chunk(f.block({ f.return_statement({ f.identifier('score') }) }))
assert(lua_compiler.compile_syntax(source, '=global-syntax')() == 17)
local symbol<const> = f.generated_symbol('score')
local missing<const> = f.chunk(f.block({ f.return_statement({ f.reference(symbol) }) }))
local ok, message = pcall(lua_compiler.compile_syntax, missing, '=missing-lexical')
assert(not ok and string.find(message, 'unknown local or function parameter') ~= nil)
return true
end)
`);
	const cpu = rom.run(index, 2_000_000);
	assert.deepEqual(readCartlibCaseResults(cpu), [valueBool(true), valueBool(true)]);
});

test('retained RAM global access survives collection and restore without per-access guest allocation', () => {
	const rom = createCartlibCaseRom(`
score = 0
advance = assert(load('for i = 1, 10000 do score = score + 1 end; return score'))
assert(advance() == 10000)
score = 0
collectgarbage('collect')
`, { optLevel: 3 });
	const index = rom.add(`
local initial<const> = score
local bytes<const> = collectgarbage('count')
local result<const> = advance()
return initial, result, score, bytes == collectgarbage('count')
`);
	// Each case starts from the same saved guest checkpoint.
	for (let attempt = 0; attempt < 2; ++attempt) {
		const cpu = rom.run(index, 30_000_000);
		assert.deepEqual(readCartlibCaseResults(cpu),
			[valueInteger(0), valueInteger(10000), valueInteger(10000), valueBool(true)]);
	}
});

test('explicit collector SVCs preserve values rooted only in the suspended stack', () => {
	const rom = createCartlibCaseRom('', { optLevel: 3 });
	const index = rom.add(`
local weak = setmetatable({}, { __mode = 'v' })
local function collect_with_stack_root()
	local value = { 27 }
	weak[1] = value
	local finished = false
	for i = 1, 100 do
		if collectgarbage('step') then finished = true break end
	end
	collectgarbage('collect')
	return finished and weak[1] == value and value[1] == 27
end
return collect_with_stack_root()
`);
	assert.deepEqual(readCartlibCaseResults(rom.run(index, 30_000_000)), [valueBool(true)]);
});

test('AOT and loaded conditions read the namespace tag word without treating zero as false', () => {
	const rom = createCartlibCaseRom('', { optLevel: 3 });
	const condition = `
if truth_nil or truth_false or not truth_zero or not truth_empty then return false end
return true
`;
	const index = rom.add(`
truth_nil, truth_false, truth_zero, truth_empty = nil, false, 0, ''
local loaded<const> = assert(load(${JSON.stringify(condition)}))
local authored<const> = function() ${condition} end
return authored(), loaded()
`);
	assert.deepEqual(readCartlibCaseResults(rom.run(index, 30_000_000)), [valueBool(true), valueBool(true)]);
});

test('concatenation borrows dynamic payload/tag pairs in AOT and loaded code', () => {
	const rom = createCartlibCaseRom('', { optLevel: 3 });
	const index = rom.add(`
local authored = function(a, b, c, d) return a .. b .. c .. d end
local loaded = assert(load('return function(a, b, c, d) return a .. b .. c .. d end'))()
local result = '[7-0.0]'
return authored('[', 7, -0.0, ']') == result,
	loaded('[', 7, -0.0, ']') == result,
	string.char(65, 66) == 'AB'
`);
	assert.deepEqual(readCartlibCaseResults(rom.run(index, 30_000_000)), [true, true, true].map(valueBool));
});

for (const optLevel of [3] as const) test(`firmware string-id expressions preserve computed strings and scalar calls at O${optLevel}`, () => {
	const rom = createCartlibCaseRom('', { optLevel });
	const index = rom.add(`
return pcall(function()
local literal<const> = 'literal'
local dynamic = 'com' .. 'puted'
local calls = 0
local obtain = function(...)
 calls = calls + 1
 return dynamic, 'discarded'
end
local chunk<const> = assert(load([=[
 local text = 'local'
 local captured = function() return text end
 local first = &obtain()
 return &'literal', &dynamic, &text, &&captured(), first, values[&dynamic], &obtain()
]=], '=string-id', 't', { dynamic = dynamic, obtain = obtain, values = { computed = 17 } }))
local a, b, c, d, e, f, g, h = chunk()
return a == literal and b == dynamic and c == 'local' and d == 'local'
 and e == dynamic and f == 17 and g == dynamic and h == nil and calls == 2
end)
`);
	const cpu = rom.run(index, 30_000_000);
	assert.deepEqual(readCartlibCaseResults(cpu), [valueBool(true), valueBool(true)]);
});

for (const optLevel of [3] as const) test(`generated string-id syntax accepts a computed operand at O${optLevel}`, () => {
	const rom = createCartlibCaseRom('', { optLevel });
	const index = rom.add(`
return pcall(function()
obtain = function(...) return 'string', 'discarded' end
local f<const> = lua_compiler.syntax_factory
local expression<const> = f.unary_expression(f.syntax.unary_string_id,
 f.call_expression(f.identifier('obtain'), {}))
local chunk<const> = f.chunk(f.block({ f.return_statement({ expression }) }))
local value, extra = lua_compiler.compile_syntax(chunk, '=string-id-syntax')()
return value == 'string' and extra == nil
end)
`);
	const cpu = rom.run(index, 30_000_000);
	assert.deepEqual(readCartlibCaseResults(cpu), [valueBool(true), valueBool(true)]);
});

test('loaded while and numeric-for loops service pending BIOS work without HALT', () => {
	const rom = createCartlibCaseRom('', { optLevel: 3 });
	const index = rom.add(`
local wake<const>: *word = 0x08040000
local env<const> = { post = function() *wake = 1 end, pending = function() return *wake end }
local run<const> = assert(load([=[
	local i = 0
	post()
	while i < 2 do i = i + 1 end
	local after_while = pending()
	post()
	for j = 1, 2 do i = i + j end
	return after_while, pending(), i
]=], '=poll', 't', env))
return run()
`);
	const cpu = rom.run(index, 10_000_000);
	assert.deepEqual(readCartlibCaseResults(cpu), [0, 0, 5].map(valueInteger));
});
