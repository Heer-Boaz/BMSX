-- Ordinary Lua 5.5 comparisons. A host may checkpoint after the method yields.
local checkpoint = ...
local function lt(a, b) return a < b end
local function le(a, b) return a <= b end
local function eq(a, b) return a == b end
assert(not eq("aa", 0) and not pcall(lt, "aa", 0) and not pcall(le, "aa", 0))
assert(not pcall(lt, false, false) and not pcall(le, {}, {}))
local nan = 0.0 / 0.0
assert(not eq(nan, nan) and not lt(nan, 0) and not le(0, nan))
assert(lt("a\0b", "a\0c") and le("é", "é"))
assert(not eq(16777217, 16777216.0) and lt(16777216.0, 16777217))

local calls = 0
local rightmt = {}
local left, right = {}, setmetatable({}, rightmt)
rightmt.__eq = function(a,b)
	assert(rawequal(a,left) and rawequal(b,right))
	calls = calls + 1
	return 0, false
end
assert(eq(left,left) and not rawequal(left,right) and calls == 0)
assert(eq(left,right) and calls == 1)
assert(not eq(right, 7) and calls == 1)
assert(not pcall(rawequal, nil) and rawequal(nil, nil))
rightmt.__lt = function(a,b) return "truthy" end
assert(lt(3,right) and lt(left,right))
assert(not pcall(le,left,right)) -- 5.5 does not reverse __lt as a fallback
rightmt.__le = function(a,b) return rawequal(a, right) and b == 9 end
assert(9 >= right and not le(9, right))
local leftmt = {__eq=function() return false end, __lt=function() end}
setmetatable(left,leftmt)
assert(not eq(left,right) and not lt(left,right))
leftmt.__lt = false
assert(not pcall(lt,left,right)) -- false is a present, non-callable method
leftmt.__lt = function() error("comparison failed") end
assert(not pcall(lt,left,right))

-- Change metatables on objects already used by the same comparison sites.
local x,y = {},{}
for i=1,128 do assert(not eq(x,y)) end
setmetatable(y,{__eq=function() return true end})
assert(eq(x,y))
local function below(x) return x < 42 end
for i=1,128 do assert(below(i) == (42 > i)) end
assert(not pcall(below,"x"))
assert(below(setmetatable({}, {__lt=function(_,limit) return limit == 42 end})))

-- The caller's branch survives suspension and nested comparisons.
local enters = 0
leftmt.__lt = function()
	enters = enters + 1
	local a = coroutine.yield("waiting")
	return a and le(right, 9)
end
local co = coroutine.create(function() return lt(left,right), 81 end)
local started, message = coroutine.resume(co)
assert(started and message == "waiting")
if checkpoint then checkpoint() end
local finished, branch, kept = coroutine.resume(co, true)
assert(finished and branch and kept == 81 and enters == 1)

-- A builtin is a legal method. The first status/result, not the second,
-- decides the branch, and using a protected call as the method is not a trap.
leftmt.__lt = pcall
assert(not lt(left,right))
rightmt.__lt = pcall
local function positive() return false end
assert(lt(positive,right))
