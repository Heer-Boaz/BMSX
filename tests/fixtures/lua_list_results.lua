local function tuple(...) return ... end
local function list(...) return {8, ...} end
local function none() end
local function recur(n)
  if n == 0 then return 7, nil, 9 end
  return recur(n - 1)
end

local key = -1
local t = {name = tuple(4, 5); [key] = 3, 10, recur(1),}
local grouped = {(tuple(6, 8))}
local prefix = {tuple(1, 2), 5, none()}
local held = { [8] = tuple(6, 11) }
local zero, missing = {}, {none()}
local varied = list(5, nil, 7)
local a, b, c, d = recur(0)
local before = a
local a, b = 2, a
a, b = b, a
local was = t
t[key], key, t = 14, 3, {}
local calls = 0
local function touch() calls = calls + 1; return 13 end
local only = 12, touch()
only = touch(), touch()
return was[1] == 10 and was[2] == 7 and was[3] == nil and was[4] == 9
   and was.name == 4 and was[-1] == 14 and key == 3 and t[-1] == nil
   and #grouped == 1 and grouped[1] == 6 and #prefix == 2 and prefix[2] == 5
   and held[8] == 6 and held[9] == nil and #zero == 0 and #missing == 0
   and varied[1] == 8 and varied[2] == 5 and varied[3] == nil and varied[4] == 7
   and before == 7 and a == 7 and b == 2 and c == 9 and d == nil and calls == 3 and only == 13
