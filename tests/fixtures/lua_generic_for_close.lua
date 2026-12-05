-- Lua 5.5: the fourth iterator result lives for the loop, not for one lap.
local function iterator(_, k)
	if k == nil then return 1 end
	if k < 3 then return k + 1 end
end
local function empty() end
local function resource(f) return setmetatable({}, {__close = f}) end

local count, calls = 0, 0
local r = resource(function(self, ...)
	assert(select('#', ...) == 0)
	count = count + 1
end)
local function inputs()
	calls = calls + 1
	return iterator, nil, nil, r, 'discard me'
end
local sum = 0
for k in inputs() do sum = sum + k; assert(count == 0) end
assert(sum == 6 and calls == 1 and count == 1)

local keys, closed = {}, false
local obj = setmetatable({}, {__pairs=function()
	return iterator, nil, nil, resource(function() closed = true end)
end})
for k in pairs(obj) do
	assert(not closed)
	keys[k] = function() return k end
end
assert(closed and keys[1]() == 1 and keys[2]() == 2 and keys[3]() == 3)

for k in empty, nil, nil, r do error('empty iterator ran') end
for k in iterator, nil, nil, r do break end
for k in iterator, nil, nil, r do if k == 2 then break end end
assert(count == 4)
local function early(...)
	for k in iterator, nil, nil, r do return ... end
end
local function checked(...)
	assert(select('#', ...) == 3)
	local a,b,c = ...
	assert(a == 8 and b == nil and c == 9)
end
checked(early(8,nil,9))
assert(count == 5)

for k in empty, nil, nil, false do end
for k in empty, nil, nil, nil do end
assert(not pcall(function() for k in function() calls = calls + 1 end, nil, nil, {} do end end))
assert(calls == 1)

local meta = {__close = false}
local changed = setmetatable({}, meta)
for k in iterator, nil, nil, changed do
	meta.__close = function(self, ...) assert(self == changed and select('#', ...) == 0); count = count + 1 end
	break
end
assert(count == 6)

local raised, replacement = {}, {}
local log = ''
local ok, err = xpcall(function()
	for k in iterator,nil,nil,resource(function(_, e) log = log .. 'o'; assert(e == replacement) end) do
		for j in iterator,nil,nil,resource(function(_, e) log = log .. 'i'; assert(e == raised); error(replacement) end) do
			error(raised)
		end
	end
end, function(e) log = log .. 'h'; return e end)
assert(not ok and err == replacement and log == 'hiho')
-- Nested protected builtins deliver the handler's first result, not a result
-- window in one of the abandoned loop frames.
local reason
ok, err = xpcall(function()
	for k in iterator,nil,nil,resource(function(_, e) reason = e end) do error(function() return 7 end) end
end, pcall)
assert(not ok and err == true and reason == true)

-- A builtin closing event can finish synchronously, one resource per
-- discarded frame. Each subject must receive the original error table.
local subjects, initial = {}, {__close=setmetatable}
local function descend(n)
	if n == 0 then error(raised) end
	local subject = setmetatable({}, initial)
	subjects[n] = subject
	for _ in iterator, nil, nil, subject do descend(n-1) end
end
ok, err = pcall(descend, 32)
assert(not ok and err == raised)
for i=1,32 do assert(getmetatable(subjects[i]) == raised) end

local co
co = coroutine.create(function()
	for k in iterator,nil,nil,resource(function(self, ...)
		assert(coroutine.running() == co and select('#', ...) == 0)
		coroutine.yield('in close')
		count = count + 1
	end) do coroutine.yield('body'); break end
	return 'done'
end)
local live, at = coroutine.resume(co)
assert(live and at == 'body' and count == 6)
live, at = coroutine.resume(co)
assert(live and at == 'in close' and count == 6)
live, at = coroutine.resume(co)
assert(live and at == 'done' and count == 7)

co = coroutine.create(function()
	for k in iterator,nil,nil,resource(function(self, ...)
		assert(coroutine.running() == co and not coroutine.isyieldable() and select('#', ...) == 0)
		count = count + 1
	end) do coroutine.yield(); error('resumed body during close') end
end)
assert(coroutine.resume(co))
assert(count == 7 and coroutine.close(co) and count == 8)
co = coroutine.create(function()
	for k in iterator,nil,nil,resource(function(_, e) assert(e == raised); count = count + 1; error(replacement) end) do
		error(raised)
	end
end)
ok, err = coroutine.resume(co)
assert(not ok and err == raised and count == 8)
ok, err = coroutine.close(co)
assert(not ok and err == replacement and count == 9)
assert(coroutine.close(co) and count == 9)
co = coroutine.create(function()
	for k in iterator,nil,nil,resource(function() count = count + 1 end) do
		assert(not pcall(coroutine.close, nil))
		coroutine.close()
		error('self close returned')
	end
end)
assert(coroutine.resume(co) and count == 10 and coroutine.status(co) == 'dead')
local wrapped = coroutine.wrap(function()
	for k in iterator,nil,nil,resource(function(_, e) assert(e == raised); error(replacement) end) do error(raised) end
end)
ok, err = pcall(wrapped)
assert(not ok and err == replacement)

-- Iterator and closing event are calls, not tests for a function tag.
local token, method, event, subject, iter = {}, {}, {}, {}, {}
local visits, final = 0, 10
setmetatable(iter, {__call=function(self, state, key)
	assert(self == iter and state == token)
	if key == nil then return 42 end
end})
setmetatable(method, {__call=function(self, callee, obj, ...)
	assert(self == method and callee == event and obj == subject and select('#', ...) == 0)
	final = 22
end})
setmetatable(event, {__call=method})
setmetatable(subject, {__close=event})
for key in iter, token, nil, subject do
	assert(key == 42 and final == 10)
	visits = visits + 1
end
assert(visits == 1 and final == 22)
-- Same function tag, table state and nil key, but a different builtin.
local original_next = next
do
	local next = rawget
	for k in next, {present = 1} do error('rawget was replaced by next') end
end
assert(next == original_next)

-- The block ends before the next lap; each closure retains its own local.
local reads = {}
for i = 1, 2 do
	do
		local item = i * 8193
		reads[i] = function() return item end
		if i == 2 then break end
	end
end
assert(reads[1]() == 8193 and reads[2]() == 16386)

-- Two suspended invocations of the very same loop: only one gets a table cursor.
local plain = {a = 3, b = 7}
local custom_closed = 0
local custom = setmetatable({}, {__pairs = function(t)
  return function(s, k)
    assert(s == t)
    if k == 17 then return false, 5 end
    assert(k == false)
  end, t, 17, resource(function() custom_closed = custom_closed + 1 end)
end})
local function walk(t)
  local total = 0
  for k, v in pairs(t) do
    assert(k ~= nil)
    total = total + v
    coroutine.yield()
  end
  return total
end
for swap = 1, 2 do
  local a, b = coroutine.create(walk), coroutine.create(walk)
  if swap == 1 then
    assert(coroutine.resume(a, plain))
    assert(coroutine.resume(b, custom))
  else
    assert(coroutine.resume(b, custom))
    assert(coroutine.resume(a, plain))
  end
  local ok, sum = coroutine.resume(b)
  assert(ok and sum == 5 and custom_closed == swap)
  assert(coroutine.resume(a))
  ok, sum = coroutine.resume(a)
  assert(ok and sum == 10)
end
return true
