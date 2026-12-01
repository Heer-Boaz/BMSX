module<entry>
bss phase: u32
bss result: u32[22]
bss inspected: u32[5]
data input: i32 = 42
data key: i32 = 2
struct scalar_struct
  x: i32
end
bss direct: scalar_struct

probe_read = function(t, k) return t[k] end
probe_write = function(t, k, v) t[k] = v end
local read<const>, write<const> = probe_read, probe_write
local function fixed(a, b)
  if a < 0 then return fixed(-a, b) end
  return a * 3 + b, a - b
end
local order = 0
local function allocating_rhs(value)
  order = order * 10 + value
  if value == 2 then collectgarbage('collect') end
  return {value = value}
end
local function captured(start)
  local value = start
  return function(delta) value = value + delta return value end
end
local n<const>, index<const> = *input, *key
local scalar<const> = {x = 1, edge = {value = -1}}
local scalars<const> = {0, 0, 0, 0, 0, 0, 0, 0}
local leaf<const> = {value = 77}
local refs<const> = {leaf, leaf}
local collision<const> = { [__anchor__] = 11, [__displaced__] = 22, [__incoming__] = nil }
local growth<const> = {[-1] = 1}
inspected[0], inspected[1] = blua32.payload(collision), blua32.payload(growth)
inspected[2], inspected[3] = blua32.payload(scalar), blua32.payload(refs)

*phase = 1
local arithmetic = (n * 3 + 9) // 5
if arithmetic > 20 then arithmetic = arithmetic + 7 end
*phase = 2
local call_first<const>, call_second<const> = fixed(n, 5)
*phase = 3
scalar.x = n
*phase = 4
local field<const> = scalar.x
*phase = 5
scalars[index] = n
local array_value<const> = scalars[index]
*phase = 6
refs[index] = leaf
local array_reference<const> = refs[index]
*phase = 7
local constructed<const> = {first = allocating_rhs(1), second = allocating_rhs(2)}
*phase = 8
local hit<const> = read(scalar, 'x')
*phase = 9
local collided<const> = read(collision, __displaced__)
*phase = 10
write(collision, __incoming__, 33)
*phase = 11
write(growth, -2, 44)
*phase = 12
direct.x = n
*phase = 13
local direct_read<const> = direct.x
*phase = 14
local recursive<const> = fixed(-n, 5)
*phase = 15
local closure<const> = captured(n)
local captured_value<const> = closure(3)
*phase = 16
-- The large scalar array is retained only through the receiver. Its remaining
-- scan makes the receiver black while a genuine mark epoch is still active.
local retained = {}
for i = 1, 16384 do retained[i] = i end
barrier_subject = scalar
scalar.keep = retained
retained = nil
local color<const>: *u8 = blua32.payload(scalar) + 1
local steps = 0
repeat
  collectgarbage('step')
  steps = steps + 1
until (*color & 3) == 3 or steps == 256
assert((*color & 3) == 3)
local new_leaf = {value = 91}
inspected[4] = blua32.payload(new_leaf)
assert((*color & 3) == 3)
*phase = 17
scalar.edge = new_leaf
new_leaf = nil
*phase = 18
collectgarbage('collect')
assert(scalar.edge.value == 91 and scalar.keep[16384] == 16384)
assert(refs[2].value == 77 and scalars[index] == n)
result[0], result[1], result[2] = arithmetic, call_first, call_second
result[3], result[4], result[5] = field, array_value, array_reference.value
result[6], result[7], result[8] = order, constructed.first.value, constructed.second.value
result[9], result[10], result[11] = hit, collided, collision[__incoming__]
result[12], result[13], result[14] = growth[-2], direct_read, recursive
result[15], result[16], result[17] = captured_value, scalar.edge.value, steps
result[18], result[19] = scalar.keep[16384], #scalars
*phase = 19
local suspended<const> = coroutine.create(function()
  local only_here<const> = {value = 73}
  coroutine.yield(7)
  return only_here.value
end)
local ok<const>, yielded<const> = coroutine.resume(suspended)
assert(ok and yielded == 7 and coroutine.status(suspended) == 'suspended')
collectgarbage('collect')
local resumed<const>, value<const> = coroutine.resume(suspended)
assert(resumed and value == 73 and coroutine.status(suspended) == 'dead')
result[20], result[21] = yielded, value
*phase = 20
halt_until_irq
