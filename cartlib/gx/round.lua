module<const>

-- Quantize a projected coordinate or scaled GTE coefficient, ties away from zero.
return function(value)
	if value >= 0 then return (value + 0.5) // 1 end
	return -(((-value) + 0.5) // 1)
end
