module<const>
return function(value: value, min_value: value, max_value: value): value effects(alloc, callback, mmio, unsafe)
	local clamped = value
	if clamped < min_value then
		clamped = min_value
	end
	if clamped > max_value then
		clamped = max_value
	end
	return clamped
end
