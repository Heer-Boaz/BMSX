-- Checksums over the results of the CPU's arithmetic.
local test_cpu<const> = {}

bss float_bits: word

function test_cpu.integers()
	local hash, value = 0, 0x12345678
	for index = 1, 500 do
		value = value * 1103515245 + 12345
		local divisor<const> = (value >> 20) - 2048 | 1
		hash = hash * 31 + value // divisor
		hash = hash ~ (value % divisor)
		hash = hash + (value << (index & 31)) - (value >> (index & 31))
		hash = (hash & ~value) | (hash ~ -value)
		if value < hash then hash = hash + 1 end
	end
	return hash
end

function test_cpu.floats()
	local as_float<const>: *f32 = float_bits
	local hash = 0
	for index = 1, 500 do
		local value<const> = index * 0.37 - 60.0
		*as_float = value * value / (index + 0.5)
		hash = hash * 31 + *float_bits
		*as_float = math.sqrt(value * value + 1.0) - value
		hash = hash * 31 + *float_bits
		*as_float = math.sin(value)
		hash = hash * 31 + *float_bits
		hash = hash + math.floor(value * 1000.0)
	end
	return hash
end

return test_cpu
