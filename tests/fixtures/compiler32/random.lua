-- Same source on BLua32 and PUC Lua with LUA_32BITS.
local math = require('math')
local x, y = math.randomseed(-1, 0x12345678)
local unit = math.random()
local word = math.random(0)
local die = math.random(6)
local wide = math.random(-2000000000, 2000000000)
local full = math.random(math.mininteger, math.maxinteger)
local singleton = math.random(91, 91)
local a, b = math.randomseed("0x10p1")
local checksum = 0
for i = 1, 80 do
	checksum = (checksum << 3) ~ math.random(0, 0x40000000)
end
return x, y, unit, word, die, wide, full, singleton, a, b, checksum, math.random(0)
