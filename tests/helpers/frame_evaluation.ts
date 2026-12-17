import { readFileSync } from 'node:fs';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { linkTestSystemBlua32 } from './blua32';
import { BIOS_STRING_INDEX_MODULE } from '../../toolchain/ts/rompack/system';
import { biosModules } from './required_modules';
import { systemCaseSource } from './system_case_rom';

/** Actual firmware compiler/REPL and the production packed diagnostic directory. */
function compileFrameEvaluationProgram(execution: string, optLevel: 0 | 3, includeDiagnostics = true) {
	const source = `require('base')
table = require('table')
string = require('string')
coroutine = require('coroutine')
lua_compiler = require('compiler/api')
load = lua_compiler.load
repl = require('shell/repl')
frame_bindings = require('debug/frame')
require('frame_test/primitives')
escaped = false
optimization_level = ${optLevel}
${execution}`;
	const { chunk } = parseLuaChunk(source, 'frame_test');
	const modules = biosModules([chunk], [
		{ path: 'tty/console', source: 'return { write = function() end, end_line = function() end }' },
		{ path: 'frame_test/primitives', source: `frame_count = __bmsx_frame_count
frame_header = __bmsx_frame_header
get_frame_register = __bmsx_get_frame_register
set_frame_register = __bmsx_set_frame_register
get_frame_upvalue = __bmsx_get_frame_upvalue
set_frame_upvalue = __bmsx_set_frame_upvalue` },
	]);
	return linkTestSystemBlua32(compileLuaChunkToProgram(chunk, modules, { entrySource: source, optLevel, programDomain: 'system', stringIndexModule: BIOS_STRING_INDEX_MODULE }),
		includeDiagnostics ? new Map([{ path: 'frame_test', source }, ...modules].map(module => [module.path, { displayPath: `${module.path}.lua`, source: module.source }])) : null);
}

export function compileFrameEvaluationTest(body: string, optLevel: 0 | 3, includeDiagnostics = true) {
	return compileFrameEvaluationProgram(`return pcall(function()\n${body}\nend)`, optLevel, includeDiagnostics);
}

export const suspendedScopeCases = new Set(['capture_exits', 'coroutine', 'completion_injection', 'for_close_restore', 'table_join', 'error_objects', 'pattern_matches']);

/** Run the physical scopes and firmware compiler in one installed image. */
export function compileFrameEvaluationCaseRom(cases: readonly [string, string][], optLevel: 0 | 3) {
	return compileFrameEvaluationProgram(systemCaseSource(cases.map(([name, body]) => [name,
		`fixture_restore_scope = ${suspendedScopeCases.has(name)}
fixture_inject_completion = ${name === 'completion_injection'}
${body}`])), optLevel);
}

const callArguments = readFileSync('tests/fixtures/lua_call_arguments.lua', 'utf8');
const captureExits = readFileSync('tests/fixtures/lua_capture_exits.lua', 'utf8');

const patternMatches = readFileSync('tests/fixtures/lua_pattern_matches.lua', 'utf8');
const floatDisplay = readFileSync('tests/fixtures/lua_float_display.lua', 'utf8');
const errorObjects = readFileSync('tests/fixtures/lua_error_objects.lua', 'utf8');
const booleanSlots = readFileSync('tests/fixtures/lua_boolean_slots.lua', 'utf8');
const tableJoin = readFileSync('tests/fixtures/lua_table_join.lua', 'utf8');
const listResults = readFileSync('tests/fixtures/lua_list_results.lua', 'utf8');
const genericFor = readFileSync('tests/fixtures/lua_generic_for_close.lua', 'utf8');
const numericFor = readFileSync('tests/fixtures/lua_numeric_for.lua', 'utf8');

const visitArray = `return function(t, start, stop, step, offset)
  local total = 0
  for i = start, stop, step do
    local k = i + offset
    t[k] = (t[k] or 0) + 1
    total = total + t[k]
    t = t.next
  end
  return total
end`;

const indexChains = readFileSync('tests/fixtures/lua_index_chains.lua', 'utf8');

