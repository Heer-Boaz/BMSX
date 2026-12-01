module<const>
return function(value: i32, divisor: i32): i32 effects(trap)
	if value >= 0 then
		return value // divisor
	end
	return -((-value) // divisor)
end
