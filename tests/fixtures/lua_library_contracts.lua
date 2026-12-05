-- Ordinary Lua: the same chunk can run unchanged on the reference interpreter.
assert(not pcall(select, 0, "x") and not pcall(select, -3, 10, 20))
assert(not pcall(select, -2147483648, 1))
assert(not pcall(function() select(0, "discarded") end))
assert(select("#", select(3, 10, 20)) == 0)
assert(select("#", select(-2, nil, 20)) == 2 and select(-1, nil, 20) == 20)
local n, hole, last = select(" 0x2 ", 10, 20, nil, 40)
assert(n == 20 and hole == nil and last == 40)
assert(select("#", select("-1e0", 10, nil)) == 1)
assert(not pcall(function() select("1.5", "discarded") end))
assert(not pcall(select, "") and not pcall(select, "1\0"))
assert(not pcall(math.tointeger) and select("#", math.tointeger(nil)) == 1)
assert(math.tointeger(nil) == nil and math.tointeger(" -0x2.8p1 ") == -5)
local coercions = 0
local not_a_numeral = setmetatable({}, {__tostring=function() coercions=coercions+1; return "1" end})
assert(not pcall(select, not_a_numeral, "x") and math.tointeger(not_a_numeral) == nil and coercions == 0)

local source = {[-2] = "left", [0] = "zero", 10, 20}
assert(select("#", table.unpack(source, 1, 0)) == 0)
local values = table.pack(table.unpack(source, "-2", 0.0))
assert(values.n == 3 and values[1] == "left" and values[2] == nil and values[3] == "zero")
assert(select("#", table.unpack(source, 1, nil)) == 2)
assert(not pcall(table.unpack, source, -1.5, 2))
assert(not pcall(table.unpack, 42, 1, 2))

local indexed = setmetatable({[2] = 99}, {
  __len = function() return 4 end,
  __index = function(_, k)
    if k ~= 4 then return k end
  end,
})
values = table.pack(table.unpack(indexed))
assert(values.n == 4 and values[1] == 1 and values[2] == 99 and values[3] == 3 and values[4] == nil)

-- Check element order in the result, not a particular order of implementation reads.
local joined = setmetatable({[2] = "middle"}, {
  __len = function() return 3 end,
  __index = function(_, k) return table.concat({k, "inner"}, ":") end,
})
assert(table.concat(joined, "|") == "1:inner|middle|3:inner")
assert(table.concat(joined, "|", 2, 3) == "middle|3:inner")

local big = 2147483647
source[big - 1], source[big] = 11, 22
assert(table.concat(source, ":", big - 1, big) == "11:22")
local a, b = table.unpack(source, big - 1, big)
assert(a == 11 and b == 22)

local saved = tostring
tostring = function() error("implicit global tostring call") end
assert(table.concat({[-1]="é",[0]=12}, 0, -1, 0) == "é012")
assert(table.concat(source, nil, 1, 0) == "")
assert(not pcall(table.concat, {12,nil,13}, ",", 1, 3))
assert(not pcall(table.concat, {false}))
local printable = setmetatable({}, {__tostring=function() return "text" end, __concat=function() return "joined" end})
assert(not pcall(table.concat, {printable}))
assert(not pcall(table.concat, {}, false))
assert(not pcall(table.concat, source, "", 1, 1.5))
tostring = saved

source = {10,20,30}
assert(not pcall(table.remove, source, 99) and #source == 3 and source[3] == 30)
assert(not pcall(table.remove, source, 0))
assert(not pcall(table.remove, source, 1.5))
assert(table.remove(source, 4) == nil and source[3] == 30)
assert(table.remove(source, 2) == 20 and source[2] == 30 and #source == 2)
assert(table.remove(source) == 30 and #source == 1)
local empty = {[0]="outside"}
assert(table.remove(empty,0) == "outside" and empty[0] == nil)
assert(select("#", table.remove({})) == 1)
assert(not pcall(table.insert, source, 0, "x"))
assert(not pcall(table.insert, source, 1.5, "x"))
assert(not pcall(table.insert, source))
assert(not pcall(table.insert, source, 1, 2, 3))
table.insert(source, "1", false)
assert(source[1] == false and source[2] == 10)
table.insert(source, 3, 42)
assert(source[3] == 42)

assert(select("#", print()) == 0)
