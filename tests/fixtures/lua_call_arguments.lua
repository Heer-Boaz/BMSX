local function relay(a, b, c, ...)
  return a, b, c, select('#', ...)
end
local a, b, c, n = relay(7)
assert(a == 7 and b == nil and c == nil and n == 0)
a, b, c, n = relay(1, nil, 3, nil, 5)
assert(a == 1 and b == nil and c == 3 and n == 2)

local calls = 0
local function values() calls = calls + 1; return 2, nil, 4 end
local function first(x) return x end
assert(first(9, values()) == 9 and calls == 1)
a, b, c, n = relay(values())
assert(a == 2 and b == nil and c == 4 and n == 0 and calls == 2)
a, b, c = relay((values()))
assert(a == 2 and b == nil and c == nil and calls == 3)

local subject = { get = function(self, x) return self, x end }
local self, x = subject:get()
assert(self == subject and x == nil)
self, x = subject.get()
assert(self == nil and x == nil)
local entered = false
local function use(x) entered = true; return x + 1 end
assert(not pcall(function() return use() end) and entered)
assert(not pcall(function() return rawget() end))
return true