export const frameEvaluationCases = {
	index_chains: `
local function rom()
${indexChains}
end
assert(rom()(64))
local loaded = assert(load([=[
${indexChains}
]=]))
assert(loaded()(128))
return true`,
	pattern_matches: `
local function rom()
${patternMatches}
end
assert(rom())
assert(assert(load([=[${patternMatches}]=]))())
local it = string.gmatch('abc', '()a*()')
local first, last = it()
assert(first == 1 and last == 2)
halt_until_irq
first, last = it()
assert(first == 3 and last == 3)
first, last = it()
assert(first == 4 and last == 4 and it() == nil)
return true`,
	call_arguments: `
local function rom()
${callArguments}
end
assert(rom())
assert(assert(load([=[${callArguments}]=]))())
return true`,
	float_display: `
local function rom()
${floatDisplay}
end
assert(rom())
assert(assert(load([=[${floatDisplay}]=]))())
return true`,
	error_objects: `
local function rom()
${errorObjects}
end
assert(rom())
assert(assert(load([=[${errorObjects}]=]))())
-- A real allocator refusal is caught, but is not a message-handler call.
local calls = 0
local function exhaust() return string.rep('x', 0x1000000) end
local ok, err = xpcall(exhaust, function() calls = calls + 1 end)
assert(not ok and type(err) == 'string' and calls == 0)
ok, err = xpcall(error, function() calls = calls + 1; return exhaust() end, false)
assert(not ok and type(err) == 'string' and calls == 1)
-- Rewind while handling a new error in the original message handler.
-- The captured call count, handler and error value must still agree.
local marker = {}
ok, err = xpcall(error, function(v)
 if v == marker then calls = calls + 1; error(false) end
 halt_until_irq
 return v
end, marker)
assert(not ok and err == false and calls == 2)
return true`,
	boolean_slots: `
local function rom()
${booleanSlots}
end
assert(rom())
assert(assert(load([=[${booleanSlots}]=]))())
return true`,
	table_join: `
local function rom()
${tableJoin}
end
assert(rom()(function() halt_until_irq end))
assert(assert(load([=[${tableJoin}]=]))()(function() end))
return true`,
	list_results: `
local function rom()
${listResults}
end
assert(rom())
assert(assert(load([=[${listResults}]=]))())
local chunk = assert(load('return {...}'))
local root = chunk(5, nil, 7)
assert(root[1] == 5 and root[2] == nil and root[3] == 7)
local shared = {}
local original = select
select = function() error('table.pack must not call global select') end
local packed, empty = table.pack(nil, shared, nil, shared, nil), table.pack()
select = original
assert(packed.n == 5 and packed[1] == nil and packed[2] == shared and packed[4] == shared and packed[5] == nil and empty.n == 0)
local indexed = setmetatable({}, {__index = table.pack})
local args = indexed.missing
assert(args.n == 2 and args[1] == indexed and args[2] == 'missing')
assert(load('return {1 2}') == nil and load('return function() return ... end') == nil)
return true`,
	for_close_restore: `
local err = {}
local count = 0
local function once() return 1 end
local co = coroutine.create(function()
 local ok, value = pcall(function()
  for a in once, nil, nil, setmetatable({}, {__close=function(_, e) assert(e==err); count=count+1 end}) do
   for b in once, nil, nil, setmetatable({}, {__close=function(_, e)
    assert(e==err and count==0)
    coroutine.yield(e)
    count=count+1
   end}) do error(err) end
  end
 end)
 assert(not ok and value==err and count==2)
end)
local alive, value = coroutine.resume(co)
assert(alive and value==err and count==0)
halt_until_irq
assert(coroutine.resume(co) and count==2 and coroutine.status(co)=='dead')
return true`,
	generic_for: `
assert(assert(load([=[${genericFor}]=]))())
-- Reuse the compiler's stack after unwinding through nested calls, including on hot paths.
for i = 1, 10 do
 assert(load('local x <const> = 1; x = 2') == nil)
 assert(load('return 1 +') == nil)
 assert(assert(load('return 1'))() == 1)
end
local invalid = load('for k,v in next,{} do k = 1 end')
assert(invalid == nil)
local visit = assert(load('local s=0; for k,v in next,... do v=v+1; s=s+v end; return s'))
assert(visit({2,3}) == 7)
return true`,
	numeric_for: `
local function rom()
${numericFor}
end
assert(rom() and assert(load([=[
${numericFor}
]=]))())
local invalid = load('for i=1,3 do i=0 end')
assert(invalid == nil)
return true`,
	numeric_for_arrays: `
local function rom()
${visitArray}
end
local function check(visit)
  local a, b = {}, {}
  for i = 1, 128 do a[i] = i end
  a.next = a
  assert(visit(a, 1, 128, 1, 0) == 8384)
  a.next, b.next = b, a
  assert(visit(a, 1, 5, 1, 0) == 17 and a[3] == 5 and b[2] == 1 and b[4] == 1)
  -- The first key wraps to 3, the next is a negative hash key; the final
  -- key 1 is not an upper bound on the earlier accesses.
  local wrapped = {10, 0, 42}
  wrapped.next = wrapped
  assert(visit(wrapped, 0x80000000, 0x7ffffffe, 0x7fffffff, 0x80000003) == 55)
  assert(wrapped[3] == 43 and wrapped[-2147483646] == 1 and wrapped[1] == 11)
end
check(rom())
check(assert(load([=[${visitArray}]=]))())
return true`,
	capture_exits: `
local function rom()
${captureExits}
end
local ram = assert(load([=[
${captureExits}
]=]))
for _, run in ipairs({rom, ram}) do
 local first, second, before, after = run()
 assert(first == 110 and second == 220 and before == 3 and after == 23)
end
-- Only the innermost RAM function survives the collection and restore.
-- Its local pool crosses the 8-bit field/operand limit, not the register limit.
local leaf = assert(load([=[
return function(value)
 return function()
  return function()
   local t = { ${Array.from({ length: 130 }, (_, i) => `k${i}='v${i}'`).join(', ')} }
   t.wide = t.k129
   return value, t.k0, t.wide, 100000 - value, value + 3.25
  end
 end
end
]=]))()(41)()
assert(leaf() == 41)
-- A directly emitted root must also retain its own K range, including
-- captured guest references, after its producer is gone.
local function make_predicate()
 local emit = lua_compiler.function_builder
 local fn = emit.new(1, '=predicate')
 emit.argument(fn, 1, 'enabled')
 local skip = emit.branch(fn, false, 0)
 emit.literal(fn, function(values, key) return values[key] end)
 emit.literal(fn, { name = 'active' })
 emit.argument(fn, 1, 'key')
 emit.call(fn, 2, 1)
 emit.equal(fn, nil)
 emit.negate(fn)
 emit.join(fn, skip)
 return emit.finish(fn)
end
local predicate = make_predicate()
assert(predicate({}) == nil)
halt_until_irq
assert(predicate({ enabled = true, key = 'name' }))
assert(predicate({ enabled = true, key = 'other' }) == false)
local v, first, last, difference, fraction = leaf()
assert(v == 41 and first == 'v0' and last == 'v129' and difference == 99959 and fraction == 44.25)
-- The early RETURN can be reached after the first closure, via goto.
local function factory(x)
 local read
 ::again::
 if read then return read, nil, x end
 read = function() return x end
 x = x + 1
 goto again
end
local a, middle, av = factory(10)
local b, _, bv = factory(20)
assert(middle == nil and a() == 11 and b() == 21 and av == 11 and bv == 21)
return true`,
	diagnostic_primitive_windows: `
local make<const> = function(seed)
 local captured = seed
 return coroutine.create(function(value, ...)
  coroutine.yield(value)
  select('#', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12)
  captured = captured + value
  return captured, value
 end)
end
local a<const>, b<const> = make(41), make(51)
local ok, value = coroutine.resume(a, 17)
assert(ok and value == 17)
ok, value = coroutine.resume(b, 27)
assert(ok and value == 27)
assert(frame_count(a) == 2 and frame_count(b) == 2)
local _<const>, _<const>, _<const>, _<const>, _<const>, _<const>, _<const>, reserved<const>, captures<const> = frame_header(a, 0.0)
-- A suspended frame extends to the frame above it: here the yield's.
assert(reserved >= 1 and captures == 1)
assert(get_frame_register(a, 0, 0.0) == 17 and get_frame_register(b, 0, 0) == 27)
set_frame_register(a, 0.0, reserved - 1, 73)
assert(get_frame_register(a, 0, reserved - 1) == 73)
set_frame_register(a, 0, 0, 17)
-- The yield's own frame holds its argument.
assert(get_frame_register(a, 1, 0) == 17)
assert(get_frame_upvalue(a, 0.0, 0.0) == 41 and get_frame_upvalue(b, 0, 0) == 51)
set_frame_upvalue(a, 0, 0, nil)
assert(get_frame_upvalue(a, 0, 0) == nil)
set_frame_upvalue(a, 0, 0, 43)
set_frame_upvalue(b, 0, 0, 53)
local reject<const> = function(operation, ...)
 local accepted, message = pcall(operation, ...)
 assert(not accepted and message == 'Invalid argument.', message)
 assert(frame_count(a) == 2 and frame_count(b) == 2)
 assert(get_frame_register(a, 0, 0) == 17 and get_frame_register(b, 0, 0) == 27)
 assert(get_frame_upvalue(a, 0, 0) == 43 and get_frame_upvalue(b, 0, 0) == 53)
end
local empty<const> = make(61)
assert(frame_count(empty) == 0)
for _, operation in ipairs({ frame_count, frame_header, get_frame_register, set_frame_register, get_frame_upvalue, set_frame_upvalue }) do
 reject(operation)
 reject(operation, nil, 0, 0, 99)
 for _, wrong in ipairs({ false, 17, 'thread', {} }) do reject(operation, wrong, 0, 0, 99) end
end
for _, operation in ipairs({ frame_header, get_frame_register, set_frame_register, get_frame_upvalue, set_frame_upvalue }) do
 reject(operation, a)
 reject(operation, empty, 0, 0, 99)
 for _, index in ipairs({ -1, 2, 0x80000, 0.5, '0' }) do reject(operation, a, index, 0, 99) end
end
for _, operation in ipairs({ get_frame_register, set_frame_register }) do
 reject(operation, a, 0)
 -- 400000H formerly wrapped both RAM planes back onto the valid R0.
 for _, index in ipairs({ -1, reserved, 0x400000, 0.5, '0' }) do reject(operation, a, 0, index, 99) end
end
for _, operation in ipairs({ get_frame_upvalue, set_frame_upvalue }) do
 reject(operation, a, 0)
 -- 100000H formerly wrapped the capture-word read back onto capture zero.
 for _, index in ipairs({ -1, captures, 0x100000, 0.5, '0' }) do reject(operation, a, 0, index, 99) end
end
reject(set_frame_register, a, 0, 0)
reject(set_frame_upvalue, a, 0, 0)
ok, value = coroutine.resume(a)
assert(ok and value == 60 and frame_count(a) == 0)
for _, operation in ipairs({ frame_header, get_frame_register, set_frame_register, get_frame_upvalue, set_frame_upvalue }) do
 local accepted, message = pcall(operation, a, 0, 0, 99)
 assert(not accepted and message == 'Invalid argument.', message)
end
ok, value = coroutine.resume(b)
assert(ok and value == 80 and frame_count(b) == 0)
return true`,
	grouped_results: `
local function pair() return 17, 23, nil end
local function empty() return select(2, 7) end
local function forward(...) return ... end
local function scalar(...) return ((...)) end
local a, b = (pair())
assert(a == 17 and b == nil)
a, b = pair()
assert(a == 17 and b == 23)
a, b = ((pair()))
assert(a == 17 and b == nil)
assert(select('#', forward(pair())) == 3)
assert(select('#', forward((pair()))) == 1)
assert(select('#', 1, (pair())) == 2)
assert(select('#', empty()) == 0)
assert(select('#', (empty())) == 1 and (empty()) == nil)
assert(select('#', scalar(31, 37)) == 1 and scalar(31, 37) == 31)
assert(select('#', scalar()) == 1 and scalar() == nil)
local function table_tail(...) return { 9, (...) } end
local values = { 7, (pair()) }
assert(values[1] == 7 and values[2] == 17 and values[3] == nil)
values = table_tail(31, 37)
assert(values[1] == 9 and values[2] == 31 and values[3] == nil)
local function factory() return pair, 99 end
assert(select('#', (factory())()) == 3)
local function iterator(state, control)
 if control == nil or control == 0 then return 1, state end
end
local function iterators() return iterator, 41, 0 end
local visited = 0
for key, value in (iterators()) do
 assert(key == 1 and value == nil)
 visited = visited + 1
end
for key, value in iterators() do
 assert(key == 1 and value == 41)
 visited = visited + 1
end
assert(visited == 2)
local loaded = assert(load('return (pair())'))
setglobal('pair', pair)
assert(select('#', loaded()) == 1 and loaded() == 17)
return true`,
	physical_frame: `
local shared = { count = 10 }
local exercise = function(value, ...)
 local index<const> = frame_count(coroutine.running()) - 2
 local ok, r, u, p, reader = repl.evaluate('return (function() return reg(0), upvalue(0), pc, reg end)()', '=physical', 'frame', index)
 assert(ok and r == value and u == shared and p > 0)
 assert(not pcall(reader, 0))
 assert(repl.evaluate('reg(0).answer = 42; upvalue(0).count = 11', '=physical', 'frame', index))
 assert(value.answer == 42 and shared.count == 11)
 return true
end
return exercise({})`,
	physical_header: `
local thread<const> = coroutine.running()
local index<const> = frame_count(thread) - 2
local address<const>, pc<const>, site<const>, completion<const>, domain<const>, exception<const>, protected<const> = frame_header(thread, index)
assert(select('#', frame_header(thread, index)) == 9)
-- The case is the target of a pcall, whose own frame lies below it: a builtin has no code and
-- no position, and it holds the call site.
assert(address > 0 and pc > 0 and site == 0)
assert(not completion and domain == 0xffffffff and not exception and protected)
local caller<const>, caller_pc<const>, caller_site<const> = frame_header(thread, index - 1)
assert(caller == 0 and caller_pc == 0 and caller_site > 0)
return true`,
	retired_scope_metadata: `
local weak<const> = setmetatable({}, { __mode = 'v' })
local exercise = function(value, ...)
 local index<const> = frame_count(coroutine.running()) - 2
 local names<const> = { value = { index = 0, upvalue = false, available = true, is_const = false } }
 weak[1] = names
 local scope<const> = frame_bindings.open(index, names, index)
 escaped = assert(load('return value', '=retired-metadata', 't', nil, scope))
 assert(escaped() == value)
 scope.close()
 return true
end
assert(exercise(17))
halt_until_irq
assert(weak[1] == nil, 'expired accessors cannot retain the compiler name index')
local ok, message = pcall(escaped)
assert(not ok and message == 'Selected frame evaluation has ended.')
return true`,
	abandoned_coroutine: `
local weak<const> = setmetatable({}, { __mode = 'v' })
local exercise = function(...)
 local co = coroutine.create(function(value, ...)
  local index<const> = frame_count(coroutine.running()) - 2
  local ok, message = repl.evaluate('coroutine.yield(42)', '=abandoned-scope', 'frame', index, { value = { index = 0, available = true } })
  assert(ok, message)
  return value
 end)
 weak[1] = co
 local ok, value = coroutine.resume(co, 17)
 assert(ok and value == 42)
end
-- As in collection below, end the issuing stack before collecting. Dead
-- registers of the observer must not retain the thread under test.
assert(coroutine.resume(coroutine.create(exercise)))
halt_until_irq
assert(weak[1] == nil, 'scope registry cannot root an abandoned thread')
assert(next(require('debug/frame_scopes').active) == nil)
return true`,
	coroutine_scope_isolation: `
readers = {}
writers = {}
local create = function(...)
 return coroutine.create(function(slot, value, ...)
  local index<const> = frame_count(coroutine.running()) - 2
  local ok, message = repl.evaluate('readers[slot] = function() return value end; writers[slot] = function(v) value = v end; coroutine.yield(42)', '=isolated-scope', 'frame', index, { slot = { index = 0, available = true }, value = { index = 1, available = true } })
  assert(ok, message)
  return slot, value
 end)
end
local a<const>, b<const> = create(), create()
local ok, value = coroutine.resume(a, 1, 17)
assert(ok and value == 42, 'first scope yield: ' .. tostring(value))
ok, value = coroutine.resume(b, 2, 27)
assert(ok and value == 42, 'second scope yield: ' .. tostring(value))
halt_until_irq
assert(readers[1]() == 17 and readers[2]() == 27, 'both scopes survive collection')
assert(coroutine.close(a), 'first scope closes')
for _, operation in pairs({ readers[1], writers[1] }) do
 ok, value = pcall(operation, 99)
 assert(not ok and value == 'Selected frame evaluation has ended.', 'first scope expired: ' .. tostring(value))
end
writers[2](28)
assert(readers[2]() == 28, 'second scope remains writable')
local slot
ok, slot, value = coroutine.resume(b)
assert(ok and slot == 2 and value == 28, 'second scope returns: ' .. tostring(slot) .. '/' .. tostring(value))
for _, operation in pairs({ readers[2], writers[2] }) do
 ok, value = pcall(operation, 99)
 assert(not ok and value == 'Selected frame evaluation has ended.', 'second scope expired: ' .. tostring(value))
end
assert(next(require('debug/frame_scopes').active) == nil, 'both scopes retired')
return true`,
	close_running_coroutine: `
local exercise = function(value, ...)
 local index<const> = frame_count(coroutine.running()) - 2
 local ok, result = repl.evaluate('local closed = pcall(coroutine.close, coroutine.running()); assert(not closed); value = value + 1; return value', '=cannot-close-running', 'frame', index, { value = { index = 0, available = true } })
 assert(ok and result == 18 and value == 18)
 assert(next(require('debug/frame_scopes').active) == nil)
 return true
end
return exercise(17)`,
	closed_coroutine: `
local weak<const> = setmetatable({}, { __mode = 'v' })
local exercise = function(...)
 local co = coroutine.create(function(value, ...)
  local index<const> = frame_count(coroutine.running()) - 2
  local ok, message = repl.evaluate('escaped = function() return value end; coroutine.yield(42)', '=close-scope', 'frame', index, { value = { index = 0, available = true } })
  assert(ok, message)
  return value
 end)
 weak[1] = co
 local ok, value = coroutine.resume(co, 17)
 assert(ok and value == 42, 'scope body reaches yield: ' .. tostring(value))
 assert(coroutine.close(co))
 ok, value = pcall(escaped)
 assert(not ok and value == 'Selected frame evaluation has ended.', 'closed scope result: ' .. tostring(value))
end
-- As in collection below, end the issuing stack before collecting. Dead
-- registers of the observer must not retain the thread under test.
assert(coroutine.resume(coroutine.create(exercise)))
halt_until_irq
assert(weak[1] == nil, 'closed frame accessors cannot keep an abandoned thread alive')
return true`,
	named_entry: `
local exercise = function(value, ...)
 local index<const> = frame_count(coroutine.running()) - 2
 local ok, a, b, c = repl.evaluate('value = value + 1; return value, nil, false', '=named-entry', 'frame', index, { value = { index = 0, available = true } })
 assert(ok and a == 42 and b == nil and c == false and value == 42)
 ok, a = repl.evaluate('value = value + 1; escaped = function() return value end; error("named failure")', '=named-error', 'frame', index, { value = { index = 0, available = true } })
 assert(not ok and a == 'named failure' and value == 43)
 ok, a = pcall(escaped)
 assert(not ok and a == 'Selected frame evaluation has ended.')
 return true
end
return exercise(41)`,
	completion_injection: `
stopped_probe = function(index)
 return repl.evaluate('value = value + 1; return value, nil, false', '=completion-entry', 'frame', index, { value = { index = 0, available = true } })
end
local park = function(value, ...)
 halt_until_irq
 return value == 43
end
return park(42)`,
	call_results: `
local exercise = function(tuple, spread, receiver, wide, ...)
 local index<const> = frame_count(coroutine.running()) - 2
 local names<const> = { tuple = { index = 0, available = true }, spread = { index = 1, available = true }, receiver = { index = 2, available = true }, wide = { index = 3, available = true } }
 local verify<const> = function(source, ...)
  local values<const> = table.pack(repl.evaluate(source, '=frame-results', 'frame', index, names))
  assert(values[1] == true, source)
  assert(values.n == select('#', ...) + 1, source)
  for i = 2, values.n do assert(values[i] == select(i - 1, ...), source) end
 end
 verify('return tuple()', 7, nil, false, 9, nil)
 verify('return 99, spread(1, tuple())', 99, 1, 7, nil, false, 9, nil)
 verify('return (tuple())', 7)
 verify('return (tuple)()', 7, nil, false, 9, nil)
 verify('return spread(tuple(), 2)', 7, 2)
 verify('return spread(1, (tuple()))', 1, 7)
 verify('return receiver:spread(1, tuple())', 40, 1, 7, nil, false, 9, nil)
 verify('return select(2, 7)')
 verify('return 1, select(2, 7)', 1)
 verify('return spread(1, select(2, 7))', 1)
 verify('return (select(2, 7))', nil)
 verify('return pcall(tuple)', true, 7, nil, false, 9, nil)
 local values<const> = table.pack(repl.evaluate('return 999, wide()', '=wide-results', 'frame', index, names))
 assert(values.n == 262 and values[1] == true and values[2] == 999)
 for i = 0, 259 do assert(values[i + 3] == i) end
 assert(tuple() == 7 and spread(true) == true and receiver.value == 40 and wide() == 0)
 return true
end
-- More results than a function has register slots (LJ_MAX_SLOTS).
local wide_values<const> = {}
for i = 0, 259 do wide_values[i + 1] = i end
return exercise(
 function(...) return 7, nil, false, 9, nil end,
 function(...) return ... end,
 { value = 40, spread = function(self, ...) return self.value, ... end },
 function(...) return table.unpack(wide_values, 1, 260) end)`,
	bindings: `
local make = function(seed, open)
 local captured = seed
 local exercise = function(value, object, ...)
  local index<const> = frame_count(coroutine.running()) - 2
  local names<const> = {
   value = { index = 0, upvalue = false, available = true, is_const = false },
   object = { index = 1, upvalue = false, available = true, is_const = true },
   captured = { index = 0, upvalue = true, available = true, is_const = false },
   unavailable = { index = 9999, upvalue = false, available = false, is_const = false },
  }
  local ok, a, b, c, d, e = repl.evaluate(
   'value = value + 2; captured = captured + 3; object.answer = value; return value, nil, false, captured, object',
   '=frame', 'frame', index, names)
  assert(ok and a == 42 and b == nil and c == false and d == 13 and e == object)
  assert(value == 42 and captured == 13 and object.answer == 42)
  local ok, a = repl.evaluate('captured = object; return captured', '=frame', 'frame', index, names)
  assert(ok and a == object and captured == object)
  local ok, a = repl.evaluate('captured = false; return captured', '=frame', 'frame', index, names)
  assert(ok and a == false and captured == false)
  local ok, a = repl.evaluate('captured = nil; return captured', '=frame', 'frame', index, names)
  assert(ok and a == nil and captured == nil)
  local ok, message = repl.evaluate('value = 43; error("retained frame write")', '=frame', 'frame', index, names)
  assert(not ok and message == 'retained frame write' and value == 43)
  ok, message = repl.evaluate('value = 999; object = nil', '=frame', 'frame', index, names)
  assert(not ok and string.find(message, 'cannot assign to const local') ~= nil and value == 43)
  unavailable = 100
  ok, message = repl.evaluate('value = 999; return unavailable', '=frame', 'frame', index, names)
  assert(not ok and string.find(message, 'no live location') ~= nil and value == 43)
  ok, message = repl.evaluate('return function() return unavailable end', '=frame', 'frame', index, names)
  assert(not ok and string.find(message, 'no live location') ~= nil)
  local ok, copied = repl.evaluate('local value = value + 1; return function() return value end', '=frame', 'frame', index, names)
  assert(ok and copied() == 44 and value == 43)
  local ok, a = repl.evaluate('local inner = function(n) value = value + n; return value end; escaped = inner; return inner(2)', '=frame', 'frame', index, names)
  assert(ok and a == 45 and value == 45)
  ok, message = pcall(escaped, 1)
  assert(not ok and message == 'Selected frame evaluation has ended.' and value == 45)
  local ok, a, b = repl.evaluate('value = false; return value, object', '=frame', 'frame', index, names)
  assert(ok and a == false and b == object)
  local ok, a, b = repl.evaluate('value = nil; return value, false', '=frame', 'frame', index, names)
  assert(ok and a == nil and b == false and value == nil)
  assert(repl.evaluate('value = 50', '=frame', 'frame', index, names))
  local ok, a = repl.evaluate('local value = 7; local fn = function(value) return value + 1 end; return fn(value)', '=frame', 'frame', index, names)
  assert(ok and a == 8 and value == 50)
  local ok, a = repl.evaluate('return load("return unavailable")()', '=frame', 'frame', index, names)
  assert(ok and a == 100, 'nested load uses ordinary globals, not the external lexical scope')
  return copied
 end
 if open then return exercise(40, {}) end
 return exercise
end
local reader = make(10, true)
assert(reader() == 44)
reader = make(10, false)(40, {})
assert(reader() == 44)
return true`,
	coroutine: `
local co = coroutine.create(function(value)
 local index<const> = frame_count(coroutine.running()) - 2
 local names<const> = { value = { index = 0, upvalue = false, available = true, is_const = false } }
 local ok, result = repl.evaluate('value = value + 1; coroutine.yield(value); value = value + 1; return value', '=thread-frame', 'frame', index, names)
 assert(ok and result == 12 and value == 12)
 return value
end)
local ok, value = coroutine.resume(co, 10)
assert(ok and value == 11)
halt_until_irq
ok, value = coroutine.resume(co)
assert(ok and value == 12)
return true`,
	lexical_symbols: `
local exercise = function(value, ...)
 local index<const> = frame_count(coroutine.running()) - 2
 local names<const> = { value = { index = 0, upvalue = false, available = true, is_const = false } }
 local scope<const> = frame_bindings.open(index, names, index)
 local f<const> = lua_compiler.syntax_factory
 local source<const> = f.chunk(f.block({ f.return_statement({ f.identifier('value') }) }))
 assert(lua_compiler.compile_syntax(source, '=frame-syntax', nil, scope)() == 17)
 local env<const> = { value = 900, other = 12 }
 assert(load('return value + other', '=frame-environment', 't', env, scope)() == 29)
 assert(env.value == 900 and value == 17)
 local symbol<const> = f.generated_symbol('value')
 -- Symbols can be shared, but declarations and captures are lexical.
 local other<const> = f.generated_symbol('value')
 local factory<const> = f.chunk(f.block({
  f.local_statement(symbol, f.number_literal(10), true),
  f.local_statement(other, f.number_literal(3), true),
  f.return_statement({
   f.function_expression({ symbol }, f.block({
    f.assignment_statement(symbol, f.binary_expression(f.syntax.binary_add, symbol, other)),
    f.return_statement({ symbol }),
   })),
   f.function_expression({}, f.block({
    f.return_statement({ f.function_expression({}, f.block({ f.return_statement({ symbol }) })) }),
   })),
  }),
 }))
 local add, capture = lua_compiler.compile_syntax(factory, '=symbols')()
 assert(add(7) == 10 and add(8) == 11 and capture()() == 10)
 local missing<const> = f.chunk(f.block({ f.return_statement({ symbol }) }))
 local ok, message = pcall(lua_compiler.compile_syntax, missing, '=missing-lexical', nil, scope)
 assert(not ok and string.find(message, 'unknown local or function parameter') ~= nil)
 scope.close()
 return true
end
return exercise(17)`,
	collection: `
local weak<const> = setmetatable({}, { __mode = 'v' })
local create = function(...)
 local co<const> = coroutine.create(function(value)
  local index<const> = frame_count(coroutine.running()) - 2
  local names<const> = { value = { index = 0, upvalue = false, available = true, is_const = false } }
  local ok, reader = repl.evaluate('return function() return value end', '=frame-release', 'frame', index, names)
  assert(ok and value == 17)
  escaped = reader
 end)
 weak[1] = co
 assert(coroutine.resume(co, 17))
end
-- A live frame's dead registers stay marked up to its framesize, as in
-- LuaJIT (lj_gc.c gc_traverse_frames). Run create on a thread that ends, so
-- only the escaped accessor could still reach the completed coroutine.
assert(coroutine.resume(coroutine.create(create)))
halt_until_irq
assert(weak[1] == nil, 'an escaped accessor must not retain the completed thread')
local ok, message = pcall(escaped)
assert(not ok and message == 'Selected frame evaluation has ended.')
return true`,
	public_names: `
local exercise = function(value, ...)
 local index<const> = frame_count(coroutine.running()) - 2
 local names<const> = { value = { index = 0, upvalue = false, available = true, is_const = false } }
 local protected<const> = pcall
 pcall = false
 local ok, result = repl.evaluate('value = value + 1; return value', '=private-loader', 'frame', index, names)
 assert(ok and result == 18 and value == 18)
 local ok, message = repl.evaluate('escaped = function() return value end; value = value + 1; error("private protection")', '=private-protection', 'frame', index, names)
 assert(not ok and message == 'private protection' and value == 19)
 ok, message = protected(escaped)
 assert(not ok and message == 'Selected frame evaluation has ended.')
 pcall = protected
 return true
end
return exercise(17)`,
} as const;
