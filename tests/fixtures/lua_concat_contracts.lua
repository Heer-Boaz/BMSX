-- Runs unchanged on PUC Lua, LuaJIT and BLua32. The optional checkpoint
-- suspends the host while the coroutine is inside the rightmost method.
local checkpoint = ...
local function cat(a,b) return a .. b end
local function chain(a,b,c,d) return a .. b .. c .. d end
local function discard(a,b) local unused = a .. b end

for i=1,128 do assert(chain('x', i, '!', '') == 'x' .. i .. '!') end
assert(cat('a\0','\0b') == 'a\0\0b')
assert(not pcall(cat, nil, 'x'))
assert(not pcall(cat, 'x', false))
assert(not pcall(discard, {}, 'x'))
assert(not pcall(cat, function() end, 'x'))

local l,r = {},{}
local lm,rm = {},{}
setmetatable(l,lm)
setmetatable(r,rm)
local calls = 0
lm.__tostring = function() error('not a concat conversion') end
rm.__concat = function(a,b)
	assert(a == 7 and b == r)
	calls = calls + 1
	return false, 'ignored'
end
assert(cat(7,r) == false and calls == 1)
lm.__concat = function(a,b) assert(a == l and b == r); calls = calls + 1 end
assert(cat(l,r) == nil and calls == 2)
lm.__concat = function() calls = calls + 1; return calls end
local a = l .. r
local b = l .. r
assert(a == 3 and b == 4)
discard(l,r)
assert(calls == 5)
lm.__concat = function() return false end
assert(not (l .. r) and ((l .. r) or 42) == 42)

local order = ''
lm.__concat = function(_,x) order = order .. 'L'; return 'l:' .. x end
rm.__concat = function(_,x) order = order .. 'R'; return 'r:' .. x end
assert(chain(l, r, 12, '!') == 'l:r:12!' and order == 'RL')
local function named() order = order .. 'E'; return 'end' end
order = ''
assert((l .. 'a') .. named() == 'l:aend' and order == 'LE')
order = ''
assert(l .. 'a' .. named() == 'l:aend' and order == 'EL')

local enters = 0
rm.__concat = function(a,b)
	enters = enters + 1
	assert(a == r and b == 'tail12')
	local res = coroutine.yield('inner')
	return res
end
lm.__concat = function(a,b)
	enters = enters + 1
	assert(a == l and b == false)
	local res = coroutine.yield('outer')
	return res, 77
end
local co = coroutine.create(function() return 'prefix:' .. l .. r .. 'tail' .. 12, 81 end)
local started, first = coroutine.resume(co)
assert(started and first == 'inner')
if checkpoint then checkpoint() end
local continued, second = coroutine.resume(co,false)
assert(continued and second == 'outer')
local done, value, kept = coroutine.resume(co,13)
assert(done and value == 'prefix:13' and kept == 81 and enters == 2)

-- A builtin also returns through the unfinished outer concatenation.
rm.__concat = pcall
local function returns_false() return false end
lm.__concat = function(_,value) assert(value == true); return 'ok' end
assert(l .. returns_false .. r == 'ok')

-- No Lua wrapper: resume supplies the value of the suspended operator.
rm.__concat = coroutine.yield
local direct = coroutine.create(function() return 'v' .. 9 .. r end)
local ok, arg, receiver = coroutine.resume(direct)
assert(ok and arg == 9 and receiver == r)
local finished, output = coroutine.resume(direct, 3, 99)
assert(finished and output == 'v3')

-- A failed protected call hands false to the outer operation. Its own
-- type error must be caught by the surrounding pcall, not the finished one.
local protected = setmetatable({}, {__concat = pcall})
local function fails() error('inner') end
assert(not pcall(function() return 'prefix:' .. fails .. protected end))

-- The left prefix belongs to the resumer even after a coroutine switch.
local starter = setmetatable({}, {__concat = coroutine.resume})
local outer = setmetatable({}, {__concat = function(_, ok) return ok and 'ok' or 'failed' end})
local task = coroutine.create(function(t) assert(t == starter); return false end)
assert(outer .. task .. starter == 'ok')
assert(outer .. task .. starter == 'failed')

local typed = setmetatable({}, {__concat = type})
assert('kind:' .. typed .. typed .. typed .. typed .. typed .. typed .. typed .. typed .. 'end' == 'kind:table')
