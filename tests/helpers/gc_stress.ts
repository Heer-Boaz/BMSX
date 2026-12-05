import { readFileSync } from 'node:fs';
import type { CPU } from '../../machine/ts/machine/cpu/cpu';

/** Apply allocation pressure before the shared admission decision, including
 * table membership that grows without reserving another backing block. */
export function installAllocationStress(cpu: CPU): { allocations: number } {
	const counter = { allocations: 0 };
	const heap = cpu.luaHeap;
	const prepareAllocation = heap.prepareAllocation;
	heap.prepareAllocation = (...args: Parameters<typeof prepareAllocation>): ReturnType<typeof prepareAllocation> => {
		heap.setCollectionTarget(0);
		++counter.allocations;
		return prepareAllocation.apply(heap, args);
	};
	return counter;
}

export const gcStressVectors = {
	escaped_variable_not_coroutine: `
local weak = setmetatable({}, {__mode="v"})
local function launch()
  local thread = coroutine.create(function()
    local unrelated, saved = {}, {41}
    weak[2], weak[3] = unrelated, saved
    local function get() return saved end
    local function put(value) saved = value end
    coroutine.yield(get, put)
    return unrelated
  end)
  weak[1] = thread
  local ok, get, put = coroutine.resume(thread)
  assert(ok)
  return get, put
end
local get, put = launch()
halt_until_irq
assert(weak[1] == nil and weak[2] == nil)
assert(get() == weak[3] and get()[1] == 41)
put({73})
halt_until_irq
assert(weak[3] == nil and get()[1] == 73)
return true`,

	protected_stack_relocation: `
local function descend(depth, value)
  if depth == 0 then
    halt_until_irq
    local replacement = coroutine.yield(value)
    return { replacement }
  end
  local ok, result = pcall(descend, depth - 1, value)
  assert(ok)
  return result
end
for turn = 1, 8 do
  local worker = coroutine.create(function() return descend(12, turn) end)
  local started, yielded = coroutine.resume(worker)
  assert(started and yielded == turn)
  local pressure = {}
  for slot = 1, 16 do pressure[slot] = { turn, slot } end
  halt_until_irq
  local completed, value = coroutine.resume(worker, pressure[16])
  assert(completed and value[1] == pressure[16])
  halt_until_irq
  assert(coroutine.status(worker) == 'dead')
end
return true`,

	stack_relocation_and_control: `
local function deep(n, value)
  local a, b, c, d, e, f = value, value + 1, value + 2, value + 3, value + 4, value + 5
  if n == 0 then return function() return a, f end end
  local result = deep(n - 1, value)
  assert(a + b + c + d + e + f == 6 * value + 15)
  return result
end
for round = 1, 12 do
  local captured = deep(32, round)
  local table = {}
  for i = 1, 48 do table['field:' .. i] = captured end
  halt_until_irq
  local a, f = table['field:48']()
  assert(a == round and f == round + 5)
  local thread = coroutine.create(function()
    local read = deep(24, round)
    halt_until_irq
    return coroutine.yield(read, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12)
  end)
  local function received(...)
    local ok, read = ...
    assert(ok and select('#', ...) == 14 and select(14, ...) == 12)
    assert(read() == round)
    return true
  end
  assert(received(coroutine.resume(thread)))
  local ok, returned, read, text = coroutine.resume(thread, table, captured, 'é')
  assert(ok and returned == table and read() == round and text == 'é')
end
return true`,

	incremental_mutations: `
local retained = {}
for i = 1, 384 do retained[i] = { value = { i }, [1] = false } end
local function cell()
  local captured = false
  return function(value) captured = value end, function() return captured end
end
local change, read = cell()
local weak = setmetatable({}, { __mode = 'v' })
for turn = 1, 2 do
  for i = 1, 384 do
    local value = { text = 'live:' .. turn .. ':' .. i }
    local target = retained[i]
    target.value = value
    target[1] = value
    setmetatable(target, { __index = { inherited = value } })
    change(value)
    weak[i] = value
    local pressure = { i, turn }
    assert(target.value == value and target[1] == value)
    assert(target.inherited == value and read() == value and pressure[2] == turn)
  end
end
halt_until_irq
for i = 1, 384 do
  assert(retained[i].value.text == 'live:2:' .. i)
  assert(weak[i] == retained[i].value)
end
return true`,
	growth_and_strings: `
for turn = 1, 72 do
  local t = {}
  for i = 1, 12 do
    t['key:' .. i] = { text = 'é🍻:' .. turn .. ':' .. i }
    t[i] = t['key:' .. i]
  end
  local inherited = setmetatable({}, { __index = t })
  assert(#t == 12 and type(inherited) == 'table')
  for i = 1, 12 do
    assert(inherited['key:' .. i].text == 'é🍻:' .. turn .. ':' .. i)
    assert(t[i] == t['key:' .. i])
    t['key:' .. i] = nil
  end
  assert(t[12].text == 'é🍻:' .. turn .. ':12')
end
return true`,
	captures_and_frames: `
local function pair(value)
  return function(next_value)
    local previous = value
    value = next_value
    local temporary = { previous, value }
    return temporary[1], temporary[2]
  end, function() return value end
end
local function descend(depth, value)
  if depth == 0 then return pair(value) end
  local keep = { value }
  local change, read = descend(depth - 1, keep[1])
  assert(read() == keep[1])
  return change, read
end
for i = 1, 72 do
  local initial = { text = 'initial:' .. i }
  local change, read = descend(12, initial)
  local replacement = { text = 'replacement:' .. i }
  local previous, current = change(replacement)
  assert(previous == initial and current == replacement and read() == replacement)
  local ok, message = pcall(function() error('failure:' .. read().text) end)
  assert(not ok and message == 'failure:replacement:' .. i)
end
return true`,
	coroutine_roots: `
for i = 1, 24 do
  local thread = coroutine.create(function(first)
    local current = { text = first }
    local read = function() return current.text end
    local replacement = coroutine.yield(read)
    current = { text = replacement }
    return read
  end)
  local ok, read = coroutine.resume(thread, 'first:' .. i)
  assert(ok and read() == 'first:' .. i)
  local pressure = { { 'temporary:' .. i }, read }
  assert(pressure[2]() == 'first:' .. i)
  local done, closed = coroutine.resume(thread, 'second:' .. i)
  assert(done and closed == read and closed() == 'second:' .. i)
  assert(coroutine.status(thread) == 'dead')
end
return true`,
	table_identity_keys: `
local exercise = (function()
${readFileSync('tests/fixtures/lua_table_identity_keys.lua', 'utf8')}
end)()
return exercise(function() halt_until_irq end)`,
	weak_key_ephemerons: `
local exercise = (function()
${readFileSync('tests/fixtures/lua_weak_key_ephemerons.lua', 'utf8')}
end)()
return exercise(function() halt_until_irq end)`,
	weak_keys_and_values: `
local key = {}
local entries = setmetatable({}, { __mode = 'keys' })
local both = setmetatable({}, { __mode = 'very weak' })
local weak = setmetatable({}, { __mode = 'very' })
local function install()
  local drop = {}
  entries[key] = { own_key = key }
  entries[drop] = 17
  both[drop] = { own_key = drop }
  both[key] = {}
  weak[1], weak[2] = key, drop
end
assert(pcall(install))
halt_until_irq
assert(weak[1] == key and entries[key].own_key == key)
assert(weak[2] == nil and next(both) == nil)
assert(next(entries) == key and next(entries, key) == nil)
weak[3] = 'value-like:' .. 42
halt_until_irq
assert(weak[3] == 'value-like:42')
return true`,
	long_and_nonstring_modes: `
local padding = 'x'
for i = 1, 13 do padding = padding .. padding end
local function one(mode)
  return setmetatable({[1] = {}}, { __mode = mode })
end
local weak, strong, nonstring = one(padding .. 'v'), one(padding), one(true)
local key = {}
local both = setmetatable({}, {__mode = 'k' .. padding .. 'v'})
assert(pcall(function() both[key] = {} end))
halt_until_irq
assert(weak[1] == nil and both[key] == nil)
assert(strong[1] ~= nil and nonstring[1] ~= nil)
return true`,
	closure_lifetime: `
local weak = setmetatable({}, { __mode = 'v' })
local worker = coroutine.create(function()
  local function make() return function() return 37 end end
  for i = 1, 72 do
    local first = make()
    local second = make()
    weak[1] = first
    weak[2] = make() -- never a call target
    halt_until_irq
    assert(weak[1] == first and first() == 37 and second() == 37, 'live closure lost')
  end
  return true
end)
assert(coroutine.resume(worker))
halt_until_irq
assert(weak[2] == nil, 'the weak slot alone retained an uncalled closure')
return true`,
} as const;
