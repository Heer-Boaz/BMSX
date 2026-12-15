import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { linkTestSystemBlua32 } from './blua32';
import { biosModules } from './required_modules';

const bootSource = `local raise<const> = __bmsx_error
assert = function(value, message) if not value then raise(message) end end
pcall = __bmsx_pcall
xpcall = __bmsx_xpcall
yield_thread = __bmsx_coroutine_yield
resume_thread = __bmsx_coroutine_resume
select = __bmsx_select
type = __bmsx_type
setmetatable = __bmsx_setmetatable
error = raise
next = __bmsx_next`;

export function compileCoroutineTest(body: string, optLevel: 0 | 3) {
	const source = `require('boot')\ncoroutine = require('coroutine')\n${body}`;
	const { chunk } = parseLuaChunk(source, 'test');
	return linkTestSystemBlua32(compileLuaChunkToProgram(chunk, biosModules([chunk], [{ path: 'boot', source: bootSource }]),
		{ entrySource: source, programDomain: 'system', optLevel }));
}

export const coroutineVectors = {
	call_results_and_captures: `
local function pass(...) return ... end
local function counted(...) return select('#', ...), ... end
local thread = coroutine.create(function(first, ...)
 local function read() return first end
 local n, a, b, c = counted(coroutine.yield(read, ...))
 assert(n == 3 and a == nil and b == false and c == nil)
 first = 41
 return pass(nil, false, nil)
end)
local ok, read, gap, last = coroutine.resume(thread, 17, nil, 29)
assert(ok and read() == 17 and gap == nil and last == 29)
local n, done, a, b, c = counted(coroutine.resume(thread, nil, false, nil))
assert(n == 4 and done and a == nil and b == false and c == nil)
assert(read() == 41)
local get
local failure = {code = 11}
local ok, message, pad = xpcall(function()
 local captured = 7
 get = function() return captured end
 captured = 19
 error(failure)
end, function(err) assert(err == failure); return err.code + get(), 99 end)
assert(not ok and message == 30 and pad == nil and get() == 19)
assert(select('#', pass()) == 0 and select('#', pass(nil)) == 1)
return true`,
	halted_tooling_call: `
local rec
rec = function(n)
 if n > 0 then return rec(n - 1) end
 entered = true
 return 1
end
function probe()
 local co = coroutine.create(function() return rec(1) end)
 local ok, value = coroutine.resume(co)
 assert(ok and value == 1)
 return true
end
halt_until_irq
assert(entered)
return true`,
	weak_thread_key_iteration: `
local co = coroutine.create(function() end)
local keep = {}
local weak = {}
local t = setmetatable({ [co]=weak, a=keep, b=keep, c=keep }, {__mode='v'})
local seen = {}
local k = next(t)
while k ~= nil do
 assert(not seen[k])
 seen[k] = true
 if k == co then
  assert(t[k] == weak)
  weak = nil
  halt_until_irq
  assert(t[co] == nil)
 else
  assert(t[k] == keep)
 end
 k = next(t, k)
end
assert(seen.a and seen.b and seen.c and seen[co])
return true`,
	interrupted: `
interrupted = false
local new_target = coroutine.create(function() error('exception entered new coroutine') end)
local suspended_target = coroutine.create(function()
 coroutine.yield(11)
 return 12
end)
local new_wrapped = coroutine.wrap(function() return 42 end)
local suspended_wrapped = coroutine.wrap(function() coroutine.yield(51); return 52 end)
assert(suspended_wrapped() == 51)
local setup_ok, setup_value = coroutine.resume(suspended_target)
assert(setup_ok and setup_value == 11)
function exception()
 assert(not coroutine.isyieldable())
 local ok, message = coroutine.resume(new_target)
 assert(not ok and message == 'cannot resume coroutine across a hardware exception')
 local ok, message = coroutine.resume(suspended_target)
 assert(not ok and message == 'cannot resume coroutine across a hardware exception')
 local wrapped_ok, wrapped_error = pcall(new_wrapped)
 assert(not wrapped_ok and wrapped_error == 'cannot resume coroutine across a hardware exception')
 local wrapped_ok, wrapped_error = pcall(suspended_wrapped)
 assert(not wrapped_ok and wrapped_error == 'cannot resume coroutine across a hardware exception')
 assert(coroutine.status(new_target) == 'suspended')
 assert(coroutine.status(suspended_target) == 'suspended')
 interrupted = true
end
interrupt_ready = true
local co = coroutine.create(function()
  local n = 0
  for i = 1, 40 do n = n + i end
  coroutine.yield(n)
  return n + 1
end)
local ok, value = coroutine.resume(co)
assert(ok and value == 820 and interrupted)
local ok, value = coroutine.resume(co)
assert(ok and value == 821)
local ok, value = coroutine.resume(suspended_target)
assert(ok and value == 12)
assert(coroutine.close(new_target))
assert(new_wrapped() == 42)
assert(suspended_wrapped() == 52)
return true`,
	wide_transfer: `
local co = coroutine.create(function(...) return coroutine.yield(...) end)
local ok, ${Array.from({length: 48}, (_, i) => `v${i}`).join(',')} = coroutine.resume(co, ${Array.from({length: 48}, (_, i) => i).join(',')})
assert(ok and v0 == 0 and v47 == 47)
local ok, ${Array.from({length: 48}, (_, i) => `r${i}`).join(',')} = coroutine.resume(co, ${Array.from({length: 48}, (_, i) => 100 + i).join(',')})
assert(ok and r0 == 100 and r47 == 147)
return true`,
	transfer: `
local main, ismain = coroutine.running()
assert(ismain and type(main) == 'thread' and not coroutine.isyieldable())
local co = coroutine.create(function(a, ...)
  assert(coroutine.isyieldable())
  local self, root = coroutine.running()
  assert(not root and self ~= main and coroutine.status(main) == 'normal')
  local extra = (...)
  local x, y, z = coroutine.yield(a + extra, nil, 'yielded')
  assert(x == 17 and y == nil and z == 23)
  return x + z, nil, extra
end)
assert(coroutine.status(co) == 'suspended')
local ok, a, b, c = coroutine.resume(co, 10, 3)
assert(ok and a == 13 and b == nil and c == 'yielded')
assert(coroutine.status(co) == 'suspended')
local ok, a, b, c = coroutine.resume(co, 17, nil, 23)
assert(ok and a == 40 and b == nil and c == 3)
assert(coroutine.status(co) == 'dead')
assert(not coroutine.resume(co))
assert(coroutine.close(co))
return true`,
	nested: `
local inner = coroutine.create(function() return coroutine.yield(7) end)
local outer = coroutine.create(function()
  local ok, n = coroutine.resume(inner)
  assert(ok and n == 7)
  local value = coroutine.yield(n + 1)
  return coroutine.resume(inner, value)
end)
local ok, value = coroutine.resume(outer)
assert(ok and value == 8)
local ok, innerok, value = coroutine.resume(outer, 99)
assert(ok and innerok and value == 99)
local wrap = coroutine.wrap(function() local v = coroutine.yield(12); return v end)
assert(wrap() == 12 and wrap(34) == 34)
return true`,
	nested_three_banks: `
local main, ismain = coroutine.running()
assert(ismain)
local a, b, c
local transfers = 0
nested_progress = 0
a = coroutine.create(function(token)
 local held = { owner = 'A', total = 0 }
 b = coroutine.create(function(token)
  local held = { owner = 'B', total = 0 }
  c = coroutine.create(function(token)
   local held = { owner = 'C', total = 0 }
   for round = 1, 3 do
    nested_progress = round
    local self, root = coroutine.running()
    assert(self == c and not root and token == round * 100 + 2)
    assert(coroutine.status(main) == 'normal' and coroutine.status(a) == 'normal' and coroutine.status(b) == 'normal')
    held.total = held.total + token
    halt_until_irq
    assert(held.owner == 'C' and held.total == round * (round + 1) * 50 + round * 2)
    transfers = transfers + 1
    token = coroutine.yield(token + 1, nil, 'C-yield')
    assert(held.owner == 'C' and held.total == round * (round + 1) * 50 + round * 2)
   end
   assert(token == 402 and held.total == 606)
   halt_until_irq
   transfers = transfers + 1
   return token + 1, nil, 'C-return'
  end)
  for round = 1, 3 do
   assert(coroutine.running() == b and token == round * 100 + 1)
   held.total = held.total + token
   transfers = transfers + 1
   local ok, value, padding, tag = coroutine.resume(c, token + 1)
   assert(ok and value == round * 100 + 3 and padding == nil and tag == 'C-yield')
   halt_until_irq
   assert(held.owner == 'B' and held.total == round * (round + 1) * 50 + round)
   transfers = transfers + 1
   token = coroutine.yield(value + 1, nil, 'B-yield')
   assert(held.owner == 'B' and held.total == round * (round + 1) * 50 + round)
  end
  assert(token == 401 and held.total == 603)
  transfers = transfers + 1
  local ok, value, padding, tag = coroutine.resume(c, token + 1)
  assert(ok and value == 403 and padding == nil and tag == 'C-return' and coroutine.status(c) == 'dead')
  halt_until_irq
  transfers = transfers + 1
  return value + 1, nil, 'B-return'
 end)
 for round = 1, 3 do
  assert(coroutine.running() == a and token == round * 100)
  held.total = held.total + token
  transfers = transfers + 1
  local ok, value, padding, tag = coroutine.resume(b, token + 1)
  assert(ok and value == round * 100 + 4 and padding == nil and tag == 'B-yield')
  halt_until_irq
  assert(held.owner == 'A' and held.total == round * (round + 1) * 50)
  transfers = transfers + 1
  token = coroutine.yield(value + 1, nil, 'A-yield')
  assert(held.owner == 'A' and held.total == round * (round + 1) * 50)
 end
 assert(token == 400 and held.total == 600)
 transfers = transfers + 1
 local ok, value, padding, tag = coroutine.resume(b, token + 1)
 assert(ok and value == 404 and padding == nil and tag == 'B-return' and coroutine.status(b) == 'dead')
 halt_until_irq
 transfers = transfers + 1
 return value + 1, nil, 'A-return'
end)
for round = 1, 3 do
 transfers = transfers + 1
 local ok, value, padding, tag = coroutine.resume(a, round * 100)
 assert(ok and value == round * 100 + 5 and padding == nil and tag == 'A-yield')
 assert(coroutine.running() == main and coroutine.status(a) == 'suspended' and coroutine.status(b) == 'suspended' and coroutine.status(c) == 'suspended')
 halt_until_irq
end
transfers = transfers + 1
local ok, value, padding, tag = coroutine.resume(a, 400)
assert(ok and value == 405 and padding == nil and tag == 'A-return')
assert(coroutine.status(a) == 'dead' and coroutine.status(b) == 'dead' and coroutine.status(c) == 'dead')
halt_until_irq
assert(transfers == 24 and coroutine.running() == main)
return true`,
	protected_and_failed: `
local failure = {}
local co = coroutine.create(function()
  local closed
  local ok, caught, value = pcall(function()
    return xpcall(function()
      local guard <close> = setmetatable({}, {__close = function(_, err) closed = err end})
      -- No BIOS wrapper frame between pcall and either transfer.
      local ok, a, b = pcall(yield_thread, 'protected')
      assert(ok and a == nil and b == 42)
      error(failure)
    end, function(err) return {cause = err} end)
  end)
  assert(ok and not caught and value.cause == failure and closed == value)
  error(failure)
end)
local called, ok, value = pcall(resume_thread, co)
assert(called and ok and value == 'protected')
local called, ok, value = pcall(resume_thread, co, nil, 42)
assert(called and not ok and value == failure and coroutine.status(co) == 'dead')
failed_thread = co
return true`,
	collection: `
local weak = setmetatable({}, {__mode='v'})
local read
local co = coroutine.create(function()
  local state = { value = 10 }
  read = function() return state.value end
  coroutine.yield()
  state.value = 20
end)
weak[1] = co
assert(coroutine.resume(co))
co = nil
halt_until_irq
assert(weak[1] ~= nil and read() == 10)
assert(coroutine.resume(weak[1]))
assert(read() == 20)
read = nil
halt_until_irq
weak_threads = weak
local key = coroutine.create(function() end)
local keys = {[key]=42}
assert(keys[key] == 42 and keys[coroutine.create(function() end)] == nil)
return true`,
	close: `
local read
local co = coroutine.create(function()
  local value = 19
  read = function() return value end
  coroutine.yield()
  value = 20
end)
assert(coroutine.resume(co))
assert(coroutine.close(co))
halt_until_irq
assert(read() == 19)
local failure = {}
local wrapped = coroutine.wrap(function()
 wrapped_failed_thread = coroutine.running()
 local value = 23
 read = function() return value end
 error(failure)
end)
local ok, message = pcall(wrapped)
assert(not ok and message == failure and read() == 23)
assert(coroutine.close(wrapped_failed_thread)) -- wrap already closed the failed state.
return true`,
};
