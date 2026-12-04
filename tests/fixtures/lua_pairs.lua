local original_next = next
local subject = { only = 17 }
local function substituted() error('library consulted a substituted global') end
local saved_meta, saved_raw = getmetatable, rawget
next, getmetatable, rawget = substituted, substituted, substituted
local gen, state, first, closing = pairs(subject)
assert(select('#', pairs(subject)) == 4)
assert(gen == original_next and state == subject and first == nil and closing == nil)
assert(gen(state, first) == 'only')
next, getmetatable, rawget = original_next, saved_meta, saved_raw

assert(not pcall(pairs) and not pcall(getmetatable))
gen, state, first, closing = pairs(nil)
assert(gen == original_next and state == nil and first == nil and closing == nil)
gen, state = pairs(7)
assert(gen == original_next and state == 7 and not pcall(gen, state))
assert(getmetatable(nil) == nil and getmetatable(7) == nil)

local calls, steps = 0, 0
local token = {}
local function step(s, k)
  assert(s == token)
  steps = steps + 1
  if k == 73 then return false, 19 end
  assert(k == false)
end
local mt = { __metatable = false }
mt.__pairs = function(...)
  calls = calls + 1
  assert(select('#', ...) == 1 and (...) == subject)
  return step, token, 73, nil, 'discarded'
end
setmetatable(subject, mt)
assert(getmetatable(subject) == false)
assert(not pcall(setmetatable, subject, nil))
local total = 0
for k, v in pairs(subject, 'ignored') do
  assert(k == false)
  total = total + v
end
assert(calls == 1 and steps == 2 and total == 19)
mt.__pairs = function() return original_next, subject, 'only' end
for k in pairs(subject) do error('non-nil starting key was lost') end

local fourth = {}
mt.__pairs = function() return 1, nil, 3, fourth, 5 end
gen, state, first, closing = pairs(subject)
assert(gen == 1 and state == nil and first == 3 and closing == fourth)
assert(select('#', pairs(subject)) == 4)
mt.__pairs = function() end
assert(select('#', pairs(subject)) == 4 and select(4, pairs(subject)) == nil)
mt.__pairs = false
assert(not pcall(pairs, subject))

local other = {}
local indirect = setmetatable({}, { __index = substituted })
setmetatable(other, indirect)
assert(getmetatable(other) == indirect and pairs(other) == original_next)
assert(not pcall(setmetatable, other) and getmetatable(other) == indirect)
assert(setmetatable(other, nil) == other and getmetatable(other) == nil)

mt.__pairs = function(t)
  assert(coroutine.yield(t) == 23)
  return step, token, false, fourth
end
local co = coroutine.create(function() return pairs(subject) end)
local ok, value = coroutine.resume(co)
assert(ok and value == subject)
ok, gen, state, first, closing = coroutine.resume(co, 23)
assert(ok and gen == step and state == token and first == false and closing == fourth)
return true
