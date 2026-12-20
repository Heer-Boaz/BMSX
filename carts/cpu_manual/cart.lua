module<entry>

-- The manual's worked example: Integers, Floats, words and typed views of stored bytes.
rodata operands: i32[2] = { -7, 3 }
rodata bytes: u8[4] = { 0x78, 0x56, 0x34, 0x12 }
bss word_result: word
bss rounded: f32

local numbers<const>: *i32 = operands
local halves<const>: *u16 = bytes
local whole<const>: *u32 = bytes
local quotient = numbers[0] / numbers[1]
local floor_quotient = numbers[0] // numbers[1]
*word_result = 0x80000000
*rounded = 16777216.0 + 1.0

local add<const> = function(first, second)
	return first + second
end
local make_counter<const> = function(value)
	return function(delta)
		value = value + delta
		return value
	end
end
local advance<const> = make_counter(10)

print('CPU: quotient', quotient, 'floor', floor_quotient, 'mod', numbers[0] % numbers[1], -numbers[0] % -numbers[1])
print('CPU: word', *word_result, *word_result >> 1, 'shifts', 1 << 32, 8 << -1)
print('CPU: bytes', halves[0], halves[1], *whole, 'rounded', *rounded)
print('CPU: call', add(numbers[0], numbers[1]), 'counter', advance(2), advance(3))
while true do
	await interrupt
end
