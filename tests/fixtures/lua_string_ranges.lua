-- Ordinary Lua 5.5, including the distinction between no results and one nil.
local byte, char, sub = string.byte, string.char, string.sub
local s = char("0x41", 0.0, "255", 66)
assert(s == "A\0\255B")
assert(byte(s) == 65 and byte(s, nil, nil) == 65)
local a, b, c, d = byte(s, "-3", -1.0)
assert(a == 0 and b == 255 and c == 66 and d == nil)
assert(select("#", byte(s, -2147483648, 2147483647)) == 4)
assert(select("#", byte(s, -2147483648)) == 0)
assert(select("#", byte(s, 0)) == 0 and select("#", byte(s, 0, 1)) == 1)
assert(select("#", byte(s, 3, 2)) == 0 and select("#", byte("")) == 0)
assert(select("#", pcall(byte, s, 5)) == 1)
local ok, x, y = pcall(byte, s, -2, -1)
assert(ok and x == 255 and y == 66)
assert(byte(123, "2") == 50 and sub(123, -1) == "3")
assert(sub(s, 0, 2) == "A\0" and sub(s, "-2", nil) == "\255B")
assert(sub(s, 2147483647) == "" and sub(s, -2147483648, 0) == "")
assert(sub(s, 2, 1) == "" and sub(s, 1, 2147483647) == s)
assert(not pcall(sub, s) and not pcall(sub, s, nil) and not pcall(byte))
local calls = 0
local function bad() calls = calls + 1; return 1 end
local object = setmetatable({}, {__tostring=bad, __len=bad, __idiv=bad})
assert(not pcall(byte, object) and not pcall(sub, object, 1))
assert(not pcall(byte, s, object) and not pcall(sub, s, object))
assert(not pcall(function() byte(s, 2.9) end) and not pcall(function() char(1, 65.5) end))
assert(not pcall(function() sub(s, 1, 2.5) end) and not pcall(function() byte(s, 8, false) end))
assert(not pcall(char, -1) and not pcall(char, 256) and not pcall(char, object) and calls == 0)
assert(char() == "")
-- Open placement grows the result window; fixed/ignored placement must not
-- need that window. Protected calls add their status without losing a byte.
local many = string.rep("a", 2048) .. "Z"
assert(byte(many, 1, -1) == 97)
local function transfer(...)
  return select("#", ...), select(1, ...) == 97, select(-1, ...)
end
local n, first, last = transfer(byte(many, 1, -1))
assert(n == 2049 and first and last == 90)
local function protected_transfer(status, ...)
  assert(status)
  return transfer(...)
end
n, first, last = protected_transfer(pcall(byte, many .. many, 1, -1))
assert(n == 4098 and first and last == 90)
