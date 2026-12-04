local range = function(first, limit, step)
  local count = 0
  local total = 0
  local last
  for i = first, limit, step do
    count = count + 1
    total = total + i
    last = i
    if count == 9 then break end
  end
  if first == -2 then assert(total == 0 and last == 2) end
  return count
end
assert(range(-2, '0x1.8p1', 2) == 3)
assert(range(1, 3.9, 1) == 3 and range(4, 1.1, -1) == 3)
assert(range(' 0x1 ', '3', '0.5') == 5)
assert(range(3, 1, 1) == 0 and range(1, 3, -1) == 0)
assert(not pcall(range, 1, 3, 0) and not pcall(range, 1, 3, -0.0))
assert(not pcall(range, 1, '3z', 1) and not pcall(range, true, 3, 1))
assert(range(0x7fffffff, 0x7fffffff, 1) == 1)
assert(range(0x80000000, 0x80000000, -1) == 1)
assert(range(0x80000000, 0x7fffffff, 0x7fffffff) == 3)
assert(range(0x7fffffff, 0x80000000, 0x80000000) == 2)
local order = 0
local first
local middle
local last
local arg = function(n) order = order * 10 + n; return n end
local i = 9
for i = arg(1), arg(5), arg(2) do
  local read = function() return i end
  if i == 1 then first = read else
    if i == 3 then middle = read else last = read end
  end
end
for i = i, i do assert(i == 9) end
local sum = function(start, stop, step)
  local result = 0
  for i = start, stop, step do result = result + i end
  return result
end
assert(sum(1, 512, 1) == 131328 and sum(512, 1, -1) == 131328)
assert(sum(0.5, 256, 0.5) == 65664 and sum(256, 0.5, -0.5) == 65664)
assert(order == 152 and i == 9 and first() == 1 and middle() == 3 and last() == 5)
return true
